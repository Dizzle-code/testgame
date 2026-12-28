// Lockstep: every device simulates the same world. The host numbers the turns (two ticks each) and tells
// everybody which commands belong to which turn. Who joins late replays all turns so far.
import { Link, unpack } from './net.js';

const TURN = 100; // milliseconds
const ints = (c) => Array.isArray(c) && c.length > 0 && c.length <= 400 && c.every(Number.isInteger);
export const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 14) || 'Gast';

class Session {
  constructor() {
    this.queue = [];
    this.names = [];
    this.humans = [];
    this.me = 0;
    this.paused = false;
    this.onstart = this.onroster = this.onnote = this.onlost = () => {};
  }
}

export class Host extends Session {
  constructor(cfg, name) {
    super();
    this.host = true;
    this.cfg = cfg;
    this.names = Array.from({ length: cfg.count }, (_, i) => (i ? '' : name));
    this.humans = this.names.map((_, i) => i === 0);
    this.links = new Map(); // slot -> Link
    this.waiting = new Map(); // invitation id -> Link
    this.log = [];
    this.turn = 0;
    this.next = [];
    this.marks = new Map();
    this.running = false;
  }
  start() {
    this.running = true;
    this.humans.forEach((h, i) => { if (h) this.next.push([-1, [6, i, 1]]); });
    this.begun = performance.now();
    this.onstart(this.cfg, 0);
    for (const [slot, link] of this.links) this.welcome(link, slot);
    // Workers keep their pace when the tab is in the background.
    const src = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25)'], { type: 'text/javascript' }));
    this.clock = new Worker(src);
    this.clock.onmessage = () => this.beat();
  }
  beat() {
    const now = performance.now();
    if (this.paused || now - this.begun > 3000) this.begun = this.paused ? now : Math.max(this.begun, now - 300);
    while (!this.paused && now - this.begun >= TURN) {
      this.begun += TURN;
      const c = this.next;
      this.next = [];
      if (c.length) this.log.push([this.turn, c]);
      const msg = c.length ? { t: 'n', n: this.turn, c } : { t: 'n', n: this.turn };
      this.turn++;
      this.queue.push(c);
      this.all(msg);
    }
  }
  all(msg) { for (const l of this.links.values()) l.send(msg); }
  command(c) { this.next.push([0, c]); }
  setPaused(on) { this.paused = on; this.all({ t: 'p', on }); }

  /** Makes an invitation for one guest. */
  async invite() {
    const link = new Link();
    let id;
    do id = Math.floor(Math.random() * 65536); while (this.waiting.has(id));
    this.waiting.set(id, link);
    link.onclose = () => this.waiting.delete(id);
    link.onmessage = (m) => { if (m.t === 'hi') this.seat(link, id, cleanName(m.name)); };
    return link.offer(id);
  }
  /** Takes the code that a guest sent back. */
  async accept(code) {
    const a = unpack(code);
    if (a.type !== 'answer') throw new Error('Das ist eine Einladung, keine Antwort.');
    const link = this.waiting.get(a.id);
    if (!link) throw new Error('Diese Antwort gehört zu keiner offenen Einladung.');
    if (link.pc.signalingState !== 'have-local-offer') throw new Error('Diese Antwort ist schon eingelesen. Die Verbindung wird aufgebaut.');
    await link.accept(a);
  }
  seat(link, id, name) {
    if (link.slot !== undefined) return;
    const alive = (i) => !this.running || !this.isAlive || this.isAlive(i);
    const free = this.humans.map((h, i) => i).filter((i) => !this.humans[i] && alive(i));
    // Who comes back gets the old village.
    const slot = free.find((i) => this.names[i] === name) ?? free[0];
    if (slot === undefined) { link.send({ t: 'full' }); setTimeout(() => link.close(), 500); return; }
    this.waiting.delete(id);
    link.slot = slot;
    this.links.set(slot, link);
    this.names[slot] = name;
    this.humans[slot] = true;
    link.onclose = () => {
      this.links.delete(slot);
      this.humans[slot] = false;
      if (this.running) this.next.push([-1, [6, slot, 0]]); else this.names[slot] = '';
      this.onnote(`${name} hat das Spiel verlassen.`);
      this.roster();
    };
    link.onmessage = (m) => {
      if (m.t === 'c' && ints(m.c) && this.next.length < 200) this.next.push([slot, m.c.map((x) => x | 0)]);
      if (m.t === 'h' && Number.isInteger(m.n)) this.compare(link, slot, m.n, m.h);
    };
    if (this.running) this.next.push([-1, [6, slot, 1]]);
    this.onnote(`${name} ist dabei!`);
    this.roster();
    if (this.running) this.welcome(link, slot); else link.send({ t: 'lobby', slot });
  }
  welcome(link, slot) { link.send({ t: 'start', cfg: this.cfg, slot, turn: this.turn, log: this.log, paused: this.paused }); }
  roster() {
    this.all({ t: 'r', names: this.names, humans: this.humans });
    this.onroster();
  }
  /** Own fingerprints, kept to compare with those of the guests. */
  mark(n, h) { this.marks.set(n, h); this.marks.delete(n - 3000); }
  compare(link, slot, n, h) {
    if (!this.marks.has(n) || this.marks.get(n) === h) return;
    console.warn('Gast', slot, 'weicht in Runde', n, 'ab und lädt neu.');
    this.welcome(link, slot);
  }
  close() { this.clock?.terminate(); for (const l of [...this.links.values(), ...this.waiting.values()]) l.close(); }
}

