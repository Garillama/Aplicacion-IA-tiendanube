# Tareas 004 — Orquestacion y proveedores de IA

## Especificacion

- [x] Definir contratos neutrales y alcance sin credenciales reales.
- [x] Basar herramientas OpenAI en documentacion oficial actual.
- [x] Definir DAG, gates, limites, idempotencia y cancelacion.

## Persistencia y catalogos

- [x] Crear migracion de perfiles, runs, pasos y eventos.
- [x] Registrar perfiles mock/OpenAI sin exponer secretos.
- [x] Extender agentes con herramientas permitidas.

## Motor

- [x] Implementar validacion DAG y permisos.
- [x] Implementar `ModelProvider` y `MockProvider`.
- [x] Ejecutar pasos listos y propagar contexto.
- [x] Implementar reintentos, timeout y presupuesto.
- [x] Implementar gates, aprobacion, rechazo y cancelacion.
- [x] Implementar idempotencia y eventos.

## API y worker

- [x] CRUD de perfiles.
- [x] Crear/listar/consultar runs.
- [x] Aprobar/rechazar pasos y cancelar runs.
- [x] Cola y worker de orquestacion.

## Verificacion

- [x] Probar DAG, ciclo y permisos.
- [x] Probar idempotencia, gates y cancelacion.
- [x] Probar retry, timeout y presupuesto.
- [x] Aprobar check, test, build y smoke sin red externa.
- [x] Confirmar ausencia de secretos/residuos.

## Cierre

- [x] Actualizar evidencia y `docs/STATUS.md`.
- [x] Commit y push a `origin/main`.

## Evidencia

- Implementacion: `c7687b6` (`feat: add local multi-agent orchestration core`).
- `pnpm check`: aprobado.
- `pnpm test`: 5 archivos, 15 pruebas aprobadas.
- `pnpm build`: aprobado.
- `pnpm smoke`: aprobado con idempotencia, contexto DAG, retry, gate,
  aprobacion, rechazo, cancelacion activa, timeout y presupuesto.
- Migracion `0004_orchestration.sql`: aplicada desde una base vacia; cuatro
  migraciones registradas y diez restricciones `CHECK` en runs/pasos.
- Residuos smoke: cero runs, perfiles, conexiones, proyectos y workspaces.
- Red externa de IA: no utilizada; el proveedor ejecutable de QA fue `mock`.

