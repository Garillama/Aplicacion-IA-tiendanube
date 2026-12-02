# Tareas 012 — Endurecimiento tras auditoria

## Especificacion
- [x] Confirmar hallazgos y alcance; documentar spec y plan.

## Implementacion
- [x] Endpoint `GET /v1/workspaces/:id/review` con redaccion y limites.
- [x] `WorkView` sobre `/v1/orchestration-runs` y visor de diff previo a aprobar.
- [x] `runMigrations` con advisory lock de sesion y liberacion garantizada.
- [x] Cota de iteraciones derivada de pasos e intentos.

## Verificacion
- [x] Pruebas de endpoint/diff, migraciones, motor y flujo UI.
- [x] `pnpm check` y `pnpm test` aprobados (80 backend, 7 desktop, 3 Rust).
- [x] `pnpm smoke` aprobado con imagen reconstruida, PostgreSQL y Redis reales
  (23 comprobaciones; API y worker arrancaron juntos).
- [ ] Revision del coordinador, commit y push.
- [ ] Repetir el arranque concurrente sobre una base completamente vacia.
- [ ] UI: detalle y aprobacion por paso de ejecuciones.
