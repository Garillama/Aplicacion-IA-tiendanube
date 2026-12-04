# Hito 019 — Consentimiento de agentes CLI locales

## Objetivo

Permitir que el propietario autorice Codex, Claude Code y Antigravity desde la
aplicación usando exclusivamente los runtimes y almacenes de credenciales
oficiales instalados en el dispositivo.

## Requisitos

- Detectar `codex`, `claude` y `agy` desde el `PATH` del host.
- Mostrar versión instalada y estado de autenticación sin exponer identidad,
  correo, organización, tokens ni rutas privadas.
- Pedir consentimiento explícito antes de permitir el uso de cada agente.
- Ejecutar los comandos oficiales de login sin shell ni interpolación.
- Mostrar salida y permitir entrada en una terminal de autenticación acotada.
- Permitir cancelar el login y revocar el permiso de la aplicación.
- Revocar el permiso no debe cerrar la sesión oficial del proveedor.
- No equiparar autenticación con autorización para publicar una tienda o aprobar
  comandos futuros.

## Comandos autorizados

- Codex: `codex login --device-auth`; estado con `codex login status`.
- Claude Code: `claude auth login`; estado con `claude auth status`.
- Antigravity: `agy acp --login`; estado mediante inventario oficial `agy models`.

## Fuera de alcance

- Copiar o administrar tokens nativos de los proveedores.
- Ejecutar conversaciones persistentes dentro de la aplicación.
- Autoaprobar permisos de archivos, comandos, red o publicación.
- Compartir una autenticación entre dispositivos.
