#!/usr/bin/env node
// King's trainer: sep-CMA-ES over MLP weights, curriculum stages 1-3, hall of fame, checkpoints, metrics, replay seeds.
// usage: node brain/train.js --stage 1 --gens 100 --pop 128 --seed 42 --sim sim/index.js --out runs/main [--budget-min 315] [--workers 4]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createSepCMA } from './sepcma.js';
import { paramCount, DEFAULT_LAYERS } from './mlp.js';
import { mulberry32 } from './prng.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const A = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, arr) => (v.startsWith('--') ? [...acc, [v.slice(2), arr[i + 1]]] : acc), []));
const stage = +(A.stage ?? 1), gens = +(A.gens ?? 100), pop = +(A.pop ?? 128), seed = +(A.seed ?? 42);
const simPath = path.resolve(A.sim ?? path.join(here, 'mock-sim.js'));
const out = path.resolve(A.out ?? 'runs/main');
const budgetMs = (+(A['budget-min'] ?? 1e9)) * 60e3;
const nWorkers = +(A.workers ?? Math.max(1, os.cpus().length));
const matchesPerGenome = +(A.matches ?? (stage === 3 ? 4 : 2));
const hofSize = +(A.hof ?? 8);
const layers = DEFAULT_LAYERS, dim = paramCount(layers);
fs.mkdirSync(path.join(out, 'replays'), { recursive: true });
const ckptPath = path.join(out, 'checkpoint.json'), metricsPath = path.join(out, 'metrics.csv');

// --- state (resume if checkpoint exists; a new stage starts from the previous stage's mean) ---
let es = createSepCMA({ dim, popsize: pop, sigma: +(A.sigma ?? 0.5), seed });
let hof = [], startGen = 0;
if (fs.existsSync(ckptPath)) {
  const c = JSON.parse(fs.readFileSync(ckptPath, 'utf8'));
  if (c.stage === stage) { es.load(c.es); hof = c.hof ?? []; startGen = c.es.gen; console.log(`resumed stage ${stage} at gen ${startGen}`); }
  else { es = createSepCMA({ dim, popsize: pop, sigma: +(A.sigma ?? 0.3), seed: seed + stage, mean: c.best ?? c.es.m }); hof = c.stage === 3 ? c.hof ?? [] : [c.best ?? c.es.m]; console.log(`stage ${c.stage} -> ${stage}, warm start from previous best`); }
}
if (!fs.existsSync(metricsPath)) fs.writeFileSync(metricsPath, 'stage,gen,best,mean,hits_per_match,taken_per_match,falls,avg_head_height,off_edge_losses,parries,sigma,seconds\n');

// --- worker pool ---
const workers = Array.from({ length: nWorkers }, () => new Worker(path.join(here, 'worker.js'), { workerData: { simPath } }));
let reqId = 0;
function runAll(jobs) {
  const chunks = workers.map(() => []);
  jobs.forEach((j, i) => chunks[i % workers.length].push([i, j]));
  return Promise.all(chunks.map((ch, wi) => new Promise((res) => {
    const id = ++reqId, w = workers[wi];
    const h = (msg) => { if (msg.id !== id) return; w.off('message', h); res(ch.map(([i], k) => [i, msg.out[k]])); };
    w.on('message', h); w.postMessage({ id, jobs: ch.map(([, j]) => j) });
  }))).then((parts) => { const r = new Array(jobs.length); for (const p of parts) for (const [i, v] of p) r[i] = v; return r; });
}

