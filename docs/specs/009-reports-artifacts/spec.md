# Especificacion 009 — Reportes y artefactos

Estado: completada

## Resultado esperado

La aplicacion genera reportes locales con procedencia para tareas, SEO,
rendimiento/calidad, workspaces Git, orquestaciones, inspecciones Figma y
propuestas Tiendanube. Cada reporte se materializa en JSON, Markdown y HTML
estatico, con hashes verificables y sin secretos ni evidencia cruda.

## Requisitos

- RF-901: reutilizar la tabla `reports` y el directorio privado `ARTIFACTS_DIR`.
- RF-902: admitir fuentes `task`, `seo`, `quality`, `workspace`,
  `orchestration`, `figma` y `tiendanube-change`.
- RF-903: comprobar que la fuente existe antes de crear el reporte.
- RF-904: proyectar solo campos permitidos por fuente; no copiar payloads,
  prompts, HTML, HAR, headers, cookies, credenciales ni datos de clientes.
- RF-905: registrar fuente, fecha observada, nivel de evidencia y SHA-256 de la
  proyeccion usada.
- RF-906: separar hallazgos, decisiones, pruebas, cambios y limitaciones cuando
  existan en la fuente.
- RF-907: generar JSON canonico legible, Markdown y HTML estatico equivalente.
- RF-908: escapar HTML y no incluir scripts, recursos remotos ni contenido
  ejecutable.
- RF-909: escribir artefactos de forma atomica en una ruta derivada del UUID del
  reporte, nunca de texto aportado por el usuario.
- RF-910: guardar formato, MIME, ruta relativa, bytes y SHA-256 por artefacto.
- RF-911: permitir listar, consultar, descargar y eliminar reportes locales.
- RF-912: impedir traversal y comprobar que toda descarga permanece dentro de
  `ARTIFACTS_DIR`.
- RF-913: al eliminar un reporte, borrar solo su directorio derivado y sus filas.
- RF-914: limitar titulo/resumen y tamaño final; PDF queda fuera de este hito.
- RF-915: ninguna accion crea publicaciones, modifica tiendas o llama servicios
  externos.

## Contrato de evidencia

Cada reporte contiene:

- identidad y version de esquema;
- tipo, titulo, resumen y fecha de generacion;
- referencia local de la fuente y estado observado;
- resumen y secciones especificas, sin contenido bruto;
- procedencia con `sourceKind`, `sourceId`, `observedAt`, `evidenceLevel` y
  `sha256`;
- limitaciones explicitas para distinguir datos locales, mediciones e
  inferencias.

## Privacidad

- Las claves sensibles se redactan en profundidad como defensa adicional.
- No se incluyen `encrypted_secrets`, tokens OAuth, verificadores PKCE,
  Authorization, cookies, bodies, prompts ni entradas/salidas arbitrarias.
- SEO se resume por recomendacion, certeza y tipo de pagina; no exporta payloads
  externos completos.
- Calidad omite la lista de solicitudes y sus huellas; conserva metricas,
  agregados y hallazgos reducidos.
- Los artefactos viven en almacenamiento local no publicado por Docker.

## Criterios de aceptacion

1. Las siete fuentes crean un snapshot reducido o responden 404 si no existen.
2. JSON, Markdown y HTML representan el mismo reporte y tienen hashes validos.
3. HTML escapa contenido aportado y no contiene scripts o recursos remotos.
4. Descargas validan formato/ruta y usan MIME correcto.
5. Un secreto sintetico presente en evidencia de origen no aparece en DB,
   respuesta, archivos ni logs del reporte.
6. El borrado elimina filas y directorio sin afectar otras fuentes o artefactos.
7. Check, pruebas, build, migracion limpia y smoke Docker pasan sin red externa.

## Fuera de alcance

- PDF, firma criptografica, almacenamiento cloud y enlaces publicos.
- Interpretar nuevamente SEO, rendimiento o accesibilidad.
- Capturar evidencia de navegador o consultar cuentas externas.
