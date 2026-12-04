# Estado y continuidad

Actualizado: 2026-12-04

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: 016 (ventana TIENDANUBE CLI).
- Estado: interfaz React y shell Tauri compilados y verificados en Linux.
- Rama: `main`, siguiendo `origin/main`.
- Ultimo punto verificado: `pnpm check`, 13 pruebas desktop + 11 Rust, build
  web/release Tauri y arranque grafico controlado. Tiendanube abre en una ventana
  dedicada, consulta CLI/tiendas al iniciar y restaura la principal al cerrarse.
- Tarea activa: verificar la ventana dedicada y continuar el QA conectado del
  selector Partner del hito 014.
- Siguiente accion exacta: abrir Tiendanube desde Proyectos, autorizar una tienda
  y comprobar la carga real de sus plantillas en la terminal independiente.
- Bloqueos: ninguno.
- Ultimo commit funcional remoto: `37f8ce3`.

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
- [x] Revision, commit y push del coordinador.
- [x] Smoke Docker con PostgreSQL real y arranque conjunto de API/worker.
- [ ] Repetir la carrera sobre una base completamente vacia; detalle/aprobacion por paso en la UI.

### 013 — Workspace Tiendanube CLI

- [x] Flujo guiado: instalar, autorizar, pull, fork y watch.
- [x] Terminal azul `TIENDANUBE CLI` con salida real y procesos sin shell.
- [x] Shopify visible y deshabilitado.
- [x] Confirmaciones antes de fork/watch y parada de watch.
- [ ] Selector nativo de carpeta y recuperacion de estado al reabrir.
- [x] Pruebas automatizadas, build release y smoke local.
- [ ] QA conectado a tienda, selector nativo y recuperacion de pasos.

### 014 — Tiendas Partner y plantillas

- [x] Contrastar Portal Partner, OAuth por tienda y CLI multi-tienda.
- [x] Listar alias locales sin exponer secretos.
- [x] Listar todas las plantillas de la tienda elegida.
- [x] Preparar carpeta separada y descargar la plantilla elegida.
- [x] Pruebas, build y revision local.
- [x] Commit y push de la implementacion local (`a4765bc`).
- [x] Corregir login para CLI 3.1 eliminando el argumento obsoleto `--default-browser`.
- [x] Mostrar errores nativos de ruta/CLI con instrucciones concretas en la interfaz.
- [ ] QA con una tienda autorizada por el propietario.

### 015 — Rendimiento de Proyectos

- [x] Medir e identificar waterfall y consulta de version duplicada.
- [x] Precargar y reutilizar tiendas/plantillas en memoria.
- [x] Mover comandos CLI bloqueantes fuera del hilo de interfaz.
- [x] Mantener refresh explicito con invalidacion.
- [x] Suite completa, build release y revision local.
- [x] Commit y push (`44d50aa`).

### 016 — Ventana TIENDANUBE CLI

- [x] Selector de plataforma en la ventana principal.
- [x] Ventana Tauri independiente con retorno seguro a la principal.
- [x] Explorador terminal de tiendas, plantillas y workspace.
- [x] Comprobacion inicial de CLI y actualizacion de tiendas.
- [x] Salida CLI acotada sin ruido repetitivo del token.
- [x] Entrada compatible con el prompt interactivo de `@clack/prompts`.
- [x] `pull`, `fork` y `watch` reciben siempre el Theme ID seleccionado.
- [x] `fork` no interactivo recibe `--yes` tras la confirmacion explicita de la UI.
- [x] Pull/fork/watch no interactivos avanzan solo tras confirmacion especifica en UI.
- [x] Workspace base automatico, bloqueado y persistente por dispositivo.
- [x] Pruebas React y compilacion TypeScript/Rust.
- [ ] QA conectado con una tienda real autorizada.

## Decisiones vigentes

- Aplicacion local-first; no hay backend publico.
- Docker se usa para API, worker, PostgreSQL y Redis.
- Solo la API se enlaza al anfitrion y lo hace en `127.0.0.1`.
- PostgreSQL y Redis no publican puertos.
- Las credenciales nunca se incluyen en Git ni exportaciones.
- Un dispositivo nuevo requiere volver a autenticar todas las conexiones.
- Las operaciones externas de escritura requieren permisos y aprobacion explicitos.

