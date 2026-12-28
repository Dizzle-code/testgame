// Plays the built game with a bot that looks ahead: node tools/soak.mjs [runs per stage]
// A sixth worker plays whole runs, blood pacts included.
// Fails on any trap, and reports how often the bot clears each stage without upgrades.
// Looking ahead means: copy the module's memory, try each move, put the memory back.
import { readFileSync } from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

if (isMainThread) {
  const runs = Number(process.argv[2] || 6);
  const lines = await Promise.all([0, 1, 2, 3, 4, 5].map((stage) => new Promise((ok, bad) => {
    new Worker(new URL(import.meta.url), { workerData: { stage, runs } }).on('message', ok).on('error', bad);
  })));
  console.log(lines.join('\n'));
} else {
  const { stage, runs } = workerData;
  const full = stage === 5, limit = 60 * (full ? 400 : 150);
  const { instance } = await WebAssembly.instantiate(readFileSync(new URL('../docs/aderlass.wasm', import.meta.url)), {});
  const e = instance.exports;
  e.__wasm_call_ctors?.();
  const n = e.g_width() * e.g_height();
  const fb = e.blood_alloc(n * 4, 16) >>> 0, pcm = e.blood_alloc(4096, 16) >>> 0;
  const HOLD = 6, AHEAD = 42, MOVES = [0, 1, 2, 4, 5, 6];
  let s = 7 + stage;
  const rnd = (k) => (s = (Math.imul(s, 1103515245) + 12345) >>> 0, (s >>> 8) % k);
  let reached = 0, clear = 0, died = 0, stuck = 0, ticks = 0, kills = 0, hearts = 0;
  for (let run = 0; run < runs; run++) {
    const g = e.g_new(stage * 1000 + run + 1);
    e.g_warp(g, full ? 0 : stage);
    let t = 0;
    const value = () => {
      const phase = e.g_info(g, 0);
      if (phase === 3) return -1e6;
      if (phase === 2 || phase === 4) return 1e6;
      return e.g_info(g, 4) * 400 + e.g_info(g, 9) * 15 + (e.g_info(g, 1) === 4 ? -e.g_info(g, 10) * 12 : e.g_info(g, 7)) + rnd(8);
    };
    while (t < limit) {
      if (full && e.g_info(g, 0) === 2) {
        const side = rnd(3);
        for (let i = 0; i < 30; i++) e.g_tick(g, i === 5 ? side : i === 29 ? 4 : 0);
        e.g_draw(g, fb, n);
        continue;
      }
      if (e.g_info(g, 0) !== 1) break;
      const saved = new Uint8Array(e.memory.buffer).slice();
      let best = -Infinity, pick = 0;
      for (const first of MOVES) {
        for (let i = 0; i < HOLD; i++) e.g_tick(g, first);
        const then = MOVES[rnd(6)];
        for (let i = HOLD; i < AHEAD; i++) e.g_tick(g, i < 20 ? then : 0);
        const v = value();
        if (v > best) { best = v; pick = first; }
        const mem = new Uint8Array(e.memory.buffer);
        mem.fill(0, saved.length);
        mem.set(saved);
      }
      for (let i = 0; i < HOLD; i++, t++) e.g_tick(g, pick);
      if (rnd(8) === 0) e.g_draw(g, fb, n);
      if (rnd(4) === 0) e.g_audio(g, pcm, 1024, 48000);
    }
    const phase = e.g_info(g, 0);
    if (phase === 2 || phase === 4) { clear++; hearts += e.g_info(g, 4); } else if (phase === 3) died++; else stuck++;
    ticks += t; reached += e.g_info(g, 1) + 1; kills += e.g_info(g, 9);
    for (let i = 0; i < 90; i++) { e.g_tick(g, i % 30 === 29 ? 4 : 0); if (i % 10 === 0) e.g_draw(g, fb, n); }
  }
  parentPort.postMessage(`${full ? 'whole run' : 'stage ' + (stage + 1)}: ${clear}/${runs} cleared with ${(hearts / Math.max(1, clear)).toFixed(1)} hearts left, ${died} died, ${stuck} out of time, `
    + `avg ${(ticks / runs / 60).toFixed(0)} s, ${(kills / runs).toFixed(0)} kills${full ? ', average stage reached ' + (reached / runs).toFixed(1) : ''}`);
}
