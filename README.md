# Mi Planta

App para sacarle una foto a una planta y saber cuál es, cómo cuidarla, si es tóxica y si está sana.
También identifica semillas: cómo sembrarlas, cuidarlas, cosecharlas y guardarlas. Acepta hasta tres fotos y un dato de quien la encontró.

## Conectar la IA (una sola vez)

1. **Clave de la IA.** Entrá a https://aistudio.google.com/apikey con tu cuenta de Google, creá una clave y copiala. No la pegues en ningún archivo de este repositorio: es público.
2. **Secretos.** En https://supabase.com/dashboard abrí el proyecto `gulaagxuttempjupbfli` → *Edge Functions* → *Secrets* y agregá:
   - `GEMINI_API_KEY`: la clave del paso 1.
   - `CODIGO_FAMILIA`: el mismo valor que `CODIGO` en `config.js`. La app lo manda sola, así que cualquiera puede usarla.
3. **Función.** En *Edge Functions* creá una función nueva desde el editor, borrá el ejemplo, pegá todo `servidor/plantas.ts` y publicala. Copiá su URL en `config.js` (hoy termina en `hyper-service`, aunque el nombre visible sea `plantas`).
4. **Permiso.** En los ajustes de la función, apagá la verificación de JWT (*Verify JWT*). La función controla el código por su cuenta.

Los nombres de los botones pueden variar un poco si Supabase cambia su página.

## Instalarla en el celular

- **Android (Chrome):** menú ⋮ → *Agregar a pantalla principal*.
- **iPhone (Safari):** *Compartir* → *Agregar a inicio*.

Entra directo, sin contraseña. Todos comparten el mismo límite gratuito de consultas de Google.

## Detalles

- Las plantas guardadas quedan solo en ese celular. Las fotos se mandan a la IA de Google para identificarlas.
- Para cambiar de modelo, agregá el secreto `GEMINI_MODELOS` con uno o más nombres separados por coma.
- Las semillas van en dos pedidos: `reconocer` (nombre y parecidas) y `guia` (siembra, cuidados, cosecha y guardado).
- Si algo falla, los registros (*Logs*) de la función en Supabase dicen por qué.
