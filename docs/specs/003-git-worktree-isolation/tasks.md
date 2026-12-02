# Tareas 003 — Git, worktrees y aislamiento

## Especificacion

- [x] Definir estados, permisos, aprobacion y limites.
- [x] Definir arquitectura privada sin escritura al repositorio fuente.
- [x] Definir criterios de push, fallo y limpieza.

## Persistencia

- [x] Crear migracion de workspaces.
- [x] Registrar base, rama, permisos, hashes, commit y errores.
- [x] Implementar transiciones condicionales de estado.

## WorkspaceManager

- [x] Crear espejo y worktree privados.
- [x] Validar IDs, rutas permitidas y remoto sin credenciales.
- [x] Serializar operaciones por workspace.
- [x] Preparar revision y validar archivos cambiados.
- [x] Generar diff binario, diff visual y SHA-256.
- [x] Aprobar solo hash actual.
- [x] Crear commit con identidad dedicada.
- [x] Publicar rama sin merge.
- [x] Conservar commit ante fallo de push.
- [x] Limpiar exclusivamente recursos privados.

## API

- [x] Crear/listar/consultar workspaces.
- [x] Enviar a revision.
- [x] Aprobar o rechazar.
- [x] Crear commit.
- [x] Hacer push explicito.
- [x] Limpiar workspace.

## Verificacion

- [x] Probar invariantes del repositorio fuente.
- [x] Probar aislamiento de dos workspaces.
- [x] Probar permisos y cambio posterior a aprobacion.
- [x] Probar commit y push a remoto temporal.
- [x] Probar fallo/reintento de push.
- [x] Aprobar check, test, build y smoke.
- [x] Confirmar ausencia de secretos y residuos.

## Cierre

- [x] Actualizar evidencia y `docs/STATUS.md`.
- [x] Commit y push a `origin/main` (`0d7cc98`).

## Evidencia

- `pnpm check`: aprobado el 2026-12-02.
- `pnpm test`: 3 archivos y 9 pruebas aprobadas el 2026-12-02.
- `pnpm build`: aprobado el 2026-12-02.
- `docker compose config --quiet`: aprobado el 2026-12-02.
- `pnpm smoke`: valida workspace aislado, invalidacion de aprobacion y commit privado.
- Fuente: HEAD, indice, worktree y contenido sin cambios despues del ciclo completo.
- Concurrencia: dos workspaces independientes para el mismo proyecto.
- Permisos: archivo fuera de alcance rechazado.
- Aprobacion: cambio posterior produce `approval_invalidated`.
- Push: remoto bare temporal recibe solo `ia/<id>`; fallo sin remoto y reintento aprobados.
- Residuos: `0` workspaces/proyectos/conexiones smoke y volumen privado vacio.
- Escaneo de secretos en archivos candidatos: `secret-leaks=none`.

