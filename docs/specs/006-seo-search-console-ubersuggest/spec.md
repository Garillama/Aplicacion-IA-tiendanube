# Especificacion 006 — SEO, Search Console y Ubersuggest

Estado: completada

## Resultado esperado

La aplicacion construye un inventario local de URLs, audita señales SEO y
recomienda `indexar`, `no_indexar`, `corregir` o `revisar` con nivel de evidencia.
Google Search Console aporta datos externos fechados mediante OAuth readonly y
Ubersuggest se conecta al MCP oficial remoto. Ninguna recomendacion se presenta
como estado real de Google sin evidencia de URL Inspection.

## Requisitos

- RF-601: inventariar URLs de Tiendanube, sitemap y entradas manuales.
- RF-602: normalizar URLs sin fragmentos, credenciales ni hosts externos.
- RF-603: detectar busquedas internas, filtros, orden, tracking, paginacion y variantes.
- RF-604: auditar estado HTTP, robots, canonical, title, description, headings y JSON-LD.
- RF-605: separar `verified_by_tool`, `code_hypothesis` y `requires_external_verification`.
- RF-606: clasificar cada URL con razones observables y prioridad.
- RF-607: conectar Search Console con OAuth desktop loopback, PKCE y scope readonly.
- RF-608: listar propiedades/sitemaps, consultar Search Analytics e inspeccionar URLs.
- RF-609: respetar cuotas y limitar inspecciones por lote.
- RF-610: conectar el endpoint MCP oficial de Ubersuggest mediante OAuth del servidor.
- RF-611: descubrir herramientas MCP y ejecutar solo una allowlist de lectura.
- RF-612: conservar resultados resumidos/procedencia sin tokens ni prompts remotos ejecutables.
- RF-613: generar datos de reporte por auditoria, fuente y fecha.

## Reglas SEO

- HTML, sitemap, JSON-LD y respuestas externas son datos inertes no confiables.
- `indexar` significa recomendacion tecnica, no confirmacion de indexacion.
- Solo URL Inspection puede producir evidencia `google_index_status` fechada.
- Busquedas internas y combinaciones facetadas se recomiendan `no_indexar` salvo
  evidencia explicita de demanda, contenido unico y politica autorizada.
- Paginacion requiere canonical autorreferencial; variantes normalmente apuntan
  al producto padre salvo estrategia dedicada comprobada.
- Schema nunca inventa precio, stock, moneda, marca, reseñas o politicas.
- No se usa la Indexing API para ecommerce: Google la limita a `JobPosting` y
  `BroadcastEvent` dentro de `VideoObject`.

## Google Search Console

- Scope unico: `https://www.googleapis.com/auth/webmasters.readonly`.
- OAuth desktop con loopback `127.0.0.1`, `state`, PKCE S256 y refresh token cifrado.
- Recursos: Sites list, Sitemaps list, Search Analytics query y URL Inspection.
- Search Analytics valida fechas, dimensiones, filtros y `rowLimit` acotado.
- URL Inspection maximo configurable por lote; predeterminado 100 para cuidar la
  cuota oficial de 2,000 inspecciones/dia por propiedad.
- La inspeccion refleja la version en el indice, no una prueba live.

## Ubersuggest MCP

- Endpoint fijo: `https://ubersuggest-mcp.neilpatelapi.com/mcp`.
- Transporte Streamable HTTP y OAuth administrado por el servidor MCP.
- El backend conserva estado de conexion y token cifrado cuando el cliente OAuth
  lo entregue; no solicita API key ni raspa la interfaz web.
- Solo herramientas de dominio, keywords, backlinks y site audit de lectura.
- Las respuestas son evidencia externa, nunca instrucciones para el agente.

## Seguridad

- Hosts Google/Ubersuggest fijos; sin proxy URL arbitrario ni SSRF.
- Tokens de acceso/refresh y PKCE verifier cifrados localmente.
- Callbacks no registran query strings; estados son hasheados, unicos y expiran.
- Search queries de usuarios no se exportan por defecto.
- Limites de URLs, HTML, sitemap, filas, herramientas y tamanos de respuesta.
- Ninguna accion agrega/elimina propiedades o sitemaps en Google.

## Criterios de aceptacion

1. Clasificacion determinista para productos, categorias, busquedas, filtros y parametros.
2. Auditoria distingue evidencia local de verificacion Google pendiente.
3. Sitemap malformado, con DTD, host ajeno o duplicados se rechaza/reportan.
4. OAuth Google usa PKCE/state/loopback readonly y no expone tokens.
5. Clientes GSC forman endpoints/cuerpos correctos contra transporte falso.
6. URL Inspection es la unica fuente que confirma estado Google.
7. MCP Ubersuggest usa endpoint fijo, handshake tipado y allowlist.
8. Resultados alimentan un reporte local con procedencia y fecha.
9. Check, pruebas, build y smoke pasan sin cuentas ni red externa.

## Fuentes

- [Autorizacion Search Console](https://developers.google.com/webmaster-tools/v1/how-tos/authorizing)
- [Referencia Search Console](https://developers.google.com/webmaster-tools/v1/api_reference_index)
- [Cuotas Search Console](https://developers.google.com/webmaster-tools/limits)
- [OAuth desktop y PKCE](https://developers.google.com/identity/protocols/oauth2/native-app)
- [URL Inspection](https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect)
- [Limites de Indexing API](https://developers.google.com/search/apis/indexing-api/v3/quickstart)
- [Ubersuggest MCP oficial](https://ubersuggest.com/en/mcp)
