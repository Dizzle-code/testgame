// The page around the game: pictures, sound, pointers and menus. The world itself runs in nebelmark.wasm,
// built from blood/*.blood; session.js keeps the worlds of all players in step.
import { Host, Guest, cleanName } from './session.js';
import { findCode, unpack } from './net.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const store = {
  get(k) { try { return localStorage.getItem('nebelmark.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('nebelmark.' + k, v); } catch { /* private mode */ } },
};
const COLORS = ['#3f8efc', '#f0503c', '#f8c830', '#a860e8', '#38c8b0', '#f88830', '#f080b8', '#e8e8f0'];
const GOODS = ['Holz', 'Stein', 'Nahrung', 'Gold'];
const VILLAGES = ['Falkenstein', 'Rotfels', 'Goldau', 'Veilchental', 'Seehafen', 'Kürbishain', 'Rosenbruck', 'Winterfeld'];
const BUILD = [
  ['Rathaus', 'Das Herz deines Dorfes. Fällt es, bist du raus.'],
  ['Haus', 'Platz für 6 weitere Leute.'],
  ['Holzfäller', 'Bringt Holz. Baue ihn an einen Wald.'],
  ['Steinbruch', 'Bringt Stein. Baue ihn an graue Felsen.'],
  ['Bauernhof', 'Bringt Nahrung.'],
  ['Goldmine', 'Bringt Gold. Baue sie an Felsen mit Gold.'],
  ['Kaserne', 'Bildet Schwert-, Speer- und Bogenkämpfer aus.'],
  ['Reitstall', 'Bildet Reiter aus.'],
  ['Werkstatt', 'Baut Katapulte gegen Gebäude.'],
  ['Schmiede', 'Bessere Waffen und Rüstungen für alle Krieger.'],
  ['Wachturm', 'Schießt auf Feinde und erweitert dein Gebiet.'],
  ['Mauer', 'Hält Feinde auf, deine Leute kommen durch. Ziehen baut eine Reihe.'],
];
const UNITS = [
  ['Schwertkämpfer', 'Stark gegen Speere.'], ['Speerträger', 'Billig und stark gegen Reiter.'],
  ['Bogenschütze', 'Trifft aus der Ferne, stark gegen Schwerter.'], ['Reiter', 'Schnell und stark gegen Bogen.'], ['Katapult', 'Zerlegt Gebäude, braucht Schutz.'],
];
const TRAINS = { 6: [1, 0, 2], 7: [3], 8: [4] };
const MARCH = 2, RETREAT = 1;

let e; // the module's exports
let fail = (err) => { console.error(err); show(el('div', { className: 'card' }, el('h2', { textContent: 'Das hat nicht geklappt' }), el('p', { textContent: 'Bitte lade die Seite neu.' }))); };

// ── Pictures from the module ───────────────────────────────────────────────

const pictures = new Map();
function picture(kind, owner, size = 48) {
  const key = kind + ':' + owner + ':' + size;
  if (!pictures.has(key)) {
    const p = e.blood_alloc(size * size * 4, 16) >>> 0;
    e.v_icon(kind, owner, p, size * size, size);
    pictures.set(key, new ImageData(new Uint8ClampedArray(e.memory.buffer, p, size * size * 4).slice(), size, size));
    e.blood_free(p, size * size * 4);
  }
  const c = el('canvas', { width: size, height: size });
  c.getContext('2d').putImageData(pictures.get(key), 0, 0);
  return c;
}
function qrCanvas(text) {
  const bytes = new TextEncoder().encode(text);
  const a = e.blood_alloc(bytes.length, 16) >>> 0, b = e.blood_alloc(6400, 16) >>> 0;
  new Uint8Array(e.memory.buffer, a, bytes.length).set(bytes);
  const n = e.q_make(a, bytes.length, b, 6400);
  const dark = new Uint8Array(e.memory.buffer, b, n * n).slice();
  e.blood_free(a, bytes.length);
  e.blood_free(b, 6400);
  const q = 4, s = 6, c = el('canvas', { width: (n + q * 2) * s, height: (n + q * 2) * s });
  c.setAttribute('aria-label', 'QR-Code');
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#000';
  for (let i = 0; i < n * n; i++) if (dark[i]) x.fillRect((i % n + q) * s, (Math.floor(i / n) + q) * s, s, s);
  return c;
}

// ── Sound ──────────────────────────────────────────────────────────────────

const sound = {
  on: store.get('sound') !== '0', music: store.get('music') !== '0', at: 0, last: {},
  wake() {
    if (!this.on) return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.synth = e.s_new();
      this.pcm = e.blood_alloc(4096, 16) >>> 0;
      e.s_music(this.synth, this.music ? 1 : 0);
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
  },
  play(k) {
    if (!this.on || !this.synth || performance.now() - (this.last[k] || 0) < 70) return;
    this.last[k] = performance.now();
    e.s_play(this.synth, k);
  },
  pump() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.at < c.currentTime) this.at = c.currentTime + 0.02;
    while (this.at < c.currentTime + 0.1) {
      e.s_render(this.synth, this.pcm, 1024, c.sampleRate);
      const b = c.createBuffer(1, 1024, c.sampleRate);
      b.copyToChannel(new Float32Array(e.memory.buffer, this.pcm, 1024), 0);
      const src = c.createBufferSource();
      src.buffer = b; src.connect(c.destination); src.start(this.at);
      this.at += 1024 / c.sampleRate;
    }
  },
  set(on, music) {
    this.on = on; this.music = music;
    store.set('sound', on ? '1' : '0'); store.set('music', music ? '1' : '0');
    if (this.synth) e.s_music(this.synth, music ? 1 : 0);
    if (on) this.wake(); else this.ctx?.suspend();
  },
};
addEventListener('pointerdown', () => sound.wake(), true);
addEventListener('keydown', () => sound.wake(), true);

// ── Screens ────────────────────────────────────────────────────────────────

function show(node, dim = false) {
  stopCamera();
  $('screen').replaceChildren(...(node ? [node] : []));
  $('screen').className = dim ? 'dim' : '';
}
const button = (text, onclick, className = '') => el('button', { textContent: text, onclick: () => { sound.play(20); onclick(); }, className });

