# AGENTS.md — Linaje (`nvidal/mi-arbol`)

Guía para agentes y colaboradores que iteren sobre este repositorio. Esta es la **versión básica inicial** (v1) de una aplicación web personal para importar, visualizar y mantener un árbol genealógico proveniente de MyHeritage.

## Stack y arquitectura

- **Frontend**: React 19 + TypeScript + Vite (`src/`), desplegado en **Vercel** ([`vercel.json`](./vercel.json)).
- **Estilos**: CSS nativo en [`src/index.css`](./src/index.css) con variables CSS (paleta archival cálida: *Newsreader* + *Plus Jakarta Sans* + *JetBrains Mono*). No agregar TailwindCSS salvo solicitud explícita.
- **Iconos**: `lucide-react`.
- **Persistencia (v1)**: local-first en **IndexedDB** ([`src/services/storage.ts`](./src/services/storage.ts)), más carga automática opcional de `/public/family-tree.json` o `/public/family-tree.ged` al iniciar cuando no hay estado guardado en el navegador.

## Mapa del código

```text
src/
├── App.tsx                       # Shell principal, navegación, búsqueda global, auto-guardado y modales
├── index.css                     # Design system completo (tokens, layout desktop + mobile, drawer, árbol)
├── types/genealogy.ts            # Tipos de dominio: Person, Family, FamilyTreeData, TreeMode
├── data/sampleTree.ts            # Árbol de ejemplo (4 generaciones) y factory createEmptyTree()
├── services/
│   ├── gedcom.ts                 # Parser y exportador GEDCOM 5.5.1 (compatible con MyHeritage)
│   ├── storage.ts                # Adaptador IndexedDB + carga de /public/family-tree.* + compresión de fotos
│   └── treeActions.ts            # Operaciones puras CRUD, vínculos padre/pareja/hijo y fusión de árboles
├── utils/
│   ├── dates.ts                  # Parseo de fechas GEDCOM (ABT/BEF/AFT/BET), formato ES y cálculo de edades
│   ├── relationships.ts          # Recorrido del grafo familiar y calculadora de parentesco en español
│   └── treeLayout.ts             # Motor geométrico libre de colisiones (hourglass, ancestros, descendientes)
└── components/
    ├── TreeCanvas.tsx            # Lienzo interactivo (pan/zoom, táctil, SVG connectors, tarjetas de personas)
    ├── PersonDrawer.tsx          # Inspector y editor lateral de perfil, fotos, notas y relaciones
    ├── AddRelativeModal.tsx      # Modal para crear persona nueva o vincular una existente
    ├── DirectoryView.tsx         # Directorio buscable y filtrable de todas las personas
    ├── TimelineView.tsx          # Línea de tiempo cronológica agrupada por décadas
    └── ImportExportView.tsx      # Asistente de migración desde MyHeritage (.ged / .json) y publicación
```

## Convenciones para iterar

1. **Idioma de UI**: toda la interfaz, mensajes de error, fechas y parentescos van en **español rioplatense/neutro** natural.
2. **Inmutabilidad del estado**: todas las mutaciones del árbol pasan por funciones puras en [`src/services/treeActions.ts`](./src/services/treeActions.ts) para mantener intactas las referencias cruzadas entre `people` y `families`.
3. **Compatibilidad GEDCOM**: cualquier nuevo campo en `Person` o `Family` debe contemplar su lectura y escritura en [`src/services/gedcom.ts`](./src/services/gedcom.ts) sin romper exportaciones de MyHeritage (`UTF-8 BOM`, `CONT`/`CONC`, `_MARNM`/`_MAID`, `OBJE`).
4. **Adaptador de almacenamiento**: si en futuras iteraciones se agrega backend/auth (por ejemplo Supabase, Vercel Postgres o Firebase), encapsular la sincronización detrás de [`src/services/storage.ts`](./src/services/storage.ts) manteniendo respaldo/exportación GEDCOM y JSON.
5. **Mobile-first en cada cambio**: verificar siempre en `390×844` que no exista desbordamiento horizontal (`scrollWidth <= innerWidth`), que la barra inferior fija funcione sin interferir con `.topbar`, que el lienzo del árbol soporte gestos táctiles (`touch-action: none`, drag y pinch-to-zoom) y que modales/drawers sean cómodos en pantalla chica.

## Comandos y verificación antes de hacer commit

```bash
npm install
npm run dev      # Servidor de desarrollo local
npm run lint     # Verificación estática con oxlint
npm run build    # Verifica TypeScript (tsc -b) + bundle de producción Vite
```

Antes de cerrar una tarea o abrir PR:
- Ejecutar `npm run lint && npm run build` sin errores ni warnings.
- Probar en navegador (desktop y mobile `390×844`) los flujos clave: vista del árbol, crear/editar/eliminar persona y relaciones, importar un `.ged`, recargar para comprobar persistencia y exportar `.ged`/`.json`.
- Confirmar 0 errores en consola del navegador.
