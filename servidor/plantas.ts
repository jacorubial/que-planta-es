// Función "plantas" para Supabase Edge Functions.
// Guarda la clave de la IA: el celular nunca la ve.
// Secretos: GEMINI_API_KEY, CODIGO_FAMILIA y (opcional) GEMINI_MODELOS, separados por coma.

const ORIGENES = ["https://jacorubial.github.io", "http://localhost:8080"];
const MODELOS = "gemini-flash-latest,gemini-flash-lite-latest";
const MAX_IMAGEN = 4_000_000; // caracteres en base64 (unos 3 MB)

const texto = (description: string) => ({ type: "STRING", description });
const opciones = (...valores: string[]) => ({ type: "STRING", enum: valores });
const objeto = (properties: Record<string, unknown>) => ({
  type: "OBJECT",
  properties,
  required: Object.keys(properties),
});

const FICHA = objeto({
  es_planta: { type: "BOOLEAN" },
  mensaje: texto("Si no hay planta o la foto no sirve: qué se ve y cómo sacar una mejor. Si no, vacío."),
  nombre_comun: texto("Nombre más usado en Argentina"),
  nombre_cientifico: texto("Nombre científico"),
  confianza: opciones("alta", "media", "baja"),
  otras_posibilidades: { type: "ARRAY", items: { type: "STRING" }, description: "Plantas parecidas, hasta 3. Vacío si la confianza es alta." },
  resumen: texto("Qué planta es, en 2 frases"),
  cuidados: objeto({
    riego: texto("Cada cuánto y cuánto, en verano y en invierno"),
    luz: texto("Sol o sombra, adentro o afuera"),
    tierra: texto("Tierra y maceta"),
    temperatura: texto("Frío, calor y heladas"),
    poda: texto("Cuándo y cómo"),
    abono: texto("Cuál y cada cuánto"),
  }),
  toxicidad: objeto({
    nivel: opciones("segura", "precaucion", "toxica", "desconocida"),
    detalle: texto("Riesgo para personas, perros y gatos"),
  }),
  salud: objeto({
    estado: opciones("sana", "atencion", "no_se_ve"),
    detalle: texto("Qué se nota en la foto"),
    que_hacer: texto("Pasos concretos. Vacío si está sana."),
  }),
  origen: texto("De dónde viene, en una frase"),
  curiosidad: texto("Un dato lindo e interesante"),
});

const PERSONA = `Sos una persona experta en botánica y jardinería que ayuda a una señora mayor en Argentina.
Escribí en español rioplatense, con cariño pero sin exagerar, en frases cortas y sin palabras técnicas.
Las estaciones son las del hemisferio sur. No uses asteriscos, viñetas ni emojis.
Nunca afirmes que una planta u hongo se puede comer o usar como remedio a partir de una foto: decí que hay que consultarlo en persona.
Si alguien comió una planta que puede ser tóxica, decí que llame ya a emergencias o a un centro de toxicología.`;

const PEDIDO = `Identificá la planta principal de la foto y completá la ficha.
Sé honesta con la confianza: si se parece a otras especies o la foto no alcanza, poné "media" o "baja" y nombrá las otras posibilidades.
Si no estás segura de la toxicidad, poné "desconocida". Nunca pongas "segura" si la confianza es baja.
Si la foto no muestra una planta, poné es_planta en false, explicalo en mensaje y dejá lo demás vacío.`;

class Fallo extends Error {
  estado: number;
  constructor(estado: number, mensaje: string) {
    super(mensaje);
    this.estado = estado;
  }
}

