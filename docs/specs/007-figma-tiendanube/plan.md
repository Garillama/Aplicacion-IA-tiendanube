# Plan 007 — Figma a Tiendanube

## Componentes

- `figma-client`: URL segura, OAuth/PAT, File Nodes, render y rate limit.
- `figma-design-context`: sanitizacion, jerarquia, tokens y assets.
- `figma-proposal`: mapeo conservador a contratos Ipanema.
- `figma_oauth_states` / `figma_inspections`: estado local y evidencia durable.
- API local para conectar, inspeccionar, consultar, aprobar o rechazar propuestas.

## Flujo

1. Crear conexion manual u OAuth en este dispositivo.
2. Recibir URL Figma y resolver file key/node-id sin llamar hosts arbitrarios.
3. Pedir contexto y captura juntos; si falta nodo, devolver candidatos superficiales.
4. Sanitizar y limitar la respuesta antes de persistir.
5. Extraer valores observables y referencias de asset sin ejecutar contenido.
6. Proponer composicion Ipanema y marcar compatibilidad no verificada.
7. Revisar/aceptar por hash; la aceptacion no genera ni publica codigo.
8. En un hito/accion posterior, contrastar el repositorio enlazado y usar workspace privado.

## QA

- Unitarias de URL, OAuth, cliente, sanitizacion, tokens y propuesta.
- Transporte Figma falso; cero DNS o cuenta real.
- Smoke API/DB con diseño sintetico inyectado por transporte local de prueba.
- Migracion 0001–0007 desde base vacia y limpieza de estados temporales.

## Limites verificables

- Sin tema local no existe comparacion visual de storefront ni compatibilidad certificada.
- Sin cuenta real no se valida acceso, plan, rate limit efectivo ni variables Enterprise.
- La implementacion real de un diseño debe obtener contexto de alta fidelidad y captura, descargar cada asset estatico y ejecutar QA visual.

## Reversion

Las tablas y rutas 007 son independientes. Eliminar una conexion borra tokens y
estados locales; eliminar una inspeccion borra su propuesta. No hay efecto remoto
que revertir porque todas las operaciones Figma y Tiendanube del hito son lectura.
