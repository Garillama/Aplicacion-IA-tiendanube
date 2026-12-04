# Plan 014 — Tiendas Partner y plantillas

## Arquitectura

- Tauri es el unico proceso que invoca el CLI oficial con argumentos fijos.
- `status` detecta la version y habilita multi-tienda desde la version 3.
- `stores` y `themes` transforman JSON del CLI a DTOs minimos; nunca entregan
  tokens, contrasenas, archivos de credenciales ni salida cruda.
- React conserva solo seleccion, metadata publica de tienda/tema y sesiones
  efimeras de terminal.
- Cada tema usa `<base>/<alias>/theme-<id>` para evitar mezclar archivos.

## Flujo

1. Abrir Portal Partner y entrar a la tienda mediante SSO.
2. Ejecutar `auth login`; el CLI abre su autorizacion oficial.
3. Refrescar `auth list --json --no-verify`.
4. Elegir alias y consultar `theme list --json --alias`.
5. Elegir plantilla, preparar carpeta y ejecutar `theme pull`.

## Seguridad y reversion

- No hay shell, argumentos arbitrarios ni lectura directa de credenciales.
- Alias, Theme ID y rutas se validan en Rust.
- La URL Partner es constante.
- Quitar los nuevos comandos/DTOs y el selector restaura el hito 013; no hay
  migracion de base de datos.

