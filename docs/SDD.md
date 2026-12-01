# Flujo SDD del proyecto

Este repositorio usa desarrollo guiado por especificaciones (SDD). Ningun hito
se considera terminado solo porque exista codigo.

## Orden obligatorio

1. `spec.md`: problema, alcance, requisitos, exclusiones y criterios de aceptacion.
2. `plan.md`: arquitectura, archivos, riesgos, seguridad, pruebas y reversion.
3. `tasks.md`: lista ejecutable con estado observable.
4. Implementacion: cambios pequenos ligados a tareas de la especificacion.
5. Verificacion: pruebas, compilacion y comprobaciones de seguridad.
6. Cierre: actualizar `docs/STATUS.md`, registrar evidencia, commit y push.

## Estados de tareas

- `[ ]` pendiente.
- `[~]` implementado parcialmente o pendiente de verificar.
- `[x]` terminado y verificado con evidencia.
- `[!]` bloqueado; debe indicar causa y condicion de desbloqueo.

## Regla de continuidad

Antes de comenzar o retomar trabajo se debe leer, en este orden:

1. `docs/STATUS.md`.
2. El `spec.md` del hito activo.
3. Su `tasks.md`.
4. El estado real de Git y las pruebas relevantes.

Al detener el trabajo se actualizan como minimo:

- ultimo punto verificado;
- tarea activa;
- siguiente accion exacta;
- pruebas ejecutadas y resultado;
- bloqueos o decisiones pendientes;
- commit remoto mas reciente, si existe.

## Cambios de alcance

Una idea nueva se registra primero en `docs/STATUS.md`. Si modifica contratos,
seguridad, datos o experiencia principal, requiere una especificacion nueva o
una revision explicita de la especificacion activa antes de editar codigo.

