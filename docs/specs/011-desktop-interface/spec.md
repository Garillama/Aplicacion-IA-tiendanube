# Especificacion 011 — Interfaz de escritorio

Estado: en implementacion

## Resultado esperado

La aplicacion dispone de una interfaz local de escritorio, inspirada en el flujo
de Orca, para consultar proyectos, tiendas, tareas, agentes, conexiones,
aprobaciones y reportes. La interfaz consume exclusivamente la API loopback por
medio de comandos Tauri; el token de sesion no se entrega al JavaScript ni se
guarda en almacenamiento web.

## Requisitos

- RF-1101: implementar un shell Tauri 2 con React, TypeScript y Vite.
- RF-1102: usar navegacion semantica y responsive para Resumen, Trabajo,
  Proyectos, Conexiones, Agentes, Reportes y Recuperacion.
- RF-1103: mostrar estado verificable del backend, privacidad local y errores de
  conexion sin inventar datos.
- RF-1104: listar proyectos y permitir seleccionar el contexto activo solo en
  memoria; no persistir rutas, tokens ni respuestas en almacenamiento web.
- RF-1105: mostrar conexiones por proveedor y su estado de reconexion, sin
  exponer configuracion sensible.
- RF-1106: listar perfiles de IA, ejecuciones de orquestacion y eventos
  disponibles con estados comprensibles.
- RF-1107: proporcionar un workspace de tareas con seleccion de proyecto,
  objetivo, timeout predeterminado de 10 minutos y modo de solo propuesta o
  ejecucion local.
- RF-1108: separar claramente acciones de lectura, propuesta y escritura; las
  operaciones que requieren aprobacion conservan el flujo del backend.
- RF-1109: listar reportes y artefactos con procedencia, estado y formatos
  disponibles.
- RF-1110: mostrar importaciones de recuperacion y proyectos pendientes de
  reseleccion sin transportar secretos.
- RF-1111: el puente nativo solo acepta metodos HTTP conocidos, rutas relativas
  `/v1/*`, cuerpo JSON limitado y destino loopback configurado localmente.
- RF-1112: el puente lee `.env.local` desde Rust, no devuelve el session token y
  redacta los errores antes de enviarlos al frontend.
- RF-1113: no habilitar plugins de shell, filesystem, navegador remoto ni APIs
  Tauri no requeridas.
- RF-1114: soportar teclado, foco visible, nombres accesibles, estado anunciado,
  objetivos tactiles de al menos 24 px, reflow a 320 px y movimiento reducido.
- RF-1115: cargar colecciones independientes en paralelo y evitar dependencias o
  renders innecesarios en el frontend.

## Criterios de aceptacion

1. La compilacion TypeScript y Vite termina sin errores y produce recursos
   estaticos para Tauri.
2. El frontend no contiene `localStorage`, `sessionStorage`, tokens, claves ni
   una URL de API publica.
3. El puente rechaza URL absoluta, traversal, ruta fuera de `/v1/`, metodo no
   permitido y cuerpo excesivo.
4. La pantalla distingue carga, datos vacios, backend no disponible y error de
   API; no sustituye respuestas fallidas por contenido ficticio.
5. Proyectos, conexiones, perfiles, ejecuciones, reportes y recuperacion se
   representan a partir de contratos reales del backend.
6. Crear una tarea usa timeout de 600 segundos por defecto y exige un objetivo y
   un proyecto cuando el contrato del backend lo requiera.
7. Navegacion, formulario, menu movil y actualizacion funcionan con teclado y
   tienen etiquetas y mensajes de estado accesibles.
8. Las pruebas de componentes, adaptador, validacion Rust disponible, check,
   build y pruebas existentes pasan.
9. Si el anfitrion no tiene WebKitGTK 4.1, el build binario queda documentado
   como bloqueo de entorno y no se instala software del sistema automaticamente.

## Fuera de alcance

- Publicar una tienda, aprobar automaticamente escrituras o omitir permisos.
- Incluir Docker, PostgreSQL o Redis dentro del binario Tauri.
- Guardar credenciales, ejecutar comandos arbitrarios o habilitar acceso remoto.
- Certificar instaladores en Windows/macOS o firmar binarios en este entorno.
- Sustituir las vistas especializadas de SEO, Figma y rendimiento; este hito
  entrega su punto de entrada y estado resumido.