async function pedirIA(contents: unknown[], generationConfig: Record<string, unknown>) {
  const clave = Deno.env.get("GEMINI_API_KEY");
  if (!clave) throw new Fallo(500, "Falta poner la clave de la IA en el servidor.");
  const modelos = (Deno.env.get("GEMINI_MODELOS") || MODELOS).split(",").map((m) => m.trim()).filter(Boolean);
  let estado = 0;
  for (const modelo of modelos) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": clave },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: PERSONA }] }, contents, generationConfig }),
        signal: AbortSignal.timeout(45_000),
      });
      if (r.ok) {
        const datos = await r.json();
        const partes = datos.candidates?.[0]?.content?.parts ?? [];
        const salida = partes.filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("").trim();
        if (salida) return salida;
        console.error(modelo, "respuesta vacía", datos.candidates?.[0]?.finishReason, datos.promptFeedback);
        continue;
      }
      estado = r.status;
      console.error(modelo, r.status, (await r.text()).slice(0, 500));
      if (estado === 401 || estado === 403) break; // la clave está mal: otro modelo no lo arregla
    } catch (e) {
      console.error(modelo, String(e));
    }
  }
  if (estado === 429) throw new Fallo(429, "Ya se usaron todas las consultas gratis por ahora. Probá más tarde.");
  if (estado === 400 || estado === 401 || estado === 403) throw new Fallo(502, "La IA rechazó el pedido. Hay que revisar la clave en el servidor.");
  throw new Fallo(502, "La IA no respondió. Probá de nuevo en un ratito.");
}

async function atender(d: any) {
  if (d.modo === "probar") return { ok: true };

  if (d.modo === "identificar") {
    if (typeof d.imagen !== "string" || !d.imagen) throw new Fallo(400, "No llegó la foto.");
    if (d.imagen.length > MAX_IMAGEN) throw new Fallo(413, "La foto es demasiado grande.");
    const salida = await pedirIA(
      [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: d.imagen } }, { text: PEDIDO }] }],
      { temperature: 0.2, responseMimeType: "application/json", responseSchema: FICHA },
    );
    try {
      return JSON.parse(salida);
    } catch {
      throw new Fallo(502, "La respuesta llegó cortada. Probá de nuevo.");
    }
  }

  if (d.modo === "preguntar") {
    const corta = (v: unknown, n: number) => String(v ?? "").slice(0, n);
    if (!corta(d.pregunta, 500).trim()) throw new Fallo(400, "Escribí una pregunta.");
    const antes = (Array.isArray(d.charla) ? d.charla : []).slice(-4).flatMap((c: any) => [
      { role: "user", parts: [{ text: corta(c.pregunta, 500) }] },
      { role: "model", parts: [{ text: corta(c.respuesta, 2000) }] },
    ]);
    const contexto = `Hablamos de esta planta: ${corta(JSON.stringify(d.ficha ?? {}), 6000)}\nRespondé en no más de 5 frases.`;
    const respuesta = await pedirIA(
      [{ role: "user", parts: [{ text: contexto }] }, { role: "model", parts: [{ text: "Dale, preguntame." }] },
        ...antes, { role: "user", parts: [{ text: corta(d.pregunta, 500) }] }],
      { temperature: 0.4 },
    );
    return { respuesta };
  }
  throw new Fallo(400, "Pedido desconocido.");
}

const limpiar = (s: unknown) => String(s ?? "").trim().toLowerCase();

Deno.serve(async (req: Request) => {
  const origen = req.headers.get("Origin") ?? "";
  const cabeceras = {
    "Access-Control-Allow-Origin": ORIGENES.includes(origen) ? origen : ORIGENES[0],
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Content-Type": "application/json; charset=utf-8",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cabeceras });
  try {
    if (req.method !== "POST") throw new Fallo(405, "Método no permitido.");
    const datos = await req.json().catch(() => { throw new Fallo(400, "Pedido inválido."); });
    const codigo = limpiar(Deno.env.get("CODIGO_FAMILIA"));
    if (!codigo) throw new Fallo(500, "Falta poner el código familiar en el servidor.");
    if (limpiar(datos?.codigo) !== codigo) throw new Fallo(401, "Ese código no es correcto.");
    return new Response(JSON.stringify(await atender(datos)), { headers: cabeceras });
  } catch (e) {
    const fallo = e instanceof Fallo ? e : new Fallo(500, "Algo salió mal en el servidor.");
    if (!(e instanceof Fallo)) console.error(e);
    return new Response(JSON.stringify({ error: fallo.message }), { status: fallo.estado, headers: cabeceras });
  }
});
