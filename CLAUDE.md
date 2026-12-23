# CLAUDE.md — Directorio Minero Salta

## Proyecto

App de consulta de empresas asociadas a cámaras empresariales de Salta (CMS Minería, CAPEMISA, UIS), con base SQLite, frontend único mobile-first, scraping semanal automatizado con detección de cambios, y matching de entidades entre cámaras.

Usuario: Judas. Comunicación en español, directa, sin relleno. Patches quirúrgicos, no rewrites.

---

## Decisiones fijas (NO renegociar)

| Decisión | Valor |
|---|---|
| Base de datos | SQLite (`directorio.db`), build artifact. CSVs en `/data` como source of truth en Git |
| Scraper | **Scrapling** (verificado: BSD 3-Clause, gratuito, v0.4.9) |
| Frontend | **Single-file HTML** (`index.html`), sin frameworks, sin build step |
| Estilo | Light theme, mobile-first, minimalista. Fuente: Roboto (UI y datos) |
| Hosting frontend | **GitHub Pages** — deploy automático vía GitHub Actions (`.github/workflows/pages.yml`). Repo público requerido. URL: `https://<owner>.github.io/<repo>/`. Ver regla general de hosting más abajo. |
| Scheduler | GitHub Actions, cron semanal (lunes 06:00 ART = `0 9 * * 1` UTC) |
| Datos en frontend | SQLite exportado a JSON estático (`empresas.json`) consumido por fetch — NO servidor backend |

**Instalación Scrapling** (requiere deps no declaradas — `playwright` es import-time aunque solo se use fetching estático):

```bash
pip install scrapling curl_cffi browserforge orjson playwright
```

**API Scrapling 0.4.9** (verificado): `Fetcher.get(url, stealthy_headers=True, follow_redirects=True)` → Response con `.status`, `.css(sel)`. `css('x::text').get()` → TextHandler con `.clean()`; `css('x::text').getall()` → lista; `css('a::attr(href)').get()`. NO existe `css_first`. `retries=0` rompe la sesión interna ("No active session available") — usar `retries>=1`. Helpers en `scraper/common.py`: `texto(nodo, sel)`, `attr(nodo, sel)`.

---

## 🔴 Regla de Fin de Jornada (OBLIGATORIO)

**Todas las actualizaciones realizadas al final de una jornada de trabajo DEBEN estar visibles en la app en vivo.**

- ✅ Cambios mergeados a `main`
- ✅ GitHub Actions deploy completado (verde)
- ✅ `https://joaqu-coder.github.io/directorio-minero-salta/` actualizada
- ✅ Verificado en el navegador (Ctrl+Shift+R si es necesario)

**Flujo de cierre:**
1. Verificar `git status` — sin cambios pendientes
2. Confirmar que el último commit está en `main` (no en rama temporal)
3. Revisar GitHub Actions — último deploy debe ser `✓ success`
4. Forzar refresh en la app si es necesario (Ctrl+Shift+R)
5. Documentar qué cambios son visibles para confirmar

**Si algo no está visible:**
- No es fin de jornada hasta que esté deployado
- `git merge` si está en rama
- `git push origin main` si falta push
- Forzar redeploy con commit vacío: `git commit --allow-empty -m "ci: force redeploy"`

---

## Regla general de hosting (aplica a este y futuros proyectos)

**Punto de partida siempre: GitHub Pages.**
- Repo público + workflow `.github/workflows/pages.yml` con `actions/deploy-pages`.
- Cero cuentas externas, cero secrets, deploy automático en cada push a `main`.
- Suficiente para: sitios estáticos, SPAs, frontends con fetch a JSON, portfolios, directorios.

**Escalar a otra plataforma solo si GitHub Pages no alcanza:**

| Necesidad | Plataforma |
|---|---|
| CDN edge global + headers custom + redirects complejos | **Cloudflare Pages** |
| Serverless functions junto al frontend (API routes) | **Cloudflare Pages** (Workers) o **Vercel** |
| Preview deploys por PR + entornos múltiples | **Vercel** o **Netlify** |
| Backend full (DB, auth, workers de larga duración) | **Fly.io** o **Railway** |
| Dominio propio con SSL automático | Cualquiera de los anteriores (todos lo ofrecen gratis) |

