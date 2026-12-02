# Plan 005 — Conexion local Tiendanube

## Fases

1. Catalogo versionado de recursos, scopes, filtros y riesgos.
2. Puerto HTTP `TiendanubeClient` con hosts fijos, auth, timeout y errores.
3. Acceso controlado al secreto cifrado de una conexion Tiendanube.
4. Validacion de tienda y lecturas paginadas allowlist.
5. Persistencia minima de sync runs, conteos, checkpoints y rate limit.
6. Contexto tienda/tema y vinculacion opcional al proyecto local.
7. Propuestas de escritura, hash de revision, aprobacion y auditoria.
8. OAuth local preparado, condicionado a credenciales de Partner y callback.

## Persistencia

- Extender estados de `connections` con `connected`.
- `tiendanube_sync_runs`: recurso, filtros sanitizados, estado, conteo,
  checkpoint, rate limit, error y tiempos.
- `tiendanube_project_links`: conexion a proyecto local por dispositivo.
- `tiendanube_change_proposals`: recurso, operacion, payload, hash, estado,
  aprobacion y resultado sanitizado.
- `tiendanube_oauth_states`: estado hasheado, expiracion y consumo unico.

No se persisten listas completas de clientes u ordenes.

## API local

- Validar y desconectar una conexion Tiendanube.
- Consultar catalogo de capacidades.
- Leer un recurso/pagina mediante parametros tipados.
- Iniciar/consultar/cancelar una sincronizacion.
- Obtener contexto de tienda/tema.
- Crear, revisar, aprobar/rechazar propuestas de escritura.
- Iniciar OAuth y recibir callback local cuando haya credenciales configuradas.

## Estrategia de red

- Produccion local: host oficial fijo y API `2025-03`.
- Pruebas: `fetch` inyectado, sin DNS ni Internet.
- Backoff acotado por `x-rate-limit-reset`/`Retry-After`; maximo tres intentos.
- `AbortSignal` combina cancelacion y timeout de 10 minutos.
- `Link` solo se sigue si conserva host, version y tienda esperados.

## Escrituras

La implementacion empieza con productos, categorias y paginas. Crear propuesta no
llama a Tiendanube. Aprobar conserva el hash exacto; ejecutar es otra accion
explicita y vuelve a comprobar conexion, scope, payload y hash. El smoke usa un
transporte falso y nunca ejecuta contra el host oficial.

## QA

- Unitarias de URL/headers, filtros, paginacion, retries y sanitizacion.
- Servidor/transporte falso para lectura, errores y escrituras aprobadas.
- Smoke local API-worker-DB con token ficticio cifrado.
- Verificacion de exportacion/logs/eventos sin token ni PII.
- Migracion desde base vacia y ausencia de residuos.

## Reversion

Un commit inverso retira rutas y adaptador. Las tablas 005 son independientes y
las conexiones existentes siguen siendo compatibles. Ninguna reversion toca una
tienda o elimina datos externos.
