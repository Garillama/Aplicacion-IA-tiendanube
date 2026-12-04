# Diseño

Tauri actúa como frontera de host porque el backend Docker no debe acceder al
almacén de credenciales del usuario. La interfaz solicita estados sanitizados y
guarda únicamente una preferencia local `granted` por proveedor. Las cuentas y
tokens continúan bajo control de Codex, Claude Code y Antigravity.

El inicio de autenticación usa una lista cerrada de binarios y argumentos. No se
aceptan comandos, rutas ni flags proporcionados por la interfaz. La salida ANSI
se normaliza, se conservan como máximo 500 líneas en memoria y ninguna salida se
persiste. La entrada rechaza saltos de línea, nulos y más de 8192 bytes.

Antigravity conserva el login compartido de `agy`; la aplicación no lee ni copia
su vault. Este límite sigue el mismo principio observado en Orca y en la
documentación oficial del proveedor.
