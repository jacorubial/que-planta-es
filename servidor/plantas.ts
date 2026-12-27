// Función "plantas" para Supabase Edge Functions.
// Guarda la clave de la IA: el celular nunca la ve.
// Secretos: GEMINI_API_KEY, CODIGO_FAMILIA y (opcional) GEMINI_MODELOS, separados por coma.

const ORIGENES = ["https://jacorubial.github.io", "http://localhost:8080"];
const MODELOS = ["gemini-flash-latest", "gemini-flash-lite-latest"];
const API = "https://generativelanguage.googleapis.com/v1beta/";
const PLAZO = 80_000; // ms en total, sumando todos los intentos
const MAX_IMAGEN = 4_000_000; // caracteres en base64 (unos 3 MB)

const texto = (description: string) => ({ type: "string", description });
const opciones = (...valores: string[]) => ({ type: "string", enum: valores });
const objeto = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});

const FICHA = objeto({
  es_planta: { type: "boolean" },
  mensaje: texto("Si no hay planta o la foto no sirve: qué se ve y cómo sacar una mejor. Si no, vacío."),
  nombre_comun: texto("Nombre más usado en Argentina"),
  nombre_cientifico: texto("Nombre científico"),
  confianza: opciones("alta", "media", "baja"),
  otras_posibilidades: { type: "array", items: { type: "string" }, description: "Plantas parecidas, hasta 3. Vacío si la confianza es alta." },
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
  detalle: string;
  constructor(estado: number, mensaje: string, detalle = "") {
    super(mensaje);
    this.estado = estado;
    this.detalle = detalle;
  }
}

let elegido = ""; // el último modelo que funcionó, para ir directo la próxima vez

// Le pregunta a Google qué modelos puede usar esta clave. Los "flash" van primero y los más nuevos antes.
async function modelosDisponibles(clave: string): Promise<string[]> {
  try {
    const r = await fetch(API + "models?pageSize=1000", { headers: { "x-goog-api-key": clave }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return [];
    const { models = [] } = await r.json();
    const puntos = (n: string) => (n.includes("flash") ? 1000 : 0) + parseFloat(n.match(/\d+(\.\d+)?/)?.[0] ?? "0") * 10 - (n.includes("lite") ? 1 : 0) - (n.includes("preview") ? 2 : 0);
    return models
      .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m: any) => String(m.name).replace("models/", ""))
      .filter((n: string) => n.startsWith("gemini") && !/image|banana|tts|audio|live|embedding|robotics|computer|translate|pro\b/.test(n))
      .sort((a: string, b: string) => puntos(b) - puntos(a));
  } catch {
    return [];
  }
}

function leerJSON(salida: string) {
  try {
    return JSON.parse(salida.slice(salida.indexOf("{"), salida.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
}

// Con esquema devuelve un objeto; sin esquema, texto.
async function pedirIA(contents: any[], esquema?: unknown): Promise<any> {
  const clave = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!clave) throw new Fallo(500, "Falta poner la clave de la IA en el servidor.");
  const limite = Date.now() + PLAZO;
  const fallas: string[] = [];
  const estados: number[] = [];
  const probados = new Set<string>();

  const intentar = async (modelo: string, formal: boolean) => {
    const cuerpo: any = { systemInstruction: { parts: [{ text: PERSONA }] }, contents };
    if (esquema && formal) cuerpo.generationConfig = { responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: esquema } } };
    if (esquema && !formal) {
      const orden = { text: "Respondé solo con un JSON válido que siga este esquema: " + JSON.stringify(esquema) };
      cuerpo.contents = [...contents.slice(0, -1), { ...contents.at(-1), parts: [...contents.at(-1).parts, orden] }];
    }
    const anotar = (estado: number, que: string) => {
      estados.push(estado);
      fallas.push(`${modelo}: ${estado || ""} ${que}`.split(clave).join("***").replace(/\s+/g, " ").slice(0, 220));
      console.error(fallas.at(-1));
    };
    try {
      const r = await fetch(`${API}models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": clave },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(Math.max(1000, Math.min(45_000, limite - Date.now()))),
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) {
        const mensaje = datos.error?.message ?? "sin explicación";
        anotar(r.status, mensaje);
        if (r.status === 401 || /API key/i.test(mensaje)) {
          throw new Fallo(502, "Google no acepta la clave de la IA. Hay que revisar GEMINI_API_KEY en el servidor.", fallas.at(-1));
        }
        return { estado: r.status };
      }
      const salida = (datos.candidates?.[0]?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("").trim();
      const valor = esquema ? leerJSON(salida) : salida;
      if (valor) return { estado: 200, valor };
      anotar(0, "respuesta vacía o cortada " + (datos.candidates?.[0]?.finishReason ?? datos.promptFeedback?.blockReason ?? ""));
    } catch (e) {
      if (e instanceof Fallo) throw e;
      anotar(0, String(e));
    }
    return { estado: 0 };
  };

  const probar = async (modelos: string[]) => {
    for (const modelo of modelos) {
      if (probados.has(modelo) || probados.size >= 10 || Date.now() > limite) continue;
      probados.add(modelo);
      let r = await intentar(modelo, true);
      if (r.estado === 400 && esquema) r = await intentar(modelo, false); // quizás no acepta el formato: se lo pedimos con palabras
      if (r.valor) {
        elegido = modelo;
        return r.valor;
      }
    }
  };

  const propios = (Deno.env.get("GEMINI_MODELOS") ?? "").split(",").map((m) => m.trim());
  const valor = (await probar([...propios, elegido, ...MODELOS].filter(Boolean))) ?? (await probar(await modelosDisponibles(clave)));
  if (valor) return valor;
  const detalle = fallas.join(" | ").slice(0, 1200);
  if (estados.includes(429)) throw new Fallo(429, "Google dice que no quedan consultas gratis por ahora.", detalle);
  throw new Fallo(502, "La IA no pudo contestar.", detalle);
}

async function atender(d: any) {
  if (d.modo === "probar") return { ok: true };

  if (d.modo === "identificar") {
    if (typeof d.imagen !== "string" || !d.imagen) throw new Fallo(400, "No llegó la foto.");
    if (d.imagen.length > MAX_IMAGEN) throw new Fallo(413, "La foto es demasiado grande.");
    return await pedirIA(
      [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: d.imagen } }, { text: PEDIDO }] }],
      FICHA,
    );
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
    return new Response(JSON.stringify({ error: fallo.message, detalle: fallo.detalle }), { status: fallo.estado, headers: cabeceras });
  }
});
