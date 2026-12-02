# Plan 003 — Git, worktrees y aislamiento

## Arquitectura

- Tabla `workspaces`: ciclo de vida, base SHA, rama, permisos, hashes y commit.
- `WorkspaceManager`: espejo, worktree, diff, aprobacion, commit, push y limpieza.
- Almacen privado `/data/workspaces`, compartido por API y worker.
- El repositorio fuente se usa exclusivamente para crear el espejo inicial.
- Rutas API separadas para preparar, revisar, aprobar, commit, push y limpiar.

## Flujo

1. Resolver proyecto registrado y verificar HEAD.
2. Crear `mirror.git` privado y renombrar su remoto fuente a `source`.
3. Añadir remoto `publish` solo si existe URL sin credenciales embebidas.
4. Crear rama y worktree privado desde el SHA base.
5. Un futuro agente modifica exclusivamente ese worktree.
6. `submit` agrega cambios, valida rutas y genera diff/hash.
7. `approve` exige el hash observado.
8. `commit` vuelve a comprobar hash y ausencia de cambios posteriores.
9. `push` publica `HEAD` a la rama privada; no hace merge.
10. `cleanup` elimina worktree, rama y espejo privados.

## Persistencia y concurrencia

- Cada transicion usa estado esperado en SQL para evitar dobles acciones.
- El UUID determina el directorio; no se aceptan rutas suministradas por clientes.
- Una operacion Git por workspace se serializa dentro del proceso.
- Reiniciar la API no pierde metadatos; las rutas privadas son deterministas.

## Pruebas

- Repositorio fuente y remoto bare temporales.
- Dos workspaces concurrentes.
- Archivo permitido/no permitido.
- Hash estable, invalidacion y commit.
- Push exitoso/fallido y reintento.
- Limpieza e invariantes del repositorio fuente.
- API smoke sin ejecutar proveedores externos.

## Reversion

La funcionalidad se revierte con un commit inverso y una migracion posterior que
retire la tabla si fuese necesario. Los workspaces privados se eliminan mediante
su operacion segura; nunca se limpia recursivamente una ruta suministrada.

