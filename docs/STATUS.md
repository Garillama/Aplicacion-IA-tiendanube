# Estado y continuidad

Actualizado: 2026-12-02

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: `006-seo-search-console-ubersuggest`.
- Estado: hito 005 cerrado; hito 006 pendiente de especificacion.
- Rama: `main`, siguiendo `origin/main`.
- Ultimo punto verificado: check, 27 pruebas, build, migracion limpia y smoke
  aprobados. Tiendanube dispone de token manual/OAuth local, cliente estable
  allowlist, lectura paginada, sync de 10 minutos sin cache PII, contexto de tema
  y propuestas de escritura con hash/gate. QA no uso Internet ni tienda real.
- Tarea activa: especificar SEO, Search Console y Ubersuggest.
- Siguiente accion exacta: crear SDD 006 separando inventario URL, OAuth de
  Search Console, clasificacion de indexacion y adaptador MCP de Ubersuggest.
- Bloqueos: ninguno.
- Ultimo commit remoto: `5bb183a`.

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

- [ ] OAuth local de Google Search Console.
- [ ] Search Analytics, sitios, sitemaps e inspeccion de URLs.
- [ ] Inventario de URLs desde Tiendanube, sitemap y rastreo local.
- [ ] Clasificacion `indexar`, `no_indexar`, `corregir`, `revisar`.
- [ ] Deteccion de busquedas, filtros, parametros y duplicados.
- [ ] MCP OAuth de Ubersuggest.
- [ ] Auditoria de headings, metadata, canonicals y Schema.org.

### 007 — Figma a Tiendanube

- [ ] Conexion local Figma.
- [ ] Campo de URL de archivo/nodo.
- [ ] Extraccion de estructura, recursos y tokens.
- [ ] Propuesta compatible con componentes Tiendanube.
- [ ] Comparacion visual y QA.

### 008 — Rendimiento y calidad

- [ ] Rastreo y cascada de red.
- [ ] Deteccion de solicitudes duplicadas.
- [ ] Imagenes, fuentes, CSS, JavaScript y terceros.
- [ ] Accesibilidad y responsive.
- [ ] Comparaciones antes/despues con evidencia.

### 009 — Reportes y artefactos

- [ ] Modelo de evidencia y procedencia.
- [ ] Reportes por tarea, SEO, rendimiento y cambios.
- [ ] Markdown, JSON y HTML; PDF opcional.
- [ ] Vinculos a archivos, pruebas, commits y decisiones.
- [ ] Exportacion local sin secretos.

### 010 — Empaquetado y recuperacion

- [ ] Instaladores locales para sistemas soportados.
- [ ] Inicializacion segura por dispositivo.
- [ ] Exportar/importar configuracion no sensible.
- [ ] Copias de seguridad locales cifradas opcionales.
- [ ] Procedimiento documentado de reconexion completa.

### 011 — Interfaz de escritorio

- [ ] Shell Tauri + React + TypeScript.
- [ ] Selector de proyectos y tiendas.
- [ ] Workspace de tareas/chat.
- [ ] Panel de agentes, eventos, permisos y conexiones.
- [ ] Diff, aprobacion y reportes.

## Decisiones vigentes

- Aplicacion local-first; no hay backend publico.
- Docker se usa para API, worker, PostgreSQL y Redis.
- Solo la API se enlaza al anfitrion y lo hace en `127.0.0.1`.
- PostgreSQL y Redis no publican puertos.
- Las credenciales nunca se incluyen en Git ni exportaciones.
- Un dispositivo nuevo requiere volver a autenticar todas las conexiones.
- Las operaciones externas de escritura requieren permisos y aprobacion explicitos.

