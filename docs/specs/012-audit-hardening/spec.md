# Especificacion 012 — Endurecimiento tras auditoria

Estado: completada; verificacion local, smoke Docker, revision y publicacion aprobados

## Problema

La auditoria confirmo tres hallazgos High:

1. `WorkView` enviaba tareas a `/v1/tasks` (flujo antiguo) en lugar de
   `/v1/orchestration-runs`, y permitia aprobar un workspace mostrando solo el
   hash, sin evidencia del diff.
2. `runMigrations` podia ejecutarse a la vez desde API y worker sin
   serializacion.
3. El motor de orquestacion abortaba con un tope fijo de 100 iteraciones, que
   rechaza planes validos (hasta 50 pasos x 5 intentos).

## Requisitos

- RF-1201: `WorkView` crea ejecuciones con `POST /v1/orchestration-runs`
  (clave de idempotencia, limites de tokens, un paso con perfil activo, timeout
  de 10 minutos) y deja de usar `/v1/tasks`.
- RF-1202: `GET /v1/workspaces/:id/review` devuelve hash actual, archivos y
  `visualDiff` reutilizando `WorkspaceManager.prepareReview`. Solo acepta el
  UUID de un workspace registrado en estado `review`; no recibe rutas.
- RF-1203: la respuesta oculta valores con aspecto de secreto solo para
  mostrar, acota tamano (diff y archivos) e indica `stale` si el hash cambio.
  El hash de aprobacion sigue calculandose sobre el diff real.
- RF-1204: `Confirmar aprobacion` permanece deshabilitado hasta cargar el diff
  real y mientras este obsoleto; aprueba con el hash recien leido. Se conserva
  la verificacion de hash del backend. El dialogo mantiene `alertdialog`,
  `aria-modal`, foco y cierre con Escape.
- RF-1205: `runMigrations` usa una sola conexion con `pg_advisory_lock` de
  sesion, mantiene cada migracion transaccional y siempre libera el lock; si el
  unlock o el rollback fallan, la conexion se destruye para que PostgreSQL cierre
  la sesion.
- RF-1206: el limite de iteraciones se deriva del plan:
  `2 + sum(max_attempts + 1)`; acepta 50x5 y sigue deteniendo bucles sin
  progreso con `execution_iteration_limit`.

## Exclusiones

- Sin cambios de esquema SQL, commit ni push desde la interfaz.
- Vista de detalle y aprobacion por paso de una ejecucion en la UI (pendiente).
- Vinculo run-workspace: no existe en el modelo de datos actual.

## Criterios de aceptacion

- Pruebas: redaccion/truncado/obsolescencia y diff real con git temporal
  (`workspace-review.test.ts`); migraciones concurrentes, fallo y unlock fallido
  con pool simulado (`database.test.ts`); limite 50x5 y bucle sin progreso con
  base simulada (`orchestration-engine.test.ts`); flujo UI de envio y revision
  (`App.test.tsx`).
- `pnpm check`, `pnpm test` y `pnpm smoke` aprobados.
