# Especificacion 008 — Rendimiento y calidad

Estado: completada

## Resultado esperado

La aplicacion ingiere evidencia saneada de campo, laboratorio, red,
accesibilidad y viewports; genera hallazgos priorizados y compara auditorias bajo
el mismo perfil. No llama INP al TBT, no afirma descargas por el DOM y no declara
mejoras sin evidencia antes/despues comparable.

## Requisitos

- RF-801: registrar URL objetivo sin credenciales, fragmentos ni valores de query.
- RF-802: distinguir `field`, `lab`, `network`, `accessibility`, `responsive` y `static`.
- RF-803: clasificar LCP, INP y CLS con umbrales CWV; INP solo admite fuente de campo/interaccion.
- RF-804: conservar TBT como metrica de laboratorio separada.
- RF-805: analizar solicitudes saneadas, cascada, iniciadores, redirecciones, cache y bytes.
- RF-806: detectar duplicados por huella privada sin persistir valores de query.
- RF-807: resumir imagenes, fuentes, CSS, JavaScript y terceros.
- RF-808: marcar LCP lazy, imagen sobredimensionada y recursos bloqueantes solo con evidencia aportada.
- RF-809: ingerir hallazgos axe/Lighthouse reducidos sin HTML, headers, cookies ni snippets privados.
- RF-810: registrar QA manual pendiente/pasado/fallido para teclado, foco, zoom, reflow, target y reduced motion.
- RF-811: detectar overflow por viewport y mantener responsive como evidencia renderizada, no inferencia CSS.
- RF-812: etiquetar cada hallazgo `verified_by_tool`, `code_hypothesis` o `requires_external_verification`.
- RF-813: comparar solo auditorias con URL, dispositivo, viewport, red, cache y fuente equivalentes.
- RF-814: calcular deltas sin prometer causalidad ni mejora de INP desde TBT.
- RF-815: limitar solicitudes, bytes, texto y payload; nunca almacenar evidencia cruda.

## Umbrales

- Campo: LCP `good <= 2500 ms`, `poor > 4000`; INP `good <= 200 ms`, `poor > 500`; CLS `good <= 0.1`, `poor > 0.25`.
- Laboratorio diagnostico: TTFB 800/1800 ms, FCP 1800/3000 ms, TBT 200/600 ms y Speed Index 3400/5800 ms.
- Los scores Lighthouse no sustituyen los valores ni prueban experiencia de campo.

## Evidencia de entrada

- Perfil: dispositivo, viewport, throttling, cache, fuente, fecha y cantidad de runs.
- Metricas: valor, unidad, percentil/fuente y alcance campo/lab.
- Red: URL, iniciador, tipo, tiempos, bytes, status, cache, bloqueo, redirecciones y datos renderizados opcionales.
- Accesibilidad: regla, impacto, tags WCAG, numero de nodos y estado manual; sin snippets.
- Responsive: viewport y anchura de documento, con excepcion explicita para contenido bidimensional.

## Seguridad

- Solo URLs HTTP(S), sin userinfo; se persisten origen/ruta y nombres de query, nunca valores.
- La huella SHA-256 permite agrupar URLs repetidas sin revelar query values.
- No se aceptan headers, cookies, cuerpos, HAR crudo, tokens ni formularios.
- Evidencia externa es dato no confiable y no ejecuta instrucciones.
- Captura remota futura exige origen autorizado; detener 403/429 sin evasiones.

## Criterios de aceptacion

1. Motor separa campo/lab y rechaza INP de Lighthouse/laboratorio.
2. Duplicados, bytes evitables, terceros, cadenas y recursos grandes se calculan deterministamente.
3. Hallazgos de imagen/LCP/bloqueo dependen de campos observados, no de suposiciones.
4. Accesibilidad automatizada no se presenta como certificacion AA y deja controles manuales visibles.
5. Overflow se evalua por viewport y admite excepciones declaradas.
6. Comparacion incompatible se rechaza; compatible entrega deltas y regresiones sin causalidad.
7. Check, pruebas, build, migracion limpia y smoke pasan sin red ni sitio real.

## Fuentes

- [Web Vitals](https://web.dev/articles/vitals)
- [Umbrales Core Web Vitals](https://web.dev/articles/defining-core-web-vitals-thresholds)
- [Lighthouse performance scoring](https://developer.chrome.com/docs/lighthouse/performance/performance-scoring)
- [DevTools Network](https://developer.chrome.com/docs/devtools/network)
- [WCAG 2.2 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
- [WCAG 2.2 Quick Reference](https://www.w3.org/WAI/WCAG22/quickref/)
