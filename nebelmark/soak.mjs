// Computer villages play each other: node soak.mjs [games per setting]
// Fails on any trap or when two copies of a game drift apart, and reports length and speed.
import { readFileSync } from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
if (isMainThread) {
  const games = Number(process.argv[2] || 2);
  const jobs = [[2, 1], [4, 0], [4, 2], [8, 1]].map(([count, level]) => ({ count, level, games }));
  const out = await Promise.all(jobs.map((workerData) => new Promise((ok, bad) => new Worker(new URL(import.meta.url), { workerData }).on('message', ok).on('error', bad))));
  console.log(out.join('\n'));
} else {
  const { count, level, games } = workerData;
  const load = async () => { const e = (await WebAssembly.instantiate(readFileSync(new URL('nebelmark.wasm', import.meta.url)), {})).instance.exports; e.__wasm_call_ctors?.(); return e; };
  const lines = [];
  for (let n = 0; n < games; n++) {
    const seed = 1000 * count + 10 * level + n + 1;
    const a = await load(), b = await load();
    const g = a.g_new(seed, count, level), h = b.g_new(seed, count, level);
    const v = a.v_new(0), fb = a.blood_alloc(640 * 360 * 4, 16) >>> 0;
    let t = 0, ms = 0, worst = 0, peak = 0, drawn = 0, drawMs = 0;
    const falls = [];
    for (; t < 20 * 60 * 45 && a.g_info(g, 0, 21) < 0; t++) {
      const s = performance.now(); a.g_tick(g); const d = performance.now() - s;
      ms += d; worst = Math.max(worst, d);
      if (t < 6000) b.g_tick(h);
      if (t < 6000 && t % 500 === 0 && a.g_hash(g) !== b.g_hash(h)) throw new Error('drift at ' + t);
      if (t % 300 === 0) {
        const s2 = performance.now(); a.v_draw(v, g, fb, 640 * 360, 640, 360, 1000 + t % 2000, 1200, 8); drawMs += performance.now() - s2; drawn++;
        let u = 0; for (let p = 0; p < count; p++) { u += a.g_info(g, p, 12); if (!a.g_info(g, p, 6) && !falls.some((f) => f[0] === p)) falls.push([p, Math.round(t / 1200)]); }
        peak = Math.max(peak, u);
      }
    }
    lines.push(`${count} villages, level ${level}: winner ${a.g_info(g, 0, 21)} after ${(t / 1200).toFixed(0)} min, falls at min ${falls.map((f) => f[1]).join(' ')}, peak ${peak} soldiers, tick ${(ms / t).toFixed(2)} ms (worst ${worst.toFixed(0)}), draw ${(drawMs / drawn).toFixed(1)} ms`);
  }
  parentPort.postMessage(lines.join('\n'));
}
