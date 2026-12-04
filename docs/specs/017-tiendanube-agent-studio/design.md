# Diseño

La ventana usa cinco regiones: barra superior, explorador de tiendas y plantillas,
conversacion central, inspector de archivos y barra de estado. El modo CLI clasica
reutiliza el flujo ya verificado del hito 016.

La seleccion inicial del primer alias y tema disponible prepara una ruta
`<workspace>/<alias>/theme-<id>`. Tauri valida que la ruta permanezca dentro de la
raiz configurada y devuelve como maximo 600 entradas a ocho niveles. El listado
es solo lectura y excluye rutas privadas y enlaces simbolicos.

El compositor crea una ejecucion en `/v1/orchestration-runs`. El prompt incorpora
el contexto seleccionado y la prohibicion de publicar o iniciar watch sin una
autorizacion independiente. La interfaz muestra un acuse real de envio; no simula
una respuesta del modelo.

En anchos menores se prioriza la conversacion y se ocultan paneles auxiliares. La
CLI clasica sigue disponible desde la barra superior para descargar, bifurcar o
vigilar una plantilla mediante sus confirmaciones existentes.
