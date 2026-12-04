# Plan 015 — Rendimiento de Proyectos

## Solucion

- El adaptador nativo conserva promesas de status, tiendas y temas por alias.
- Los rechazos se eliminan de cache para permitir reintento.
- `stores(true)` invalida tiendas y todos los temas; se usa tras login y en el
  boton Actualizar tiendas.
- App precarga el catalogo en segundo plano; ProjectsView consume la misma
  promesa o el resultado resuelto.
- Rust usa `spawn_blocking` para status, auth list y theme list.
- `tiendanube_cli_stores` deja de ejecutar una segunda consulta de version.

## Seguridad y reversion

La cache vive solo en memoria del proceso web y contiene metadata ya mostrada
en pantalla. No persiste ni incluye credenciales. Revertir adaptador, precarga y
wrappers asincronos restaura el flujo anterior sin migraciones.

