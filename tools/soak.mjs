// Bots play the built game through its taps and keys: node tools/soak.mjs [runs per bot and map]
// Fails on any trap, and reports how far a careful and a careless player get.
import { readFileSync } from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

if (isMainThread) {
  const runs = Number(process.argv[2] || 6);
  const jobs = ['careful', 'careless', 'needles'].flatMap((bot) => [0, 1, 2].map((map) => ({ bot, map, runs })));
  const lines = await Promise.all(jobs.map((workerData) => new Promise((ok, bad) => {
    new Worker(new URL(import.meta.url), { workerData }).on('message', ok).on('error', bad);
  })));
  console.log(lines.join('\n'));
} else {
  const { bot, map, runs } = workerData;
  const { instance } = await WebAssembly.instantiate(readFileSync(new URL('../docs/herzwacht.wasm', import.meta.url)), {});
  const e = instance.exports;
  e.__wasm_call_ctors?.();
  const n = e.g_width() * e.g_height();
  const fb = e.blood_alloc(n * 4, 16) >>> 0, pcm = e.blood_alloc(4096, 16) >>> 0;
  let s = 7 + map;
  const rnd = (k) => (s = (Math.imul(s, 1103515245) + 12345) >>> 0, (s >>> 8) % k);
  const COST = [40, 75, 60, 100, 120], UP = [[45, 95], [80, 160], [55, 110], [100, 190], [125, 220]];
  // What the careful bot builds, in order; after that it only upgrades.
  const PLAN = [0, 0, 1, 2, 0, 3, 1, 4, 2, 3, 0, 4, 1, 3, 4, 3];
  const waves = [], left = [], times = [];
  let won = 0;
  for (let run = 0; run < runs; run++) {
    const g = e.g_new(run + 1);
    const info = (k) => e.g_info(g, k);
    e.g_key(g, map + 1);
    // Free tiles, best path cover first for the careful bot, near the path at random for the others.
    const tile = (c, r) => (c < 0 || c > 11 || r < 0 || r > 12 ? 2 : info(100 + r * 12 + c));
    const spots = [];
    for (let r = 0; r < 13; r++) for (let c = 0; c < 12; c++) {
      if (tile(c, r) !== 0) continue;
      let cover = 0, near = 0;
      for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (tile(c + x, r + y) === 1) { if (x * x + y * y <= 9) cover++; if (x * x + y * y <= 2) near++; }
      if (near) spots.push({ c, r, v: bot === 'careless' ? rnd(100) : cover + rnd(3) });
    }
    spots.sort((a, b) => b.v - a.v);
    const posts = [];
    let t = 0;
    while (info(0) === 1 && t < 60 * 60 * 40) {
      if (t % 30 === 0) {
        const blood = info(4), kind = bot === 'needles' ? 0 : bot === 'careless' ? (posts.length * 7 + run) % 5 : PLAN[posts.length];
        const cheap = posts.filter((p) => p.level < 2 && UP[p.kind][p.level] <= blood).sort((a, b) => a.level - b.level)[0];
        const grow = posts.length >= 4 && posts.length > 2 * posts.filter((p) => p.level).length + 3;
        if (kind !== undefined && spots.length && !(grow && bot === 'careful') && posts.length < 18) {
          if (blood >= COST[kind]) {
            const p = spots.shift();
            e.g_key(g, 15); e.g_key(g, kind + 1); e.g_tap(g, p.c * 16 + 8, p.r * 16 + 24);
            if (info(9) !== posts.length + 1) throw new Error('not built');
            posts.push({ ...p, kind, level: 0 });
          }
        } else if (cheap) {
          e.g_key(g, 15); e.g_tap(g, cheap.c * 16 + 8, cheap.r * 16 + 24); e.g_key(g, 13); e.g_key(g, 15);
          if (info(4) !== blood - UP[cheap.kind][cheap.level]) throw new Error('not upgraded');
          cheap.level++;
        }
      }
      if (info(8) && info(6) === 0) e.g_key(g, 10);
      e.g_tick(g);
      t++;
      if (t % 401 === 0) e.g_draw(g, fb, n);
      if (t % 97 === 0) e.g_audio(g, pcm, 1024, 48000);
    }
    if (info(0) === 3) won++;
    waves.push(info(1)); left.push(info(3)); times.push(t / 3600);
    // Endless mode has to end one day.
    if (info(0) === 3 && run === 0) {
      for (let i = 0; i < 60; i++) e.g_tick(g);
      e.g_tap(g, 40, 220);
      for (let i = 0; i < 60 * 60 * 30 && info(0) === 1; i++) { if (info(8) && info(6) === 0) e.g_key(g, 10); e.g_tick(g); }
      left.push('endless to ' + info(1));
    }
  }
  parentPort.postMessage(`${bot.padEnd(8)} map ${map + 1}: won ${won}/${runs}, waves ${waves.join(' ')}, lives ${left.join(' ')}, ${(times.reduce((a, b) => a + b) / runs).toFixed(1)} min`);
}
