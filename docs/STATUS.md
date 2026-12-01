# Estado y continuidad

Actualizado: 2026-12-01

## Objetivo vigente

Crear una aplicacion local tipo Orca para coordinar agentes especializados en
Tiendanube. No se exponen APIs publicas, no se sincronizan secretos y cada nuevo
dispositivo debe volver a conectar sus cuentas.

## Punto actual

- Hito activo: `001-local-first-foundation`.
- Estado: pausado por solicitud del usuario durante el QA de Docker.
- Rama: `main` (repositorio aun sin primer commit).
- Ultimo punto verificado: dependencias instaladas; tipos, prueba unitaria,
  compilacion y configuracion de Compose pasan. Se corrigieron dos fallos de
  arranque: ejecucion runtime mediante pnpm y ausencia de `ioredis`.
- Tarea activa: pausada durante la reconstruccion de contenedores posterior a
  la segunda correccion. El estado final de esa reconstruccion no esta verificado.
- Siguiente accion exacta: inspeccionar `docker compose ps` y los logs de API y
  worker; si la reconstruccion no termino, repetir `docker compose --env-file
  .env.local up --build -d`; despues ejecutar el smoke test completo.
- Bloqueos: ninguno tecnico conocido; pausa solicitada por el usuario.
- Ultimo commit remoto: ninguno.

## Hoja de ruta

### 000 — Gobierno SDD

- [x] Definir flujo SDD y estados de tareas.
- [x] Crear registro persistente de continuidad.
- [ ] Aplicar la plantilla SDD a cada hito futuro.

### 001 — Base local y privacidad

- [~] Monolito modular TypeScript con API y worker.
- [~] PostgreSQL y Redis en red interna de Docker.
- [~] API enlazada exclusivamente a `127.0.0.1`.
- [~] Sesion local y cifrado de secretos.
- [~] Tareas con timeout predeterminado de 10 minutos.
- [~] Exportacion de configuracion sin credenciales.
- [ ] Compilacion, pruebas y smoke test en Docker.
- [ ] Primer commit y push remoto.

### 002 — Interfaz de escritorio

- [ ] Shell Tauri + React + TypeScript.
- [ ] Selector de proyectos y tiendas.
- [ ] Workspace de tareas/chat.
- [ ] Panel de agentes, eventos, permisos y conexiones.
- [ ] Diff, aprobacion y reportes.

### 003 — Proyectos, Git y aislamiento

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

## Decisiones vigentes

- Aplicacion local-first; no hay backend publico.
- Docker se usa para API, worker, PostgreSQL y Redis.
- Solo la API se enlaza al anfitrion y lo hace en `127.0.0.1`.
- PostgreSQL y Redis no publican puertos.
- Las credenciales nunca se incluyen en Git ni exportaciones.
- Un dispositivo nuevo requiere volver a autenticar todas las conexiones.
- Las operaciones externas de escritura requieren permisos y aprobacion explicitos.

