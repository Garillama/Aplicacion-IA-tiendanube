# Especificacion 005 — Conexion local Tiendanube

Estado: completada

## Problema

La aplicacion necesita consultar una tienda Tiendanube con credenciales locales,
entregar contexto confiable a los agentes y preparar cambios auditables sin
exponer una API publica, filtrar secretos ni permitir escrituras implicitas.

## Resultado esperado

Un adaptador local valida una conexion manual u OAuth, consulta recursos
permitidos de la Admin API estable, pagina sin perder limites, registra
sincronizaciones y errores sanitizados y construye contexto de tienda/tema. Las
escrituras se modelan como propuestas con aprobacion independiente; ninguna
prueba del hito modifica una tienda real.

## Contratos oficiales verificados

- Base estable: `https://api.tiendanube.com/2025-03/{store_id}`.
- Encabezados obligatorios: `Authorization: Bearer ...` y `User-Agent` con
  contacto identificable; cuerpos JSON declaran su tipo.
- Paginacion: pagina base 1, hasta 200 elementos y navegacion por `Link`.
- Limite predeterminado: bucket de 40, drenaje de 2 solicitudes/segundo por
  tienda/aplicacion; `429` y `5xx` son reintentables respetando encabezados.
- OAuth usa authorization code, `state` anti-CSRF y canje por POST JSON. El
  codigo dura cinco minutos y el token no expira hasta reinstalar/desinstalar.
- Scopes minimos por recurso: `read_products`, `read_customers`, `read_orders`
  y `read_content`; todo scope de escritura queda fuera por defecto.
- Los webhooks creados por API requieren URL HTTPS. No se registraran desde una
  aplicacion que solo escucha en localhost.

## Requisitos funcionales

- RF-501: crear conexiones manuales con `storeId`, `userAgent` y token cifrado.
- RF-502: preparar OAuth local con estado de un solo uso, expiracion y callback.
- RF-503: validar la conexion mediante `GET /store` y comprobar el mismo ID.
- RF-504: conservar estado `configured`, `connected` o `error` sin secretos.
- RF-505: inventariar recursos, scopes, metodos y riesgo en un catalogo local.
- RF-506: leer tienda, productos, categorias, clientes, pedidos y paginas.
- RF-507: soportar filtros allowlist y paginacion por enlaces oficiales.
- RF-508: aplicar timeout de 10 minutos a sincronizaciones y abortar al cancelar.
- RF-509: reintentar `429`/`5xx` con espera acotada y registrar rate limit.
- RF-510: no persistir cuerpos de clientes/pedidos en eventos o logs.
- RF-511: construir contexto con plan, funciones, dominios, idioma, moneda y tema.
- RF-512: vincular opcionalmente una conexion a un proyecto Git local.
- RF-513: representar escrituras como propuestas con payload, diff semantico,
  aprobacion, ejecucion separada y auditoria.
- RF-514: hacer toda operacion externa de escritura opt-in y nunca ejecutarla en QA.
- RF-515: ofrecer sincronizacion saliente como alternativa local a webhooks.

## Seguridad y privacidad

- RS-501: solo hosts oficiales y version estable codificada; sin URL arbitraria.
- RS-502: IDs son enteros positivos y rutas/filtros se construyen desde allowlists.
- RS-503: tokens y client secrets solo viven cifrados en `connections`.
- RS-504: respuestas, eventos y errores omiten headers, tokens y PII de clientes.
- RS-505: OAuth state es aleatorio, ligado a sesion/conexion, de un solo uso y
  expira en cinco minutos.
- RS-506: la lectura usa scopes minimos; escribir exige permiso, propuesta y gate.
- RS-507: `401`, `402`, `403` y `429` se distinguen y no se reintentan sin limite.
- RS-508: un dispositivo nuevo debe volver a conectar la tienda.
- RS-509: no se crea listener publico ni tunel para webhooks.

## Recursos iniciales

| Recurso | Scope minimo | Lectura | Escritura en este hito |
|---|---|---:|---:|
| Store | token valido | Si | No |
| Products/Variants/Images | `read_products` | Si | Solo propuesta |
| Categories | `read_products` | Si | Solo propuesta |
| Customers | `read_customers` | Si, sin cache PII | No |
| Orders | `read_orders` | Si, sin cache PII | No |
| Pages | `read_content` | Si | Solo propuesta |
| Webhooks | scopes del recurso | Inventario | No, requiere HTTPS |
| Theme | Store + proyecto local | Contexto | No desde Admin API |

## Exclusiones

- Publicar, modificar o instalar un tema en una tienda real.
- Receptor publico de webhooks, tuneles o despliegue cloud.
- Guardar snapshots completos de clientes u ordenes.
- FTP, instalacion automatica de `@tiendanube/cli` o credenciales del CLI.
- Escrituras de pedidos, clientes, scripts, checkout o transacciones.
- Certificar scopes reales sin validar una conexion proporcionada por el usuario.

## Criterios de aceptacion

1. Un token manual se cifra y nunca aparece al listar, exportar o fallar.
2. La validacion rechaza si el ID configurado no coincide con `GET /store`.
3. El cliente envia version, Bearer y User-Agent correctos contra servidor falso.
4. Productos, categorias, clientes, pedidos y paginas se leen con filtros seguros.
5. La paginacion sigue `Link`, limita paginas/elementos y respeta cancelacion.
6. `429`, `5xx`, `401`, `402` y `403` producen errores tipados y sanitizados.
7. La sincronizacion registra conteos/checkpoints, no cuerpos con PII.
8. El contexto incluye `current_theme` y evidencia del proyecto local vinculado.
9. Una escritura no puede ejecutarse sin propuesta y aprobacion vigentes.
10. Check, pruebas, build y smoke pasan sin tocar una tienda real.

## Fuentes

- [Inicio y limites de Admin API](https://tiendanube.github.io/api-documentation/intro)
- [Autenticacion y scopes](https://tiendanube.github.io/api-documentation/authentication)
- [Store](https://tiendanube.github.io/api-documentation/resources/store)
- [Product](https://tiendanube.github.io/api-documentation/resources/product)
- [Order](https://tiendanube.github.io/api-documentation/resources/order)
- [Webhook](https://tiendanube.github.io/api-documentation/resources/webhook)
- [CLI oficial de temas](https://dev.nuvemshop.com.br/es/docs/developer-tools/cli/overview)