let session = null;

function menu() {
  leave();
  const name = el('input', { value: store.get('name') || '', maxLength: 14, placeholder: 'z. B. Mia', autocomplete: 'off' });
  const save = () => { const n = cleanName(name.value || 'Gast'); store.set('name', n); return n; };
  show(el('div', { className: 'card' },
    el('h1', { textContent: 'NEBELMARK' }),
    el('p', { textContent: 'Baue dein Dorf, bilde Krieger aus und erobere die Mark.' }),
    el('label', {}, 'Dein Name', name),
    el('div', { className: 'stack' },
      button('Allein spielen', () => { save(); setup(false); }, 'go'),
      button('Spiel mit Freunden starten', () => { save(); setup(true); }),
      button('Bei Freunden mitspielen', () => { save(); joinScreen(); }),
      button('So geht’s', help))));
}

function help() {
  show(el('div', { className: 'card' }, el('h2', { textContent: 'So geht’s' }),
    el('ul', {},
      el('li', { textContent: 'Baue Holzfäller, Bauernhof, Steinbruch und Goldmine. Sie arbeiten von selbst.' }),
      el('li', { textContent: 'Häuser schaffen Platz. In der Kaserne bildest du Krieger aus.' }),
      el('li', { textContent: 'Speer schlägt Reiter, Reiter schlägt Bogen, Bogen schlägt Schwert, Schwert schlägt Speer.' }),
      el('li', { textContent: 'Moorwichte bewachen Gold in der Wildnis. Jeder besiegte Wicht bringt 12 Gold.' }),
      el('li', { textContent: 'Wer sein Rathaus verliert, ist raus. Das letzte Dorf gewinnt.' })),
    el('p', {}, el('b', { textContent: 'Maus: ' }), 'Linksklick wählt aus, Ziehen wählt mehrere, Rechtsklick schickt los. Mausrad zoomt, WASD oder Pfeile bewegen die Karte. ',
      el('b', { textContent: 'Q' }), ' alle Krieger, ', el('b', { textContent: 'H' }), ' zum Rathaus, ', el('b', { textContent: 'R' }), ' Rückzug, ', el('b', { textContent: 'Esc' }), ' abbrechen.'),
    el('p', {}, el('b', { textContent: 'Handy: ' }), 'Ziehen bewegt die Karte, zwei Finger zoomen. Tippe Krieger an und dann das Ziel.'),
    button('Zurück', menu)));
}

function setup(friends) {
  const count = el('select', {}, ...[2, 3, 4, 5, 6, 7, 8].map((n) => el('option', { value: n, textContent: n + ' Dörfer', selected: n === (friends ? 6 : 4) })));
  const level = el('select', {}, ...['Gemütlich', 'Normal', 'Schwer'].map((t, i) => el('option', { value: i, textContent: t, selected: i === (friends ? 0 : 1) })));
  show(el('div', { className: 'card' }, el('h2', { textContent: friends ? 'Spiel mit Freunden' : 'Allein spielen' }),
    el('div', { className: 'two' }, el('label', {}, 'Wie viele Dörfer?', count), el('label', {}, 'Computergegner', level)),
    friends ? el('p', { className: 'note', textContent: 'Freie Dörfer spielt der Computer. Freunde können auch später noch einsteigen.' }) : null,
    el('div', { className: 'stack' },
      button(friends ? 'Weiter' : 'Los geht’s', () => {
        const h = new Host({ seed: (Math.random() * 2 ** 31) | 0, count: Number(count.value), level: Number(level.value) }, store.get('name') || 'Gast');
        attach(h);
        if (friends) lobby(); else h.start();
      }, 'go'),
      button('Zurück', menu))));
}

const seats = () => el('div', { className: 'seats' }, ...session.names.map((n, i) => {
  const dot = el('i'); dot.style.background = COLORS[i];
  return el('div', {}, dot, session.humans[i] ? n : 'Computer');
}));
const linkFor = (code) => location.href.split('#')[0] + '#' + code;

async function copy(text, b) {
  const old = b.textContent;
  try { await navigator.clipboard.writeText(text); b.textContent = 'Kopiert!'; }
  catch { window.prompt('Zum Kopieren:', text); }
  setTimeout(() => { b.textContent = old; }, 1500);
}

let refreshLobby = () => {};
/** The host's screen for inviting, before the start or during the game. */
async function lobby() {
  const h = session;
  const list = el('div'), qr = el('div', { className: 'qr' }, 'Einladung wird gemacht …'), error = el('p', { className: 'error' });
  const answer = el('input', { placeholder: 'Antwort-Code hier einfügen', autocomplete: 'off' });
  const bLink = button('Link kopieren', () => copy(linkFor(code), bLink)), bCode = button('Code kopieren', () => copy(code, bCode));
  let code = '';
  bLink.disabled = bCode.disabled = true;
  const take = async (text) => {
    const c = findCode(text);
    if (!c) { if (text) error.textContent = 'Das ist kein gültiger Code.'; return false; }
    try { await h.accept(c); answer.value = ''; error.textContent = 'Antwort gelesen, Verbindung wird aufgebaut …'; return true; }
    catch (err) { error.textContent = /^(Das|Diese)/.test(err.message) ? err.message : 'Dieser Code ist unvollständig oder beschädigt.'; return false; }
  };
  answer.oninput = () => take(answer.value);
  const cam = el('div');
  const card = el('div', { className: 'card' }, el('h2', { textContent: 'Freunde einladen' }), list,
    el('p', { className: 'note' }, el('b', { textContent: '1. ' }), 'Dein Freund scannt diesen Code oder bekommt ihn als Link. Jede Einladung gilt für eine Person.'),
    qr, el('div', { className: 'two', style: 'margin-top:8px' }, bLink, bCode),
    el('p', { className: 'note', style: 'margin-top:12px' }, el('b', { textContent: '2. ' }), 'Sein Gerät zeigt dann einen Antwort-Code. Scanne ihn oder füge ihn hier ein.'),
    button('Antwort scannen', () => scan(cam, take)), cam, el('label', {}, answer), error,
    el('p', { className: 'note', textContent: 'Alle müssen im selben WLAN sein, denn es ist kein Server dazwischen.' }),
    el('div', { className: 'stack' }, button(h.running ? 'Zurück ins Spiel' : 'Spiel starten', () => { refreshLobby = () => {}; if (h.running) show(null); else h.start(); }, 'go'),
      h.running ? null : button('Abbrechen', menu)));
  show(card, h.running);
  let mine = 0;
  const fresh = async () => {
    const turn = ++mine;
    // A used invitation must not stay on the screen.
    delete card.dataset.code;
    bLink.disabled = bCode.disabled = true;
    qr.replaceChildren('Einladung wird gemacht …');
    const c = await h.invite();
    if (turn !== mine || session !== h) return;
    code = c;
    qr.replaceChildren(qrCanvas(linkFor(code)));
    card.dataset.code = code;
    bLink.disabled = bCode.disabled = false;
  };
  let people = -1;
  refreshLobby = () => {
    list.replaceChildren(seats());
    const n = h.humans.filter(Boolean).length;
    if (n > people) {
      if (people >= 0) error.textContent = 'Verbunden! Hier ist die Einladung für die nächste Person.';
      if (n < h.names.length) fresh().catch(fail); else qr.replaceChildren('Alle Dörfer sind besetzt.');
    }
    people = n;
  };
  refreshLobby();
}
// Answers opened as a link in another tab of this browser arrive here.
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('nebelmark') : null;
if (channel) channel.onmessage = async (ev) => {
  if (!ev.data?.answer || !(session instanceof Host)) return;
  try { await session.accept(ev.data.answer); channel.postMessage({ taken: ev.data.answer }); } catch { /* meant for another tab */ }
};

