# Plan 002 — Proyectos locales y estado Git

## Diseno

- Tabla `projects` con UUID, nombre, ruta canonica, identidad remota y politica.
- `GitInspector` aislado para validacion y comandos de solo lectura.
- Rutas `/v1/projects` para CRUD de registro y `/inspect` para estado actual.
- La exportacion portable conserva nombre/identidad/politica, pero nunca la ruta.

## Secuencia

1. Crear migracion `0002_projects.sql`.
2. Implementar `GitInspector` con timeout y limite de salida.
3. Agregar pruebas unitarias usando repositorios temporales.
4. Implementar rutas de registro, lista, inspeccion y eliminacion.
5. Extender exportacion con proyectos sin rutas.
6. Crear smoke test aislado y comprobar que Git no cambia.
7. Actualizar evidencia, revisar secretos, commit y push.

## Riesgos

- Inyeccion de comandos por rutas: no se usa shell.
- Repositorios enormes: `status --porcelain` tiene timeout y salida limitada.
- Ruta movida despues del registro: la inspeccion reporta `path_unavailable`.
- Borrado accidental: DELETE solo afecta PostgreSQL.
- Filtracion de rutas personales: contrato de exportacion separado.

## Reversion

La migracion agrega una tabla independiente. La reversion funcional elimina las
rutas y el modulo en un commit inverso; no se borra ningun repositorio del usuario.

