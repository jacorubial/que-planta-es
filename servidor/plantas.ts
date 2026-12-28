// Función "plantas" para Supabase Edge Functions.
// Guarda la clave de la IA: el celular nunca la ve.
// Secretos: GEMINI_API_KEY, CODIGO_FAMILIA y (opcional) GEMINI_MODELOS, separados por coma.

const ORIGENES = ["https://jacorubial.github.io", "http://localhost:8080"];
const MODELOS = ["gemini-flash-latest", "gemini-flash-lite-latest"];
const API = "https://generativelanguage.googleapis.com/v1beta/";
// Milisegundos: el total sumando los intentos, y cada intento. Supabase corta a los 150 segundos.
const NORMAL = { plazo: 80_000, intento: 45_000, pensar: "" };
const PACIENTE = { plazo: 130_000, intento: 85_000, pensar: "HIGH" }; // las semillas llevan más análisis
const MAX_IMAGEN = 4_000_000; // caracteres en base64 (unos 3 MB)
const MAX_FOTOS = 3;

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

const SEMILLA = objeto({
  observacion: texto("Lo que se ve antes de decidir: forma, tamaño aproximado, color, dibujo, textura, marcas, alas o pelos. 2 o 3 frases"),
  es_semilla: { type: "boolean" },
  mensaje: texto("Si no hay semillas o las fotos no sirven: qué se ve y cómo sacar una mejor. Si no, vacío."),
  nombre_comun: texto("Nombre de la planta que da esta semilla, el más usado en Argentina. Sin la palabra semilla"),
  nombre_cientifico: texto("Nombre científico. Solo el género si no se puede precisar la especie"),
  confianza: opciones("alta", "media", "baja"),
  otras_posibilidades: { type: "array", items: { type: "string" }, description: "Semillas parecidas, hasta 3, cada una con la diferencia que permite distinguirla. Vacío si la confianza es alta." },
  resumen: texto("Qué planta sale de esta semilla: tipo, tamaño adulto y para qué se cultiva, en 2 o 3 frases"),
  estado: objeto({
    nivel: opciones("buena", "dudosa", "no_se_ve"),
    detalle: texto("Si se ve madura, seca, entera, con moho, picada o con insectos"),
    prueba: texto("Cómo comprobar en casa si sirve, con el método adecuado para esta especie y cómo leer el resultado"),
  }),
  siembra: objeto({
    epoca: texto("Meses para sembrar en Argentina, y si cambia entre zonas frías y cálidas"),
    preparacion: texto("Qué hacer antes: remojo, lijado, frío húmedo u otro, con tiempos. Si no hace falta nada, decirlo"),
    como: texto("Profundidad en centímetros, distancia, y si va en almácigo, maceta o directo en la tierra"),
    tierra: texto("Qué mezcla usar"),
    ambiente: texto("Luz y temperatura para que germine"),
    riego: texto("Cómo mantener la humedad hasta que nazca"),
    germinacion: texto("Cuántos días tarda en nacer y qué esperar"),
    trasplante: texto("Cuándo y cómo pasarla a su lugar definitivo"),
  }),
  cuidados: objeto({
    riego: texto("Riego de la planta ya crecida"),
    luz: texto("Sol o sombra"),
    temperatura: texto("Frío, calor y heladas"),
    abono: texto("Cuál y cada cuánto"),
    tiempo: texto("Cuánto tarda en dar flores, frutos o cosecha"),
  }),
  cosecha: objeto({
    cuando: texto("Cómo saber que la semilla está lista para sacarla de la planta"),
    como: texto("Cómo sacarla y limpiarla, paso a paso"),
    herencia: texto("Si la planta nueva sale igual a la madre: cruzas, híbridos, o si conviene otra forma de multiplicarla"),
  }),
  guardado: objeto({
    aguanta: texto("Si tolera secarse y guardarse, o hay que sembrarla fresca"),
    secado: texto("Cómo y cuántos días secarla, y cómo saber que está lista. Si no se debe secar, decirlo"),
    envase: texto("En qué guardarla y qué anotar en la etiqueta"),
    lugar: texto("Dónde guardarla y a qué temperatura"),
    duracion: texto("Cuánto tiempo sigue sirviendo"),
  }),
  toxicidad: objeto({
    nivel: opciones("segura", "precaucion", "toxica", "desconocida"),
    detalle: texto("Riesgo de la semilla y de la planta para personas, perros y gatos"),
  }),
  origen: texto("De dónde viene, en una frase"),
  curiosidad: texto("Un dato lindo e interesante"),
});

