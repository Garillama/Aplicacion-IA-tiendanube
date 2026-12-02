# Tareas 003 — Git, worktrees y aislamiento

## Especificacion

- [x] Definir estados, permisos, aprobacion y limites.
- [x] Definir arquitectura privada sin escritura al repositorio fuente.
- [x] Definir criterios de push, fallo y limpieza.

## Persistencia

- [ ] Crear migracion de workspaces.
- [ ] Registrar base, rama, permisos, hashes, commit y errores.
- [ ] Implementar transiciones condicionales de estado.

## WorkspaceManager

- [ ] Crear espejo y worktree privados.
- [ ] Validar IDs, rutas permitidas y remoto sin credenciales.
- [ ] Serializar operaciones por workspace.
- [ ] Preparar revision y validar archivos cambiados.
- [ ] Generar diff binario, diff visual y SHA-256.
- [ ] Aprobar solo hash actual.
- [ ] Crear commit con identidad dedicada.
- [ ] Publicar rama sin merge.
- [ ] Conservar commit ante fallo de push.
- [ ] Limpiar exclusivamente recursos privados.

## API

- [ ] Crear/listar/consultar workspaces.
- [ ] Enviar a revision.
- [ ] Aprobar o rechazar.
- [ ] Crear commit.
- [ ] Hacer push explicito.
- [ ] Limpiar workspace.

## Verificacion

- [ ] Probar invariantes del repositorio fuente.
- [ ] Probar aislamiento de dos workspaces.
- [ ] Probar permisos y cambio posterior a aprobacion.
- [ ] Probar commit y push a remoto temporal.
- [ ] Probar fallo/reintento de push.
- [ ] Aprobar check, test, build y smoke.
- [ ] Confirmar ausencia de secretos y residuos.

## Cierre

- [ ] Actualizar evidencia y `docs/STATUS.md`.
- [ ] Commit y push a `origin/main`.

## Evidencia

Pendiente de implementacion.

