import { SERVIDOR } from './config.js';

const app = document.getElementById('app');
const camara = document.getElementById('camara');
const galeria = document.getElementById('galeria');
const barra = document.getElementById('barra');
const ICONO_CAMARA = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" aria-hidden="true"><path d="M6 15h8l4-6h12l4 6h8v24H6z"/><path d="M24 35V25m0 4c-5 0-7-3-7-7 5 0 7 3 7 7zm0-3c0-4 2-6 6-6 0 4-2 6-6 6z"/></svg>';
const ICONO_SEMILLA = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M24 5c10 10 14 16 14 24a14 14 0 0 1-28 0C10 21 14 15 24 5z"/><path d="M24 18v15"/></svg>';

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
  bandeja = null;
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
const botonFoto = (txt, tipo) => {
  const b = boton('', () => pedirFoto(camara, tipo), 'principal con-icono ' + tipo);
  b.innerHTML = tipo === 'semilla' ? ICONO_SEMILLA : ICONO_CAMARA;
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
async function pedir(datos, espera = 100000) {
  let r;
  try {
    r = await fetch(SERVIDOR, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo: localStorage.getItem('codigo') ?? '', ...datos }),
      signal: AbortSignal.timeout?.(espera),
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
async function achicar(archivo, lado) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const copia = (tope, calidad) => {
      const k = Math.min(1, tope / Math.max(img.naturalWidth, img.naturalHeight));
      const c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', calidad);
    };
    return { grande: copia(lado, 0.85), chica: copia(720, 0.75) };
  } catch {
    throw new Aviso('No pude abrir esa foto. Probá con otra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
let destino = 'planta'; // qué se está por escanear
function pedirFoto(entrada, tipo) {
  destino = tipo;
  entrada.click();
}
for (const entrada of [camara, galeria]) {
  entrada.onchange = () => {
    const archivo = entrada.files[0];
    entrada.value = '';
    if (archivo) recibir(archivo);
  };
}

// Mientras se escanea, la dirección es #/nueva: así el botón "atrás" del celular vuelve al inicio y no cierra la app.
function entrarEnNueva() {
  if (location.hash !== '#/nueva') history.pushState(null, '', '#/nueva');
}

const MAX_FOTOS = 3;
let bandeja = null; // semilla que se está preparando: { fotos, pista }

async function recibir(archivo) {
  const semilla = destino === 'semilla';
  const previa = semilla ? bandeja : null;
  entrarEnNueva();
  mostrar(el('div', { className: 'inicio' }, el('h1', { textContent: 'Preparando la foto…' })));
  const mia = vista;
  try {
    const foto = await achicar(archivo, semilla ? 1600 : 1280); // en las semillas importan los detalles chiquitos
    if (mia !== vista) return;
    if (!semilla) return buscarPlanta(foto);
    pantallaSemilla({ fotos: [...(previa?.fotos ?? []), foto].slice(0, MAX_FOTOS), pista: previa?.pista ?? '' });
  } catch (e) {
    if (mia !== vista) return;
    pantallaAviso(destino, 'No se pudo usar la foto', explicar(e), previa && (() => pantallaSemilla(previa)), null, null, 'Volver a mis fotos');
  }
}

const datosDe = (foto) => foto.grande.split(',')[1];

function buscarPlanta(foto) {
  buscar({
    tipo: 'planta', foto: foto.chica, titulo: 'Mirando tu planta…', texto: 'Puede tardar unos segundos. No cierres la app.',
    pedido: { modo: 'identificar', imagen: datosDe(foto) }, otraVez: () => buscarPlanta(foto),
    nada: ['No encontré una planta', 'Acercate a las hojas o a la flor y sacá otra foto con buena luz.'],
  });
}

function buscarSemilla(b) {
  buscar({
    tipo: 'semilla', foto: b.fotos[0].chica, titulo: 'Estudiando tu semilla…',
    texto: 'Muchas semillas se parecen, así que me tomo mi tiempo. Puede tardar hasta dos minutos. Dejá la app abierta.',
    pedido: { modo: 'semilla', imagenes: b.fotos.map(datosDe), pista: b.pista }, otraVez: () => pantallaSemilla(b),
    nada: ['No encontré una semilla', 'Poné la semilla sobre un papel blanco y sacá otra foto bien de cerca.'],
  });
}

async function buscar({ tipo, foto, titulo, texto, pedido, otraVez, nada }) {
  mostrar(
    el('img', { className: 'retrato', src: foto, alt: 'La foto que sacaste' }),
    el('h1', { textContent: titulo }),
    el('div', { className: 'espera', role: 'progressbar', ariaLabel: 'Buscando' }),
    el('p', { textContent: texto }),
    boton('Cancelar', () => ir('#/')),
  );
  const mia = vista;
  // Que la pantalla no se apague mientras espera.
  const despierta = navigator.wakeLock?.request('screen').catch(() => null);
  try {
    const ficha = await pedir(pedido, tipo === 'semilla' ? 150000 : 100000);
    const encontrada = ficha['es_' + tipo];
    const cosa = { id: Date.now(), tipo, foto, ficha, charla: [] };
    if (pedido.pista) cosa.pista = pedido.pista;
    const seGuardo = encontrada && await guardar(cosa).then(() => true, (e) => console.error(e));
    if (mia !== vista) return;
    if (!encontrada) return pantallaAviso(tipo, nada[0], ficha.mensaje || nada[1], null, foto);
    history.replaceState(null, '', '#/planta/' + cosa.id);
    pantallaFicha(cosa, true, seGuardo);
  } catch (e) {
    if (mia !== vista) return;
    if (e.codigoMalo) return pantallaCodigo('Hay que poner el código familiar de nuevo.');
    pantallaAviso(tipo, 'No pude consultar a la IA', explicar(e), otraVez, foto, e.detalle);
  } finally {
    despierta?.then((d) => d?.release());
  }
}

/* ---------- pantallas ---------- */
const volver = (txt = 'Volver al inicio', ruta = '#/') => boton('‹ ' + txt, () => ir(ruta), 'volver');

function pantallaAviso(tipo, titulo, mensaje, reintentar, foto, detalle, textoReintentar = 'Probar de nuevo') {
  mostrar(
    volver(),
    foto && el('img', { className: 'retrato', src: foto, alt: 'La foto que sacaste' }),
    el('h1', { textContent: titulo }),
    el('p', { textContent: mensaje, role: 'alert' }),
    detalle && el('details', {}, el('summary', { textContent: 'Ver el motivo técnico' }), el('p', { textContent: detalle })),
    reintentar && boton(textoReintentar, reintentar, 'principal'),
    boton('Sacar otra foto', () => pedirFoto(camara, tipo), reintentar ? '' : 'principal'),
  );
}

// Cuando sube una foto de la galería hay que saber qué es.
function pantallaSubir() {
  const opcion = (tipo, icono, txt) => {
    const b = boton('', () => pedirFoto(galeria, tipo), 'opcion');
    b.append(emoji(icono), txt);
    return b;
  };
  entrarEnNueva();
  mostrar(volver(), el('h1', { textContent: '¿Qué hay en la foto?' }), opcion('planta', '🪴', 'Una planta'), opcion('semilla', '🌰', 'Una semilla'));
}

function pantallaSemilla(b) {
  const faltan = MAX_FOTOS - b.fotos.length;
  const campo = el('textarea', { id: 'pista', rows: 3, maxLength: 500, value: b.pista, placeholder: 'Por ejemplo: la saqué de un fruto amarillo, de un árbol alto.' });
  campo.oninput = () => { b.pista = campo.value; };
  const quitar = (i) => {
    b.fotos.splice(i, 1);
    b.fotos.length ? pantallaSemilla(b) : ir('#/');
  };
  mostrar(
    volver(),
    el('h1', { textContent: 'Tu semilla' }),
    el('div', { className: 'grilla tres' }, b.fotos.map((f, i) => el('figure', {}, el('img', { src: f.chica, alt: 'Foto ' + (i + 1) }), boton('Quitar', () => quitar(i), 'discreto')))),
    faltan > 0 && el('section', { className: 'panel' },
      el('h2', {}, emoji('📸'), 'Más fotos, más acierto'),
      el('p', { textContent: 'Ayuda mucho ver la semilla del otro lado, al lado de una moneda, o el fruto o la vaina de donde salió.' }),
      el('div', { className: 'par' }, boton('Sacar otra', () => pedirFoto(camara, 'semilla')), boton('Subir otra', () => pedirFoto(galeria, 'semilla')))),
    el('div', { className: 'campo' }, el('label', { htmlFor: 'pista', textContent: '¿Sabés algo de esta semilla? (si no, dejalo vacío)' }), campo),
    boton('Identificar semilla', () => buscarSemilla(b), 'principal grande'),
  );
  bandeja = b; // mostrar() la vacía, por eso va después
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

const esSemilla = (p) => p.tipo === 'semilla';
const SECCIONES = {
  planta: { ruta: '#/mias', titulo: 'Mis plantas', una: 'planta', escanear: 'Escanear planta' },
  semilla: { ruta: '#/semillas', titulo: 'Mis semillas', una: 'semilla', escanear: 'Escanear semilla' },
};

async function pantallaInicio() {
  const recientes = el('div', { className: 'recientes' });
  mostrar(
    el('section', { className: 'portada' },
      el('h1', { textContent: 'Mi Planta' }),
      el('p', { textContent: 'Sacá una foto y te cuento qué es y cómo cuidarla.' }),
      el('img', { src: 'planta.svg', alt: '', width: 400, height: 372 }),
      el('div', { className: 'par' }, botonFoto('Escanear planta', 'planta'), botonFoto('Escanear semilla', 'semilla')),
      boton('Subir una foto', pantallaSubir, 'claro')),
    el('section', { className: 'ultimas' }, el('h2', { textContent: 'Lo último que escaneaste' }), recientes),
  );
  app.className = 'verde';
  seccion('#/');
  const mia = vista;
  const cosas = await todas().catch(() => []);
  if (mia !== vista) return;
  recientes.append(...(cosas.length ? cosas.slice(0, 3).map(tarjeta) : [el('p', { className: 'suave', textContent: 'Las plantas y semillas que escanees se guardan solas.' })]));
}

function tarjeta(p) {
  const b = boton('', () => ir('#/planta/' + p.id), 'tarjeta');
  b.append(el('img', { src: p.foto, alt: '' }), el('span', {}, esSemilla(p) && emoji('🌰'), p.ficha.nombre_comun));
  return b;
}

async function pantallaMias(tipo) {
  const mia = vista;
  const s = SECCIONES[tipo];
  const cosas = (await todas()).filter((p) => esSemilla(p) === (tipo === 'semilla'));
  if (mia !== vista) return;
  mostrar(
    el('header', {}, el('h1', { textContent: s.titulo }),
      cosas.length > 0 && el('p', { className: 'suave', textContent: `${cosas.length} ${cosas.length === 1 ? s.una + ' guardada' : s.una + 's guardadas'}` })),
    cosas.length
      ? el('div', { className: 'grilla' }, cosas.map(tarjeta))
      : el('div', { className: 'vacio' }, el('img', { src: 'planta.svg', alt: '' }), el('p', { textContent: `Todavía no hay ninguna. Cada ${s.una} que escanees se guarda acá sola.` })),
    botonFoto(s.escanear, tipo),
    boton('Subir una foto', () => pedirFoto(galeria, tipo)),
  );
  seccion(s.ruta);
}

/* ---------- ficha ---------- */
const CONFIANZA = { alta: 'Estoy bastante segura', media: 'Creo que es esta, pero puede ser otra', baja: 'No estoy segura' };
const TOXICA = { segura: ['✅', 'No se conoce como tóxica'], precaucion: ['⚠️', 'Tené cuidado', 'ojo'], toxica: ['🚫', 'Es tóxica', 'peligro'], desconocida: ['❔', 'No sé si es tóxica', 'ojo'] };
const SALUD = { sana: ['💚', 'Se la ve sana'], atencion: ['🩹', 'Necesita atención', 'ojo'], no_se_ve: ['🔍', 'No alcanzo a ver si está sana'] };
const ESTADO = { buena: ['💚', 'Parece en buen estado'], dudosa: ['🩹', 'Puede que no sirva', 'ojo'], no_se_ve: ['🔍', 'No alcanzo a ver si está buena'] };

const CUIDADOS = { riego: ['💧', 'Riego'], luz: ['☀️', 'Luz'], tierra: ['🪴', 'Tierra y maceta'], temperatura: ['🌡️', 'Frío y calor'], poda: ['✂️', 'Poda'], abono: ['🌱', 'Abono'], tiempo: ['⏳', 'Cuánto tarda en dar'] };
const SIEMBRA = { epoca: ['📅', 'Cuándo sembrar'], preparacion: ['🥣', 'Antes de sembrar'], como: ['📏', 'Cómo sembrarla'], tierra: ['🪴', 'Tierra'], ambiente: ['☀️', 'Luz y temperatura'], riego: ['💧', 'Riego'], germinacion: ['🌱', 'Cuánto tarda en nacer'], trasplante: ['🏡', 'Trasplante'] };
const COSECHA = { cuando: ['👀', 'Cuándo está lista'], como: ['🧺', 'Cómo sacarla y limpiarla'], herencia: ['🧬', '¿Sale igual a la madre?'] };
const GUARDADO = { aguanta: ['❓', '¿Se puede guardar?'], secado: ['🌬️', 'Secado'], envase: ['🫙', 'Envase y etiqueta'], lugar: ['❄️', 'Dónde guardarla'], duracion: ['⏳', 'Cuánto dura'] };

// Cada sección se dibuja y se lee en voz alta a partir de los mismos datos.
function seccionesDe(f, tipo) {
  const semilla = tipo === 'semilla';
  const segura = f.confianza === 'alta';
  const otras = f.otras_posibilidades ?? [];
  const parrafos = ([icono, titulo, clase = ''], ...textos) => ({ icono, titulo, clase, textos: textos.filter(Boolean) });
  const lista = (icono, titulo, nombres, datos = {}) => ({ icono, titulo, clase: '', items: Object.entries(nombres).filter(([k]) => datos[k]).map(([k, n]) => [...n, datos[k]]) });
  const nivel = (tabla, clave, defecto) => tabla[clave] ?? tabla[defecto];

  const confianza = parrafos([segura ? '🌿' : '🤔', CONFIANZA[f.confianza] ?? CONFIANZA.baja, segura ? '' : 'ojo'],
    otras.length && 'También podría ser: ' + otras.map((o) => o.replace(/\.\s*$/, '')).join('; ') + '.',
    !segura && (semilla ? 'Una foto del fruto o la vaina, o contarme de dónde salió, puede ayudar.' : 'Otra foto más de cerca, de la flor o de la hoja, puede ayudar.'),
    f.resumen);
  const tox = parrafos(nivel(TOXICA, f.toxicidad?.nivel, 'desconocida'), f.toxicidad?.detalle, 'No la comas ni la uses como remedio por lo que diga esta app: puede equivocarse.');
  const final = [tox, parrafos(['🌎', 'De dónde viene'], f.origen), parrafos(['✨', '¿Sabías que…?'], f.curiosidad)];

  const todas = semilla
    ? [confianza,
      parrafos(['🔎', 'En qué me fijé'], f.observacion),
      parrafos(nivel(ESTADO, f.estado?.nivel, 'no_se_ve'), f.estado?.detalle, f.estado?.prueba),
      lista('🌱', 'Cómo sembrarla', SIEMBRA, f.siembra),
      lista('🧑‍🌾', 'Cómo cuidar la planta', CUIDADOS, f.cuidados),
      lista('🧺', 'Cómo sacar semillas', COSECHA, f.cosecha),
      lista('🫙', 'Cómo guardarlas', GUARDADO, f.guardado),
      ...final]
    : [confianza,
      parrafos(nivel(SALUD, f.salud?.estado, 'no_se_ve'), f.salud?.detalle, f.salud?.que_hacer),
      lista('🧑‍🌾', 'Cómo cuidarla', CUIDADOS, f.cuidados),
      ...final];
  return todas.filter((s) => s.textos?.length || s.items?.length);
}

function dibujar(s) {
  return el('section', { className: 'panel ' + s.clase }, el('h2', {}, emoji(s.icono), s.titulo),
    s.items
      ? el('dl', { className: 'cuidados' }, s.items.map(([icono, nombre, texto]) => el('div', {}, emoji(icono), el('dt', { textContent: nombre }), el('dd', { textContent: texto }))))
      : s.textos.map((t) => el('p', { textContent: t })));
}

function pantallaFicha(cosa, nueva = false, seGuardo = true) {
  const f = cosa.ficha;
  const tipo = esSemilla(cosa) ? 'semilla' : 'planta';
  const s = SECCIONES[tipo];
  const partes = seccionesDe(f, tipo);
  const paraLeer = () => [f.nombre_comun, ...partes.flatMap((p) => [p.titulo, ...(p.textos ?? p.items.map(([, n, t]) => `${n}: ${t}`))])]
    .map((t) => t.replace(/[.\s]+$/, '')).join('.\n') + '.';

  mostrar(
    nueva ? volver() : volver(s.titulo, s.ruta),
    el('img', { className: 'retrato', src: cosa.foto, alt: 'Foto de ' + f.nombre_comun }),
    el('header', {}, el('h1', { textContent: (tipo === 'semilla' ? 'Semilla de ' : '') + f.nombre_comun }), el('p', { className: 'cientifico', lang: 'la', textContent: f.nombre_cientifico })),
    nueva && el('p', { className: 'guardada', textContent: seGuardo ? '✓ Ya está en ' + s.titulo : 'No se pudo guardar en este celular' }),
    cosa.pista && el('p', { className: 'suave', textContent: 'Tu dato: ' + cosa.pista }),
    botonLeer(paraLeer),
    ...partes.map(dibujar),
    preguntas(cosa),
    botonFoto(`Escanear otra ${tipo}`, tipo),
    boton(`Borrar esta ${tipo}`, async () => {
      if (!confirm(`¿Borrar esta ${tipo} de ${s.titulo}?`)) return;
      await borrar(cosa.id);
      ir(s.ruta);
    }, 'discreto'),
  );
  seccion(nueva ? '' : s.ruta);
}

function preguntas(planta) {
  const charla = el('div', { ariaLive: 'polite' });
  const agregar = ({ pregunta, respuesta }) => charla.append(el('div', { className: 'charla' }, el('strong', { textContent: pregunta }), el('p', { textContent: respuesta }), botonLeer(() => respuesta)));
  planta.charla.forEach(agregar);
  const campo = el('input', { type: 'text', id: 'pregunta', maxLength: 500, autocomplete: 'off', placeholder: esSemilla(planta) ? '¿La puedo sembrar ahora?' : '¿La puedo tener adentro?', required: true });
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
    if (donde === 'mias') return await pantallaMias('planta');
    if (donde === 'semillas') return await pantallaMias('semilla');
    if (donde === 'planta') {
      const p = await traer(Number(id));
      if (mia !== vista) return;
      return p ? pantallaFicha(p) : ir('#/mias');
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
