# Estado y continuidad

Actualizado: 2026-12-02

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: 012 (endurecimiento tras auditoria); implementado, pendiente de revision, commit y push.
- Estado: interfaz React y shell Tauri compilados y verificados en Linux.
- Rama: `main`, siguiendo `origin/main`.
- Ultimo punto verificado: check, 70 pruebas backend + 5 desktop + 3 Rust, build
  web y release Tauri, smoke Docker, nueve contratos HTTP 200, arranque grafico
  real y QA visual Firefox en 1360×850 y 360×800. El frontend no almacena
  secretos; el puente Rust limita metodo, ruta, tamano y destino loopback. QA no
  uso cuentas, tiendas ni publicacion.
- Tarea activa: 012 — tres hallazgos High corregidos en el arbol de trabajo (sin commit): WorkView sobre `/v1/orchestration-runs` con revision de diff previa a aprobar, lock de migraciones y cota de iteraciones derivada. Verificado con `pnpm check`, `pnpm test` (80 backend, 7 desktop, 3 Rust) y `pnpm smoke` contra API, worker, PostgreSQL y Redis reconstruidos (23 comprobaciones).
- Siguiente accion exacta: confirmar, hacer commit y push del hito 012; despues elegir el siguiente flujo funcional desde la interfaz
  o preparar un instalador Linux cuando el propietario lo solicite.
- Bloqueos: ninguno.
- Ultimo commit funcional remoto: `8408b4d`.

## Hoja de ruta

### 000 — Gobierno SDD

- [x] Definir flujo SDD y estados de tareas.
- [x] Crear registro persistente de continuidad.
- [ ] Aplicar la plantilla SDD a cada hito futuro.

### 001 — Base local y privacidad

- [x] Monolito modular TypeScript con API y worker.
- [x] PostgreSQL y Redis en red interna de Docker.
- [x] API enlazada exclusivamente a `127.0.0.1`.
- [x] Sesion local y cifrado de secretos.
- [x] Tareas con timeout predeterminado de 10 minutos.
- [x] Exportacion de configuracion sin credenciales.
- [x] Compilacion, pruebas y smoke test en Docker.
- [x] Commit y push de cierre (`cd60ebd`).

### 002 — Proyectos locales y estado Git

- [x] Registro de proyectos locales con rutas por dispositivo.
- [x] Validacion de repositorios y remotos Git.
- [x] Estado, rama y cambios sin mutar el repositorio.
- [x] Exportacion sin rutas personales.
- [x] Pruebas con repositorios temporales.

### 003 — Git, worktrees y aislamiento

- [x] Registro de proyectos locales.
- [x] Inspeccion de estado Git sin alterar cambios ajenos.
- [x] Rama y worktree por tarea.
- [x] Snapshots, diff, commit y push revisables.
- [x] Politicas de permisos y reversion.

### 004 — Orquestacion y proveedores de IA

- [x] Registro neutral de proveedores/modelos.
- [x] Agentes, capacidades y herramientas permitidas.
- [x] DAG de tareas, dependencias y supervision.
- [x] Reintentos, cancelacion, timeout e idempotencia.
- [x] Revision independiente y aprobaciones humanas.
- [x] Presupuestos y limites de uso.

### 005 — Tiendanube

- [x] Conexion local por token para desarrollo.
- [x] OAuth local condicionado a credenciales y callback de Partner.
- [x] Inventario de capacidades, scopes, filtros y riesgos.
- [x] Lectura de tienda, productos/variantes, categorias, clientes, pedidos y paginas.
- [x] Sincronizacion local controlada; sin receptor de webhooks publico.
- [x] Escrituras de productos/categorias/paginas con aprobacion y auditoria.
- [x] Contexto `current_theme` vinculado al proyecto local.
- [ ] Constructor visual de secciones; continua en el hito 007 con Figma.

### 006 — SEO, Google Search Console y Ubersuggest

- [x] OAuth local de Google Search Console con PKCE readonly.
- [x] Search Analytics, sitios, sitemaps e inspeccion de URLs.
- [x] Inventario de URLs aportadas por Tiendanube/sitemap/rastreo local.
- [x] Clasificacion `indexar`, `no_indexar`, `corregir`, `revisar`.
- [x] Deteccion de busquedas, filtros, parametros y duplicados.
- [x] MCP OAuth oficial de Ubersuggest con handoff local de sesion.
- [x] Auditoria de headings, metadata, canonicals y Schema.org.

### 007 — Figma a Tiendanube

- [x] Conexion local Figma por token manual u OAuth PKCE.
- [x] Campo y parser seguro de URL de archivo/nodo.
- [x] Extraccion acotada de estructura, recursos y tokens observados.
- [x] Propuesta Ipanema revisable; compatibilidad pendiente hasta contrastar tema.
- [x] Captura objetivo y contrato de comparacion/QA; ejecucion real al conectar diseño y tema.

### 008 — Rendimiento y calidad

- [x] Rastreo y cascada de red sobre evidencia normalizada.
- [x] Deteccion de solicitudes duplicadas con huellas privadas.
- [x] Imagenes, fuentes, CSS, JavaScript y terceros.
- [x] Accesibilidad y responsive sin certificacion automatica.
- [x] Comparaciones antes/despues con perfiles equivalentes.

### 009 — Reportes y artefactos

- [x] Modelo de evidencia y procedencia.
- [x] Reportes por tarea, SEO, rendimiento y cambios.
- [x] Markdown, JSON y HTML; PDF diferido.
- [x] Vinculos a archivos, pruebas, commits y decisiones.
- [x] Exportacion local sin secretos.

### 010 — Empaquetado y recuperacion

- [x] Lanzadores locales revisables para POSIX y PowerShell.
- [x] Inicializacion segura por dispositivo.
- [x] Exportar/importar configuracion no sensible.
- [x] Copias de seguridad portables cifradas opcionales.
- [x] Procedimiento documentado de reconexion completa.

### 011 — Interfaz de escritorio

- [x] Shell Tauri + React + TypeScript.
- [x] Selector de proyectos y tiendas.
- [x] Workspace de tareas/chat.
- [x] Panel de agentes, eventos, permisos y conexiones.
- [x] Diff, aprobacion y reportes.

### 012 — Endurecimiento tras auditoria

- [x] WorkView sobre `/v1/orchestration-runs` y diff real antes de aprobar.
- [x] Advisory lock de sesion en `runMigrations`.
- [x] Cota de iteraciones derivada (50 pasos x 5 intentos).
- [ ] Revision, commit y push del coordinador.
- [x] Smoke Docker con PostgreSQL real y arranque conjunto de API/worker.
- [ ] Repetir la carrera sobre una base completamente vacia; detalle/aprobacion por paso en la UI.

## Decisiones vigentes

- Aplicacion local-first; no hay backend publico.
- Docker se usa para API, worker, PostgreSQL y Redis.
- Solo la API se enlaza al anfitrion y lo hace en `127.0.0.1`.
- PostgreSQL y Redis no publican puertos.
- Las credenciales nunca se incluyen en Git ni exportaciones.
- Un dispositivo nuevo requiere volver a autenticar todas las conexiones.
- Las operaciones externas de escritura requieren permisos y aprobacion explicitos.

