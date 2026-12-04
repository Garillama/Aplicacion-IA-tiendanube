# Tareas 015 — Rendimiento de Proyectos

## Diagnostico

- [x] Medir `--version` en 1.080 s y `auth list` en 1.175 s.
- [x] Identificar segundo `--version`, waterfall y remontaje sin cache.

## Implementacion

- [x] Eliminar comprobacion duplicada en Rust.
- [x] Mover status, tiendas y temas a `spawn_blocking`.
- [x] Agregar cache/deduplicacion en el adaptador React.
- [x] Precargar catalogo e invalidarlo solo con refresh/login.

## Verificacion

- [x] Pruebas dirigidas: 12 React y 10 Rust.
- [x] Check, pruebas completas, build, smoke y release.
- [x] Revision de fuente, seguridad y diff.
- [x] Commit y push (`44d50aa`).

## Evidencia

- Antes: `--version` 1.080 s + segunda version 1.080 s + `auth list`
  1.175 s, antes incluso de consultar temas.
- Despues: no existe la segunda version; la secuencia restante comienza al
  montar App, no al entrar a Proyectos, y la navegacion caliente reutiliza las
  promesas resueltas sin nuevos procesos.
- Pruebas de cache verifican una sola invocacion simultanea y refresh explicito
  con invalidacion de temas.
- `pnpm check`, 80 pruebas backend, 12 React y 10 Rust aprobadas.
- Build web, smoke de 23 grupos, build Tauri release y arranque grafico de 10 s
  aprobados.

