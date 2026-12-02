# Tareas 010 — Empaquetado y recuperacion

## Especificacion

- [x] Auditar inicializacion, exportacion y volumenes actuales.
- [x] Definir paquete portable, cifrado, importacion y rollback.
- [x] Delimitar plataformas probadas y secretos fuera de alcance.

## Portabilidad

- [x] Implementar contrato, validacion, redaccion y hash.
- [x] Implementar exportacion/importacion idempotente.
- [x] Implementar proyectos pendientes y reconexion segura.

## Empaquetado

- [x] Implementar doctor local sin secretos.
- [x] Implementar CLI de export, backup y restore.
- [x] Agregar lanzadores POSIX y PowerShell sin instalacion automatica.

## Persistencia y API

- [x] Crear migracion 0010.
- [x] Crear rutas de recuperacion, seleccion y rollback.
- [x] Mantener importados desconectados/deshabilitados.

## Verificacion

- [x] Aprobar check, pruebas, build, migracion limpia y smoke.
- [x] Probar cifrado, frase incorrecta, alteracion e idempotencia.
- [x] Verificar cero secretos, rutas personales y residuos.

## Cierre

- [x] Documentar reconexion y plataformas.
- [x] Actualizar README y `docs/STATUS.md`.
- [x] Commit y push a `origin/main` (`17f45e0`).

## Evidencia

- `pnpm local:doctor`: aprobado sin imprimir valores sensibles.
- `sh -n scripts/install-local.sh`: aprobado; PowerShell queda pendiente de QA
  en Windows real.
- `pnpm check`: aprobado.
- `pnpm test`: 70 pruebas aprobadas en 18 archivos.
- `pnpm build`: aprobado.
- Migraciones 0001–0010: aprobadas desde una base vacia.
- `pnpm smoke`: aprobado en Docker con exportacion, rechazo de secreto,
  importacion idempotente, reconexion local, proyecto pendiente, mismatch de
  remoto, rollback y purge.
- CLI export/backup/inspect aprobado con archivo temporal `0600`; frase correcta,
  incorrecta y ciphertext alterado cubiertos por pruebas.
- Sin Internet de aplicacion, cuentas, tiendas o publicacion. La reconstruccion
  de imagen descargo las dependencias ya fijadas por el lockfile al invalidarse
  su capa Docker.
