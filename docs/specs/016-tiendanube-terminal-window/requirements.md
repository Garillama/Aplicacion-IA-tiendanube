# Hito 016 — ventana TIENDANUBE CLI

## Objetivo

Separar el entorno Tiendanube de la ventana principal y convertirlo en un
explorador tipo terminal para tiendas, plantillas y comandos del tema.

## Requisitos

- La ventana principal solo muestra el selector de plataforma.
- Al elegir Tiendanube se oculta la principal y se abre una ventana dedicada.
- La ventana dedicada comprueba el CLI y actualiza tiendas al iniciar.
- El flujo visible es tiendas autorizadas → plantillas → workspace.
- Pull, fork y watch conservan validaciones y confirmaciones existentes.
- La entrada de token permanece protegida y su ruido enmascarado no llena el log.
- Cerrar o volver desde la terminal restaura la ventana principal.
- Shopify permanece visible y deshabilitado.

## Fuera de alcance

- Instalar actualizaciones del CLI sin autorizacion.
- Publicar temas o modificar una tienda.
- Implementar el flujo FTP para temas clasicos.
