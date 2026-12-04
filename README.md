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
- Node.js 24 o posterior; el selector multi-tienda del CLI requiere 24.22.1 o posterior.
- pnpm 9.
- Tiendanube CLI 3 o posterior para alias, tiendas y plantillas.
- Para la ventana nativa: Rust estable y los requisitos de Tauri 2 para el
  sistema operativo. En Linux se necesita WebKitGTK 4.1.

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

## Interfaz de escritorio

La interfaz vive en `apps/desktop` y usa React, TypeScript, Vite y Tauri 2. Con
el backend Docker activo, inicia la ventana local con:

```bash
pnpm desktop:dev
```

Tauri lee `.env.local` desde Rust y agrega la sesion al reenviar solicitudes a
`127.0.0.1`. El frontend nunca recibe el token, no usa `localStorage` ni
`sessionStorage` y no tiene permisos de shell o filesystem. Si el archivo esta
en otra ubicacion, se puede indicar solo al proceso nativo mediante
`IA_TIENDANUBE_ENV_FILE=/ruta/privada/.env.local`.

La aplicacion incluye Resumen, Trabajo, Proyectos, Conexiones, Agentes,
Reportes y Recuperacion. Crear una tarea usa 10 minutos por defecto. Aprobar un
workspace vuelve a comprobar el hash del diff y no hace commit ni push; esas
operaciones siguen separadas.

En **Proyectos** puedes abrir el Portal Partner, entrar por SSO a una tienda y
autorizarla con `tiendanube auth login`. La aplicacion obtiene los alias locales
con `auth list --json`, carga las plantillas con `theme list --json --alias` y
crea una carpeta separada por tienda y Theme ID antes de ejecutar `pull`. La
cuenta Partner no entrega acceso API global: cada tienda se autoriza una vez en
cada dispositivo. Si Tauri no hereda el mismo `PATH` que tu terminal, configura
`TIENDANUBE_CLI_BIN` en `.env.local` con la ruta absoluta del CLI 3.

`pnpm desktop:preview` sirve solamente los recursos web. Como el navegador no
tiene el puente Tauri, mostrara el estado seguro de backend no disponible y no
se le debe proporcionar el token para evitar esa proteccion.

Diagnostico local sin imprimir secretos:

```bash
pnpm local:doctor
```

Los lanzadores `scripts/install-local.sh` y `scripts/install-local.ps1`
comprueban Node, pnpm y Docker, instalan las dependencias del repositorio,
inicializan `.env.local` solo si falta y levantan Compose. No descargan ni
instalan herramientas del sistema. El flujo completo esta en
[`docs/RECOVERY.md`](docs/RECOVERY.md).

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

## Conexion Tiendanube

Tiendanube se conecta por dispositivo mediante token manual o el flujo OAuth de
una aplicacion Partner. El token y el `clientSecret` se cifran localmente; la
configuracion exportable conserva solo el ID de tienda, identificacion de la app,
scopes conocidos y la obligacion de reconectar.

El adaptador usa exclusivamente la Admin API estable `2025-03`, exige un
`User-Agent` con contacto y permite lecturas tipadas de tienda, productos,
categorias, clientes, pedidos y paginas. Los filtros, IDs y enlaces de paginacion
se validan contra allowlists; `429` y errores temporales se reintentan de forma
acotada.

Las cargas completas se ejecutan en una cola separada con timeout de 10 minutos.
PostgreSQL guarda conteos, paginas, checkpoint y rate limit, pero no conserva los
cuerpos de clientes ni pedidos. Los webhooks entrantes permanecen deshabilitados
porque Tiendanube exige HTTPS publico y esta aplicacion solo escucha en localhost.

Los cambios de productos, categorias o paginas siguen este ciclo:

```text
review -> approved -> executing -> completed
```

Editar una propuesta invalida su aprobacion. Ejecutarla es una accion separada,
requiere una conexion previamente validada y deja una auditoria reducida. El
contexto de tema combina `current_theme` de la tienda con la inspeccion del
proyecto Git local vinculado; no publica ni sincroniza archivos del tema.

## SEO, Search Console y Ubersuggest

El motor SEO local crea inventarios desde URLs manuales y sitemaps autorizados,
deduplica por URL normalizada y clasifica paginas como `indexar`, `no_indexar`,
`corregir` o `revisar`. Examina estado HTTP aportado, title, description,
headings, canonical, robots y tipos JSON-LD sin ejecutar el HTML. Una
recomendacion local no afirma que Google haya indexado una pagina: ese estado
solo cambia a evidencia `verified_by_tool` al adjuntar una inspeccion fechada de
Search Console.

Google Search Console se conecta por OAuth 2.0 loopback con PKCE y el scope
readonly. El adaptador permite listar propiedades y sitemaps, consultar Search
Analytics e inspeccionar URLs. No usa la Indexing API para productos, categorias
ni paginas ecommerce y no solicita indexacion automaticamente.

Ubersuggest usa exclusivamente su endpoint MCP oficial con OAuth, descubre las
herramientas disponibles y expone una allowlist de consultas de lectura. El
token se recibe desde un cliente MCP capaz de completar OAuth y se cifra solo en
este dispositivo; no se aceptan API keys ni scraping. Los resultados externos se
guardan con procedencia y como datos que requieren verificacion, listos para los
reportes del hito 009.

## Figma a Tiendanube

