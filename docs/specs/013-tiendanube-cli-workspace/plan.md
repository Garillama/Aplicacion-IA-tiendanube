# Plan 013 — Workspace Tiendanube CLI

## Arquitectura

- El frontend usa un adaptador `TiendanubeCliClient`, sustituible en pruebas.
- Tauri ejecuta el binario del dispositivo con `std::process::Command`, argv
  permitido y `current_dir` canonico dentro de la raiz autorizada.
- Cada proceso tiene sesion efimera, stdout/stderr acotados, entrada interactiva
  sin saltos de linea, polling y cierre exclusivo de `watch`.
- React representa los cinco pasos oficiales y conserva el resto de proyectos
  registrados. La terminal aplica identidad azul sin modificar la salida del CLI.

## Seguridad y riesgos

- No se usa shell ni se aceptan argumentos libres.
- El token no se registra; se borra del estado del formulario al enviarlo.
- `fork` cambia estado remoto y `watch` puede subir cada guardado: ambos requieren
  confirmacion humana y watch ofrece detener.
- La carpeta debe existir y pertenecer a `PROJECTS_ROOT_HOST`; la seleccion
  nativa de carpetas queda para una iteracion posterior.
- Al cerrar la aplicacion, el estado Tauri intenta terminar y esperar todos los
  procesos hijos activos para no dejar un `watch` huerfano.

## Reversion

Retirar los comandos Tauri, el adaptador y la vista guiada restaura la pantalla
de proyectos anterior. No hay migracion ni datos persistentes nuevos.

