# Especificacion 004 — Orquestacion y proveedores de IA

Estado: completada

## Problema

La aplicacion necesita coordinar varios agentes y proveedores sin acoplar planes,
permisos, presupuestos ni tareas al formato de una API especifica.

## Resultado esperado

Un nucleo local registra perfiles de proveedor, valida planes DAG, ejecuta pasos
dependientes mediante workers, aplica permisos y presupuestos, pausa para
aprobacion humana, permite cancelar y conserva eventos/uso. Un proveedor mock
determinista certifica el flujo sin credenciales ni trafico externo.

## Contratos externos

- Los adaptadores implementan un puerto neutral `ModelProvider`.
- OpenAI se modela sobre Responses API y function calling estricto.
- La aplicacion, no el modelo, ejecuta herramientas y decide permisos.
- La cola local administra background, reintentos, timeout y cancelacion.
- Las credenciales siguen cifradas en conexiones locales y nunca se exportan.

## Requisitos funcionales

- RF-401: registrar perfiles `mock` y `openai` con modelo y conexion opcional.
- RF-402: listar proveedores/modelos sin devolver secretos.
- RF-403: registrar catalogo de agentes, capacidades y herramientas permitidas.
- RF-404: crear un run idempotente con objetivo, limites y pasos DAG.
- RF-405: rechazar ciclos, dependencias inexistentes y herramientas no permitidas.
- RF-406: permitir un proveedor distinto por paso.
- RF-407: ejecutar pasos listos respetando dependencias.
- RF-408: reintentar fallos hasta el limite del paso y conservar errores.
- RF-409: aplicar timeout por paso y cancelacion del run.
- RF-410: contabilizar tokens de entrada/salida y detener al exceder presupuesto.
- RF-411: pausar pasos marcados para aprobacion despues de generar su resultado.
- RF-412: aprobar o rechazar resultados y reanudar el DAG de forma idempotente.
- RF-413: exigir revisor distinto del agente revisado cuando se solicite revision.
- RF-414: conservar timeline de eventos y salidas estructuradas.

## Seguridad

- RS-401: los modelos solo reciben herramientas declaradas para el agente/paso.
- RS-402: ninguna herramienta de escritura se ejecuta sin aprobacion explicita.
- RS-403: los argumentos se validan contra contratos locales antes de ejecutar.
- RS-404: prompts/salidas no se interpolan en shell ni SQL.
- RS-405: API keys nunca aparecen en eventos, errores o respuestas.
- RS-406: un run cancelado no inicia nuevos pasos.
- RS-407: maximo 50 pasos, 20 dependencias por paso y limites positivos acotados.

## Exclusiones

- Login OAuth real de proveedores.
- Invocacion real a OpenAI durante QA.
- Herramientas Tiendanube, Figma, Search Console o Ubersuggest.
- Paralelismo distribuido y consejo dual.
- Interfaz grafica.
- Facturacion monetaria; solo uso de tokens y limites.

## Criterios de aceptacion

1. Un DAG valido ejecuta pasos en orden y combina salidas de dependencias.
2. Un ciclo o herramienta no autorizada se rechaza antes de persistir.
3. La misma idempotency key devuelve el mismo run.
4. Un paso con aprobacion pausa el run y solo continua tras aprobar.
5. Rechazo o cancelacion impiden ejecutar descendientes.
6. Timeout, reintento y presupuesto producen estados/errores estables.
7. Dos perfiles mock pueden representar agentes distintos en un mismo DAG.
8. Ningun secreto aparece en API, eventos, exportacion o logs.
9. Check, pruebas, build y smoke pasan sin llamadas externas.