function joinScreen(code = '') {
  leave();
  const name = el('input', { value: store.get('name') || '', maxLength: 14, placeholder: 'z. B. Ben', autocomplete: 'off' });
  const input = el('input', { value: code, placeholder: 'Einladungs-Code oder Link', autocomplete: 'off' });
  const error = el('p', { className: 'error' }), cam = el('div');
  const go = async () => {
    const c = findCode(input.value);
    if (!c) { error.textContent = 'Das ist kein gültiger Einladungs-Code.'; return; }
    store.set('name', cleanName(name.value));
    const g = new Guest(cleanName(name.value));
    attach(g);
    try { waiting(g, await g.join(c)); }
    catch (err) { leave(); error.textContent = /^Das ist/.test(err.message) ? err.message : 'Dieser Code ist unvollständig oder beschädigt.'; }
  };
  show(el('div', { className: 'card' }, el('h2', { textContent: 'Bei Freunden mitspielen' }), el('label', {}, 'Dein Name', name),
    code ? null : button('Einladung scannen', () => scan(cam, async (t) => { const c = findCode(t); if (c) { input.value = c; stopCamera(); go(); } return !!c; })), cam,
    el('label', {}, 'Einladung', input), error,
    el('div', { className: 'stack' }, button('Mitspielen', go, 'go'), button('Zurück', menu))));
}

function waiting(g, code) {
  const state = el('p', { textContent: 'Warte auf den Gastgeber …' });
  const bLink = button('Link kopieren', () => copy(linkFor(code), bLink)), bCode = button('Code kopieren', () => copy(code, bCode));
  const steps = el('div', {}, el('p', { textContent: 'Zeig diesen Antwort-Code dem Gastgeber oder schick ihn zurück. Lass diese Seite offen.' }),
    el('div', { className: 'qr' }, qrCanvas(linkFor(code))), el('div', { className: 'two', style: 'margin-top:8px' }, bLink, bCode));
  const card = el('div', { className: 'card' }, el('h2', { textContent: 'Fast geschafft!' }), steps, state,
    el('p', { className: 'note', textContent: 'Klappt es nicht, sind die Geräte vielleicht nicht im selben WLAN, oder das WLAN trennt Geräte voneinander.' }), button('Abbrechen', menu));
  card.dataset.code = code;
  show(card);
  refreshLobby = () => { if (!g.cfg) steps.replaceChildren(el('p', { textContent: 'Verbunden! Gleich geht es los.' }), seats()); };
  g.onnote = (n) => { if (n === 'full') state.textContent = 'Alle Dörfer sind schon besetzt.'; if (n === 'lobby') state.textContent = 'Der Gastgeber startet das Spiel.'; };
}

// ── Camera ─────────────────────────────────────────────────────────────────

let camera = null;
function stopCamera() { camera?.getTracks().forEach((t) => t.stop()); camera = null; }
async function scan(box, found) {
  stopCamera();
  const video = el('video', { muted: true, playsInline: true });
  box.replaceChildren(video);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); }
  catch { box.replaceChildren(el('p', { className: 'error', textContent: 'Keine Kamera verfügbar. Nimm den Link oder den Code.' })); return; }
  camera = stream;
  video.srcObject = stream;
  await video.play();
  let read;
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
    const d = new BarcodeDetector({ formats: ['qr_code'] });
    read = async () => (await d.detect(video))[0]?.rawValue;
  } else {
    if (!window.jsQR) await new Promise((ok, bad) => document.head.append(el('script', { src: 'vendor/jsQR.js', onload: ok, onerror: bad })));
    const c = el('canvas'), x = c.getContext('2d', { willReadFrequently: true });
    read = async () => {
      const k = Math.min(1, 720 / video.videoWidth);
      c.width = video.videoWidth * k; c.height = video.videoHeight * k;
      x.drawImage(video, 0, 0, c.width, c.height);
      return window.jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data;
    };
  }
  while (camera === stream) {
    const text = await read().catch(() => null);
    if (text && camera === stream && await found(text)) { stopCamera(); box.replaceChildren(); return; }
    await new Promise((ok) => setTimeout(ok, 150));
  }
}

// ── A running game ─────────────────────────────────────────────────────────

