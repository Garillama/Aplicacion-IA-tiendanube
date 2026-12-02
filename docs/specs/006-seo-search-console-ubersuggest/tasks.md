# Tareas 006 — SEO, Search Console y Ubersuggest

## Especificacion

- [x] Verificar APIs, OAuth, cuotas y limites oficiales.
- [x] Definir niveles de evidencia y prohibir afirmaciones sin GSC.
- [x] Excluir Indexing API para URLs ecommerce.

## Motor SEO

- [x] Normalizar, deduplicar y tipar URLs.
- [x] Parsear sitemap de forma segura.
- [x] Auditar metadata, headings, canonical, robots y Schema.
- [x] Clasificar indexar/no_indexar/corregir/revisar.

## Persistencia y API

- [x] Crear migracion de auditorias, URLs, OAuth y evidencia externa.
- [x] Crear/consultar/eliminar auditorias locales.
- [x] Generar resumen de reporte con procedencia.

## Search Console

- [x] Implementar OAuth loopback PKCE readonly.
- [x] Implementar refresh y almacenamiento cifrado.
- [x] Implementar sites, sitemaps, analytics e inspection.
- [x] Validar propiedad, fechas, dimensiones y cuotas locales.

## Ubersuggest

- [x] Implementar puerto MCP Streamable HTTP oficial.
- [x] Descubrir herramientas y aplicar allowlist de lectura.
- [x] Preparar conexion OAuth sin API keys ni scraping.
- [x] Sanitizar y resumir resultados para reportes.

## Verificacion

- [x] Probar motor, OAuth y clientes sin Internet.
- [x] Aprobar check, pruebas, build y smoke.
- [x] Verificar cero secretos, PII y residuos.

## Cierre

- [x] Actualizar evidencia y `docs/STATUS.md`.
- [x] Commit y push a `origin/main` (`ae64a8e`).

## Evidencia

- `pnpm check`: aprobado.
- `pnpm test`: 11 archivos y 42 pruebas aprobadas.
- `pnpm build`: aprobado.
- Migracion limpia: 0001–0006 aplicadas; cuatro tablas 006 verificadas y base
  temporal eliminada.
- `pnpm smoke`: aprobado en Docker con inventario SEO, PKCE readonly y sesion MCP
  sintetica; no hizo llamadas externas.
- Residuos: cero auditorias, registros SEO, states OAuth, evidencia y conexiones
  smoke; escaneo de logs sin tokens ni secretos.
