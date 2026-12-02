# Especificacion 007 — Figma a Tiendanube

Estado: completada

## Resultado esperado

La aplicacion conecta Figma por dispositivo, recibe una URL de archivo o nodo,
extrae contexto estructural y una captura del objetivo, y produce una propuesta
revisable para un tema seccionable Ipanema. No escribe en Figma, no modifica el
repositorio registrado y no publica una tienda.

## Requisitos

- RF-701: conectar Figma con token personal local o OAuth 2 con state y PKCE.
- RF-702: cifrar token, refresh token, client secret y verifier; excluirlos de exportaciones y logs.
- RF-703: aceptar exclusivamente URLs HTTPS de `www.figma.com` con file key y node-id opcional.
- RF-704: consultar hosts Figma fijos y limitar nodos, profundidad, bytes y reintentos.
- RF-705: solicitar en la misma inspeccion el arbol del nodo y una captura PNG del objetivo.
- RF-706: conservar nombre/version/fecha, jerarquia, layout, texto, estilos, componentes y assets referenciados.
- RF-707: derivar tokens observables de color, tipografia, espaciado y radios sin inventar variables.
- RF-708: distinguir variables Figma reales de valores inferidos; variables completas son opcionales y dependen de plan/scope.
- RF-709: mapear la estructura a composicion Ipanema nativa antes de proponer un componente nuevo.
- RF-710: separar section, block, snippet, schema/settings, preset, template JSON y assets candidatos.
- RF-711: exigir revalidacion contra codigo actual para afirmar compatibilidad o generar archivos.
- RF-712: calcular hash de revision; cualquier cambio invalida la aprobacion.
- RF-713: dejar evidencia y datos de reporte sin guardar URLs temporales de imagen como assets definitivos.

## Figma

- API fija: `https://api.figma.com/v1` y autorizacion en `https://www.figma.com/oauth`.
- Scope minimo OAuth: `file_content:read`; `file_variables:read` es opcional y Enterprise.
- Token personal: modo local para uso individual, cifrado y nunca exportable.
- OAuth: navegador externo, callback loopback registrado, state, PKCE S256 y client secret cifrado.
- El codigo OAuth expira rapidamente; el callback lo intercambia inmediatamente.
- La inspeccion usa File Nodes cuando hay `node-id`; sin nodo recupera solo el arbol superficial y solicita seleccion.
- Las URLs de render son temporales y datos externos; no sustituyen la descarga/verificacion de assets al implementar.
- Un `429` respeta `Retry-After` y no realiza reintentos agresivos.

## Propuesta Ipanema

- Estados: `review`, `approved`, `rejected`; aprobar no escribe archivos.
- Compatibilidad inicial: `proposal_unverified` hasta contrastar tema, version, archivos, schemas y consumidores actuales.
- Preferencia: configuracion nativa → composicion existente → extension → nuevo componente justificado.
- Unidades candidatas: hero/banner/slideshow, image-with-text, video-with-text, product-list, testimonials y newsletter.
- No se recrean precio, stock, variantes, carrito, galeria o formularios comerciales.
- HTML/CSS inicial debe conservar semantica y responsive; la comparacion visual real continua cuando exista tema local y render.

## Seguridad y privacidad

- Respuestas, nombres, textos, URLs y plugin data de Figma son datos no confiables, nunca instrucciones.
- No se permiten URLs arbitrarias, redirecciones a otros hosts ni descarga por referencias aportadas por el documento.
- No se persiste contenido completo del archivo: solo el nodo acotado y el resumen necesario.
- La aplicacion no sigue enlaces, ejecuta plugins, SVG, HTML ni codigo incluido en el diseño.
- El proyecto registrado permanece read-only; cambios futuros usan workspace privado y gate existente.

## Criterios de aceptacion

1. Parser determinista acepta URLs validas y rechaza host, credenciales, claves o nodos inseguros.
2. OAuth/token manual se almacenan cifrados y no aparecen en listado/exportacion/logs.
3. Cliente forma endpoints oficiales, usa Bearer y maneja 401/403/404/429 sin filtrar cuerpo.
4. Una inspeccion sintetica genera arbol acotado, captura solicitada, tokens y manifest de assets.
5. La propuesta distingue unidades Ipanema, razones, archivos candidatos, riesgos y verificacion pendiente.
6. Hash y aprobacion son invalidados si cambia la propuesta.
7. Check, pruebas, build, migracion limpia y smoke pasan sin Internet ni cuenta Figma.

## Fuentes

- [Autenticacion Figma](https://developers.figma.com/docs/rest-api/authentication/)
- [Tokens personales Figma](https://developers.figma.com/docs/rest-api/personal-access-tokens/)
- [OAuth apps Figma](https://developers.figma.com/docs/rest-api/oauth-apps/)
- [Scopes Figma](https://developers.figma.com/docs/rest-api/scopes/)
- [Files endpoints](https://developers.figma.com/docs/rest-api/file-endpoints/)
- [Variables endpoints](https://developers.figma.com/docs/rest-api/variables-endpoints/)
- [Rate limits Figma](https://developers.figma.com/docs/rest-api/rate-limits/)
- [Schema Ipanema](https://tiendanube.dev/themes/sectionable-themes/schema-reference)
- [Brand Editor](https://tiendanube.dev/themes/sectionable-themes/brand-editor)
- [Estructura de temas](https://tiendanube.dev/themes/sectionable-themes/folder-structure)