**Criterio de decisión al arrancar un proyecto nuevo:**
1. ¿Es estático o SPA con datos en JSON/CDN? → **GitHub Pages**.
2. ¿Necesita lógica server-side o edge functions? → evaluar Cloudflare Pages primero (más barato), luego Vercel.
3. ¿Necesita base de datos persistente o procesos largos? → Fly.io o Railway.

El workflow mínimo de GitHub Pages:
```yaml
# .github/workflows/pages.yml
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - name: Armar dist
        run: mkdir -p dist && cp index.html dist/  # ajustar según proyecto
      - uses: actions/configure-pages@v4
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist/
      - uses: actions/deploy-pages@v4
        id: deployment
```

---

## Fuentes verificadas (junio 2026)

### 1. cmsalta.com.ar — Cámara de la Minería ✅ VERIFICADO
- WordPress, HTML server-side, sin JS dinámico, sin Cloudflare challenge.
- Lista: `https://cmsalta.com.ar/socios/` → `ul.sucursales-list li`: logo (`span.logo img`, thumbnail `-150x150` — quitar sufijo para tamaño completo), nombre (`span.info h5`), ubicación (`span.info p`), link a `/asociados/{slug}/`.
- Detalle: `div.datos` con pares `h6` (label) / `p` (valor): Actividades, Mineral, Fase del Proyecto, Producto final, Dirección. Link web: `a[href^=http]` externo en `div.datos-container`.
- 30 socios. Logos hosteados por la cámara: hit rate ~95%.
- Teléfono/email: escasos en fichas (~20%). Enriquecer desde sitio oficial.

### 2. capemisa.com.ar — CAPEMISA ✅ VERIFICADO
- WordPress + Elementor + Astra, HTML server-side.
- 16 categorías con URL propia (ver dict `CATEGORIAS` en `scrape_capemisa.py`). **Paginación server-side**: `/{categoria}/page/N/`, 20 cards por página.
- Card = `article.elementor-post.type-socio`: logo (primer `img`), nombre (`h3.elementor-heading-title`), `li.elementor-icon-list-item` con prefijos `Actividad:` / `Dirección:` / `Teléfono:` / `Email:` / `Contacto:`; "Página web" es un `a` externo. Link "Más Info" a `/socio/{slug}/`.
- **Las cards traen TODOS los campos → no hace falta visitar fichas individuales.**
- REST API útil para verificación: `/wp-json/wp/v2/socio` (CPT expuesto), `/wp-json/wp/v2/categoria` (16 términos con counts).
- ~346 membresías, ~296 empresas únicas (junio 2026). Una misma empresa aparece en varias categorías → crítico para matching.
- Logos placeholder (logo de la cámara, no de la empresa): `scraper/build_db.py` (`es_placeholder_camara`) lo detecta por nombre (`LogoCapemisa`, `Logo-Capemisa`, `logo-1.png` de capemisa.com.ar) o por MD5 de la copia local. En `empresas.json` el `logo` sale `null` y el frontend muestra el nombre. Enriquecer desde sitio oficial.

### 3. uis.com.ar — Unión Industrial Salta ✅ VERIFICADO (Fase 0 junio 2026)
- Directorio público, sin login. WordPress server-side (meta generator dice Drupal: ignorar, es falso).
- Lista: `https://uis.com.ar/asociados/?sf_paged=N` (paginación Search&Filter, 24 por página, ~69 socios) → `li.card_item` con logo (`img`) y link a `/socios/{slug}/`.
- Detalle `/socios/{slug}/` RICO: `section#page-header` → logo (`.logo img`), nombre (`.content h2`), `.datos span.empresa` = [rubro, ubicación]. `#entry-content .hentry p` = descripción. `div.datos-asociado > div` con íconos FontAwesome: `fa-location-dot`→dirección, `fa-phone`→teléfono, `fa-envelope`→email, `fa-globe`→sitio web (href del `a`).
- Rubro también en breadcrumb JSON-LD (`rubro_categories`).

