# -*- coding: utf-8 -*-
"""CSV (source of truth) -> SQLite (directorio.db) + JSON estático (empresas.json)."""
import csv
import hashlib
import json
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

from common import DATA, RAIZ, normalizar_nombre, slugificar

DB = RAIZ / "directorio.db"

# Campos de cambios.csv que no van al JSON público (historial de la ficha y campanita).
CAMPOS_PRIVADOS_HISTORIAL = {"contacto_nombre", "email"}

# Placeholder de la cámara (no es el logo de la empresa). Se detecta por nombre
# (archivos LogoCapemisa / Logo-Capemisa / logo-1.png de capemisa.com.ar) o por
# contenido (MD5 de la copia local en data/logos/). Así el frontend no adivina.
PLACEHOLDER_MD5 = {
    "aee184964155730855513a270056ec19",  # placeholder gris de 8336 bytes (16 empresas)
    "44f72ef542795b19d2f4dfc8456c7aca",  # banner colorido CAPEMISA de 76496 bytes
}
PLACEHOLDER_NOMBRE = re.compile(r"logo-?capemisa|capemisa\.com\.ar/wp-content/uploads/2021/11/logo-1\.png$|uis\.com\.ar/wp-content/themes/uis/images/featured", re.I)


def es_placeholder_camara(logo):
    """True si el logo es el de la cámara y no el de la empresa."""
    if not logo:
        return False
    if PLACEHOLDER_NOMBRE.search(logo):
        return True
    if logo.startswith("data/logos/"):
        ruta = RAIZ / logo
        if ruta.exists():
            return hashlib.md5(ruta.read_bytes()).hexdigest() in PLACEHOLDER_MD5
    return False

# Las cámaras escriben el mismo rubro de formas distintas. Se unifica solo en el
# JSON público: los CSV conservan el valor de la fuente para que matching.py no
# registre cambios falsos.
RUBROS_EQUIVALENTES = {
    "Ind. Energía": "Energía",
    "Ind. Construcción": "Construcción",
    "Ind. Azucarera": "Ind. Azucareras y derivados",
    "Ind. Minera": "Minería",
    "Ind. Metalurgica": "Ind. Metalúrgica",
    "Ind. Metalmecanica": "Ind. Metalmecánica",
}

ESQUEMA = """
CREATE TABLE empresas (
    id INTEGER PRIMARY KEY,
    nombre TEXT NOT NULL,
    nombre_norm TEXT NOT NULL,
    actividad TEXT,
    direccion TEXT,
    telefono TEXT,
    email TEXT,
    sitio_web TEXT,
    instagram TEXT,
    facebook TEXT,
    linkedin TEXT,
    logo_url TEXT,
    logo_origen TEXT,
    contacto_nombre TEXT,
    descripcion TEXT,
    ubicacion TEXT,
    cuit TEXT,
    estado TEXT NOT NULL DEFAULT 'activa',
    creado_en TEXT DEFAULT (datetime('now')),
    actualizado_en TEXT
);
CREATE UNIQUE INDEX idx_empresas_norm ON empresas(nombre_norm);

CREATE TABLE membresias (
    id INTEGER PRIMARY KEY,
    empresa_id INTEGER REFERENCES empresas(id),
    camara TEXT NOT NULL,
    rubro TEXT,
    url_ficha TEXT,
    UNIQUE(empresa_id, camara, rubro)
);

CREATE TABLE cambios (
    id INTEGER PRIMARY KEY,
    empresa_id INTEGER REFERENCES empresas(id),
    fecha TEXT DEFAULT (datetime('now')),
    tipo TEXT,
    campo TEXT,
    valor_anterior TEXT,
    valor_nuevo TEXT,
    visto INTEGER DEFAULT 0
);

CREATE TABLE representantes (
    id INTEGER PRIMARY KEY,
    empresa_id INTEGER REFERENCES empresas(id),
    nombre TEXT,
    nombre_norm TEXT
);
"""


# El default de Python (128 KB por campo) alcanza para cualquier dato real del
# directorio, pero si un scrape mete un valor gigante el build muere y se lleva
# puesta la corrida entera. Con el límite alto el dato raro entra y se puede ver
# y limpiar, en vez de dejar el sitio sin regenerar.
csv.field_size_limit(10 * 1024 * 1024)


