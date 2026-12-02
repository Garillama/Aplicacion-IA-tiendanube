# Plan 006 — SEO, Search Console y Ubersuggest

## Componentes

- `seo-engine`: normalizacion, sitemap, HTML/Schema y clasificacion.
- `seo_audits` / `seo_url_records`: evidencia durable y reporte base.
- `SearchConsoleClient`: puerto REST con refresh OAuth y hosts fijos.
- `search_console_oauth_states`: state, verifier cifrado y expiracion.
- `UbersuggestMcpClient`: handshake, tools/list y tools/call allowlist.
- API local para auditorias, GSC y resultados MCP.

## Flujo

1. Crear auditoria con propiedad/base URL y fuentes autorizadas.
2. Normalizar/deduplicar URLs y registrar procedencia.
3. Auditar evidencia disponible; no rastrear Internet durante QA.
4. Incorporar inspecciones GSC fechadas cuando exista conexion.
5. Reclasificar conservando razones y certeza.
6. Consultar Ubersuggest bajo demanda y adjuntar resumen/procedencia.
7. Generar reporte JSON local; Markdown/HTML completo continua en hito 009.

## QA

- Unitarias de URL, sitemap, HTML, Schema y reglas ecommerce.
- OAuth/clientes con `fetch` falso; cero DNS/Internet.
- Smoke API/DB con datos sinteticos, sin consultas ni PII reales.
- Migracion desde base vacia y limpieza total de residuos.

## Reversion

Las tablas 006 son independientes. Revertir rutas/motor no toca Tiendanube,
Google ni Ubersuggest y no revoca datos externos; borrar una conexion local solo
retira sus tokens cifrados del dispositivo.