### Enriquecimiento (segunda pasada — `enriquecer.py`)
Para cada dominio único con sitio web: fetch del home y extraer:
1. `<img>` con "logo" en src (preferir SVG) > `link rel=icon` SVG > `og:image` > icon raster → logo de alta calidad
2. `mailto:`, `tel:`, links a perfiles de `instagram.com/`, `facebook.com/`, `linkedin.com/`
3. `twitter:site` / `twitter:creator` de meta tags
Caso real verificado: betonsrl.com.ar expone logo SVG en `/public/images/logo-beton-srl.svg` + `@betonsrl` en metas.
Salida: `data/staging/enriquecimiento.json` keyed por dominio. `matching.py` lo aplica solo a campos vacíos (el logo de sitio oficial reemplaza placeholders).

---

## Pipeline de datos

```
scrape_cms.py ─┐
scrape_capemisa.py ├─> data/staging/*.json ─> enriquecer.py ─> matching.py ─> data/*.csv ─> build_db.py ─> directorio.db + data/empresas.json
scrape_uis.py ─┘
```

- `data/staging/` y `directorio.db` están gitignoreados; los CSVs son el source of truth.
- `matching.py` mantiene ids estables (diff por `nombre_norm` contra `empresas.csv`).
- Primera corrida (CSV vacío): NO genera cambios tipo "alta" (la carga inicial no es novedad).
- Matches difusos (Levenshtein ≥ 0.85) NO se fusionan: van a `data/candidatos_revision.csv`.

## Esquema SQLite

Ver `ESQUEMA` en `scraper/build_db.py` (tablas `empresas` — incluye `descripcion`, `ubicacion`, `cuit` nullable —, `membresias`, `cambios`, `representantes`). `idx_empresas_norm` UNIQUE sobre `nombre_norm`.

## Matching de entidades (requisito clave)

Una empresa que aparece en CMS y CAPEMISA, o en dos rubros de CAPEMISA, debe ser **UN solo registro** con N membresías.

Cascada de matching (en `matching.py`):
1. `nombre_norm` exacto → match.
2. Sitio web (dominio normalizado, sin www) coincidente → match.
3. `nombre_norm` con similitud Levenshtein ≥ 0.85 → candidato, loggear para revisión.
4. Representante (`contacto_nombre` normalizado) coincidente + rubros relacionados → candidato.

Prioridad de fuente al fusionar campos en conflicto: CAPEMISA > UIS > CMS.

La UI muestra en la ficha: badges de todas las cámaras/rubros, y si el representante figura en otra empresa, link cruzado.

## Detección de cambios y notificaciones

Cada run semanal: scrape → diff contra CSVs por `nombre_norm` (altas / bajas / modificaciones campo a campo / nuevo_rubro) → append a `data/cambios.csv` → badge "🔔 N novedades" en frontend (visto con localStorage) → commit message resume (`feat(data): +2 altas, 3 modificaciones — run YYYY-MM-DD`).

**Guarda contra scrapes incompletos** (`scraper/matching.py`, `verificar_caida`): antes de escribir nada, aborta si hay más de max(5, 3 %) de bajas, o si una cámara pierde más del 10 % de sus empresas. Motivo: la corrida del 2026-08-31 dio de baja 41 empresas por una fuente que devolvió de menos. Para una caída real, correr con `PERMITIR_CAIDA=1` y dejarlo explicado en el commit. Los umbrales fijos de los scrapers (CMS ≥ 25, CAPEMISA ≥ 100, UIS ≥ 50) son una segunda barrera, no la principal.

## Frontend — specs

Single-file `index.html`. Sin dependencias externas salvo Google Fonts (Roboto).

