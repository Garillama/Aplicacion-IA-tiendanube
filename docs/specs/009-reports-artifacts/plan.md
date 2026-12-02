# Plan 009 — Reportes y artefactos

## Componentes

- `report-engine`: redaccion defensiva, modelo, render JSON/Markdown/HTML y hash.
- `report-source`: proyecciones SQL permitidas por cada tipo de fuente.
- `report-artifacts`: escritura atomica, lectura confinada y eliminacion acotada.
- `reports` / `report_artifacts`: metadata, procedencia y manifiesto durable.
- API local para crear, listar, consultar, descargar y eliminar reportes.

## Flujo

1. Validar tipo, UUID, titulo y resumen opcionales.
2. Leer la fuente local con consultas y columnas permitidas.
3. Construir una proyeccion minima y aplicar redaccion profunda.
4. Calcular procedencia sobre la proyeccion exacta.
5. Renderizar los tres formatos sin contenido activo.
6. Escribir archivos temporales y renombrarlos atomicamente.
7. Persistir reporte y manifiesto en una transaccion.
8. Exponer descargas autenticadas solo desde el directorio esperado.

## QA

- Unitarias de redaccion, estabilidad de hash, Markdown y escape HTML.
- Unitarias de rutas confinadas y limites.
- Smoke con reporte de calidad cuya URL de origen contiene un secreto sintetico.
- Descarga y equivalencia de formatos, hashes, borrado y cero residuos.
- Migraciones 0001–0009 desde base vacia.

## Limites

- El reporte conserva evidencia disponible; no certifica que una recomendacion
  sea correcta ni que una modificacion este publicada.
- Las referencias son IDs locales y pueden dejar de resolver si el usuario
  elimina la fuente despues de crear el snapshot.
- PDF se evaluara despues de la interfaz, evitando agregar un navegador al
  backend solo para impresion.

## Reversion

La migracion amplia `reports` y agrega `report_artifacts`. Los archivos nuevos
viven exclusivamente en `<ARTIFACTS_DIR>/reports/<uuid>` y se pueden retirar por
reporte sin tocar fuentes, proyectos, cuentas ni tiendas.