const PERSONA = `Sos una persona experta en botánica, semillas y jardinería que ayuda a una familia en Argentina: una abuela con sus plantas y un papá que junta y siembra semillas.
Escribí en español rioplatense, con cariño pero sin exagerar, en frases cortas y sin palabras técnicas.
Las estaciones son las del hemisferio sur. No uses asteriscos, viñetas ni emojis.
Nunca afirmes que una planta u hongo se puede comer o usar como remedio a partir de una foto: decí que hay que consultarlo en persona.
Si alguien comió una planta que puede ser tóxica, decí que llame ya a emergencias o a un centro de toxicología.`;

const PEDIDO = `Identificá la planta principal de la foto y completá la ficha.
Sé honesta con la confianza: si se parece a otras especies o la foto no alcanza, poné "media" o "baja" y nombrá las otras posibilidades.
Si no estás segura de la toxicidad, poné "desconocida". Nunca pongas "segura" si la confianza es baja.
Si la foto no muestra una planta, poné es_planta en false, explicalo en mensaje y dejá lo demás vacío.`;

const PEDIDO_SEMILLA = `Identificá la semilla de las fotos y completá la ficha. Todas las fotos son de la misma semilla o de su fruto o vaina.
Tomate tu tiempo. Primero describí lo que ves en observacion. Después compará por lo menos tres candidatas por forma, tamaño, color, dibujo y cicatriz, y descartá las que no coinciden. Recién ahí elegí.
Usá como escala cualquier objeto conocido que aparezca, como una moneda, una regla o una mano. Si no hay, no inventes el tamaño.
Muchas semillas son casi iguales entre sí: poné confianza "alta" solo si los rasgos son inconfundibles o el dato de la familia lo confirma. Si no, "media" o "baja", y nombrá las otras posibilidades.
Si solo se puede saber el género o la familia, decilo así en vez de inventar la especie o la variedad.
Los consejos tienen que ser propios de esta especie, con números concretos. Si algo no lo sabés con seguridad, decilo.
Si la semilla tiene un color artificial (rosa, rojo, azul, verde brillante), avisá en toxicidad que puede estar tratada con veneno: no comerla, no dársela a animales y usar guantes.
Si no estás segura de la toxicidad, poné "desconocida". Nunca pongas "segura" si la confianza es baja.
Si no hay ninguna semilla, poné es_semilla en false, explicalo en mensaje y dejá lo demás vacío.`;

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
async function pedirIA(contents: any[], esquema?: unknown, ritmo = NORMAL): Promise<any> {
  const clave = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!clave) throw new Fallo(500, "Falta poner la clave de la IA en el servidor.");
  const limite = Date.now() + ritmo.plazo;
  const fallas: string[] = [];
  const estados: number[] = [];
  const probados = new Set<string>();

  const intentar = async (modelo: string, formal: boolean, pensar = "") => {
    const cuerpo: any = { systemInstruction: { parts: [{ text: PERSONA }] }, contents };
    if (esquema && formal) cuerpo.generationConfig = { responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: esquema } } };
    if (pensar) (cuerpo.generationConfig ??= {}).thinkingConfig = { thinkingLevel: pensar };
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
        signal: AbortSignal.timeout(Math.max(1000, Math.min(ritmo.intento, limite - Date.now()))),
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
      let r = await intentar(modelo, true, ritmo.pensar);
      if (r.estado === 400 && ritmo.pensar) r = await intentar(modelo, true); // quizás no acepta que le pidamos pensar más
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

const corta = (v: unknown, n: number) => String(v ?? "").slice(0, n);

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

  if (d.modo === "semilla") {
    const fotos = (Array.isArray(d.imagenes) ? d.imagenes : []).filter((i: unknown) => typeof i === "string" && i);
    if (!fotos.length) throw new Fallo(400, "No llegó la foto.");
    if (fotos.length > MAX_FOTOS || fotos.some((i: string) => i.length > MAX_IMAGEN)) throw new Fallo(413, "Las fotos son demasiado grandes.");
    const pista = corta(d.pista, 500).trim();
    const dato = pista ? `\nDato que cuenta la familia (es una ayuda, puede estar equivocado): "${pista}"` : "";
    return await pedirIA(
      [{ role: "user", parts: [...fotos.map((data: string) => ({ inlineData: { mimeType: "image/jpeg", data } })), { text: PEDIDO_SEMILLA + dato }] }],
      SEMILLA,
      PACIENTE,
    );
  }

  if (d.modo === "preguntar") {
    if (!corta(d.pregunta, 500).trim()) throw new Fallo(400, "Escribí una pregunta.");
    const antes = (Array.isArray(d.charla) ? d.charla : []).slice(-4).flatMap((c: any) => [
      { role: "user", parts: [{ text: corta(c.pregunta, 500) }] },
      { role: "model", parts: [{ text: corta(c.respuesta, 2000) }] },
    ]);
    const contexto = `Hablamos de esta ${d.ficha?.es_semilla ? "semilla" : "planta"}: ${corta(JSON.stringify(d.ficha ?? {}), 12000)}\nRespondé en no más de 5 frases.`;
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