- **Lista** (vista por defecto): agrupada por letra con índice A–Z; fila con logo, nombre, actividad, rubro · cámara y botón para llamar.
- **Mosaico** (vista alternativa, se recuerda en localStorage): 3 logos por fila, sin nombres; las empresas sin logo muestran su nombre en lugar del logo. Mismo HTML que la lista; cambia solo el CSS (`#lista[data-vista]`).
- **Logos**: en gris, encuadrados en el navegador (`encuadrar()`) para que todos ocupen un área pareja. Sin logo → iniciales (en el mosaico, el nombre). Requiere `data/logos_ajuste.json` en el deploy.
- **Ficha** (hoja inferior en celular): acciones Llamar / Email / Web / Mapa, datos (los vacíos no se muestran), redes, contacto, membresías, historial de cambios.
- **Teléfonos**: `telefonos()` separa los números de un mismo campo; cada enlace `tel:` marca uno solo.
- **Buscador**: input único (nombre, actividad, rubro, representante) + pestañas por cámara + selector de rubro.
- **Compartir**: Web Share API; ficha individual via `?empresa=slug`; fallback clipboard en desktop.
- **Imprimir**: `@media print` → lista filtrada limpia en A4, una empresa por bloque.
- Light theme default (fijado por Judas, 2026-11-11; no volver a dark). Diseño consistente con Antigravity v2.

## Estructura del repo

```
/
├── CLAUDE.md
├── index.html                  # frontend completo
├── data/
│   ├── empresas.csv            # source of truth
│   ├── membresias.csv
│   ├── cambios.csv             # changelog acumulado
│   ├── candidatos_revision.csv # matches difusos para revisión manual
│   └── empresas.json           # export para frontend (generado)
├── scraper/
│   ├── common.py               # fetch + normalización + helpers selectores
│   ├── scrape_cms.py
│   ├── scrape_capemisa.py
│   ├── scrape_uis.py
│   ├── enriquecer.py
│   ├── matching.py
│   ├── build_db.py
│   └── requirements.txt
└── .github/workflows/
    ├── scrape-semanal.yml      # cron lunes 06:00 ART (+ deploy al final)
    └── deploy.yml              # deploy Pages en cada push a main
```

Repo: `https://github.com/joaqu-coder/directorio-minero-salta` (privado).
Deploy: ambos workflows omiten el deploy con un notice si falta `CLOUDFLARE_API_TOKEN`.
Para activarlo (una sola vez, token en dash.cloudflare.com → My Profile → API Tokens → template "Edit Cloudflare Workers" o permiso `Cloudflare Pages:Edit`):

```bash
gh secret set CLOUDFLARE_API_TOKEN --repo joaqu-coder/directorio-minero-salta
gh secret set CLOUDFLARE_ACCOUNT_ID --repo joaqu-coder/directorio-minero-salta
gh workflow run deploy.yml --repo joaqu-coder/directorio-minero-salta
```

## Comandos permitidos

Lectura: `gh pr list`, `gh pr view`, `gh run list`, `gh issue list`, `git log`, `git fetch`
Escritura: `git add`, `git commit`, `git push`, `gh pr create`, `gh pr comment`, `gh issue create`
**Requieren confirmación explícita del usuario**: `gh pr merge`, `gh pr close`, `git push --force`

## Criterios de aceptación

- [ ] Scrape completo corre en < 10 min sin bloqueos (delay 2-3s entre requests al mismo host) — desmarcado 2026-10-30: los últimos 9 runs de "Scrape semanal" fallaron tras 17-28 min (ver docs/auditoria.md)
- [ ] Cero duplicados: misma empresa en 2 cámaras = 1 registro — desmarcado 2026-10-30: CENTRO DISTRIBUIDOR S.A. y LOGISTICA DEL ALTO S.R.L. comparten teléfono, email y representante sin fusionar (ver docs/auditoria.md)
- [ ] ≥ 90% empresas con logo no-placeholder tras enriquecimiento
- [ ] Frontend carga en < 2s en 4G, usable a 360px de ancho
- [ ] Compartir ficha individual funciona en Android (Web Share API)
- [ ] Impresión de lista filtrada sale legible en A4
- [ ] Run semanal commitea solo si hay cambios, con resumen en el mensaje
