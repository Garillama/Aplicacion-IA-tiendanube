# Tareas 014 — Tiendas Partner y plantillas

## Discovery

- [x] Verificar documentacion oficial y CLI publicado.
- [x] Detectar CLI local 2.5.1 y requisito de CLI 3.1.0 / Node 24.22.1.
- [x] Confirmar JSON oficial de `auth list` y `theme list` desde el paquete.

## Implementacion

- [x] DTOs y comandos Tauri para tiendas, temas, portal y workspace.
- [x] Adaptador React y selector de tiendas/plantillas.
- [x] Alias en login, pull, fork y watch.
- [x] Compatibilidad visible con CLI anterior.
- [x] Actualizar Node y CLI oficial del dispositivo.

## Verificacion

- [x] Pruebas React y Rust dirigidas.
- [x] Check, pruebas, builds y smoke.
- [x] Revision de seguridad, UX y diff.
- [ ] QA conectado despues de que el propietario autorice una tienda.
- [x] Commit y push (`a4765bc`).

## Evidencia

- Node 24.22.1 y Tiendanube CLI 3.1.0 instalados; `.env.local` apunta al
  binario nuevo sin exportar esa ruta.
- `pnpm local:doctor`: entorno, CLI, permisos y loopback aprobados.
- `pnpm check`: TypeScript, formato y `cargo check` aprobados.
- `pnpm test`: 80 pruebas backend, 10 React y 10 Rust aprobadas.
- `pnpm build`, `pnpm smoke` (23 grupos) y `pnpm desktop:build` aprobados.
- Binario release estable durante un arranque grafico controlado de 10 segundos.
- No se inicio sesion, no se leyeron tiendas reales y no se descargo ni modifico
  ninguna plantilla.

