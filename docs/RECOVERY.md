# Instalacion, respaldo y recuperacion local

## Alcance

La recuperacion portable mueve configuracion no sensible. Nunca incluye tokens,
client secrets, contraseñas, `.env.local`, rutas personales, base PostgreSQL,
Redis, worktrees o sesiones. Todas las cuentas se vuelven a conectar en el
dispositivo destino.

## Instalacion nueva

Requisitos: Node.js 24+, pnpm 9 y Docker Compose v2. El selector multi-tienda
requiere Node.js 24.22.1+ y Tiendanube CLI 3+. Los lanzadores comprueban los
programas base pero no los descargan ni cambian el sistema.

Linux o macOS:

```bash
./scripts/install-local.sh
```

Windows PowerShell desde el repositorio:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\install-local.ps1
```

Para una preparacion manual:

```bash
pnpm install --frozen-lockfile
pnpm local:init
pnpm local:doctor
pnpm dev:up
```

`local:init` no sobrescribe un `.env.local` existente. En Unix el archivo se
crea con permisos `0600`.

En otro equipo instala el CLI oficial, ejecuta `tiendanube auth login` una vez
por tienda y, si el binario no esta en el `PATH` de Tauri, asigna su ruta local
a `TIENDANUBE_CLI_BIN`. Esta ruta y las credenciales nunca se exportan.

## Exportacion portable

Con la API local encendida:

```bash
pnpm local:portable export --output configuracion-portable.json
```

El comando no sobrescribe archivos. El JSON contiene conexiones sin secretos,
proyectos sin rutas y perfiles deshabilitados.

## Copia cifrada opcional

Modo interactivo, con entrada oculta:

```bash
pnpm local:portable backup --output configuracion-portable.backup.json
pnpm local:portable inspect --input configuracion-portable.backup.json
```

Para automatizacion local se recomienda un archivo privado de frase:

```bash
chmod 600 /ruta/privada/frase-backup
LOCAL_BACKUP_PASSPHRASE_FILE=/ruta/privada/frase-backup \
  pnpm local:portable backup --output configuracion-portable.backup.json
```

La variable `LOCAL_BACKUP_PASSPHRASE` existe para QA no interactivo, pero una
variable de entorno puede ser visible para procesos del mismo usuario. No pases
la frase como argumento ni la guardes en el repositorio.

La copia usa scrypt y AES-256-GCM autenticado. Sigue sin contener credenciales:
el cifrado protege nombres, configuración pública y metadatos del paquete.

## Restauracion en otra computadora

1. Clona el repositorio y ejecuta la instalacion nueva.
2. Copia solamente el export o backup portable.
3. Con la API local encendida, importa:

```bash
pnpm local:portable restore --input configuracion-portable.json
# o, para el backup cifrado:
pnpm local:portable restore --input configuracion-portable.backup.json
```

4. Selecciona nuevamente cada repositorio local. Si el remoto Git observado no
   coincide con el exportado, la API exige confirmacion antes de registrarlo.
5. Reconecta cada cuenta:

   - Tiendanube: vuelve a introducir token manual o completa OAuth Partner.
   - Search Console: completa OAuth PKCE readonly.
   - Ubersuggest: completa el handoff OAuth del cliente MCP.
   - Figma: vuelve a introducir token personal o completa OAuth PKCE.
   - OpenAI: crea la conexion local con una API key nueva o autorizada para ese
     dispositivo.

6. Revisa los perfiles importados y habilitalos manualmente solo cuando su
   conexion correspondiente este lista.

Las importaciones repetidas del mismo contenido son idempotentes. Se pueden
revertir mientras ningun proyecto pendiente haya sido resuelto ni los recursos
importados tengan dependencias posteriores.

## Que no restaura

- Historial completo de PostgreSQL, colas Redis o worktrees privados.
- Tokens, cookies, claves OAuth, session token o encryption key.
- Artefactos y reportes ya generados.
- Publicaciones, ramas remotas o configuracion de una tienda.

Estos limites son intencionales para que perder el paquete portable no exponga
cuentas y para obligar a revalidar el entorno de cada dispositivo.
