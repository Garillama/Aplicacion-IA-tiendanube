# Plan 011 — Interfaz de escritorio

## Arquitectura

- `apps/desktop`: SPA React + TypeScript compilada por Vite.
- `src-tauri`: shell Tauri 2 con una ventana y capacidades minimas.
- `api_request`: comando Rust que resuelve la configuracion local, anade la
  sesion en el proceso nativo y reenvia JSON solo a la API loopback.
- Adaptador TypeScript inyectable para que componentes y pruebas no conozcan el
  token ni dependan directamente de Tauri.
- Dashboard de siete vistas con estado compartido efimero y cargas paralelas.

## Contrato de seguridad

1. Resolver `.env.local` mediante `IA_TIENDANUBE_ENV_FILE`, directorio actual o
   ruta de desarrollo conocida; validar archivo regular y permisos en Unix.
2. Aceptar solo `GET`, `POST`, `PATCH` y `DELETE`, rutas `/v1/*` sin query de
   control, host `127.0.0.1` y puerto numerico local.
3. Limitar solicitud y respuesta; enviar `x-local-session` desde Rust.
4. Devolver estado y JSON sanitizado, nunca cabeceras ni secretos.
5. Mantener capacidades Tauri vacias salvo los comandos propios registrados.

## Experiencia

- Sidebar adaptable con selector de contexto y estado local.
- Resumen con metricas reales y proximas acciones.
- Trabajo con compositor de tarea, lista de ejecuciones y avisos de aprobacion.
- Proyectos, conexiones, agentes, reportes y recuperacion con estados vacios y
  errores accionables.
- Sin imagenes decorativas: iconografia SVG local y CSS reducen peso y evitan
  dependencias externas.

## QA

- Pruebas unitarias del cliente, normalizacion y componentes clave en DOM.
- TypeScript estricto, ESLint no incorporado para no duplicar `tsc` en este
  hito; reglas de accesibilidad cubiertas por estructura y pruebas dirigidas.
- Build Vite y suite completa del monorepo.
- `cargo fmt --check`, pruebas Rust del validador y `cargo check` cuando las
  librerias WebKitGTK del anfitrion esten disponibles.
- Revision estatica de secretos, almacenamiento web, foco, responsive y reduced
  motion; QA visual real queda condicionado a WebKitGTK/navegador disponible.

## Riesgos y mitigaciones

- Backend apagado: vista de desconexion con instruccion local, sin reintentos
  agresivos.
- Contratos heterogeneos: normalizadores tolerantes y estados vacios; no se
  inventan campos.
- Frontend comprometido: comandos estrechos, sin shell/fs y API solo loopback.
- Dependencias nativas faltantes: documentar prerequisitos oficiales y conservar
  verificable el frontend sin instalarlos automaticamente.

## Reversion

Eliminar `apps/desktop`, restaurar scripts raiz y documentacion del hito. No se
modifican datos, migraciones, secretos ni contratos del backend.
