// Direct connections between browsers. No server takes part: not for signaling, not for STUN, not for
// relaying. The two codes that WebRTC needs travel as QR codes, links or text between people.

const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const OFFER = 1, ANSWER = 2;

/** The parts of a session description that differ between devices, packed into about 100 bytes. */
export function pack(type, id, sdp) {
  const get = (re) => (sdp.match(re) || [])[1] || '';
  const out = [type === 'offer' ? OFFER : ANSWER, id >> 8, id & 255];
  const text = (s) => out.push(s.length, ...new TextEncoder().encode(s));
  text(get(/a=ice-ufrag:(\S+)/));
  text(get(/a=ice-pwd:(\S+)/));
  out.push(...get(/a=fingerprint:sha-256 (\S+)/i).split(':').map((h) => parseInt(h, 16)));
  const list = [];
  for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gi)) {
    const [, host, port] = m;
    let kind, raw;
    if (/^\d+(\.\d+){3}$/.test(host)) { kind = 0; raw = host.split('.').map(Number); }
    else if (/^[0-9a-f-]{36}\.local$/i.test(host)) { kind = 1; raw = host.slice(0, 36).replace(/-/g, '').match(/../g).map((h) => parseInt(h, 16)); }
    else continue; // IPv6 is left out, classrooms rarely need it and codes stay short.
    list.push([kind, ...raw, port >> 8, port & 255]);
  }
  // Plain addresses first, they work in more networks than .local names.
  list.sort((a, b) => a[0] - b[0]);
  out.push(Math.min(4, list.length), ...list.slice(0, 4).flat());
  return b64(Uint8Array.from(out));
}

export function unpack(code) {
  const d = unb64(code);
  let i = 0;
  const take = (n) => { if (i + n > d.length) throw new Error('short'); return d.subarray(i, i += n); };
  const kind = take(1)[0];
  if (kind !== OFFER && kind !== ANSWER) throw new Error('kind');
  const [hi, lo] = take(2);
  // Only the characters that ICE allows, so nothing else can slip into the description.
  const text = () => { const s = new TextDecoder().decode(take(take(1)[0])); if (!/^[\w+/-]{4,64}$/.test(s)) throw new Error('text'); return s; };
  const ufrag = text(), pwd = text();
  const print = [...take(32)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
  const lines = [];
  const n = take(1)[0];
  for (let k = 0; k < n; k++) {
    const t = take(1)[0];
    let host;
    if (t === 0) host = [...take(4)].join('.');
    else if (t === 1) host = [...take(16)].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') + '.local';
    else throw new Error('candidate');
    const [a, b] = take(2);
    lines.push(`candidate:${k + 1} 1 udp ${2113937151 - k * 256} ${host} ${a * 256 + b} typ host generation 0`);
  }
  const type = kind === OFFER ? 'offer' : 'answer';
  const sdp = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${print}`, `a=setup:${kind === OFFER ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
  return { type, id: hi * 256 + lo, sdp, candidates: lines };
}

/** Finds the code in a pasted or scanned text, with or without the link around it. */
export function findCode(text) {
  const s = String(text).trim();
  const m = s.match(/#([\w-]{60,400})/) || s.replace(/\s+/g, '').match(/^([\w-]{60,400})$/);
  return m ? m[1] : null;
}

function gathered(pc) {
  return new Promise((ok) => {
    if (pc.iceGatheringState === 'complete') return ok();
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') ok(); });
    setTimeout(ok, 2500);
  });
}

/** One connection. Long messages are cut into pieces. */
export class Link {
  constructor() {
    this.pc = new RTCPeerConnection({ iceServers: [] });
    this.ch = this.pc.createDataChannel('nebelmark', { negotiated: true, id: 0 });
    this.open = false;
    this.closed = false;
    this.onopen = this.onmessage = this.onclose = () => {};
    let parts = [];
    this.ch.onopen = () => { this.open = true; clearInterval(this.nudge); this.onopen(); };
    this.ch.onclose = () => this.close();
    this.ch.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      parts.push(ev.data.slice(1));
      if (parts.length > 2000) return this.close();
      if (ev.data[0] !== '.') return;
      const text = parts.join('');
      parts = [];
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      if (msg && typeof msg === 'object') this.onmessage(msg);
    };
    this.pc.onconnectionstatechange = () => {
      const st = this.pc.connectionState;
      clearTimeout(this.grace);
      if (st === 'closed') this.close();
      // A short dropout in the wireless network may heal by itself.
      if (this.open && (st === 'failed' || st === 'disconnected')) this.grace = setTimeout(() => this.close(), st === 'failed' ? 1000 : 9000);
    };
  }
  async offer(id) {
    this.id = id;
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await gathered(this.pc);
    return pack('offer', id, this.pc.localDescription.sdp);
  }
  async answer(offer) {
    this.id = offer.id;
    await this.pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await gathered(this.pc);
    this.reach(offer.candidates);
    return pack('answer', offer.id, this.pc.localDescription.sdp);
  }
  async accept(answer) {
    await this.pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
    this.reach(answer.candidates);
  }
  /** Carrying the answer back takes people a while, so the addresses are offered again and again. */
  reach(candidates) {
    const add = () => { for (const candidate of candidates) this.pc.addIceCandidate({ candidate, sdpMid: '0', sdpMLineIndex: 0 }).catch(() => {}); };
    add();
    this.nudge = setInterval(add, 4000);
  }
  send(msg) {
    if (!this.open || this.ch.readyState !== 'open') return;
    const s = JSON.stringify(msg), size = 12000;
    try { for (let i = 0; i < s.length; i += size) this.ch.send((i + size < s.length ? '+' : '.') + s.slice(i, i + size)); } catch { this.close(); }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.nudge);
    clearTimeout(this.grace);
    const was = this.open;
    this.open = false;
    try { this.pc.close(); } catch { /* already gone */ }
    this.onclose(was);
  }
}
