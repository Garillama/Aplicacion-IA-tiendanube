# Especificacion 014 — Tiendas Partner y plantillas

Estado: implementacion activa

## Problema

El workspace ejecuta comandos de una tienda, pero no permite descubrir las
tiendas ya autorizadas en el dispositivo ni elegir una de sus plantillas. El
Portal Partner ofrece acceso SSO al administrador, mientras que el CLI exige
una autorizacion independiente por tienda.

## Requisitos

- RF-1401: detectar si el CLI instalado soporta credenciales multi-tienda.
- RF-1402: abrir el Portal Partner mediante una URL fija y sin shell.
- RF-1403: conectar la tienda activa con `tiendanube auth login` y conservar la
  compatibilidad informativa con `theme authorize` en CLI anteriores.
- RF-1404: listar alias locales mediante `auth list --json --no-verify` sin
  devolver rutas de credenciales, tokens ni contrasenas al frontend.
- RF-1405: al seleccionar una tienda, listar todas sus plantillas con
  `theme list --json --alias` y mostrar publicada, borrador, tipo, version,
  fork y archivado cuando la fuente lo entregue.
- RF-1406: crear una carpeta separada y validada dentro de
  `PROJECTS_ROOT_HOST` para descargar una plantilla seleccionada.
- RF-1407: ejecutar pull, fork y watch con el alias y Theme ID seleccionados.
- RF-1408: mantener Shopify deshabilitado, terminal azul, estados vacios,
  errores inline, controles semanticos y layout responsive.

## Exclusiones

- Leer la contrasena o sesion de la cuenta Partner.
- Suponer que el login Partner autoriza automaticamente todas las tiendas.
- Copiar el archivo local de credenciales del CLI o exponer su ruta.
- Publicar, eliminar o convertir en productiva una plantilla.
- Descargar temas clasicos por FTP en esta iteracion.

## Criterios de aceptacion

- Pruebas Rust validan version, alias, JSON sanitizado y rutas de workspace.
- Pruebas React cubren CLI obsoleto, tiendas, plantillas y descarga seleccionada.
- `pnpm check`, `pnpm test`, builds y smoke local aprobados.