const t0 = Date.now();
let best = null, budgetHit = false;
for (let g = startGen; g < gens; g++) {
  if (Date.now() - t0 > budgetMs) { console.log('time budget reached, checkpointing'); budgetHit = true; break; }
  const tg = Date.now();
  const xs = es.ask().map((x) => [...x]);
  const genRng = mulberry32(seed * 1000003 + g * 7919 + stage);
  const epSeeds = Array.from({ length: matchesPerGenome }, () => Math.floor(genRng() * 2 ** 31));
  // Every genome meets the same seeds (fair comparison). Stage 3: opponents = hall of fame + random peers, both sides.
  const jobs = [], owner = [];
  xs.forEach((x, k) => {
    for (let m = 0; m < matchesPerGenome; m++) {
      let opp = null;
      if (stage === 3) opp = hof.length && m % 2 === 0 ? hof[(k + m) % hof.length] : xs[(k + 1 + Math.floor(genRng() * (pop - 1))) % pop];
      const swap = stage === 3 && m % 2 === 1;
      jobs.push(swap ? { stage, seed: epSeeds[m], red: opp, blue: x, layers } : { stage, seed: epSeeds[m], red: x, blue: opp, layers });
      owner.push([k, swap ? 'blue' : 'red']);
    }
  });
  const res = await runAll(jobs);
  const fit = new Array(pop).fill(0);
  const agg = { hits: 0, taken: 0, falls: 0, head: 0, steps: 0, off: 0, parries: 0 };
  res.forEach((r, i) => {
    const [k, side] = owner[i];
    fit[k] += (side === 'red' ? r.red : r.blue) / matchesPerGenome;
    const t = side === 'red' ? r.tallyRed : r.tallyBlue;
    agg.hits += t.hits; agg.taken += t.taken; agg.falls += t.falls; agg.head += t.headSum; agg.steps += t.steps; agg.off += t.offEdge; agg.parries += t.parries;
  });
  const bi = es.tell(xs, fit);
  best = xs[bi];
  const nm = res.length;
  const mean = fit.reduce((a, b) => a + b, 0) / pop;
  const gen = g + 1, secs = (Date.now() - tg) / 1000;
  fs.appendFileSync(metricsPath, [stage, gen, fit[bi].toFixed(3), mean.toFixed(3), (agg.hits / nm).toFixed(3), (agg.taken / nm).toFixed(3), agg.falls, (agg.head / Math.max(agg.steps, 1)).toFixed(3), agg.off, agg.parries, es.sigma.toFixed(4), secs.toFixed(2)].join(',') + '\n');
  // Hall of fame: every 10 gens in stage 3, keep last `hofSize` champions.
  if (stage === 3 && gen % 10 === 0) { hof.push(best); if (hof.length > hofSize) hof.shift(); }
  // Replay seeds (Sina #137): every gen for the first 30, then every 10. Render = replay(seed, red, blue) with sim/.
  if (gen <= 30 || gen % 10 === 0) {
    const opp = stage === 3 ? (hof.length ? hof[hof.length - 1] : xs[(bi + 1) % pop]) : null;
    fs.writeFileSync(path.join(out, 'replays', `s${stage}-gen-${String(gen).padStart(4, '0')}.json`), JSON.stringify({ stage, gen, seed: epSeeds[0], layers, fitness: fit[bi], red: best, blue: opp }));
  }
  if (gen <= 3) { // diverse fighters for the montage (Sina #177)
    const order = fit.map((f, i) => [f, i]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
    for (let j = 0; j < Math.min(6, pop); j++) { const k = order[Math.round((j * (pop - 1)) / 5)]; fs.writeFileSync(path.join(out, 'replays', `s${stage}-gen-${String(gen).padStart(4, '0')}-sample-${j}.json`), JSON.stringify({ stage, gen, seed: epSeeds[0], layers, fitness: fit[k], rank: j, red: xs[k], blue: null })); }
  }
  if (gen % 10 === 0 || gen === gens) fs.writeFileSync(ckptPath, JSON.stringify({ stage, es: es.save(), hof, best, layers }));
  console.log(`s${stage} gen ${gen} best ${fit[bi].toFixed(2)} mean ${mean.toFixed(2)} sigma ${es.sigma.toFixed(3)} ${secs.toFixed(1)}s`);
}
fs.writeFileSync(ckptPath, JSON.stringify({ stage, es: es.save(), hof, best, layers }));
await Promise.all(workers.map((w) => w.terminate()));
// Handoff for train.yml (Mahsa #144): <out>/STATUS = 'continue' + exit 75 when budget ran out before --gens, else 'done' + exit 0.
const reached = es.gen;
fs.writeFileSync(path.join(out, 'STATUS'), budgetHit && reached < gens ? `continue stage=${stage} gen=${reached}/${gens}\n` : `done stage=${stage} gen=${reached}/${gens}\n`);
process.exit(budgetHit && reached < gens ? 75 : 0);
