# Plan 001 — Base local y privacidad

## Arquitectura

- `apps/backend`: API Fastify y worker BullMQ como procesos separados.
- PostgreSQL: estado durable y eventos.
- Redis: cola temporal y coordinacion.
- Volumen local: artefactos, sin exposicion externa.
- Token local: barrera de acceso a rutas `/v1/*`.
- AES-256-GCM: cifrado autenticado para secretos persistidos.

## Secuencia

1. Crear estructura de workspace, configuracion y exclusiones.
2. Definir Docker Compose con red interna.
3. Crear esquema y migraciones idempotentes.
4. Implementar catalogo, conexiones y exportacion segura.
5. Implementar cola, worker, timeout y eventos.
6. Agregar pruebas de seguridad y contratos.
7. Instalar dependencias y generar lockfile.
8. Ejecutar check, test, build y smoke test Docker.
9. Revisar diff, actualizar continuidad, commit y push.

## Riesgos

- Un proceso local no autorizado podria intentar llamar a la API: se exige token
  aleatorio y comparacion en tiempo constante.
- Perder la llave local impide recuperar secretos: el dispositivo debera reconectar.
- Una tarea puede exceder el tiempo: worker con timeout y estado de fallo.
- Docker podria publicar servicios accidentalmente: QA inspecciona puertos efectivos.
- Una exportacion podria filtrar secretos: contrato dedicado y prueba negativa.

## Reversion

Antes del primer commit se eliminan solo archivos nuevos de este hito. Despues del
commit, la reversion se realiza mediante un commit inverso; no se usa reset ni se
descartan cambios ajenos.

