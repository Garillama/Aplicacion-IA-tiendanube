# Tareas 001 — Base local y privacidad

## Especificacion y estructura

- [x] Registrar especificacion, plan y tareas.
- [~] Crear workspace pnpm y paquete backend.
- [~] Documentar inicio local y politica de privacidad.

## Infraestructura

- [~] Configurar PostgreSQL y Redis en red interna.
- [~] Enlazar API solo a `127.0.0.1`.
- [~] Crear volumen local de artefactos.
- [~] Crear generador idempotente de `.env.local`.

## Backend

- [~] Cargar y validar configuracion.
- [~] Ejecutar migraciones SQL idempotentes.
- [~] Proteger rutas `/v1/*` con token local.
- [~] Implementar catalogo de conectores y agentes.
- [~] Implementar registro/listado de conexiones.
- [~] Cifrar secretos con contexto por conexion.
- [~] Implementar exportacion sin secretos.
- [~] Implementar tareas, cola, worker, timeout y eventos.

## Verificacion pendiente

- [ ] Instalar dependencias y generar `pnpm-lock.yaml`.
- [ ] Corregir todos los errores de `pnpm check`.
- [ ] Aprobar pruebas de `pnpm test`.
- [ ] Aprobar compilacion de `pnpm build`.
- [ ] Validar `docker compose config`.
- [ ] Ejecutar servicios y comprobar salud.
- [ ] Verificar rechazo sin token y acceso con token.
- [ ] Guardar/listar conexion sin fuga de secretos.
- [ ] Procesar tarea de comprobacion y revisar eventos.
- [ ] Confirmar puertos publicados y aislamiento de red.
- [ ] Revisar `git diff` y ausencia de secretos.

## Cierre

- [ ] Actualizar evidencia en este archivo y `docs/STATUS.md`.
- [ ] Crear primer commit.
- [ ] Hacer push a `origin/main`.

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
- Smoke test posterior a la correccion: pendiente.

