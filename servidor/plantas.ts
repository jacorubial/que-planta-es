// Función "plantas" para Supabase Edge Functions.
// Guarda la clave de la IA: el celular nunca la ve.
// Secretos: GEMINI_API_KEY, CODIGO_FAMILIA y (opcional) GEMINI_MODELOS, separados por coma.

const ORIGENES = ["https://jacorubial.github.io", "http://localhost:8080"];
const MODELOS = ["gemini-flash-latest", "gemini-flash-lite-latest"];
const API = "https://generativelanguage.googleapis.com/v1beta/";
// Milisegundos: el total, y cuánto se espera a un modelo antes de sumar otro en paralelo (gana el primero que contesta).
const CON_FOTO = { modelos: MODELOS, plazo: 90_000, relevo: 15_000 };
const SOLO_TEXTO = { modelos: [...MODELOS].reverse(), plazo: 90_000, relevo: 20_000 }; // el liviano alcanza y tiene más cupo gratis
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

// Las semillas van en dos pasos: primero qué es (rápido) y después la guía completa.
const RECONOCER = objeto({
  observacion: texto("Forma, tamaño, color, textura y marcas que se ven, en 1 o 2 frases"),
  hay_semilla: { type: "boolean" },
  mensaje: texto("Solo si no hay semillas: qué se ve y cómo sacar una mejor foto. Si no, vacío."),
  candidatas: {
    type: "array",
    description: "De 1 a 3, de la más a la menos probable. Vacío solo si no hay semillas",
    items: objeto({
      nombre_comun: texto("Nombre de la planta, el más usado en Argentina. Sin la palabra semilla"),
      nombre_cientifico: texto("Nombre científico, o solo el género"),
      probabilidad: { type: "integer", description: "De 0 a 100" },
      por_que: texto("Qué rasgo de la foto la señala o la distingue de las otras, en una frase"),
    }),
  },
  estado: objeto({
    nivel: opciones("buena", "dudosa", "no_se_ve"),
    detalle: texto("Si se ve madura, seca, entera, con moho, picada o con insectos"),
    prueba: texto("Cómo comprobar en casa si sirve, con el método adecuado para esta especie y cómo leer el resultado"),
  }),
});