let game = 0n, view = 0n, me = 0, turns = 0, half = false, debt = 0, ended = false, catching = false;
let cam = { x: 0, y: 0 }, zoom = 3, W = 0, HH = 0, fb = 0, fbSize = 0, image = null;
let plan = 0, ghost = -1, retreat = false, hud = '', drag = null;
let cmd = 0, mapBuf = 0;
const world = $('world'), ctx = world.getContext('2d'), mapCtx = $('map').getContext('2d');
const info = (what, p = me) => e.g_info(game, p, what);

function attach(s) {
  session = s;
  s.onstart = begin;
  s.onroster = () => { refreshLobby(); players(); };
  s.onnote = (t) => toast(t);
  s.onlost = () => {
    if (session !== s) return;
    if (!s.cfg) { joinScreen(); toast('Die Verbindung kam nicht zustande.'); return; }
    show(el('div', { className: 'card' }, el('h2', { textContent: 'Der Gastgeber ist weg' }), el('p', { textContent: 'Du kannst gegen den Computer weiterspielen oder dich neu einladen lassen.' }),
      el('div', { className: 'stack' }, button('Allein weiterspielen', () => { const h = s.takeOver(); attach(h); h.isAlive = (i) => info(6, i) === 1; show(null); players(); }, 'go'), button('Zum Hauptmenü', menu))), true);
  };
}

function begin(cfg, slot) {
  if (view) e.v_free(view);
  if (game) e.g_free(game);
  me = slot;
  game = e.g_new(cfg.seed, cfg.count, cfg.level);
  view = e.v_new(me);
  turns = 0; half = false; debt = 0; ended = false; plan = 0; retreat = false; hud = ''; quest = 0;
  if (session.host) session.isAlive = (i) => info(6, i) === 1;
  refreshLobby = () => {};
  show(null);
  $('hud').hidden = false;
  resize();
  home();
  players();
  goodsBar();
}

function leave() {
  const s = session;
  session = null;
  s?.close();
  refreshLobby = () => {};
  $('hud').hidden = true;
  if (view) e.v_free(view);
  if (game) e.g_free(game);
  view = game = 0n;
}

/** Runs one tick; every second one starts a new turn. */
function tick() {
  if (!half) {
    const c = session.queue.shift();
    for (const [p, list] of c) {
      const n = Math.min(400, list.length);
      new Int32Array(e.memory.buffer, cmd, n).set(list.slice(0, n));
      e.g_command(game, p, cmd, n);
    }
  }
  e.g_tick(game);
  half = !half;
  if (!half && ++turns % 50 === 0) session.mark(turns, e.g_hash(game));
}

let last = performance.now(), frames = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(250, now - last);
  last = now;
  frames++;
  try {
    if (!game || !session) { backdrop(now); sound.pump(); return; }
    const q = session.queue;
    catching = q.length > 25;
    if (catching) {
      const until = performance.now() + 24;
      while (q.length > 2 && performance.now() < until) tick();
      debt = 0;
    } else {
      // A little faster with a backlog, so everybody stays close to the host.
      debt += dt * (q.length > 3 ? 1.25 : 1);
      while (debt >= 50 && (half || q.length)) { tick(); debt -= 50; }
      if (debt > 50) debt = 50;
    }
    move(dt);
    e.v_draw(view, game, fb, W * HH, W, HH, Math.round(cam.x), Math.round(cam.y), Math.floor(debt / 50 * 16));
    image.data.set(new Uint8ClampedArray(e.memory.buffer, fb, W * HH * 4));
    ctx.putImageData(image, 0, 0);
    if (frames % 8 === 0) {
      e.v_map(view, game, mapBuf, 128 * 128, Math.round(cam.x), Math.round(cam.y), W, HH);
      mapCtx.putImageData(new ImageData(new Uint8ClampedArray(e.memory.buffer, mapBuf, 65536).slice(), 128, 128), 0, 0);
      refresh();
    }
    listen();
    sound.pump();
  } catch (err) { fail(err); game = 0n; }
}

// A quiet landscape behind the menu.
let scene = 0n, sceneView = 0n;
function backdrop(now) {
  if (!scene) { scene = e.g_new(20261, 8, 1); sceneView = e.v_new(0); e.v_set(sceneView, 3, 1); for (let i = 0; i < 2600; i++) e.g_tick(scene); }
  if (frames % 3 === 0) e.g_tick(scene);
  const a = now / 60000;
  const x = 63 * 16 + Math.cos(a * 3) * 120 - W / 2, y = 193 * 16 + Math.sin(a * 4) * 90 - HH / 2;
  e.v_draw(sceneView, scene, fb, W * HH, W, HH, Math.round(x), Math.round(y), 16);
  image.data.set(new Uint8ClampedArray(e.memory.buffer, fb, W * HH * 4));
  ctx.putImageData(image, 0, 0);
}

function resize(keep = false) {
  const dpr = window.devicePixelRatio || 1, w = innerWidth * dpr, h = innerHeight * dpr;
  if (!keep) zoom = Math.max(1, Math.round(Math.sqrt(w * h) / 430));
  zoom = Math.max(Math.ceil(Math.max(w, h) / 1100), Math.min(12, zoom));
  const mx = cam.x + W / 2, my = cam.y + HH / 2;
  W = Math.ceil(w / zoom); HH = Math.ceil(h / zoom);
  cam.x = mx - W / 2; cam.y = my - HH / 2;
  if (fb) e.blood_free(fb, fbSize);
  fbSize = W * HH * 4;
  fb = e.blood_alloc(fbSize, 16) >>> 0;
  world.width = W; world.height = HH;
  world.style.width = W * zoom / dpr + 'px'; world.style.height = HH * zoom / dpr + 'px';
  image = ctx.createImageData(W, HH);
  clampCam();
}
addEventListener('resize', () => { if (e) resize(true); });
function clampCam() {
  cam.x = Math.max(-40, Math.min(4096 + 40 - W, cam.x));
  cam.y = Math.max(-40, Math.min(4096 + 90 - HH, cam.y));
}
function centerOn(tx, ty) { cam.x = tx * 16 - W / 2; cam.y = ty * 16 - HH / 2; clampCam(); }
const START = [[63, 193], [193, 63], [63, 63], [193, 193], [128, 38], [128, 218], [38, 128], [218, 128]];
function home() { centerOn(...START[me]); }

