# Estado y continuidad

Actualizado: 2026-12-02

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: `002-project-workspaces`.
- Estado: hito 001 completo; especificacion del hito 002 en preparacion.
- Rama: `main`, siguiendo `origin/main`.
- Ultimo punto verificado: hito 001 publicado; check, prueba unitaria, build, Compose y smoke test
  completo aprobados. Solo la API publica `127.0.0.1:4310`; DB, Redis y worker
  no publican puertos. El escaneo de archivos versionados no encontro secretos.
- Tarea activa: especificar registro de proyectos locales y observacion segura de Git.
- Siguiente accion exacta: aprobar la especificacion 002 y comenzar por la migracion de proyectos.
- Bloqueos: ninguno.
- Ultimo commit remoto: `cd60ebd`.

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

- [ ] Registro de proyectos locales con rutas por dispositivo.
- [ ] Validacion de repositorios y remotos Git.
- [ ] Estado, rama y cambios sin mutar el repositorio.
- [ ] Exportacion sin rutas personales.
- [ ] Pruebas con repositorios temporales.

### 003 — Git, worktrees y aislamiento

- [ ] Registro de proyectos locales.
- [ ] Inspeccion de estado Git sin alterar cambios ajenos.
- [ ] Rama y worktree por tarea.
- [ ] Snapshots, diff, commit y push revisables.
- [ ] Politicas de permisos y reversion.

### 004 — Tiendanube

- [ ] Conexion local por token para desarrollo.
- [ ] OAuth local cuando el flujo lo permita.
- [ ] Inventario de capacidades y permisos de la API.
- [ ] Lectura de tienda, productos, variantes, categorias, clientes y pedidos.
- [ ] Webhooks o sincronizacion local controlada.
- [ ] Escrituras con aprobacion y auditoria.
- [ ] Contexto de temas y constructor de secciones/paginas.

### 005 — Orquestacion y proveedores de IA

- [ ] Registro neutral de proveedores/modelos.
- [ ] Agentes, capacidades y herramientas permitidas.
- [ ] DAG de tareas, dependencias y supervision.
- [ ] Reintentos, cancelacion, timeout e idempotencia.
- [ ] Revision independiente y aprobaciones humanas.
- [ ] Presupuestos y limites de uso.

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

