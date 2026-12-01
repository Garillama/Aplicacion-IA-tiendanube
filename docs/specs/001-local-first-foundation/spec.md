# Especificacion 001 — Base local y privacidad

Estado: activa

## Problema

La aplicacion necesita un nucleo local capaz de conservar proyectos, conexiones,
tareas y reportes sin exponer una API publica ni trasladar credenciales entre
dispositivos.

## Resultado esperado

Un entorno reproducible en Docker con API local, worker, PostgreSQL y Redis. La
API registra conexiones y tareas, cifra secretos en reposo, exige una sesion local
y permite exportar solo configuracion no sensible.

## Requisitos funcionales

- RF-001: informar el estado de salud sin revelar configuracion sensible.
- RF-002: publicar un catalogo de conectores y agentes disponibles.
- RF-003: registrar conexiones con configuracion publica y secretos separados.
- RF-004: listar conexiones sin devolver secretos ni material cifrado.
- RF-005: exportar configuracion marcando que se requiere reconexion.
- RF-006: crear y consultar tareas asincronas.
- RF-007: aplicar timeout predeterminado de 600 000 ms y reintentos limitados.
- RF-008: conservar eventos de ejecucion para continuidad y reportes.

## Requisitos de seguridad

- RS-001: enlazar la API anfitriona solo a `127.0.0.1`.
- RS-002: no publicar puertos de PostgreSQL ni Redis.
- RS-003: proteger `/v1/*` con token de sesion local de al menos 32 caracteres.
- RS-004: cifrar secretos con AES-256-GCM y contexto por conexion.
- RS-005: excluir `.env.local`, volumenes, artefactos y logs de Git.
- RS-006: no incluir secretos en respuestas de lista o exportacion.
- RS-007: no habilitar operaciones externas durante este hito.

## Exclusiones

- Interfaz Tauri/React.
- OAuth funcional de proveedores.
- Invocacion real de modelos o MCP externos.
- Lectura o escritura real en Tiendanube.
- Sincronizacion entre dispositivos.
- Publicacion o despliegue remoto.

## Criterios de aceptacion

1. `pnpm check`, `pnpm test` y `pnpm build` terminan correctamente.
2. Docker Compose valida su configuracion usando un `.env.local` generado.
3. PostgreSQL y Redis no tienen `ports` publicados.
4. La unica publicacion es `127.0.0.1:4310:4310` para la API.
5. `/health` responde y `/v1/system/privacy` rechaza peticiones sin token.
6. Una conexion puede guardarse y listarse sin revelar el secreto.
7. La exportacion marca `secretsIncluded: false` y `reconnect_required: true`.
8. Una tarea de comprobacion pasa por cola, worker y termina con eventos.
9. No hay secretos ni datos locales versionados por Git.