const keys = new Set();
function move(dt) {
  const v = dt * 0.45;
  let x = 0, y = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x--;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x++;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y--;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y++;
  if (x || y) { cam.x += x * v; cam.y += y * v; clampCam(); }
}

// ── Orders ─────────────────────────────────────────────────────────────────

const send = (...c) => session.command(c);
const chosen = () => { const n = Math.min(380, e.v_info(view, 0)); return Array.from({ length: n }, (_, i) => e.v_info(view, 100 + i)); };
function orderTo(x, y) {
  const units = chosen(), tx = Math.floor(x / 16), ty = Math.floor(y / 16);
  if (!units.length || tx < 0 || ty < 0 || tx > 255 || ty > 255) return false;
  const target = retreat ? 0 : e.v_point(view, game, 6, Math.round(x), Math.round(y), 0, 0);
  send(3, retreat ? RETREAT : MARCH, tx, ty, target, ...units);
  e.v_set(view, 2, ty * 256 + tx);
  sound.play(22);
  retreat = false;
  hud = '';
  return true;
}
function setPlan(k) {
  plan = k; ghost = -1;
  e.v_set(view, 0, k || -1);
  e.v_set(view, 1, -1);
  if (k) e.v_point(view, game, 7, 0, 0, 0, 0);
  hud = '';
}
const sizeOf = (k) => (k === 11 ? 1 : 2);
const tileFor = (x, y) => {
  const o = (sizeOf(plan) - 1) * 8;
  const tx = Math.floor((x - o) / 16), ty = Math.floor((y - o) / 16);
  return tx < 0 || ty < 0 || tx > 254 || ty > 254 ? -1 : ty * 256 + tx;
};
const canPay = (k) => [0, 1, 2, 3].every((g) => info(g) >= e.g_price(game, me, k, g));
function placeAt(t, more) {
  if (t < 0) return;
  const x = t % 256, y = t >> 8;
  if (!canPay(plan)) { toast('Dafür fehlt dir etwas.', true); sound.play(21); return; }
  if (plan >= 2 && plan <= 5 && info(4) >= info(5)) { toast('Kein Platz für Arbeiter. Baue ein Haus!', true); sound.play(21); return; }
  if (!e.g_can(game, me, plan, x, y)) { toast(['', '', 'Hier ist kein Wald in der Nähe oder kein Platz.', 'Hier sind keine Felsen in der Nähe oder kein Platz.', '', 'Hier ist kein Gold in der Nähe oder kein Platz.'][plan] || 'Hier geht es nicht. Bleib auf freiem Land nah bei deinem Dorf.', true); sound.play(21); return; }
  send(1, plan, x, y);
  if (!more) setPlan(0);
}
function wallLine(a, b) {
  const list = [];
  const [x0, y0, x1, y1] = [a % 256, a >> 8, b % 256, b >> 8], n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  let x = x0, y = y0;
  for (let i = 0; i <= n && i < 60; i++) {
    const nx = Math.round(x0 + (x1 - x0) * i / (n || 1)), ny = Math.round(y0 + (y1 - y0) * i / (n || 1));
    if (nx !== x && ny !== y) list.push(nx, y); // no gaps at corners
    list.push(nx, ny);
    x = nx; y = ny;
  }
  send(1, 11, ...list);
}

// ── Pointers ───────────────────────────────────────────────────────────────

const fingers = new Map();
let pinch = 0, lastTap = { t: 0, x: 0, y: 0 };
const toMap = (x, y) => { const k = (window.devicePixelRatio || 1) / zoom; return [cam.x + x * k, cam.y + y * k]; };
const perCss = () => (window.devicePixelRatio || 1) / zoom;

function zoomBy(d, x = innerWidth / 2, y = innerHeight / 2) {
  const [mx, my] = toMap(x, y);
  zoom += d;
  resize(true);
  const [nx, ny] = toMap(x, y);
  cam.x += mx - nx; cam.y += my - ny;
  clampCam();
}
world.addEventListener('wheel', (ev) => { ev.preventDefault(); if (game && ev.deltaY) zoomBy(ev.deltaY < 0 ? 1 : -1, ev.clientX, ev.clientY); }, { passive: false });
world.addEventListener('contextmenu', (ev) => ev.preventDefault());

