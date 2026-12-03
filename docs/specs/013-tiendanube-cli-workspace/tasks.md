# Tareas 013 — Workspace Tiendanube CLI

## Especificacion

- [x] Confirmar flujo oficial de cinco pasos y deshabilitar Shopify.
- [x] Definir limites de comandos, rutas, secretos y acciones remotas.

## Implementacion

- [x] Adaptador frontend para sesiones Tiendanube CLI.
- [x] Ejecutor Tauri sin shell para authorize, pull, fork y watch.
- [x] Asistente de pasos y terminal azul `TIENDANUBE CLI`.
- [x] Confirmacion de fork/watch y parada de watch.
- [ ] Selector nativo para crear/elegir carpeta local.
- [ ] Recuperar estado de pasos al reabrir el proyecto.

## Verificacion

- [x] Pruebas React y Rust dirigidas.
- [x] `pnpm check`, `pnpm test`, build web/release y smoke.
- [x] Revision semantica, responsive y teclado sobre fuente y pruebas.
- [ ] QA visual manual del flujo conectado a una tienda real.
- [x] Revision final, commit y push (`e38fdb0`).

## Evidencia

- Tiendanube CLI `2.5.1` detectado en el dispositivo.
- `pnpm check`: TypeScript, `cargo fmt --check` y `cargo check` aprobados.
- `pnpm test`: 80 pruebas backend, 9 desktop y 6 Rust aprobadas.
- `pnpm build` y `pnpm desktop:build`: web y binario release generados.
- `pnpm smoke`: 23 grupos locales/Docker aprobados.
- No se ejecutaron `authorize`, `pull`, `fork` ni `watch` contra una tienda.

