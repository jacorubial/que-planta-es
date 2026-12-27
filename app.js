import { SERVIDOR } from './config.js';

const app = document.getElementById('app');
const camara = document.getElementById('camara');
const galeria = document.getElementById('galeria');
const barra = document.getElementById('barra');
const ICONO_CAMARA = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" aria-hidden="true"><path d="M6 15h8l4-6h12l4 6h8v24H6z"/><path d="M24 35V25m0 4c-5 0-7-3-7-7 5 0 7 3 7 7zm0-3c0-4 2-6 6-6 0 4-2 6-6 6z"/></svg>';

/* ---------- utilidades ---------- */
function el(tag, props = {}, ...hijos) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...hijos.flat().filter((h) => h != null && h !== false));
  return n;
}
const boton = (txt, onclick, className = '') => el('button', { type: 'button', textContent: txt, onclick, className });

let vista = 0; // cambia con cada pantalla; sirve para descartar respuestas que llegan tarde
function mostrar(...hijos) {
  vista++;
  app.className = '';
  seccion(null);
  callar();
  app.replaceChildren(...hijos.flat().filter(Boolean));
  scrollTo(0, 0);
  app.focus({ preventScroll: true });
}

// Muestra la barra de abajo y marca dónde está. Con null, la esconde.
function seccion(ruta) {
  barra.hidden = ruta === null;
  for (const a of barra.children) a.getAttribute('href') === ruta ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}
// El emoji va aparte para que los lectores de pantalla no lo nombren.
const emoji = (e) => el('span', { className: 'emoji', textContent: e, ariaHidden: 'true' });
const botonFoto = (txt) => {
  const b = boton('', sacarFoto, 'principal con-icono');
  b.innerHTML = ICONO_CAMARA;
  b.append(txt);
  return b;
};

function ir(ruta) {
  if (location.hash === ruta) navegar();
  else location.hash = ruta;
}

/* ---------- plantas guardadas (en este celular) ---------- */
const base = new Promise((ok, mal) => {
  const p = indexedDB.open('plantas', 1);
  p.onupgradeneeded = () => p.result.createObjectStore('plantas', { keyPath: 'id' });
  p.onsuccess = () => ok(p.result);
  p.onerror = () => mal(p.error);
});
base.catch(() => {});
async function guardado(modo, accion) {
  const t = (await base).transaction('plantas', modo);
  const pedido = accion(t.objectStore('plantas'));
  return new Promise((ok, mal) => {
    t.oncomplete = () => ok(pedido.result);
    t.onerror = t.onabort = () => mal(t.error);
  });
}
const guardar = (p) => guardado('readwrite', (s) => s.put(p));
const borrar = (id) => guardado('readwrite', (s) => s.delete(id));
const traer = (id) => guardado('readonly', (s) => s.get(id));
const todas = async () => (await guardado('readonly', (s) => s.getAll())).sort((a, b) => b.id - a.id);

/* ---------- servidor ---------- */
class Aviso extends Error {}
async function pedir(datos) {
  let r;
  try {
    r = await fetch(SERVIDOR, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo: localStorage.getItem('codigo') ?? '', ...datos }),
      signal: AbortSignal.timeout?.(100000),
    });
  } catch {
    throw new Aviso(navigator.onLine ? 'No pude conectarme. Probá de nuevo en un ratito.' : 'No hay internet. Conectate y probá de nuevo.');
  }
  const cuerpo = await r.json().catch(() => ({}));
  if (r.ok) return cuerpo;
  const e = new Aviso(cuerpo.error || 'No pude conectarme con la IA. Probá más tarde.');
  e.detalle = cuerpo.detalle;
  e.codigoMalo = r.status === 401;
  throw e;
}
const explicar = (e) => (e instanceof Aviso ? e.message : (console.error(e), 'Algo salió mal. Probá de nuevo.'));

/* ---------- lectura en voz alta ---------- */
let botonVoz = null;
function callar() {
  window.speechSynthesis?.cancel();
  if (botonVoz) botonVoz.textContent = '🔊 Escuchar';
  botonVoz = null;
}
function leer(b, texto) {
  if (botonVoz === b) return callar();
  callar();
  botonVoz = b;
  b.textContent = '⏹️ Parar de leer';
  const voces = speechSynthesis.getVoices();
  const voz = ['es-AR', 'es-US', 'es-MX', 'es'].map((l) => voces.find((v) => v.lang.replace('_', '-').startsWith(l))).find(Boolean);
  // Frase por frase: algunos celulares cortan los textos largos.
  const frases = texto.match(/[^.!?\n]+[.!?]*/g)?.map((f) => f.trim()).filter(Boolean) ?? [];
  frases.forEach((f, i) => {
    const u = new SpeechSynthesisUtterance(f);
    u.lang = voz?.lang ?? 'es-AR';
    if (voz) u.voice = voz;
    u.rate = 0.9;
    if (i === frases.length - 1) u.onend = () => botonVoz === b && callar();
    speechSynthesis.speak(u);
  });
}
const botonLeer = (texto) => {
  if (!('speechSynthesis' in window)) return null;
  const b = boton('🔊 Escuchar', () => leer(b, texto()));
  return b;
};

