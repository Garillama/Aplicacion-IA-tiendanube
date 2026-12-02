# Tareas 001 — Base local y privacidad

## Especificacion y estructura

- [x] Registrar especificacion, plan y tareas.
- [x] Crear workspace pnpm y paquete backend.
- [x] Documentar inicio local y politica de privacidad.

## Infraestructura

- [x] Configurar PostgreSQL y Redis en red interna.
- [x] Enlazar API solo a `127.0.0.1`.
- [x] Crear volumen local de artefactos.
- [x] Crear generador idempotente de `.env.local`.

## Backend

- [x] Cargar y validar configuracion.
- [x] Ejecutar migraciones SQL idempotentes.
- [x] Proteger rutas `/v1/*` con token local.
- [x] Implementar catalogo de conectores y agentes.
- [x] Implementar registro/listado de conexiones.
- [x] Cifrar secretos con contexto por conexion.
- [x] Implementar exportacion sin secretos.
- [x] Implementar tareas, cola, worker, timeout y eventos.

## Verificacion pendiente

- [x] Instalar dependencias y generar `pnpm-lock.yaml`.
- [x] Corregir todos los errores de `pnpm check`.
- [x] Aprobar pruebas de `pnpm test`.
- [x] Aprobar compilacion de `pnpm build`.
- [x] Validar `docker compose config`.
- [x] Ejecutar servicios y comprobar salud.
- [x] Verificar rechazo sin token y acceso con token.
- [x] Guardar/listar conexion sin fuga de secretos.
- [x] Procesar tarea de comprobacion y revisar eventos.
- [x] Confirmar puertos publicados y aislamiento de red.
- [x] Revisar `git diff` y ausencia de secretos.

## Cierre

- [x] Actualizar evidencia en este archivo y `docs/STATUS.md`.
- [x] Crear commit de cierre (`cd60ebd`).
- [x] Hacer push a `origin/main`.

## Evidencia

- `pnpm check`: aprobado el 2026-12-01.
- `pnpm test`: aprobado, 1 archivo y 1 prueba el 2026-12-01.
- `pnpm build`: aprobado el 2026-12-01.
- `docker compose config --quiet`: aprobado el 2026-12-01.
- Primer arranque Docker: fallo; API y worker intentaban descargar pnpm desde una
  red interna sin salida. Correccion aplicada: ejecutar `node` directamente.
- Segundo arranque Docker: fallo; BullMQ 6 requiere instalar su cliente opcional
  `ioredis`. Dependencia declarada para repetir el mismo QA.
- Reconstruccion posterior a `ioredis`: interrumpida por pausa solicitada; no se
  acepta ni se rechaza hasta inspeccionar contenedores y logs al reanudar.
- Al reanudar, los cuatro contenedores estaban estables y sin errores, pero la
  red exclusivamente interna impedia hacer efectivo el puerto loopback. Se
  agrego un puente local solo a la API; DB, Redis y worker siguen internos.
- `pnpm smoke`: aprobado dos veces el 2026-12-02; valida salud, autenticacion
  local, conexion cifrada, exportacion sin secretos y tarea asincrona completa.
- Limpieza del smoke: `0` conexiones temporales restantes.
- Puertos efectivos: API `127.0.0.1:4310`; DB, Redis y worker sin publicaciones.
- Escaneo de valores de `.env.local` en archivos versionados: `secret-leaks=none`.