world.addEventListener('pointerdown', (ev) => {
  if (!game || ended === 'over') return;
  world.setPointerCapture(ev.pointerId);
  world.focus({ preventScroll: true });
  fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  const touch = ev.pointerType === 'touch';
  if (fingers.size === 2) { const [a, b] = [...fingers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); drag = null; $('frame').hidden = true; return; }
  const [x, y] = toMap(ev.clientX, ev.clientY);
  if (ev.button === 2) {
    if (plan) return setPlan(0);
    const b = e.v_info(view, 1);
    if (!orderTo(x, y) && b >= 0 && TRAINS[e.g_building(game, b, 0)]) { send(7, b, Math.floor(x / 16), Math.floor(y / 16)); sound.play(22); }
    return;
  }
  const kind = ev.button === 1 || (touch && plan !== 11) ? 'pan' : plan === 11 ? 'wall' : plan ? 'place' : 'frame';
  drag = { kind, touch, sx: ev.clientX, sy: ev.clientY, x: ev.clientX, y: ev.clientY, mx: x, my: y, moved: false, tile: plan ? tileFor(x, y) : -1 };
});
world.addEventListener('pointermove', (ev) => {
  if (!game) return;
  const [x, y] = toMap(ev.clientX, ev.clientY);
  if (plan && ev.pointerType !== 'touch') e.v_set(view, 1, tileFor(x, y));
  const f = fingers.get(ev.pointerId);
  if (!f) return;
  f.x = ev.clientX; f.y = ev.clientY;
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > pinch * 1.25) { zoomBy(1, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch = d; }
    if (d < pinch * 0.8) { zoomBy(-1, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch = d; }
    return;
  }
  if (!drag) return;
  if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > (drag.touch ? 10 : 5)) drag.moved = true;
  if (drag.moved && drag.kind === 'pan') {
    cam.x -= (ev.clientX - drag.x) * perCss(); cam.y -= (ev.clientY - drag.y) * perCss();
    clampCam();
  }
  if (drag.moved && drag.kind === 'frame') {
    Object.assign($('frame').style, { left: Math.min(drag.sx, ev.clientX) + 'px', top: Math.min(drag.sy, ev.clientY) + 'px', width: Math.abs(ev.clientX - drag.sx) + 'px', height: Math.abs(ev.clientY - drag.sy) + 'px' });
    $('frame').hidden = false;
  }
  drag.x = ev.clientX; drag.y = ev.clientY;
});
function up(ev) {
  fingers.delete(ev.pointerId);
  const d = drag;
  $('frame').hidden = true;
  if (!d || !game || ev.type === 'pointercancel') { drag = null; return; }
  drag = null;
  const [x, y] = toMap(ev.clientX, ev.clientY).map(Math.round);
  if (d.kind === 'wall') { if (canPay(11)) wallLine(d.tile, tileFor(x, y)); else toast('Dafür fehlt dir Stein.', true); return; }
  if (d.kind === 'place') return placeAt(tileFor(x, y), ev.shiftKey);
  if (d.kind === 'frame' && d.moved) { e.v_point(view, game, ev.shiftKey ? 3 : 2, Math.round(d.mx), Math.round(d.my), x, y); hud = ''; return; }
  if (d.moved || ev.button === 1) return;
  const twice = performance.now() - lastTap.t < 350 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 24;
  lastTap = { t: performance.now(), x: ev.clientX, y: ev.clientY };
  if (twice && !plan && e.v_point(view, game, 5, x, y, 0, 0) > 0) { hud = ''; return; }
  if (d.touch) {
    if (plan) { ghost = tileFor(x, y); e.v_set(view, 1, ghost); hud = ''; return; }
    // With soldiers chosen a tap on anything strange is an order.
    if (e.v_info(view, 0) > 0) {
      const units = chosen();
      const hit = e.v_point(view, game, 0, x, y, 0, 0);
      hud = '';
      if (hit) { sound.play(20); return; }
      units.length && sendTo(units, x, y);
      return;
    }
  }
  if (e.v_point(view, game, ev.shiftKey ? 1 : 0, x, y, 0, 0)) sound.play(20);
  hud = '';
}
/** An order for soldiers whose choice a tap has just dropped: choose them again afterwards. */
function sendTo(units, x, y) {
  const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
  if (tx < 0 || ty < 0 || tx > 255 || ty > 255) return;
  send(3, retreat ? RETREAT : MARCH, tx, ty, retreat ? 0 : e.v_point(view, game, 6, x, y, 0, 0), ...units);
  for (const u of units) e.v_set(view, 4, u);
  e.v_set(view, 2, ty * 256 + tx);
  retreat = false;
  sound.play(22);
}
world.addEventListener('pointerup', up);
world.addEventListener('pointercancel', up);

$('map').addEventListener('pointerdown', (ev) => { $('map').setPointerCapture(ev.pointerId); mapTo(ev); });
$('map').addEventListener('pointermove', (ev) => { if (ev.buttons & 1) mapTo(ev); });
$('map').addEventListener('contextmenu', (ev) => ev.preventDefault());
function mapTo(ev) {
  const r = $('map').getBoundingClientRect();
  const x = (ev.clientX - r.left) / r.width * 256, y = (ev.clientY - r.top) / r.height * 256;
  if (ev.button === 2) orderTo(x * 16, y * 16); else centerOn(x, y);
}

