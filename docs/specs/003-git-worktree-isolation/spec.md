# Especificacion 003 — Git, worktrees y aislamiento

Estado: activa

## Problema

Los agentes necesitan editar codigo y producir cambios revisables sin tocar el
repositorio original, mezclar tareas ni publicar trabajo no aprobado.

## Resultado esperado

Cada ejecucion obtiene un clon espejo y un worktree privados dentro del almacen
local de la aplicacion. El ciclo de vida registra base, rama, archivos permitidos,
diff, aprobacion, commit, push y limpieza. El repositorio registrado permanece
montado en modo de solo lectura.

## Estados

`prepared` → `active` → `review` → `approved` → `committed` → `pushed`

Salidas alternativas: `rejected`, `failed`, `cleaned`.

## Requisitos funcionales

- RF-301: crear un espejo privado desde el HEAD observado del proyecto.
- RF-302: crear una rama `ia/<id-corto>` y un worktree por ejecucion.
- RF-303: registrar SHA base, rama, rutas permitidas y politica de push.
- RF-304: preparar revision agregando cambios solo dentro del worktree privado.
- RF-305: producir archivos cambiados, diff revisable y SHA-256 del diff binario.
- RF-306: rechazar archivos fuera de la lista permitida.
- RF-307: aprobar unicamente el hash exacto presentado al usuario.
- RF-308: invalidar la aprobacion si cambia indice, worktree o diff.
- RF-309: crear commit solo despues de aprobacion y con identidad local dedicada.
- RF-310: publicar la rama solo mediante una accion separada y estado revisable.
- RF-311: conservar un commit cuando el push falle para poder reintentarlo.
- RF-312: eliminar espejo/worktree privados sin borrar archivos del proyecto original.

## Requisitos de seguridad

- RS-301: el repositorio fuente permanece read-only dentro del contenedor.
- RS-302: no usar shell; Git recibe arreglos de argumentos controlados.
- RS-303: nombres de rama, IDs, mensajes y rutas se validan y acotan.
- RS-304: no copiar credenciales Git ni helpers del anfitrion al contenedor.
- RS-305: rechazar URLs remotas que contengan credenciales embebidas.
- RS-306: limitar tiempo y salida de Git; un diff excesivo falla de forma explicita.
- RS-307: nunca usar reset, clean, stash o checkout sobre el repositorio fuente.
- RS-308: el push requiere estado `committed` y solicitud explicita.
- RS-309: limpiar solo rutas derivadas de un UUID validado bajo el almacen privado.

## Exclusiones

- Ejecucion real de modelos o agentes dentro del worktree.
- Merge automatico a `main` o al repositorio original.
- Resolucion automatica de conflictos.
- Credenciales Git/OAuth/SSH.
- Publicacion de tiendas Tiendanube.
- Interfaz grafica de diff.

## Criterios de aceptacion

1. Crear y eliminar una ejecucion no cambia HEAD, indice ni worktree fuente.
2. Dos ejecuciones del mismo proyecto tienen ramas y directorios independientes.
3. Un archivo no permitido impide enviar a revision.
4. El diff aprobado queda ligado a SHA-256 y un cambio posterior impide commit.
5. El commit contiene solo archivos aprobados y usa identidad de la aplicacion.
6. El push a un remoto bare temporal publica solo la rama de la ejecucion.
7. Un fallo de push conserva estado `committed` y permite reintento.
8. La limpieza solo elimina recursos privados de la ejecucion.
9. Check, pruebas, build y smoke pasan sin secretos ni residuos temporales.

