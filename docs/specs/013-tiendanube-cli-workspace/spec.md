# Especificacion 013 — Workspace Tiendanube CLI

Estado: implementacion activa

## Problema

La aplicacion registra repositorios y tiendas, pero todavia no reproduce el flujo
oficial que Tiendanube muestra para desarrollar un tema: instalar el CLI,
autorizar la tienda, descargar por Theme ID, hacer fork e iniciar watch.

## Requisitos

- RF-1301: Tiendanube es la unica plataforma activa; Shopify permanece visible
  y deshabilitado como `Proximamente`.
- RF-1302: detectar `tiendanube` en el dispositivo y mostrar su version.
- RF-1303: ejecutar sin shell y desde una carpeta validada los comandos
  `theme authorize`, `theme pull --theme-id`, `theme fork` y `theme watch`.
- RF-1304: mostrar salida real en una terminal con encabezado azul
  `TIENDANUBE CLI`, tienda, Theme ID, ruta y estado del proceso.
- RF-1305: enviar el token de autorizacion directamente al stdin del CLI, sin
  guardarlo ni reflejarlo en logs, React, base de datos o reportes.
- RF-1306: exigir confirmacion visible antes de fork y watch; permitir detener
  watch desde la interfaz.
- RF-1307: mantener foco visible, controles semanticos, estados de carga/error,
  log anunciado y layout responsive.

## Exclusiones

- Shopify CLI y autenticacion Shopify.
- Instalacion automatica de paquetes globales.
- Publicar o eliminar temas.
- Ejecutar comandos arbitrarios, shell o rutas fuera de `PROJECTS_ROOT_HOST`.
- Persistencia del token o sincronizacion entre dispositivos.

## Criterios de aceptacion

- Pruebas React cubren Shopify deshabilitado, marca azul, flujo pull y
  confirmacion de watch.
- Pruebas Rust cubren Theme ID, limpieza ANSI y restricciones de entrada.
- `pnpm check`, `pnpm test`, build y smoke local aprobados.

