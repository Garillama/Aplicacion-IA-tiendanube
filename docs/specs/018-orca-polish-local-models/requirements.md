# Hito 018 — Pulido tipo Orca y modelos locales

## Objetivo

Pulir el estudio de Tiendanube tomando patrones de interacción de Orca sin
copiar su arquitectura completa: estados explícitos, acceso directo a agentes y
configuración local revisable.

## Requisitos

- Mostrar siempre si cada plantilla está `LIVE` o `NO LIVE`.
- No depender únicamente del color para comunicar publicación.
- Repetir el estado en el explorador, la CLI clásica y el contexto activo.
- Permitir entrar a Modelos locales desde Inicio y desde Agentes.
- Crear y activar perfiles compatibles desde Conexiones.
- Cifrar API keys mediante el almacén local existente y no exportarlas.
- No presentar un proveedor como ejecutable cuando falta su adaptador.
- Mantener separados perfil configurado, credencial guardada y ejecutor activo.

## Fuera de alcance actual

- Ejecutar Claude Code, Codex o Agy como procesos locales.
- Cambiar conversaciones entre chat y terminal conservando sesión.
- Worktrees paralelos controlados por la interfaz.
