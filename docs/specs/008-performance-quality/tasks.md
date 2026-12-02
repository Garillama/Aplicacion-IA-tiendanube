# Tareas 008 — Rendimiento y calidad

## Especificacion

- [x] Verificar umbrales CWV, Lighthouse, red y WCAG oficiales.
- [x] Definir evidencia, privacidad, limites y perfiles comparables.
- [x] Separar campo, laboratorio, hipotesis y verificacion manual.

## Motor

- [x] Implementar metricas y ratings por fuente.
- [x] Implementar red, cascadas, duplicados, recursos y terceros.
- [x] Implementar accesibilidad y responsive sin certificaciones falsas.
- [x] Implementar comparacion antes/despues compatible.

## Persistencia y API

- [x] Crear migracion 0008.
- [x] Crear/consultar/eliminar auditorias y comparaciones.
- [x] Integrar catalogo y exportacion segura.

## Verificacion

- [x] Probar motor y API sin red ni navegador.
- [x] Aprobar check, pruebas, build, migracion limpia y smoke.
- [x] Verificar cero secretos, evidencia cruda y residuos.

## Cierre

- [x] Actualizar README y `docs/STATUS.md`.
- [x] Commit y push a `origin/main` (`63551be`).

## Evidencia

- `pnpm check`: aprobado.
- `pnpm test`: 57 pruebas aprobadas en 14 archivos.
- `pnpm build`: aprobado.
- Migraciones 0001–0008: aprobadas desde una base vacia; tablas
  `quality_audits` y `quality_comparisons` presentes.
- `pnpm smoke`: aprobado en Docker, incluida privacidad de query,
  antes/despues compatible y limpieza posterior.
- Sin Chrome, tema ni URL remota autorizada: no se capturo una traza real y no se
  afirma certificacion WCAG ni mejora de una tienda.