Figma se conecta por token personal o por OAuth 2 con PKCE. En ambos casos las
credenciales se cifran localmente y deben volver a configurarse en otro equipo.
El modo OAuth usa `file_content:read`; la lectura de variables es opcional porque
requiere `file_variables:read` y disponibilidad Enterprise. El modo de token
personal usa el encabezado oficial `X-Figma-Token`.

Una inspeccion recibe la URL HTTPS de un archivo o nodo en `www.figma.com`. Para
un nodo solicita conjuntamente su arbol y un render PNG, elimina plugin data y
propiedades no necesarias, limita profundidad/cantidad/texto y registra tokens
observados, componentes y referencias de assets. La URL temporal del render se
devuelve para revision pero no se guarda como un asset definitivo.

La propuesta prioriza secciones y bloques nativos Ipanema y separa section,
blocks, settings, preset, template JSON y archivos candidatos. Siempre nace como
`proposal_unverified`: aprobar su hash no modifica archivos, Figma ni la tienda.
Antes de implementar un diseño real se debe contrastar el tema actual, descargar
y verificar cada asset, renderizar el storefront y compararlo con la captura.

## Rendimiento y calidad

El motor local recibe evidencia normalizada de campo, laboratorio, red,
accesibilidad y viewports. Separa INP de campo de TBT de laboratorio, evalua Core
Web Vitals, resume cascadas, iniciadores, bytes, terceros y tipos de recurso, y
detecta solicitudes repetidas mediante huellas privadas. Los hallazgos de
recursos bloqueantes, LCP lazy o imagenes sobredimensionadas solo se generan
cuando la entrada contiene mediciones observadas que los sustentan.

Las URLs persistidas conservan origen, ruta y nombres de parametros, nunca sus
valores. Tampoco se aceptan HAR crudos, headers, cookies, cuerpos ni fragmentos
HTML. Accesibilidad combina reglas automatizadas reducidas con controles
manuales de teclado, foco, zoom, reflow, target y reduced motion; su resultado no
es una certificacion WCAG. Responsive se basa en viewports renderizados y admite
excepciones justificadas para contenido bidimensional.

Las comparaciones antes/despues exigen la misma URL privada, dispositivo,
viewport, red, cache, fuente y numero de runs. Sus deltas son evidencia medida
bajo un perfil equivalente, no prueba de causalidad. Este hito ingiere y analiza
evidencia: la captura real con navegador y una tienda requiere configurar y
autorizar ese entorno por separado.

## Reportes y artefactos

Los reportes locales pueden tomar como fuente una tarea, auditoria SEO,
auditoria de calidad, workspace Git, orquestacion, inspeccion Figma o propuesta
Tiendanube. Cada fuente se reduce mediante una proyeccion permitida: se conservan
estado, conteos, metricas, decisiones, hashes y limitaciones, pero se omiten
prompts, respuestas arbitrarias, payloads comerciales, HTML, solicitudes de red,
tokens y evidencia externa cruda.

Cada reporte produce JSON, Markdown y HTML estatico bajo
`ARTIFACTS_DIR/reports/<uuid>`. El manifiesto registra MIME, bytes y SHA-256; las
descargas requieren la sesion local y validan que la ruta permanezca dentro del
almacenamiento privado. El HTML escapa contenido, no carga scripts ni recursos
remotos y aplica una politica CSP. El borrado elimina solo el directorio derivado
del UUID y su metadata. PDF, enlaces publicos y almacenamiento cloud quedan fuera
de este hito.

## Servicios

- `api`: configuracion, conexiones, catalogo, tareas y exportacion segura.
- `worker`: procesa tareas y DAGs en segundo plano con timeout predeterminado de 10 minutos.
- `db`: PostgreSQL para estado persistente local.
- `redis`: cola y coordinacion temporal.

Solo `api` publica un puerto, enlazado a `127.0.0.1:4310`. PostgreSQL, Redis y el
worker permanecen en la red interna sin puertos publicados. La API tambien usa
un puente local para hacer efectivo el enlace al loopback del anfitrion. Los
conectores con salida a Internet usan hosts fijos, permisos por herramienta y
solo se ejecutan al conectar una cuenta local.

## Portabilidad y recuperacion

`pnpm local:portable export --output archivo.json` crea un paquete versionado
sin secretos, IDs del dispositivo ni rutas personales. Al restaurarlo, las
conexiones nacen desconectadas, los perfiles deshabilitados y los proyectos
quedan pendientes de volver a seleccionar. El hash semantico hace idempotente
una importacion aunque cambie la fecha de exportacion.

`pnpm local:portable backup --output archivo.backup.json` cifra ese mismo
paquete con scrypt y AES-256-GCM. La frase se solicita de forma interactiva o se
lee desde un archivo privado; nunca se acepta como argumento. Esta copia no es
un dump de la base y no transporta credenciales, worktrees, Redis o sesiones.
Cada dispositivo debe reconectar Tiendanube, Search Console, Ubersuggest, Figma
y proveedores de IA.

## Estado del producto

La base implementa infraestructura local, secretos cifrados, proyectos/worktrees
Git, orquestacion DAG, Tiendanube, auditoria SEO, Search Console readonly, el
puerto MCP oficial de Ubersuggest, contexto Figma para propuestas Ipanema, el
motor de rendimiento y calidad, reportes verificables y recuperacion portable
sin secretos, ademas de la interfaz React y su shell Tauri local. Las operaciones
reales solo ocurren cuando el usuario conecta sus cuentas; el QA no usa
credenciales ni modifica servicios externos. El binario Tauri esta verificado en
Linux; la ejecucion real de OpenAI sigue pendiente.

