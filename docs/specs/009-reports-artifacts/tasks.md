# Tareas 009 — Reportes y artefactos

## Especificacion

- [x] Inventariar fuentes, tabla `reports` y almacenamiento existente.
- [x] Definir procedencia, formatos, privacidad y limites.
- [x] Delimitar PDF, red y operaciones externas fuera de alcance.

## Motor y almacenamiento

- [x] Implementar modelo, redaccion y renderizadores.
- [x] Implementar escritura atomica, hashes y confinamiento de rutas.
- [x] Implementar proyecciones permitidas por fuente.

## Persistencia y API

- [x] Crear migracion 0009 y manifiesto de artefactos.
- [x] Crear/listar/consultar/descargar/eliminar reportes.
- [x] Integrar catalogo y exportacion local segura.

## Verificacion

- [x] Probar motor y rutas sin red externa.
- [x] Aprobar check, pruebas, build, migracion limpia y smoke.
- [x] Verificar cero secretos, traversal, contenido activo y residuos.

## Cierre

- [x] Actualizar README y `docs/STATUS.md`.
- [x] Commit y push a `origin/main` (`c030961`).

## Evidencia

- `pnpm check`: aprobado.
- `pnpm test`: 63 pruebas aprobadas en 16 archivos.
- `pnpm build`: aprobado.
- Migraciones 0001–0009: aprobadas desde una base vacia; `reports` y
  `report_artifacts` presentes.
- `pnpm smoke`: aprobado en Docker con creacion, manifiesto, descarga de JSON,
  Markdown y HTML, CSP, `nosniff`, privacidad y borrado.
- Sin red externa, navegador, cuentas ni tiendas reales.
