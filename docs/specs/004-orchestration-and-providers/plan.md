# Plan 004 — Orquestacion y proveedores de IA

## Componentes

- `provider_profiles`: configuracion neutral y referencia opcional a conexion.
- `orchestration_runs`: objetivo, estado, idempotencia, limites y uso acumulado.
- `orchestration_steps`: DAG, agente, proveedor, permisos, intentos y resultado.
- `orchestration_events`: timeline durable sin secretos.
- `ModelProvider`: puerto neutral de inferencia.
- `MockProvider`: respuestas deterministas, fallos y uso configurables para QA.
- `OrchestrationEngine`: validacion DAG, scheduling, presupuesto y gates.
- Cola BullMQ independiente para runs.

## Ejecucion

1. API valida plan, agentes, herramientas, limites y DAG.
2. Persiste run/pasos de forma transaccional bajo idempotency key.
3. Encola run y el worker toma pasos cuyas dependencias terminaron.
4. El proveedor devuelve salida y uso; se actualizan eventos y presupuesto.
5. Un paso con gate queda `waiting_approval`; aprobarlo reencola el run.
6. Fallos reintentables incrementan intentos; el limite falla el run.
7. Cancelar marca solicitud y el worker no inicia pasos nuevos.

## Adaptadores

- Mock: activo y probado en este hito.
- OpenAI: perfil y contrato preparados; conexion real queda deshabilitada hasta
  que exista una credencial local y una prueba explicitamente autorizada.
- Otros proveedores se agregan implementando el mismo puerto.

## Pruebas

- DAG lineal y ramificado.
- Ciclo, dependencia ausente y permisos invalidos.
- Idempotencia.
- Aprobacion/rechazo/cancelacion.
- Reintento, timeout y presupuesto.
- Dos proveedores/agentes mock.
- Smoke API-worker-DB sin red externa.

## Reversion

Un commit inverso retira motor/rutas/worker. Las tablas son independientes; una
migracion posterior puede retirarlas sin afectar proyectos o workspaces Git.