/* ---------- foto ---------- */
async function achicar(archivo) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const copia = (lado, calidad) => {
      const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
      const c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', calidad);
    };
    return { grande: copia(1280, 0.85), chica: copia(720, 0.75) };
  } catch {
    throw new Aviso('No pude abrir esa foto. Probá con otra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
const sacarFoto = () => camara.click();
for (const entrada of [camara, galeria]) {
  entrada.onchange = () => {
    const archivo = entrada.files[0];
    entrada.value = '';
    if (archivo) identificar(archivo);
  };
}

async function identificar(archivo) {
  mostrar(el('div', { className: 'inicio' }, el('h1', { textContent: 'Preparando la foto…' })));
  let mia = vista;
  try {
    const { grande, chica } = await achicar(archivo);
    if (mia !== vista) return;
    pantallaBuscando(grande, chica);
  } catch (e) {
    if (mia === vista) pantallaAviso('No se pudo usar la foto', explicar(e));
  }
}

async function pantallaBuscando(grande, chica) {
  mostrar(
    el('img', { className: 'retrato', src: chica, alt: 'La foto que sacaste' }),
    el('h1', { textContent: 'Mirando tu planta…' }),
    el('div', { className: 'espera', role: 'progressbar', ariaLabel: 'Buscando' }),
    el('p', { textContent: 'Puede tardar unos segundos. No cierres la app.' }),
    boton('Cancelar', () => ir('#/')),
  );
  const mia = vista;
  try {
    const ficha = await pedir({ modo: 'identificar', imagen: grande.split(',')[1] });
    const planta = { id: Date.now(), foto: chica, ficha, charla: [] };
    if (ficha.es_planta) await guardar(planta).catch(console.error);
    if (mia !== vista) return;
    if (!ficha.es_planta) return pantallaAviso('No encontré una planta', ficha.mensaje || 'Acercate a las hojas o a la flor y sacá otra foto con buena luz.', null, chica);
    history.pushState(null, '', '#/planta/' + planta.id);
    pantallaPlanta(planta, true);
  } catch (e) {
    if (mia !== vista) return;
    if (e.codigoMalo) return pantallaCodigo('Hay que poner el código familiar de nuevo.');
    pantallaAviso('No pude consultar a la IA', explicar(e), () => pantallaBuscando(grande, chica), chica, e.detalle);
  }
}

/* ---------- pantallas ---------- */
const volver = (txt = 'Volver al inicio', ruta = '#/') => boton('‹ ' + txt, () => ir(ruta), 'volver');

function pantallaAviso(titulo, mensaje, reintentar, foto, detalle) {
  mostrar(
    volver(),
    foto && el('img', { className: 'retrato', src: foto, alt: 'La foto que sacaste' }),
    el('h1', { textContent: titulo }),
    el('p', { textContent: mensaje, role: 'alert' }),
    detalle && el('details', {}, el('summary', { textContent: 'Ver el motivo técnico' }), el('p', { textContent: detalle })),
    reintentar && boton('Probar de nuevo', reintentar, 'principal'),
    boton('Sacar otra foto', sacarFoto, reintentar ? '' : 'principal'),
  );
}

function pantallaCodigo(aviso = '') {
  const campo = el('input', { type: 'text', id: 'codigo', autocomplete: 'off', autocapitalize: 'none', required: true });
  const nota = el('p', { role: 'alert', textContent: aviso });
  const entrar = el('button', { textContent: 'Entrar', className: 'principal' });
  const form = el('form', {}, el('label', { htmlFor: 'codigo', textContent: 'Código familiar' }), campo, entrar, nota);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    entrar.disabled = true;
    nota.textContent = 'Un momento…';
    try {
      await pedir({ modo: 'probar', codigo: campo.value });
      localStorage.setItem('codigo', campo.value);
      ir('#/');
    } catch (e) {
      nota.textContent = explicar(e);
      entrar.disabled = false;
    }
  };
  mostrar(el('div', { className: 'inicio' }, el('h1', { textContent: 'Mi Planta' }), el('p', { textContent: 'Escribí el código que te pasó tu familia. Se pide una sola vez.' }), form));
}

async function pantallaInicio() {
  const recientes = el('div', { className: 'recientes' });
  mostrar(
    el('section', { className: 'portada' },
      el('h1', { textContent: 'Mi Planta' }),
      el('p', { textContent: 'Sacale una foto y te cuento cuál es y cómo cuidarla.' }),
      el('img', { src: 'planta.svg', alt: '', width: 400, height: 372 }),
      botonFoto('Escanear planta'),
      boton('Subir una foto', () => galeria.click(), 'claro')),
    el('section', { className: 'ultimas' }, el('h2', { textContent: 'Mis plantas' }), recientes),
  );
  app.className = 'verde';
  seccion('#/');
  const mia = vista;
  const plantas = await todas().catch(() => []);
  if (mia !== vista) return;
  recientes.append(...(plantas.length ? plantas.slice(0, 3).map(tarjeta) : [el('p', { className: 'suave', textContent: 'Las plantas que escanees se guardan acá solas.' })]));
}

function tarjeta(p) {
  const b = boton('', () => ir('#/planta/' + p.id), 'tarjeta');
  b.append(el('img', { src: p.foto, alt: '' }), el('span', { textContent: p.ficha.nombre_comun }));
  return b;
}

async function pantallaMias() {
  const mia = vista;
  const plantas = await todas();
  if (mia !== vista) return;
  mostrar(
    el('header', {}, el('h1', { textContent: 'Mis plantas' }),
      plantas.length > 0 && el('p', { className: 'suave', textContent: plantas.length === 1 ? '1 planta guardada' : plantas.length + ' plantas guardadas' })),
    plantas.length
      ? el('div', { className: 'grilla' }, plantas.map(tarjeta))
      : el('div', { className: 'vacio' }, el('img', { src: 'planta.svg', alt: '' }), el('p', { textContent: 'Todavía no hay ninguna. Cada planta que escanees se guarda acá sola.' })),
    botonFoto('Escanear planta'),
    boton('Subir una foto', () => galeria.click()),
  );
  seccion('#/mias');
}

const CUIDADOS = { riego: 'Riego', luz: 'Luz', tierra: 'Tierra y maceta', temperatura: 'Frío y calor', poda: 'Poda', abono: 'Abono' };
const EMOJIS = { riego: '💧', luz: '☀️', tierra: '🪴', temperatura: '🌡️', poda: '✂️', abono: '🌱' };
const EMOJI_TOXICA = { segura: '✅', precaucion: '⚠️', toxica: '🚫', desconocida: '❔' };
const EMOJI_SALUD = { sana: '💚', atencion: '🩹', no_se_ve: '🔍' };
const CONFIANZA = { alta: 'Estoy bastante segura', media: 'Creo que es esta, pero puede ser otra', baja: 'No estoy segura' };
const TOXICA = { segura: 'No se conoce como tóxica', precaucion: 'Tené cuidado', toxica: 'Es tóxica', desconocida: 'No sé si es tóxica' };
const SALUD = { sana: 'Se la ve sana', atencion: 'Necesita atención', no_se_ve: 'No alcanzo a ver si está sana' };

function pantallaPlanta(planta, nueva = false) {
  const f = planta.ficha;
  const c = f.cuidados ?? {}, tox = f.toxicidad ?? {}, sal = f.salud ?? {};
  const otras = f.otras_posibilidades ?? [];
  const panel = (icono, titulo, textos, clase = '') => {
    const llenos = textos.filter(Boolean);
    return llenos.length ? el('section', { className: 'panel ' + clase }, el('h2', {}, emoji(icono), titulo), llenos.map((t) => el('p', { textContent: t }))) : null;
  };
  const confianza = CONFIANZA[f.confianza] ?? CONFIANZA.baja;
  const paraLeer = () => [
    f.nombre_comun, confianza, otras.length && 'También podría ser: ' + otras.join(', '), f.resumen,
    SALUD[sal.estado], sal.detalle, sal.que_hacer,
    ...Object.entries(CUIDADOS).filter(([k]) => c[k]).map(([k, t]) => `${t}: ${c[k]}`),
    TOXICA[tox.nivel], tox.detalle, f.origen, f.curiosidad,
  ].filter(Boolean).map((t) => t.replace(/[.\s]+$/, '')).join('.\n') + '.';

  mostrar(
    nueva ? volver() : volver('Mis plantas', '#/mias'),
    el('img', { className: 'retrato', src: planta.foto, alt: 'Foto de ' + f.nombre_comun }),
    el('header', {}, el('h1', { textContent: f.nombre_comun }), el('p', { className: 'cientifico', lang: 'la', textContent: f.nombre_cientifico })),
    nueva && el('p', { className: 'guardada', textContent: '✓ Ya está en Mis plantas' }),
    botonLeer(paraLeer),
    panel(f.confianza === 'alta' ? '🌿' : '🤔', confianza, [otras.length && 'También podría ser: ' + otras.join(', ') + '.', f.confianza !== 'alta' && 'Otra foto más de cerca, de la flor o de la hoja, puede ayudar.', f.resumen], f.confianza === 'alta' ? '' : 'ojo'),
    panel(EMOJI_SALUD[sal.estado] ?? '🔍', SALUD[sal.estado] ?? SALUD.no_se_ve, [sal.detalle, sal.que_hacer], sal.estado === 'atencion' ? 'ojo' : ''),
    el('section', { className: 'panel' }, el('h2', {}, emoji('🧑‍🌾'), 'Cómo cuidarla'),
      el('dl', { className: 'cuidados' }, Object.entries(CUIDADOS).filter(([k]) => c[k]).map(([k, t]) => el('div', {}, emoji(EMOJIS[k]), el('dt', { textContent: t }), el('dd', { textContent: c[k] }))))),
    panel(EMOJI_TOXICA[tox.nivel] ?? '❔', TOXICA[tox.nivel] ?? TOXICA.desconocida, [tox.detalle, 'No la comas ni la uses como remedio por lo que diga esta app: puede equivocarse.'], tox.nivel === 'toxica' ? 'peligro' : tox.nivel === 'segura' ? '' : 'ojo'),
    panel('🌎', 'De dónde viene', [f.origen]),
    panel('✨', '¿Sabías que…?', [f.curiosidad]),
    preguntas(planta),
    botonFoto('Escanear otra planta'),
    boton('Borrar esta planta', async () => {
      if (!confirm('¿Borrar esta planta de Mis plantas?')) return;
      await borrar(planta.id);
      ir('#/mias');
    }, 'discreto'),
  );
  seccion(nueva ? '' : '#/mias');
}

function preguntas(planta) {
  const charla = el('div', { ariaLive: 'polite' });
  const agregar = ({ pregunta, respuesta }) => charla.append(el('div', { className: 'charla' }, el('strong', { textContent: pregunta }), el('p', { textContent: respuesta }), botonLeer(() => respuesta)));
  planta.charla.forEach(agregar);
  const campo = el('input', { type: 'text', id: 'pregunta', maxLength: 500, autocomplete: 'off', placeholder: '¿La puedo tener adentro?', required: true });
  const enviar = el('button', { textContent: 'Preguntar' });
  const nota = el('p', { role: 'status', hidden: true });
  const form = el('form', {}, el('label', { htmlFor: 'pregunta', textContent: '💬 ¿Qué más querés saber?' }), campo, enviar, nota);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const pregunta = campo.value.trim();
    if (!pregunta) return;
    enviar.disabled = true;
    nota.hidden = false;
    nota.textContent = 'Pensando la respuesta…';
    try {
      const { respuesta } = await pedir({ modo: 'preguntar', pregunta, ficha: planta.ficha, charla: planta.charla.slice(-4) });
      const una = { pregunta, respuesta };
      planta.charla.push(una);
      agregar(una);
      campo.value = '';
      nota.hidden = true;
      // Si la borró mientras esperaba, no la volvemos a guardar.
      if (await traer(planta.id)) await guardar(planta);
    } catch (e) {
      nota.hidden = false;
      nota.textContent = explicar(e);
    }
    enviar.disabled = false;
  };
  return el('section', { className: 'panel' }, charla, form);
}

/* ---------- navegación ---------- */
async function navegar() {
  if (!localStorage.getItem('codigo')) return pantallaCodigo();
  const [, donde, id] = location.hash.split('/');
  vista++;
  const mia = vista;
  try {
    if (donde === 'mias') return await pantallaMias();
    if (donde === 'planta') {
      const p = await traer(Number(id));
      if (mia !== vista) return;
      return p ? pantallaPlanta(p) : ir('#/mias');
    }
    pantallaInicio();
  } catch (e) {
    if (mia === vista) pantallaAviso('No pude abrir tus plantas', explicar(e));
  }
}
addEventListener('hashchange', navegar);
addEventListener('pagehide', callar);
window.speechSynthesis?.getVoices(); // algunas voces tardan en cargar
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
navegar();
