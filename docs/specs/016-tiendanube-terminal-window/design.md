# Diseño

La ventana `main` invoca comandos Tauri para crear una segunda
`WebviewWindow` etiquetada `tiendanube-cli`. La ventana principal se oculta,
pero permanece viva para conservar el proceso. Un evento nativo de destruccion
restaura y enfoca `main`.

La segunda ventana carga `index.html?view=tiendanube`. React detecta esa vista
y omite shell, barra lateral y selector general. La terminal contiene:

1. barra de estado y version CLI;
2. carpeta base y comandos de cuenta;
3. tiendas autorizadas;
4. plantillas de la tienda seleccionada;
5. acciones y ruta de la plantilla;
6. salida acotada de la sesion CLI.

No se agregan plugins de shell ni permisos remotos. Ambas ventanas usan los
mismos comandos Tauri locales y el mismo estado nativo de sesiones.
