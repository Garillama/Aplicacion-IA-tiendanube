# Tareas 005 — Conexion local Tiendanube

## Especificacion

- [x] Verificar version, autenticacion, scopes, limites y paginacion oficiales.
- [x] Resolver incompatibilidad entre webhooks HTTPS y modo local-only.
- [x] Separar Admin API de archivos de tema/CLI.

## Catalogo y cliente

- [ ] Crear catalogo de recursos, scopes, filtros y riesgo.
- [ ] Implementar cliente con host/version/headers fijos.
- [ ] Implementar errores sanitizados, timeout y retries acotados.
- [ ] Implementar paginacion segura por `Link`.

## Conexion y lectura

- [ ] Validar token manual con `GET /store`.
- [ ] Leer store, products, categories, customers, orders y pages.
- [ ] Preparar OAuth local con state de un solo uso.
- [ ] Vincular conexion con proyecto local y construir contexto de tema.

## Sincronizacion

- [ ] Crear migracion para sync runs, links, propuestas y OAuth state.
- [ ] Encolar sync con timeout de 10 minutos y cancelacion.
- [ ] Guardar conteos/checkpoints sin cuerpos con PII.
- [ ] Registrar rate limit y errores tipados.

## Escrituras controladas

- [ ] Crear propuesta sin efecto externo.
- [ ] Calcular hash, aprobar/rechazar e invalidar cambios.
- [ ] Ejecutar solo propuesta aprobada mediante accion separada.
- [ ] Auditar resultado sin secretos ni PII.

## Verificacion

- [ ] Probar auth, headers, filtros, paginacion y errores sin Internet.
- [ ] Probar timeout, retry, cancelacion y limite de paginas.
- [ ] Probar gate/hash de escritura con transporte falso.
- [ ] Aprobar check, pruebas, build y smoke.
- [ ] Confirmar ausencia de secretos, PII y residuos.

## Cierre

- [ ] Actualizar evidencia y `docs/STATUS.md`.
- [ ] Commit y push a `origin/main`.

## Evidencia

Pendiente de implementacion.
