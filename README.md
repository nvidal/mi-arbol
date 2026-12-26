# Linaje — Árbol Genealógico Propio (React + Vite + Vercel)

Aplicación web hecha con **React, TypeScript, Vite y Leaflet**, lista para desplegar en **Vercel**, para migrar tu árbol genealógico desde **MyHeritage** (formato GEDCOM `.ged`), explorar el mapa familiar y resguardar documentos probatorios.

## Funcionalidades principales

- **Importación y exportación GEDCOM (`.ged`)**: compatible con MyHeritage (`INDI`, `FAM`, `SOUR`, `EMIG`, `IMMI`, `RESI`, `BAPM`, `NATU`, `MAP`/`LATI`/`LONG`, `_MARNM`/`_MAID`, `CONT`/`CONC`, `OBJE`).
- **Árbol genealógico interactivo**: vista completa (*reloj de arena*), solo ancestros o solo descendientes, zoom, paneo táctil y *pinch-to-zoom*.
- **Vista de Mapa (`Lugares` y `Migraciones`)**:
  - **Lugares**: puntos agrupados por ciudad/región con filtros por tipo (`Nacimientos`, `Defunciones`, `Matrimonios`, `Migraciones`, `Residencias`), *"Con documentos"* y alcance (todo el árbol, ancestros o apellido).
  - **Migraciones**: flechas curvas direccionales que unen rutas individuales (ej. viajes en barco documentados en línea sólida vs. movimientos inferidos en punteada) y flujo generacional por linaje.
  - **Geocodificación híbrida**: caché local + ciudades pre-cargadas + búsqueda automática vía Nominatim (OpenStreetMap) + ajuste manual haciendo clic en el mapa.
- **Documentos y fuentes probatorias**: partidas de nacimiento, defunción, matrimonio, listas de pasajeros de barcos, censos o fotos. Soporta escaneos con zoom/paneo, PDFs embebidos, transcripciones y enlaces externos (FamilySearch, CEMLA, Drive o Cloudflare R2).
- **Directorio y Línea de tiempo**: filtros rápidos y cronología por décadas que incluye migraciones y acceso directo a los documentos.
- **Persistencia local-first (IndexedDB v2)**: guarda árbol, binarios de documentos y caché geográfica localmente, y está estructurada en `src/services/storage.ts` para conectar **Neon + Cloudflare R2** como siguiente paso.

## Desarrollo local

```bash
npm install
npm run dev
npm run lint
npm run build
```

## Publicar en Vercel

1. Importá `nvidal/mi-arbol` desde [vercel.com/new](https://vercel.com/new) (Vercel detecta Vite automáticamente gracias a `vercel.json`).
2. Para cargar tu árbol real por defecto sin backend, colocá `family-tree.json` o `family-tree.ged` en `public/` y hacé `git push`.
