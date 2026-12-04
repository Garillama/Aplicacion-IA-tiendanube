# Especificacion 015 — Rendimiento de Proyectos

Estado: implementacion activa

## Problema

Entrar en Proyectos ejecutaba en serie `--version`, otra vez `--version`,
`auth list` y finalmente `theme list`. Cada proceso Node tarda alrededor de un
segundo y los comandos Tauri eran sincronicos, por lo que la vista se percibia
lenta en cada entrada aunque los datos no hubieran cambiado.

## Requisitos

- RF-1501: eliminar la comprobacion duplicada de version.
- RF-1502: ejecutar consultas bloqueantes del CLI fuera del hilo de interfaz.
- RF-1503: precargar estado, tiendas y plantilla predeterminada al iniciar.
- RF-1504: deduplicar promesas simultaneas y reutilizar resultados al volver a
  Proyectos.
- RF-1505: conservar una actualizacion explicita que invalide tiendas y temas.
- RF-1506: no almacenar tokens, contrasenas ni contenido de plantillas en cache.

## Criterios de aceptacion

- La navegacion caliente no inicia nuevos procesos de status/stores/themes.
- Consultas simultaneas iguales producen una sola invocacion Tauri.
- Actualizar tiendas vuelve a consultar e invalida la cache de plantillas.
- Check, pruebas, build, smoke y release aprobados.

