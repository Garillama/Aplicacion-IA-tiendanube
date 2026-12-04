# Hito 017 — Estudio de agentes Tiendanube

## Objetivo

Convertir la ventana independiente de Tiendanube en un espacio de trabajo tipo
IDE donde una tienda y una plantilla aporten contexto directo a los agentes.

## Requisitos

- Abrir el modo Agentes por defecto y conservar acceso a la CLI clasica.
- Mostrar tiendas autorizadas, plantillas y ejecuciones recientes en el explorador.
- Preparar automaticamente un workspace aislado por alias y Theme ID.
- Enviar tareas al orquestador real con tienda, plantilla, Theme ID y ruta local.
- Aplicar timeout de 10 minutos y revision independiente.
- Inspeccionar archivos locales sin mostrar enlaces simbolicos, credenciales,
  archivos ocultos, `.nuvem`, `.git` ni `node_modules`.
- No iniciar `watch`, publicar ni modificar la tienda desde el estudio.
- Mantener una interfaz utilizable en ventanas de escritorio y tamaños reducidos.

## Fuera de alcance

- Editor de codigo integrado.
- Streaming de respuestas del agente.
- Publicacion o sincronizacion automatica de una plantilla.
- Shopify, que permanece deshabilitado.
