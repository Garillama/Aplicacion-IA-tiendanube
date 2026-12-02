# Estado y continuidad

Actualizado: 2026-12-02

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: siguiente recomendado `005-orchestration-and-providers`, pendiente de especificar.
- Estado: hito 003 completo y publicado.
- Rama: `main`, siguiendo `origin/main`.
- Ultimo punto verificado: check, 4 pruebas, build y smoke del hito 002 aprobados.
  La raiz de proyectos esta montada read-only, la inspeccion no modifica Git,
  la exportacion omite rutas y no quedan registros temporales ni secretos.
- Ultimo punto verificado: 8 pruebas, build, Compose y smoke aprobados; espejo y
  worktree privados no modifican la fuente, el hash invalida cambios posteriores,
  push/reintento funcionan contra remoto temporal y no quedan residuos.
- Tarea activa: definir el nucleo de orquestacion y adaptadores de proveedores de IA.
- Siguiente accion exacta: especificar contratos de modelo, herramientas, DAG, limites y supervision antes de conectar un proveedor real.
- Bloqueos: ninguno.
- Ultimo commit funcional remoto: `0d7cc98`.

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

