# Aplicacion IA Tiendanube

Aplicacion local de orquestacion de agentes para trabajar con Tiendanube, SEO,
rendimiento, Figma, Google Search Console y reportes. El proyecto no publica una
API en Internet y no sincroniza credenciales entre dispositivos.

## Politica local

- La API escucha exclusivamente en `127.0.0.1` desde la computadora anfitriona.
- PostgreSQL y Redis solo existen en una red interna de Docker.
- `.env.local`, datos, artefactos y credenciales estan excluidos de Git.
- Los secretos se cifran con AES-256-GCM y se ligan a la conexion local.
- La exportacion de configuracion omite secretos y exige reconectar en otro equipo.
- Ninguna accion publica una tienda Tiendanube automaticamente.

## Requisitos

- Docker con Docker Compose.
- Node.js 24 o posterior.
- pnpm 9.

## Inicio local

```bash
pnpm install
pnpm local:init
pnpm dev:up
```

Estado basico:

```bash
curl http://127.0.0.1:4310/health
```

Las rutas `/v1/*` requieren el encabezado `x-local-session-token` con el valor
generado en `.env.local`. La interfaz de escritorio lo recibira por IPC y no lo
guardara en almacenamiento web.

Para detener el entorno:

```bash
pnpm dev:down
```

## Proyectos locales

`pnpm local:init` configura inicialmente `PROJECTS_ROOT_HOST` con la carpeta
superior al repositorio de la aplicacion. Puedes cambiarla en `.env.local` para
abarcar la carpeta donde conservas tus repositorios. Al modificarla, recrea la
API con `pnpm dev:up`.

La raiz se monta como `/workspace` en modo de solo lectura. El backend guarda
solamente la ruta relativa a esa raiz y la exportacion portable omite todas las
rutas locales. En otra computadora se debe seleccionar nuevamente la carpeta.

La inspeccion del repositorio registrado usa comandos de solo lectura, sin shell
y con locks opcionales desactivados. Las operaciones de escritura descritas a
continuacion suceden exclusivamente dentro de copias privadas.

## Workspaces aislados

Las tareas que modifican codigo no trabajan sobre el repositorio registrado. La
API crea un espejo y un worktree privados en el volumen `workspaces_data`, con
una rama `ia/<id-corto>` y un SHA base inmutable.

El ciclo de revision es:

```text
active -> review -> approved -> committed -> pushed -> cleaned
```

- Cada workspace declara una lista exacta de archivos permitidos.
- `submit` prepara el diff y calcula un SHA-256 de su representacion binaria.
- `approve` acepta solamente ese hash.
- `commit` recalcula el hash; cualquier cambio posterior invalida la aprobacion.
- `push` es una accion separada y publica solo la rama privada, nunca hace merge.
- Un error de push conserva el commit para permitir reintento.
- La limpieza elimina solo el directorio privado derivado del UUID.

El contenedor no recibe credenciales Git del anfitrion. Los remotos privados que
requieran autenticacion se conectaran mediante un flujo local especifico en un
hito posterior.

## Orquestacion local

La API permite registrar perfiles neutrales `mock` y `openai`, crear planes DAG
de hasta 50 pasos y asignar un agente y proveedor distinto a cada paso. El motor
conserva dependencias, intentos, uso de tokens, salidas y eventos en PostgreSQL;
BullMQ ejecuta los runs en el worker local.

- Una `idempotencyKey` reutilizada devuelve el mismo run.
- Cada agente solo puede recibir las herramientas declaradas en el catalogo.
- Las herramientas de escritura privada fuerzan un gate de aprobacion.
- Los pasos admiten reintentos, timeout de hasta 10 minutos y cancelacion activa.
- Un plan puede exigir revision independiente antes de continuar.
- Los perfiles no aceptan secretos dentro de `config`; deben referenciar una
  conexion local cifrada.

El proveedor `mock` es ejecutable y determinista para desarrollo y QA. Los
perfiles OpenAI ya se pueden registrar, pero su invocacion permanece desactivada
hasta conectar una credencial local y autorizar una prueba externa. No se hace
ninguna llamada a servicios de IA durante el smoke test.

## Servicios

- `api`: configuracion, conexiones, catalogo, tareas y exportacion segura.
- `worker`: procesa tareas y DAGs en segundo plano con timeout predeterminado de 10 minutos.
- `db`: PostgreSQL para estado persistente local.
- `redis`: cola y coordinacion temporal.

Solo `api` publica un puerto, enlazado a `127.0.0.1:4310`. PostgreSQL, Redis y el
worker permanecen en la red interna sin puertos publicados. La API tambien usa
un puente local para hacer efectivo el enlace al loopback del anfitrion. Los
conectores que necesiten salida a Internet se habilitaran de forma explicita y
con permisos por herramienta en una fase posterior.

## Estado del producto

La base implementa infraestructura local, catalogo de conectores/agentes/herramientas,
almacenamiento cifrado de secretos, exportacion sin credenciales, proyectos Git,
worktrees privados y un motor DAG con perfiles de proveedor, permisos, revision,
presupuestos, reintentos, cancelacion y eventos. Los adaptadores OAuth/API de
Tiendanube, Search Console, Figma y Ubersuggest, asi como la ejecucion real de
OpenAI, todavia no realizan operaciones externas.

