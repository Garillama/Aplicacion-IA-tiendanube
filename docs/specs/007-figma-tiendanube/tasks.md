# Tareas 007 — Figma a Tiendanube

## Especificacion

- [x] Verificar autenticacion, scopes, endpoints y rate limits oficiales.
- [x] Verificar contratos oficiales de temas seccionables Ipanema.
- [x] Definir limites de contexto, assets, evidencia y publicacion.

## Conexion y cliente Figma

- [x] Implementar URL parser, token manual y OAuth PKCE.
- [x] Implementar File/File Nodes, render y variables opcionales.
- [x] Manejar errores, rate limit, limites y host fijo.

## Contexto de diseño

- [x] Sanitizar jerarquia y propiedades permitidas.
- [x] Extraer tokens observables y referencias de assets.
- [x] Conservar captura solicitada y procedencia sin tratarla como asset final.

## Propuesta Ipanema

- [x] Mapear composicion nativa y archivos candidatos.
- [x] Registrar riesgos responsive, SEO, rendimiento y accesibilidad.
- [x] Implementar hash, aprobacion, rechazo e invalidacion.

## Persistencia y API

- [x] Crear migracion 0007.
- [x] Crear/consultar/eliminar inspecciones.
- [x] Integrar catalogo y exportacion segura.

## Verificacion

- [x] Probar todo sin red ni cuenta Figma.
- [x] Aprobar check, pruebas, build, migracion limpia y smoke.
- [x] Verificar cero secretos, contenido completo y residuos.

## Cierre

- [x] Actualizar README y `docs/STATUS.md`.
- [x] Commit y push a `origin/main` (`a0a1551`).

## Evidencia

- `pnpm check`: aprobado.
- `pnpm test`: 13 archivos y 50 pruebas aprobadas.
- `pnpm build`: aprobado.
- Migracion limpia: 0001–0007 aplicadas; tablas `figma_inspections` y
  `figma_oauth_states` verificadas y base temporal eliminada.
- `pnpm smoke`: aprobado en Docker con OAuth Figma/PKCE y scope minimo; no hizo
  llamadas externas.
- Unitarias: transporte falso comprobo nodos+render, PAT/OAuth, rate limit,
  sanitizacion, tokens, assets y propuesta no verificada.
- Limite: no se ejecuto comparacion visual de storefront porque no se proporciono
  una URL Figma ni existe un tema local configurado en el proyecto de referencia.
