# Linaje — Árbol Genealógico Propio (React + Vite + Vercel)

Aplicación web hecha con **React, TypeScript y Vite**, lista para desplegar en **Vercel**, para migrar tu árbol genealógico desde **MyHeritage** (formato GEDCOM `.ged`) y mantenerlo actualizado de forma privada e independiente.

## Funcionalidades principales

- **Importación GEDCOM desde MyHeritage (`.ged`)**: soporta `INDI`, `FAM`, `NAME`, `GIVN`/`SURN`/`_MARNM`, `BIRT`, `DEAT`, `BURI`, `MARR`, `DIV`, `OCCU`, `RESI`, `NOTE` (`CONT`/`CONC`) y enlaces `OBJE`.
- **Árbol genealógico interactivo**: vista completa (*reloj de arena*: ancestros, hermanos, pareja y descendientes), solo ancestros o solo descendientes, con zoom suave, arrastre, ajuste a pantalla y selector de generaciones.
- **Edición completa y calculadora de parentesco**: editá perfiles, fechas, lugares, ocupaciones, biografías, fotografías (comprimidas automáticamente), matrimonios y relaciones familiares.
- **Directorio y Línea de tiempo**: búsqueda instantánea, filtros por estado/apellido y cronología agrupada por décadas.
- **Persistencia local + exportación portátil**: guardado automático en **IndexedDB** del navegador, exportación a **GEDCOM 5.5.1 (`.ged`)** y respaldo completo con fotos en **`.json`**.

## Desarrollo local

```bash
npm install
npm run dev
```

## Publicar en Vercel (sin backend requerido)

1. Subí este proyecto a un repositorio en GitHub e importalo desde [vercel.com/new](https://vercel.com/new) (Vercel detecta Vite automáticamente gracias a `vercel.json`).
2. **Para que tu árbol real cargue por defecto en tu sitio publicado**:
   - Importá tu `.ged` desde MyHeritage en la pestaña **MyHeritage / Respaldo**.
   - Agregá fotos o editá lo que quieras.
   - Descargá `family-tree.json` (o dejá tu `family-tree.ged`) dentro de la carpeta `public/`.
   - Hacé `git commit` y `git push`: Vercel publicará la nueva versión al instante.