addEventListener('keydown', (ev) => {
  if (!game || ev.target.matches?.('input, select') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  keys.add(ev.code);
  if (ev.repeat) return;
  if (ev.code === 'Escape') { if (plan) setPlan(0); else if (e.v_info(view, 0) || e.v_info(view, 1) >= 0) { e.v_point(view, game, 7, 0, 0, 0, 0); hud = ''; } else if ($('screen').children.length) show(null); else pauseMenu(); }
  if (ev.code === 'KeyQ') army();
  if (ev.code === 'KeyH') home();
  if (ev.code === 'KeyR' && e.v_info(view, 0)) { retreat = !retreat; hud = ''; }
  if (ev.code === 'Space') { ev.preventDefault(); if (alarmAt >= 0) centerOn(alarmAt % 256, alarmAt >> 8); }
  if (ev.key === '+') zoomBy(1);
  if (ev.key === '-') zoomBy(-1);
});
addEventListener('keyup', (ev) => keys.delete(ev.code));
addEventListener('blur', () => keys.clear());
function army() { const n = e.v_point(view, game, 4, 0, 0, 0, 0); hud = ''; if (!n) toast('Du hast noch keine Krieger.'); }
$('b-army').onclick = () => { if (plan) setPlan(0); army(); };
$('b-menu').onclick = () => pauseMenu();

function pauseMenu() {
  const s = session;
  show(el('div', { className: 'card' }, el('h2', { textContent: 'Menü' }), el('div', { className: 'stack' },
    button('Weiterspielen', () => show(null), 'go'),
    s.host ? button('Freunde einladen', lobby) : null,
    s.host ? button(s.paused ? 'Pause beenden' : 'Pause für alle', () => { s.setPaused(!s.paused); players(); show(null); }) : null,
    button('Ton: ' + (sound.on ? 'an' : 'aus'), () => { sound.set(!sound.on, sound.music); pauseMenu(); }),
    button('Musik: ' + (sound.music ? 'an' : 'aus'), () => { sound.set(sound.on, !sound.music); pauseMenu(); }),
    button('Spiel verlassen', () => { if (confirm(s.host && s.links.size ? 'Dann endet das Spiel auch für deine Mitspieler als gemeinsame Partie. Verlassen?' : 'Spiel wirklich verlassen?')) menu(); }, 'bad'))), true);
}

// ── Panels ─────────────────────────────────────────────────────────────────

let toastTimer = 0;
function toast(text, warn = false) {
  const t = $('toast');
  if (!text || text === 'lobby' || text === 'full') return;
  t.textContent = text;
  t.className = 'on' + (warn ? ' warn' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 2800);
}

let alarmAt = -1;
function listen() {
  const bits = e.v_info(view, 2);
  if (catching) { e.v_info(view, 3); return; }
  for (let i = 0; i < 10; i++) if (bits & (1 << i)) sound.play(i);
  const a = e.v_info(view, 3);
  if (a >= 0) { alarmAt = a; toast('Wir werden angegriffen! (Leertaste zeigt, wo)', true); }
}

function players() {
  if (!game || !session) return;
  $('players').replaceChildren(...session.names.map((n, i) => {
    const dot = el('i'); dot.style.background = COLORS[i];
    return el('div', { className: info(6, i) ? '' : 'out' }, dot, session.humans[i] ? n : VILLAGES[i]);
  }), session.paused ? el('b', { textContent: 'PAUSE' }) : '');
}
const goodNodes = [];
function goodsBar() {
  goodNodes.length = 0;
  $('goods').replaceChildren(...[0, 1, 2, 3, 101].map((k) => {
    const t = el('b');
    goodNodes.push(t);
    return el('span', { title: GOODS[k] || 'Leute und Betten' }, k > 100 ? picture(109, me, 24) : picture(200 + k, me, 16), t);
  }));
}

function costs(kind) {
  const box = el('span', { className: 'cost' });
  for (let g = 0; g < 4; g++) {
    const n = e.g_price(game, me, kind, g);
    if (n) box.append(el('span', { className: info(g) < n ? 'miss' : '' }, picture(200 + g, me, 16), String(n)));
  }
  return box;
}
function tileButton(kind, name, title, onclick, on = false) {
  const b = el('button', { className: 'tile' + (canPay(kind) ? '' : ' poor') + (on ? ' on' : ''), title, onclick }, kind < 200 ? picture(kind, me, kind === 0 ? 64 : 48) : null, name, costs(kind));
  return b;
}
const bar = (percent) => { const i = el('i'); i.style.width = percent + '%'; return el('div', { className: 'bar' }, i); };

// Rebuilds the panel only when something in it changed, so clicks never get lost.
function refresh() {
  const res = [0, 1, 2, 3].map((g) => info(g));
  res.forEach((n, i) => { goodNodes[i].textContent = n; });
  goodNodes[4].textContent = info(4) + '/' + info(5);
  goodNodes[4].parentNode.className = info(4) >= info(5) ? 'full' : '';
  if (frames % 64 === 0) players();
  goals();
  finish();
  const units = e.v_info(view, 0), b = e.v_info(view, 1);
  const bv = b >= 0 ? [0, 1, 4, 5, 6, 7, 10, 11, 12, 13, 14].map((w) => e.g_building(game, b, w)) : [];
  const kinds = units ? chosen().reduce((m, u) => { const k = e.g_unit(game, u, 0); if (k >= 0) m[k]++; return m; }, [0, 0, 0, 0, 0]) : [];
  const afford = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 100, 101, 102, 103, 104, 200, 201].map((k) => (canPay(k) ? 1 : 0)).join('');
  const key = [plan, ghost, retreat, units, kinds, b, bv, afford, info(10), info(11), [2, 3, 4, 5].map((k) => info(30 + k)), info(6), catching].join('|');
  if (key === hud) return;
  hud = key;
  const p = $('panel'), scroll = p.querySelector('.row')?.scrollLeft || 0;
  p.replaceChildren(...(catching ? [el('h2', { textContent: 'Hole den Spielstand auf …' })] : !info(6) ? [el('h2', { textContent: 'Du schaust zu' })]
    : plan ? planPanel() : units ? armyPanel(units, kinds) : b >= 0 ? buildingPanel(b) : buildPanel()));
  const row = p.querySelector('.row');
  if (row) row.scrollLeft = scroll;
}
const buildPanel = () => [el('h2', { textContent: 'Bauen' }), el('div', { className: 'row' }, ...[1, 2, 4, 3, 5, 6, 7, 8, 9, 10, 11].map((k) => tileButton(k, BUILD[k][0], BUILD[k][1], () => { sound.play(20); setPlan(k); })))];
function planPanel() {
  const touch = matchMedia('(pointer: coarse)').matches;
  return [el('h2', {}, BUILD[plan][0]), el('p', { textContent: BUILD[plan][1] }), costs(plan),
    el('div', { className: 'row', style: 'margin-top:6px' },
      touch && plan !== 11 ? el('button', { className: 'go', disabled: ghost < 0, textContent: ghost < 0 ? 'Tippe auf die Karte' : 'Hier bauen', onclick: () => placeAt(ghost) }) : null,
      el('button', { textContent: 'Fertig', onclick: () => setPlan(0) }))];
}
function armyPanel(n, kinds) {
  return [el('h2', { textContent: n === 1 ? UNITS[kinds.findIndex(Boolean)]?.[0] || '' : n + ' Krieger' }),
    el('div', { className: 'row' }, ...kinds.flatMap((c, k) => (c ? [el('span', { className: 'troop', title: UNITS[k][0] + ': ' + UNITS[k][1] }, picture(100 + k, me, 48), '×' + c)] : []))),
    el('p', { textContent: retreat ? 'Rückzug: Wähle, wohin sie ohne Kampf laufen sollen.' : 'Rechtsklick oder Tippen schickt sie los. Unterwegs kämpfen sie.' }),
    el('div', { className: 'row' }, el('button', { textContent: 'Rückzug', className: retreat ? 'go' : '', onclick: () => { retreat = !retreat; hud = ''; } }),
      el('button', { textContent: 'Abwählen', onclick: () => { e.v_point(view, game, 7, 0, 0, 0, 0); hud = ''; } }))];
}
function buildingPanel(b) {
  const k = e.g_building(game, b, 0), hp = e.g_building(game, b, 1), full = e.g_building(game, b, 2), done = e.g_building(game, b, 4);
  const out = [el('h2', { textContent: BUILD[k][0] + (done < 100 ? ` – im Bau, ${done} %` : '') }), bar(done < 100 ? done : hp / full * 100)];
  if (done >= 100) {
    if (k >= 2 && k <= 5) out.push(el('p', { textContent: `Bringt ${e.g_building(game, b, 7)} ${GOODS[{ 2: 0, 3: 1, 4: 2, 5: 3 }[k]]} in 10 Sekunden.` })); else out.push(el('p', { textContent: BUILD[k][1] }));
    if (TRAINS[k]) {
      out.push(el('div', { className: 'row' }, ...TRAINS[k].map((u) => tileButton(100 + u, UNITS[u][0], UNITS[u][1], () => {
        if (info(4) >= info(5)) toast('Kein Platz mehr. Baue ein Haus!', true);
        else if (!canPay(100 + u)) toast('Dafür fehlt dir etwas.', true);
        else { send(2, b, u); sound.play(20); return; }
        sound.play(21);
      }))));
      const n = e.g_building(game, b, 5);
      if (n) out.push(bar(e.g_building(game, b, 6)), el('div', { className: 'row' }, ...Array.from({ length: n }, (_, i) => picture(100 + e.g_building(game, b, 10 + i), me, 48)), el('button', { textContent: 'Letzten abbrechen', onclick: () => send(8, b) })));
      else out.push(el('p', { className: 'note', textContent: 'Rechtsklick auf die Karte setzt einen Sammelpunkt.' }));
    }
    if (k === 9) out.push(el('div', { className: 'row' }, ...[0, 1].map((w) => {
      const lv = info(10 + w), name = (w ? 'Rüstung ' : 'Waffen ') + (lv + 1);
      return lv >= 3 ? el('span', { textContent: (w ? 'Rüstung' : 'Waffen') + ' voll verbessert' }) : tileButton(200 + w, name, w ? 'Krieger halten mehr aus' : 'Krieger treffen härter', () => { if (canPay(200 + w)) send(4, w); else { toast('Dafür fehlt dir etwas.', true); sound.play(21); } });
    })));
  }
  if (k) out.push(el('button', { className: 'bad', textContent: 'Abreißen', style: 'margin-top:6px', onclick: () => { if (confirm(BUILD[k][0] + ' abreißen? Du bekommst die Hälfte zurück.')) send(5, b); } }));
  return out;
}

