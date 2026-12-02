# Tareas 002 — Proyectos locales y estado Git

## Especificacion

- [x] Definir alcance, seguridad y criterios de aceptacion.
- [x] Preparar plan de implementacion y reversion.

## Persistencia

- [x] Crear migracion de proyectos.
- [x] Guardar rutas canonicas solo en la base local.
- [x] Definir politica de push sin ejecutar pushes.

## Git de solo lectura

- [x] Implementar ejecucion sin shell, timeout y limite de salida.
- [x] Validar repositorio y resolver raiz Git.
- [x] Leer rama, HEAD, origin y porcelain v2.
- [x] Interpretar staged, unstaged y untracked.
- [x] Probar repositorios validos, invalidos y rutas con espacios.

## API y portabilidad

- [x] Crear, listar, inspeccionar y eliminar registros de proyecto.
- [x] No borrar archivos al eliminar un registro.
- [x] Extender exportacion sin rutas absolutas.
- [x] Documentar que otro dispositivo debe seleccionar la ruta nuevamente.

## Verificacion y cierre

- [x] Aprobar check, pruebas y build.
- [x] Aprobar smoke test con repositorio temporal.
- [x] Confirmar que HEAD, indice y worktree no cambian por la inspeccion.
- [x] Revisar diff y ausencia de secretos/rutas personales.
- [x] Actualizar `docs/STATUS.md` y evidencia.
- [x] Commit y push a `origin/main` (`fed1738`).

## Evidencia

- `pnpm check`: aprobado el 2026-12-02.
- `pnpm test`: 2 archivos y 4 pruebas aprobadas el 2026-12-02.
- `pnpm build`: aprobado el 2026-12-02.
- `pnpm smoke`: aprobado con `read-only-git-project` el 2026-12-02.
- Repositorios temporales: valida cambios staged, unstaged y untracked; ruta con espacios.
- Invariantes Git: HEAD y porcelain v2 identicos antes/despues.
- Montaje `/workspace`: `workspace_rw=false`, tipo bind.
- Registros `smoke-*` restantes: `0`.
- Logs API/worker: sin niveles 40/50 ni errores tras el smoke.
- Escaneo de secretos en archivos candidatos: `secret-leaks=none`.