def leer_csv(path: Path) -> list:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main():
    empresas = leer_csv(DATA / "empresas.csv")
    membresias = leer_csv(DATA / "membresias.csv")
    cambios = leer_csv(DATA / "cambios.csv")
    if not empresas:
        raise SystemExit("data/empresas.csv vacío: correr matching.py primero.")

    # ---- SQLite ----
    DB.unlink(missing_ok=True)
    con = sqlite3.connect(DB)
    con.executescript(ESQUEMA)
    for e in empresas:
        con.execute(
            """INSERT INTO empresas (id, nombre, nombre_norm, actividad, direccion,
               telefono, email, sitio_web, instagram, facebook, linkedin, logo_url,
               logo_origen, contacto_nombre, descripcion, ubicacion, cuit, estado, actualizado_en)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))""",
            [e["id"], e["nombre"], e["nombre_norm"], e["actividad"] or None,
             e["direccion"] or None, e["telefono"] or None, e["email"] or None,
             e["sitio_web"] or None, e["instagram"] or None, e["facebook"] or None,
             e["linkedin"] or None, e["logo_url"] or None, e["logo_origen"] or None,
             e["contacto_nombre"] or None, e.get("descripcion") or None,
             e.get("ubicacion") or None, e.get("cuit") or None,
             e.get("estado") or "activa"],
        )
        if e["contacto_nombre"]:
            con.execute(
                "INSERT INTO representantes (empresa_id, nombre, nombre_norm) VALUES (?,?,?)",
                [e["id"], e["contacto_nombre"], normalizar_nombre(e["contacto_nombre"])],
            )
    for m in membresias:
        con.execute(
            "INSERT OR IGNORE INTO membresias (empresa_id, camara, rubro, url_ficha) VALUES (?,?,?,?)",
            [m["empresa_id"], m["camara"], m["rubro"] or None, m["url_ficha"] or None],
        )
    for c in cambios:
        con.execute(
            """INSERT INTO cambios (empresa_id, fecha, tipo, campo, valor_anterior, valor_nuevo)
               VALUES (?,?,?,?,?,?)""",
            [c["empresa_id"] or None, c["fecha"], c["tipo"], c["campo"] or None,
             c["valor_anterior"] or None, c["valor_nuevo"] or None],
        )
    con.commit()
    con.close()
    print(f"OK {DB.name}: {len(empresas)} empresas, {len(membresias)} membresías")

    # ---- JSON para el frontend ----
    memb_por_empresa = {}
    for m in membresias:
        lista = memb_por_empresa.setdefault(m["empresa_id"], [])
        rubro = RUBROS_EQUIVALENTES.get(m["rubro"], m["rubro"]) or None
        if any(x["camara"] == m["camara"] and x["rubro"] == rubro for x in lista):
            continue
        lista.append({"camara": m["camara"], "rubro": rubro, "url": m["url_ficha"] or None})

    slugs_usados = set()
    salida = []
    for e in empresas:
        slug = slugificar(e["nombre"])
        while slug in slugs_usados:
            slug += "-x"
        slugs_usados.add(slug)
        salida.append({
            "id": int(e["id"]),
            "estado": e.get("estado") or "activa",
            "slug": slug,
            "nombre": e["nombre"],
            "actividad": e["actividad"] or None,
            "direccion": e["direccion"] or None,
            "telefono": e["telefono"] or None,
            "email": e["email"] or None,
            "web": e["sitio_web"] or None,
            "instagram": e["instagram"] or None,
            "facebook": e["facebook"] or None,
            "linkedin": e["linkedin"] or None,
            # placeholder de la cámara -> sin logo: el frontend muestra el nombre
            "logo": None if es_placeholder_camara(e["logo_url"]) else (e["logo_url"] or None),
            "logo_origen": e["logo_origen"] or None,
            "contacto": e["contacto_nombre"] or None,
            "descripcion": e.get("descripcion") or None,
            "ubicacion": e.get("ubicacion") or None,
            "membresias": memb_por_empresa.get(e["id"], []),
        })

    # Datos personales (nombre del representante, email) no se publican en el historial.
    cambios_json = [{
        "fecha": c["fecha"],
        "tipo": c["tipo"],
        "empresa_id": int(c["empresa_id"]) if c["empresa_id"] else None,
        "empresa": c["empresa_nombre"],
        "campo": c["campo"] or None,
        "antes": c["valor_anterior"] or None,
        "despues": c["valor_nuevo"] or None,
    } for c in cambios if c["campo"] not in CAMPOS_PRIVADOS_HISTORIAL]
    cambios_json.sort(key=lambda c: c["fecha"], reverse=True)

    paquete = {
        "generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "empresas": salida,
        "cambios": cambios_json[:200],
    }
    destino = DATA / "empresas.json"
    destino.write_text(json.dumps(paquete, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK {destino.name}: {destino.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
