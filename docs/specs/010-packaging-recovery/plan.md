# Plan 010 — Empaquetado y recuperacion

## Componentes

- `portable-config`: contrato, validacion, redaccion, referencias y hash.
- `recovery_imports`: idempotencia, recursos creados y rollback.
- `recovery_project_selections`: proyectos pendientes de ruta local.
- API local de exportacion, importacion, inspeccion, seleccion y rollback.
- CLI local para doctor, export, backup y restore.
- Lanzadores de inicio para POSIX y PowerShell.

## Flujo de exportacion

1. Leer solo columnas permitidas.
2. Ordenar conexiones y asignar referencias logicas efimeras.
3. Referenciar perfiles sin exportar IDs ni habilitarlos.
4. Omitir rutas y marcar proyectos para reseleccion.
5. Validar el paquete final y calcular SHA-256.

## Flujo de importacion

1. Validar schema, limites, referencias y ausencia de claves sensibles.
2. Calcular hash y devolver resultado previo si ya fue aplicado.
3. En transaccion, crear conexiones desconectadas, perfiles deshabilitados y
   selecciones de proyecto pendientes.
4. Reconectar cuentas mediante los flujos existentes.
5. Seleccionar cada repositorio y activar perfiles manualmente despues.

## QA

- Unitarias del contrato, referencias, secretos, URLs y hash.
- Unitarias del envelope cifrado y deteccion de alteraciones.
- Smoke de export/import idempotente, estados seguros y rollback.
- Doctor local y revision de lanzadores sin instalar dependencias.
- Migraciones 0001–0010 desde base vacia y cero residuos.

## Reversion

El rollback usa IDs exactos registrados por la importacion y solo elimina
perfiles/conexiones creados por ella. No elimina un proyecto resuelto ni ningun
recurso previo. Los archivos exportados pertenecen al usuario y nunca se
sobrescriben automaticamente.
