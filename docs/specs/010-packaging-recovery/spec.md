# Especificacion 010 — Empaquetado y recuperacion

Estado: completada

## Resultado esperado

La aplicacion puede inicializarse de forma segura en un dispositivo nuevo,
exportar e importar configuracion portable sin secretos, crear una copia cifrada
opcional de esa configuracion y guiar la reconexion de cuentas y proyectos. No
se transportan tokens, claves de cifrado, sesiones, rutas personales ni datos de
tienda.

## Requisitos

- RF-1001: mantener `.env.local` exclusivo del dispositivo, modo `0600` y fuera
  de Git.
- RF-1002: ofrecer `doctor` sin imprimir valores sensibles y comprobar Node,
  pnpm, Docker Compose, permisos, enlace loopback y variables necesarias.
- RF-1003: proporcionar lanzadores locales para Linux/macOS y Windows que
  comprueben dependencias, inicialicen el entorno y arranquen Docker sin
  descargar herramientas por su cuenta.
- RF-1004: exportar esquema portable versionado con conexiones, proyectos y
  perfiles de proveedor mediante referencias logicas, no IDs del dispositivo.
- RF-1005: excluir secretos cifrados, tokens, PKCE, session token, encryption
  key, password PostgreSQL, rutas locales y estado transaccional.
- RF-1006: importar conexiones como `disconnected`, sin secretos, y perfiles
  como deshabilitados hasta completar reconexion.
- RF-1007: importar proyectos como selecciones pendientes; exigir una ruta local
  y verificar el repositorio antes de registrarlos.
- RF-1008: detectar remotos Git distintos y requerir confirmacion explicita.
- RF-1009: hacer la importacion idempotente por SHA-256 del paquete.
- RF-1010: permitir revertir una importacion mientras no haya proyectos ya
  resueltos ni dependencias posteriores.
- RF-1011: cifrar copias opcionales con AES-256-GCM y una clave derivada por
  scrypt de una frase que no se acepta como argumento de linea de comandos.
- RF-1012: autenticar el cifrado, limitar tamano y rechazar frase incorrecta,
  formato alterado o schema no soportado antes de importar.
- RF-1013: escribir exportaciones/copias con permisos `0600` y no sobrescribir
  archivos existentes.
- RF-1014: documentar reconexion por proveedor y reactivacion manual de perfiles.
- RF-1015: ninguna operacion publica, hace push, consulta cuentas externas o
  restaura credenciales en otro dispositivo.

## Paquete portable

- `schemaVersion`, fecha y politica de privacidad.
- conexiones con `ref`, proveedor, etiqueta, configuracion no sensible y
  `reconnectRequired: true`;
- proyectos con nombre, remoto publico/SSH si existe, politica de push y
  `reselectPath: true`;
- perfiles con proveedor, modelo, configuracion no sensible,
  `connectionRef` y `enabled: false`.

## Copia cifrada

La copia contiene exclusivamente el paquete portable. El envelope registra
version, KDF, salt, IV, tag y ciphertext; no guarda la frase. No es un respaldo
de PostgreSQL, Redis, worktrees, artefactos ni credenciales. Su objetivo es
proteger configuracion y metadatos durante el traslado sin debilitar la regla de
reconexion por dispositivo.

## Plataformas

- Linux/macOS: lanzador POSIX shell.
- Windows: lanzador PowerShell para Docker Desktop.
- Requisitos comunes: Node.js 24+, pnpm 9 y Docker Compose v2.
- El QA de este hito se ejecuta en Linux; los otros lanzadores son revisables
  pero requieren una prueba en su sistema antes de declarar soporte certificado.

## Criterios de aceptacion

1. `doctor` aprueba el entorno actual sin revelar secretos.
2. Exportar dos veces el mismo estado produce contenido equivalente salvo fecha.
3. Ningun paquete contiene secretos o rutas anfitrionas.
4. Importar crea conexiones desconectadas, perfiles deshabilitados y proyectos
   pendientes; repetir devuelve la importacion existente.
5. Resolver proyecto valida Git y remoto; un mismatch requiere confirmacion.
6. Backup cifrado recupera el paquete con frase correcta y falla al alterarse o
   usar otra frase.
7. Rollback elimina solo recursos creados por esa importacion y se bloquea si un
   proyecto ya fue resuelto.
8. Check, pruebas, build, migracion limpia y smoke Docker pasan sin red externa.

## Fuera de alcance

- Migrar credenciales, base completa, Redis, worktrees o sesiones.
- Instaladores binarios firmados; corresponden al shell de escritorio del hito
  011.
- Sincronizacion cloud, actualizaciones automaticas o publicacion de tiendas.
