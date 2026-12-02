# Estado y continuidad

Actualizado: 2026-12-02

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: `009-reportes-artefactos` pendiente de especificacion.
- Estado: hito 008 completado; siguiente paso es especificar reportes y
  procedencia sobre los artefactos existentes.
- Rama: `main`, siguiendo `origin/main`.
- Ultimo punto verificado: check, 57 pruebas, build, migraciones 0001–0008 desde
  base vacia y smoke Docker aprobados. El motor de calidad ingiere evidencia
  saneada, separa campo/laboratorio, analiza red, accesibilidad y responsive y
  compara perfiles equivalentes. QA no uso Internet, navegador, cuentas,
  diseños, temas ni tiendas reales.
- Tarea activa: ninguna; cierre documental y remoto del hito 008.
- Siguiente accion exacta: crear la especificacion 009 para reportes y
  artefactos con procedencia y exportacion local segura.
- Bloqueos: ninguno.
- Ultimo commit funcional remoto: pendiente del cierre 008.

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