export class Guest extends Session {
  constructor(name) {
    super();
    this.host = false;
    this.name = name;
  }
  /** Answers an invitation and returns the code for the host. */
  async join(code) {
    const offer = unpack(code);
    if (offer.type !== 'offer') throw new Error('Das ist eine Antwort, keine Einladung.');
    const link = this.link = new Link();
    link.onopen = () => link.send({ t: 'hi', name: this.name });
    link.onclose = () => { if (!this.left) this.onlost(); };
    link.onmessage = (m) => this.hear(m);
    return link.answer(offer);
  }
  hear(m) {
    if (m.t === 'n' && this.cfg) {
      if (m.n !== this.expect) return;
      this.expect++;
      this.queue.push(m.c || []);
      if (m.c) this.log.push([m.n, m.c]);
    } else if (m.t === 'start') {
      this.cfg = m.cfg;
      this.me = m.slot;
      this.log = m.log;
      this.expect = m.turn;
      this.paused = m.paused;
      this.queue = Array.from({ length: m.turn }, () => []);
      for (const [n, c] of m.log) if (this.queue[n]) this.queue[n] = c;
      this.onstart(m.cfg, m.slot);
    } else if (m.t === 'r') {
      this.names = m.names.map((n) => (n ? cleanName(n) : ''));
      this.humans = m.humans.map(Boolean);
      this.onroster();
    } else if (m.t === 'lobby') { this.me = m.slot; this.onnote('lobby'); }
    else if (m.t === 'p') { this.paused = !!m.on; this.onroster(); }
    else if (m.t === 'full') this.onnote('full');
  }
  command(c) { this.link.send({ t: 'c', c }); }
  mark(n, h) { this.link.send({ t: 'h', n, h }); }
  close() { this.left = true; this.link?.close(); }

  /** Goes on alone after the host is gone: this device becomes the host. */
  takeOver() {
    const h = new Host(this.cfg, '');
    h.names = this.names;
    h.humans = this.humans.map((_, i) => i === this.me);
    h.me = this.me;
    h.queue = this.queue;
    h.log = this.log;
    h.turn = this.expect;
    h.running = true;
    h.command = (c) => h.next.push([h.me, c]);
    this.humans.forEach((was, i) => { if (was && i !== this.me) h.next.push([-1, [6, i, 0]]); });
    h.begun = performance.now();
    h.clock = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25)'], { type: 'text/javascript' })));
    h.clock.onmessage = () => h.beat();
    return h;
  }
}