const GUIA = objeto({
  resumen: texto("Qué planta sale de esta semilla: tipo, tamaño adulto y para qué se cultiva, en 2 o 3 frases"),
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

const PEDIDO_RECONOCER = `Decí de qué planta es la semilla de las fotos. Todas las fotos son de la misma semilla, o de su fruto, vaina o sobre.
Siempre arriesgá: aunque no estés segura, dá tu mejor candidata y hasta dos parecidas. La familia prefiere una respuesta aproximada antes que ninguna.
Pensá primero en lo que se cultiva o crece comúnmente en Argentina: huerta, aromáticas, flores, frutales, árboles y yuyos.
Mirá forma, color, textura, cicatriz y tamaño comparado con lo que aparezca al lado (una mano, una moneda, papel). Si hay un sobre o una etiqueta, leelo.
Las semillas casi iguales, como las de rúcula, mostaza, repollo y rabanito, van juntas como candidatas, con la más probable primero.
La probabilidad tiene que ser honesta: alta solo si los rasgos son claros o el dato de la familia lo confirma.
Si el color parece artificial (rosa, rojo, azul, verde brillante), avisá en el detalle del estado que puede estar tratada con veneno: no comerla, no dársela a animales y usar guantes.
Poné hay_semilla en false únicamente si en las fotos no hay ninguna semilla, grano, carozo, fruto ni vaina.`;

const PEDIDO_GUIA = `Escribí la guía completa para sembrar, cuidar, cosechar y guardar semillas de esta planta en Argentina.
Los consejos tienen que ser propios de esta especie, con números concretos. Si algo no lo sabés con seguridad, decilo.
Si no estás segura de la toxicidad, poné "desconocida".`;

class Fallo extends Error {
  estado: number;
  detalle: string;
  constructor(estado: number, mensaje: string, detalle = "") {
    super(mensaje);
    this.estado = estado;
    this.detalle = detalle;
  }
}

const noExisten = new Set<string>(); // modelos que Google ya no ofrece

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
async function pedirIA(contents: any[], ritmo: typeof CON_FOTO, esquema?: unknown): Promise<any> {
  const clave = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!clave) throw new Fallo(500, "Falta poner la clave de la IA en el servidor.");
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), ritmo.plazo);
  const fallas: string[] = [];
  const estados: number[] = [];

  const intentar = async (modelo: string, formal = true): Promise<any> => {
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
    let r: Response, datos: any;
    try {
      r = await fetch(`${API}models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": clave },
        body: JSON.stringify(cuerpo),
        signal: corte.signal,
      });
      datos = await r.json();
    } catch (e) {
      anotar(0, corte.signal.aborted ? "no contestó a tiempo" : String(e));
      return;
    }
    if (!r.ok) {
      const mensaje = datos.error?.message ?? "sin explicación";
      anotar(r.status, mensaje);
      if (r.status === 401 || /API key/i.test(mensaje)) throw new Fallo(502, "Google no acepta la clave de la IA. Hay que revisar GEMINI_API_KEY en el servidor.", fallas.at(-1));
      // Si la foto está rota, insistir con otros modelos solo gasta consultas.
      if (/process input image/i.test(mensaje)) throw new Fallo(400, "No pude leer la foto. Probá con otra.", fallas.at(-1));
      if (r.status === 404) noExisten.add(modelo);
      if (r.status === 400 && esquema && formal) return intentar(modelo, false); // quizás no acepta el formato: se lo pedimos con palabras
      return;
    }
    const salida = (datos.candidates?.[0]?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("").trim();
    const valor = esquema ? leerJSON(salida) : salida;
    if (!valor) anotar(0, "respuesta vacía o cortada " + (datos.candidates?.[0]?.finishReason ?? datos.promptFeedback?.blockReason ?? ""));
    return valor || undefined;
  };

  // Arranca con el primer modelo. Si falla, o si tarda demasiado, suma el siguiente sin soltar al anterior.
  const carrera = (modelos: string[]) => new Promise<any>((bien, mal) => {
    let proximo = 0, corriendo = 0, listo = false, espera = 0 as any;
    const terminar = (accion: () => void) => {
      listo = true;
      clearTimeout(espera);
      accion();
    };
    const lanzar = () => {
      if (listo) return;
      clearTimeout(espera);
      if (proximo >= modelos.length || corte.signal.aborted) {
        if (!corriendo) terminar(() => bien(undefined));
        return;
      }
      corriendo++;
      espera = setTimeout(lanzar, ritmo.relevo);
      intentar(modelos[proximo++]).then((valor) => {
        corriendo--;
        if (listo) return;
        valor ? terminar(() => bien(valor)) : lanzar();
      }, (e) => listo || terminar(() => mal(e)));
    };
    lanzar();
  });

  try {
    const propios = (Deno.env.get("GEMINI_MODELOS") ?? "").split(",").map((m) => m.trim()).filter(Boolean);
    const primeros = [...new Set([...propios, ...ritmo.modelos])].filter((m) => !noExisten.has(m));
    let valor = await carrera(primeros);
    if (!valor && !corte.signal.aborted) {
      const otros = (await modelosDisponibles(clave)).filter((m) => !primeros.includes(m) && !noExisten.has(m));
      valor = await carrera(otros.slice(0, 3));
    }
    if (valor) return valor;
  } finally {
    clearTimeout(reloj);
    corte.abort(); // corta los pedidos que perdieron la carrera
  }
  const detalle = fallas.join(" | ").slice(0, 1200);
  if (estados.includes(429)) throw new Fallo(429, "Llegamos al límite de consultas gratis. Esperá un minuto y probá de nuevo. Si sigue igual, probá mañana.", detalle);
  throw new Fallo(502, "La IA está tardando demasiado. Probá de nuevo.", detalle);
}

const corta = (v: unknown, n: number) => String(v ?? "").slice(0, n);

async function atender(d: any) {
  if (d.modo === "probar") return { ok: true };

  if (d.modo === "identificar") {
    if (typeof d.imagen !== "string" || !d.imagen) throw new Fallo(400, "No llegó la foto.");
    if (d.imagen.length > MAX_IMAGEN) throw new Fallo(413, "La foto es demasiado grande.");
    return await pedirIA(
      [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: d.imagen } }, { text: PEDIDO }] }],
      CON_FOTO,
      FICHA,
    );
  }

  if (d.modo === "reconocer") {
    const fotos = (Array.isArray(d.imagenes) ? d.imagenes : []).filter((i: unknown) => typeof i === "string" && i);
    if (!fotos.length) throw new Fallo(400, "No llegó la foto.");
    if (fotos.length > MAX_FOTOS || fotos.some((i: string) => i.length > MAX_IMAGEN)) throw new Fallo(413, "Las fotos son demasiado grandes.");
    const pista = corta(d.pista, 500).trim();
    const dato = pista ? `\nDato que cuenta la familia (es una ayuda, puede estar equivocado): "${pista}"` : "";
    return await pedirIA(
      [{ role: "user", parts: [...fotos.map((data: string) => ({ inlineData: { mimeType: "image/jpeg", data } })), { text: PEDIDO_RECONOCER + dato }] }],
      CON_FOTO,
      RECONOCER,
    );
  }

  if (d.modo === "guia") {
    const nombre = corta(d.nombre, 200).trim();
    if (!nombre) throw new Fallo(400, "Falta el nombre de la planta.");
    return await pedirIA([{ role: "user", parts: [{ text: `${PEDIDO_GUIA}\nPlanta: ${nombre}` }] }], SOLO_TEXTO, GUIA);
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
      SOLO_TEXTO,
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
