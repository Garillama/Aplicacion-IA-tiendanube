# Plan 012 — Endurecimiento tras auditoria

## Diseno

- `workspace-review.ts`: funciones puras `redactDiffForDisplay` y
  `buildWorkspaceReviewPayload`. Se acota la entrada antes de redactar y los
  patrones usan cuantificadores acotados para evitar backtracking costoso.
- `app.ts`: ruta de solo lectura que valida UUID y estado `review` y delega en
  `WorkspaceManager.prepareReview` (mismo calculo que `approve`; escribe solo el
  indice del worktree privado).
- `database.ts`: cliente dedicado, `pg_advisory_lock($1::bigint)` con clave fija,
  BEGIN/COMMIT por migracion, `pg_advisory_unlock` en `finally`, `release(true)`
  ante fallos de unlock/rollback.
- `orchestration-engine.ts`: `executionIterationLimit(steps)` calculado tras la
  primera lectura de pasos; cada iteracion ejecuta como mucho un intento.
- `App.tsx`: envio a runs con el primer perfil habilitado; dialogo que carga el
  review, muestra archivos y diff y habilita Confirmar solo con evidencia vigente.

## Riesgos

- La redaccion de la vista es heuristica; el diff completo sigue en el worktree.
- Las pruebas dirigidas de migraciones/motor usan dobles de PostgreSQL. El smoke
  Docker se ejecuto contra PostgreSQL real y con API/worker arrancando juntos,
  pero no recreo una base completamente vacia para forzar la carrera inicial.
- Cada ejecucion creada desde la UI es de un paso y sin herramientas.
