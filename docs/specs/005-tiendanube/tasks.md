# Tareas 005 — Conexion local Tiendanube

## Especificacion

- [x] Verificar version, autenticacion, scopes, limites y paginacion oficiales.
- [x] Resolver incompatibilidad entre webhooks HTTPS y modo local-only.
- [x] Separar Admin API de archivos de tema/CLI.

## Catalogo y cliente

- [x] Crear catalogo de recursos, scopes, filtros y riesgo.
- [x] Implementar cliente con host/version/headers fijos.
- [x] Implementar errores sanitizados, timeout y retries acotados.
- [x] Implementar paginacion segura por `Link`.

## Conexion y lectura

- [x] Validar token manual con `GET /store`.
- [x] Leer store, products, categories, customers, orders y pages.
- [x] Preparar OAuth local con state de un solo uso.
- [x] Vincular conexion con proyecto local y construir contexto de tema.

## Sincronizacion

- [x] Crear migracion para sync runs, links, propuestas y OAuth state.
- [x] Encolar sync con timeout de 10 minutos y cancelacion.
- [x] Guardar conteos/checkpoints sin cuerpos con PII.
- [x] Registrar rate limit y errores tipados.

## Escrituras controladas

- [x] Crear propuesta sin efecto externo.
- [x] Calcular hash, aprobar/rechazar e invalidar cambios.
- [x] Ejecutar solo propuesta aprobada mediante accion separada.
- [x] Auditar resultado sin secretos ni PII.

## Verificacion

- [x] Probar auth, headers, filtros, paginacion y errores sin Internet.
- [x] Probar timeout, retry, cancelacion y limite de paginas.
- [x] Probar gate/hash de escritura con transporte falso.
- [x] Aprobar check, pruebas, build y smoke.
- [x] Confirmar ausencia de secretos, PII y residuos.

## Cierre

- [x] Actualizar evidencia y `docs/STATUS.md`.
- [x] Commit y push a `origin/main`.

## Evidencia

- Especificacion: `82f5d11` (`docs: specify local Tiendanube integration`).
- Implementacion: `5bb183a` (`feat: add secure local Tiendanube integration`).
- `pnpm check`: aprobado.
- `pnpm test`: 8 archivos, 27 pruebas aprobadas.
- `pnpm build`: aprobado.
- `pnpm smoke`: aprobado sin solicitudes a Tiendanube; cubrio conexion cifrada,
  catalogo, propuesta/hash, invalidacion, rechazo y OAuth state local.
- Cliente falso: headers/version, filtros, paginacion `Link`, host seguro, 429,
  cancelacion, errores, escritura JSON y canje OAuth probados sin Internet.
- Sync engine falso: cancelacion previa y persistencia solo de conteos/checkpoint;
  ningun cuerpo de cliente fue almacenado.
- Migracion `0005_tiendanube.sql`: cinco migraciones desde base vacia, cuatro
  tablas Tiendanube y once restricciones `CHECK` verificadas.
- Auditoria: cero conexiones, syncs, propuestas, OAuth states, links, runs,
  perfiles, proyectos y tareas smoke; sin secretos ni PII en logs.
- Validacion contra tienda real: pendiente de que el usuario configure su token o
  aplicacion Partner; no es necesaria para certificar el transporte local falso.
