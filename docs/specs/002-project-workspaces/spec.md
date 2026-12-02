# Especificacion 002 — Proyectos locales y estado Git

Estado: activa

## Problema

El orquestador necesita conocer los repositorios donde trabajara, pero las rutas
son propias de cada computadora y no deben exportarse ni asumirse validas en otro
dispositivo. Antes de permitir cambios Git, debe poder validar y observar cada
repositorio sin mutarlo.

## Resultado esperado

Una API local permite registrar, listar, inspeccionar y eliminar proyectos. Cada
proyecto conserva su ruta local, identidad de repositorio y politica de push. La
inspeccion devuelve rama, HEAD, remoto y estado de archivos usando argumentos
seguros y sin ejecutar comandos recibidos del usuario.

## Requisitos funcionales

- RF-201: registrar nombre, ruta local y politica de push de un proyecto.
- RF-202: exigir una ruta existente que sea un repositorio Git valido.
- RF-203: resolver y guardar la ruta canonica para evitar alias ambiguos.
- RF-204: obtener rama, SHA de HEAD, remoto `origin` y estado porcelain.
- RF-205: listar proyectos sin ejecutar inspecciones automaticamente.
- RF-206: inspeccionar un proyecto bajo solicitud explicita.
- RF-207: eliminar el registro sin borrar archivos ni repositorios.
- RF-208: omitir rutas locales de las exportaciones entre dispositivos.
- RF-209: marcar proyectos importados como pendientes de volver a seleccionar ruta.

## Requisitos de seguridad

- RS-201: ejecutar Git mediante `spawn`/`execFile` con arreglo de argumentos; nunca shell.
- RS-202: no ejecutar hooks, pull, checkout, reset, clean, stash, push ni escritura Git.
- RS-203: no seguir una ruta inexistente o que deje de ser directorio.
- RS-204: limitar salida y tiempo de los procesos Git.
- RS-205: no leer contenido de archivos del repositorio durante la inspeccion.
- RS-206: no incluir rutas absolutas en la exportacion portable.

## Exclusiones

- Crear ramas, commits, worktrees o pushes.
- Ejecutar agentes dentro del proyecto.
- Leer archivos de contexto del proyecto.
- Sincronizar proyectos con otro dispositivo.
- Interfaz grafica.

## Criterios de aceptacion

1. Un repositorio temporal valido puede registrarse e inspeccionarse.
2. Una carpeta que no es Git se rechaza con error 400 estable.
3. La inspeccion devuelve rama, SHA, remoto y cambios staged/unstaged/untracked.
4. Ninguna operacion modifica HEAD, indice, worktree o remotos.
5. Eliminar un proyecto solo elimina el registro de PostgreSQL.
6. La exportacion no contiene rutas absolutas ni nombres de usuario del sistema.
7. `pnpm check`, `pnpm test`, `pnpm build` y smoke especifico pasan.