// First steps for new players.
let quest = 0;
const QUESTS = [
  ['Baue einen Holzfäller am Wald.', () => info(32) > 0], ['Baue einen Bauernhof.', () => info(34) > 0],
  ['Baue eine Kaserne.', () => info(36) > 0], ['Baue einen Steinbruch und eine Goldmine.', () => info(33) > 0 && info(35) > 0],
  ['Baue ein Haus für mehr Leute.', () => info(31) > 0], ['Klicke die Kaserne an und bilde Krieger aus, bis du 8 hast.', () => info(12) >= 8],
  ['Vertreibe Moorwichte und hol dir ihr Gold.', () => info(8) >= 3], ['Stell ein Heer auf und erobere ein Rathaus!', () => ended || info(8) >= 40],
];
function goals() {
  while (quest < QUESTS.length && QUESTS[quest][1]()) quest++;
  const q = $('quest');
  q.hidden = quest >= QUESTS.length || !info(6);
  if (!q.hidden && q.dataset.q !== String(quest)) { q.dataset.q = quest; q.replaceChildren(el('b', { textContent: `Ziel ${quest + 1} von ${QUESTS.length}` }), QUESTS[quest][0]); }
}

function finish() {
  if (ended || catching) return;
  const w = info(21), out = !info(6);
  if (w < 0 && !out) return;
  ended = true;
  e.v_set(view, 3, 1);
  const won = w === me;
  const mins = Math.floor(info(20) / 1200);
  show(el('div', { className: 'card' }, el('h2', { textContent: won ? 'Sieg! Die Nebelmark gehört dir.' : 'Dein Rathaus ist gefallen.' }),
    el('p', { textContent: `${info(8)} Gegner besiegt, ${info(9)} Krieger verloren, ${mins} Minuten gespielt.` }),
    el('div', { className: 'stack' }, button(won ? 'Dorf anschauen' : 'Weiter zuschauen', () => show(null), 'go'), button('Zum Hauptmenü', menu))), true);
}

// ── Start ──────────────────────────────────────────────────────────────────

async function boot() {
  const res = await fetch('nebelmark.wasm');
  if (!res.ok) throw new Error('nebelmark.wasm: HTTP ' + res.status);
  e = (await WebAssembly.instantiate(await res.arrayBuffer(), {})).instance.exports;
  e.__wasm_call_ctors?.();
  cmd = e.blood_alloc(1600, 16) >>> 0;
  mapBuf = e.blood_alloc(65536, 16) >>> 0;
  resize();
  window.nebelmark = { e, get game() { return game; }, get view() { return view; }, get session() { return session; }, get me() { return me; }, get turns() { return turns; }, centerOn, cam, send };
  requestAnimationFrame(loop);
  openHash();
}
/** A scanned code opens this page with the code behind the #. */
function openHash() {
  const code = findCode(location.hash);
  if (location.hash) history.replaceState(null, '', location.href.split('#')[0]);
  let kind = null;
  try { kind = code && unpack(code).type; } catch { /* broken link */ }
  if (kind === 'offer') return joinScreen(code);
  if (kind !== 'answer') return session || menu();
  if (session instanceof Host) return session.accept(code).catch((err) => toast(err.message, true));
  const text = el('p', { textContent: 'Suche dein Spiel …' });
  show(el('div', { className: 'card' }, el('h2', { textContent: 'Antwort eines Freundes' }), text, button('Zum Hauptmenü', menu)));
  let taken = false;
  channel?.addEventListener('message', (ev) => { if (ev.data?.taken === code) { taken = true; text.textContent = 'Übergeben! Geh zurück zum Tab mit deinem Spiel, diesen kannst du schließen.'; } });
  channel?.postMessage({ answer: code });
  setTimeout(() => { if (!taken) text.textContent = 'In diesem Browser läuft kein passendes Spiel. Nimm im Spiel „Antwort scannen“ oder füge den Code dort ein.'; }, 2500);
}
addEventListener('hashchange', openHash);
boot().catch(fail);
