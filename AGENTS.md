# AGENTS.md — Linaje (`nvidal/mi-arbol`)

Guía para agentes y colaboradores que iteren sobre este repositorio. Aplicación web personal para importar, visualizar y mantener un árbol genealógico proveniente de MyHeritage, con vista de mapa/migraciones y documentos probatorios.

## Stack y arquitectura

- **Frontend**: React 19 + TypeScript + Vite (`src/`), desplegado en **Vercel** ([`vercel.json`](./vercel.json)).
- **Estilos**: CSS nativo en [`src/index.css`](./src/index.css) con variables CSS (paleta archival cálida: *Newsreader* + *Plus Jakarta Sans* + *JetBrains Mono*). No agregar TailwindCSS salvo solicitud explícita.
- **Iconos y mapa**: `lucide-react` + `leaflet` con tiles de CartoDB Positron (estilizados con filtro sepia sutil y marcadores `L.divIcon`).
- **Persistencia**: local-first en **IndexedDB v2** ([`src/services/storage.ts`](./src/services/storage.ts)) con 3 stores (`trees`, `documentBlobs`, `geocodeCache`), más carga automática opcional de `/public/family-tree.json` o `/public/family-tree.ged`. Las firmas de almacenamiento están listas para conectar **Neon (PostgreSQL)** + **Cloudflare R2** en la siguiente iteración.

## Mapa del código

```text
src/
├── App.tsx                        # Shell principal, 5 pestañas, búsqueda global, auto-guardado y modales
├── index.css                      # Design system completo (tokens, árbol, mapa, documentos, mobile)
├── types/genealogy.ts             # Person, Family, PersonEvent, EvidenceDocument, GeoCoords, MapMode
├── data/sampleTree.ts             # Árbol de ejemplo (4 gen.) + placeCache + migración + docs S1–S3
├── services/
│   ├── gedcom.ts                  # Parser/exportador GEDCOM 5.5.1 (SOUR, EMIG, IMMI, MAP, _MAID, _VESL)
│   ├── geocoding.ts               # Presets Río de la Plata/Europa + Nominatim rate-limited + caché
│   ├── storage.ts                 # Adaptador IndexedDB v2 (trees, documentBlobs, geocodeCache)
│   └── treeActions.ts             # CRUD puro, eventos migratorios, documentos, placeCache y merge
├── utils/
│   ├── dates.ts                   # Parseo de fechas GEDCOM (ABT/BEF/AFT/BET), formato ES y edades
│   ├── relationships.ts           # Grafo familiar y calculadora de parentesco en español
│   ├── treeLayout.ts              # Motor geométrico libre de colisiones (hourglass/ancestros/desc.)
│   └── mapData.ts                 # Extracción de eventos, clustering, arcos migratorios y links de docs
└── components/
    ├── TreeCanvas.tsx             # Lienzo interactivo (pan/zoom, táctil/pinch, SVG connectors)
    ├── MapView.tsx                # Mapa Leaflet (Lugares + Migraciones con flechas SVG y bottom sheet)
    ├── DocumentViewerModal.tsx    # Visor zoom/pan de imágenes, PDF embebido, transcripción y enlaces
    ├── PersonDrawer.tsx           # Inspector lateral: perfil, migraciones, docs adjuntos y relaciones
    ├── AddRelativeModal.tsx       # Modal para crear persona nueva o vincular existente
    ├── DirectoryView.tsx          # Directorio buscable y filtrable
    ├── TimelineView.tsx           # Línea de tiempo cronológica (incluye migraciones y docs)
    └── ImportExportView.tsx       # Asistente MyHeritage (.ged / .json) y publicación en Vercel
```

## Convenciones para iterar

1. **Idioma de UI**: toda la interfaz, mensajes de error, fechas, categorías documentales y parentescos van en **español rioplatense/neutro** natural.
2. **Inmutabilidad del estado**: todas las mutaciones del árbol, eventos, documentos y `placeCache` pasan por funciones puras en [`src/services/treeActions.ts`](./src/services/treeActions.ts).
3. **Compatibilidad GEDCOM**: cualquier nuevo campo en `Person`, `PersonEvent`, `EvidenceDocument` o `Family` debe contemplar lectura y escritura en [`src/services/gedcom.ts`](./src/services/gedcom.ts) sin romper exportaciones de MyHeritage (`UTF-8 BOM`, `CONT`/`CONC`, `_MARNM`/`_MAID`, `SOUR`, `EMIG`, `IMMI`, `MAP`, `OBJE`).
4. **Adaptador de almacenamiento**: para integrar **Neon + Cloudflare R2** (vía API Routes en Vercel), encapsular las lecturas/escrituras remotas detrás de [`src/services/storage.ts`](./src/services/storage.ts) manteniendo respaldo/exportación GEDCOM y JSON.
5. **Mobile-first en cada cambio**: verificar siempre en `390×844` que no exista desbordamiento horizontal (`scrollWidth <= innerWidth`), que las 5 pestañas de la barra inferior fija entren cómodas, que el mapa muestre su *bottom sheet* sobre la barra inferior y que modales/drawers funcionen bien con gestos táctiles.

## Comandos y verificación antes de hacer commit

```bash
npm install
npm run dev      # Servidor de desarrollo local
npm run lint     # Verificación estática con oxlint
npm run build    # Verifica TypeScript (tsc -b) + bundle de producción Vite
```
