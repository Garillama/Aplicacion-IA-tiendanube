# Tareas 004 — Orquestacion y proveedores de IA

## Especificacion

- [x] Definir contratos neutrales y alcance sin credenciales reales.
- [x] Basar herramientas OpenAI en documentacion oficial actual.
- [x] Definir DAG, gates, limites, idempotencia y cancelacion.

## Persistencia y catalogos

- [ ] Crear migracion de perfiles, runs, pasos y eventos.
- [ ] Registrar perfiles mock/OpenAI sin exponer secretos.
- [ ] Extender agentes con herramientas permitidas.

## Motor

- [ ] Implementar validacion DAG y permisos.
- [ ] Implementar `ModelProvider` y `MockProvider`.
- [ ] Ejecutar pasos listos y propagar contexto.
- [ ] Implementar reintentos, timeout y presupuesto.
- [ ] Implementar gates, aprobacion, rechazo y cancelacion.
- [ ] Implementar idempotencia y eventos.

## API y worker

- [ ] CRUD de perfiles.
- [ ] Crear/listar/consultar runs.
- [ ] Aprobar/rechazar pasos y cancelar runs.
- [ ] Cola y worker de orquestacion.

## Verificacion

- [ ] Probar DAG, ciclo y permisos.
- [ ] Probar idempotencia, gates y cancelacion.
- [ ] Probar retry, timeout y presupuesto.
- [ ] Aprobar check, test, build y smoke sin red externa.
- [ ] Confirmar ausencia de secretos/residuos.

## Cierre

- [ ] Actualizar evidencia y `docs/STATUS.md`.
- [ ] Commit y push a `origin/main`.

## Evidencia

Pendiente de implementacion.

