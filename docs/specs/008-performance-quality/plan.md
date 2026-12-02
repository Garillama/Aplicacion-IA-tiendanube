# Plan 008 — Rendimiento y calidad

## Componentes

- `quality-engine`: metricas, red, recursos, accesibilidad y responsive.
- `quality-comparison`: perfiles equivalentes, deltas y regresiones.
- `quality_audits` / `quality_comparisons`: evidencia durable saneada.
- API local para crear, consultar, comparar y eliminar auditorias.

## Flujo

1. Recibir perfil y evidencia ya recolectada por herramienta autorizada.
2. Validar limites y sanear URL/initiator antes de cualquier persistencia.
3. Clasificar metricas por fuente y evaluar umbrales correctos.
4. Construir resumen de red, duplicados, terceros, cadenas y recursos.
5. Adjuntar accesibilidad automatizada/manual y viewports responsive.
6. Priorizar hallazgos por severidad, impacto medido y certeza.
7. Comparar dos auditorias solo si sus perfiles son equivalentes.

## QA

- Unitarias de umbrales, privacidad URL, duplicados, recursos, a11y y overflow.
- Unitarias de comparacion compatible/incompatible y separacion INP/TBT.
- Smoke API/DB con evidencia sintetica, sin DNS, navegador ni cuenta.
- Migraciones 0001–0008 desde base vacia y cero residuos.

## Limites

- Sin Chrome/tema/URL autorizada no se captura una traza real en este hito.
- Ingerir evidencia no demuestra por si mismo la causa en codigo fuente.
- Corregir un tema requiere plan local, archivos actuales y QA antes/despues separado.

## Reversion

Las tablas 008 son independientes y solo guardan evidencia local saneada. Borrar
una auditoria elimina sus comparaciones por cascada; no existe estado remoto que
revertir.
