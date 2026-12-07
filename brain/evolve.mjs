// Adapter for Mahsa's scripts/train-runner.mjs (room #138/#140). Deterministic. step() is async: episodes run on a
// worker_threads pool (env WORKERS, default = CPU count; WORKERS=1 = in-process). Results are identical for any worker count.
// Sim module: env SIM_PATH (default ../sim/index.js, falls back to ./mock-sim.js if missing).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSepCMA } from './sepcma.js';
import { paramCount, DEFAULT_LAYERS } from './mlp.js';
import { mulberry32 } from './prng.js';
import { runEpisode } from './episode.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const simCandidates = [process.env.SIM_PATH, path.join(here, '../sim/index.js'), path.join(here, '../sim/index.mjs'), fs.existsSync(path.join(here, '../sim/world.js')) ? path.join(here, 'sim-adapter.js') : null, path.join(here, 'mock-sim.js')].filter(Boolean);
const simFile = simCandidates.find((p) => fs.existsSync(path.resolve(p)));
export const sim = await import(pathToFileURL(path.resolve(simFile)).href);
export const SIM_FILE = simFile;

const layers = DEFAULT_LAYERS, dim = paramCount(layers);

// --- worker pool (lazy) ---
import os from 'node:os';
import { Worker } from 'node:worker_threads';
const NW = Math.max(1, Number(process.env.WORKERS || os.cpus().length));
let pool = null, reqId = 0;
function getPool() {
  if (!pool) { pool = Array.from({ length: NW }, () => new Worker(path.join(here, 'worker.js'), { workerData: { simPath: path.resolve(simFile) } })); pool.forEach((w) => w.unref()); }
  return pool;
}
export async function runJobs(jobs) {
  if (NW === 1) return jobs.map((j) => runEpisode(sim, j));
  const ws = getPool(), chunks = ws.map(() => []);
  jobs.forEach((j, i) => chunks[i % ws.length].push([i, j]));
  const parts = await Promise.all(chunks.map((ch, wi) => new Promise((res, rej) => {
    if (!ch.length) return res([]);
    const id = ++reqId, w = ws[wi];
    const h = (msg) => { if (msg.id !== id) return; w.off('message', h); w.off('error', rej); res(ch.map(([i], k) => [i, msg.out[k]])); };
    w.on('message', h); w.once('error', rej); w.postMessage({ id, jobs: ch.map(([, j]) => j) });
  })));
  const out = new Array(jobs.length);
  for (const p of parts) for (const [i, v] of p) out[i] = v;
  return out;
}
export async function shutdown() { if (pool) await Promise.all(pool.map((w) => w.terminate())); pool = null; }

export function createState({ seed = 42, stage = 1, population = 128, sigma, warmStart = null, matches, hofSize = 8 }) {
  const es = createSepCMA({ dim, popsize: population, sigma: sigma ?? (warmStart ? 0.3 : 0.5), seed: seed + (stage - 1), mean: warmStart?.weights ?? null });
  return { seed, stage, population, matches: matches ?? (stage === 3 ? 4 : 2), hofSize, es, hof: warmStart && stage === 3 ? [warmStart.weights] : [], champ: null };
}

export async function step(state) {
  const { es, stage, population: pop, seed, matches } = state;
  const g = es.gen;
  const xs = es.ask().map((x) => [...x]);
  const genRng = mulberry32(seed * 1000003 + g * 7919 + stage);
  const epSeeds = Array.from({ length: matches }, () => Math.floor(genRng() * 2 ** 31));
  const fit = new Array(pop).fill(0);
  const agg = { hits: 0, taken: 0, falls: 0, head: 0, steps: 0, off: 0, parries: 0, n: 0 };
  const jobs = [], owner = [];
  xs.forEach((x, k) => {
    for (let m = 0; m < matches; m++) {
      let opp = null;
      if (stage === 3) opp = state.hof.length && m % 2 === 0 ? state.hof[(k + m) % state.hof.length] : xs[(k + 1 + Math.floor(genRng() * (pop - 1))) % pop];
      const swap = stage === 3 && m % 2 === 1;
      jobs.push(swap ? { stage, seed: epSeeds[m], red: opp, blue: x, layers } : { stage, seed: epSeeds[m], red: x, blue: opp, layers });
      owner.push([k, swap]);
    }
  });
  const results = await runJobs(jobs);
  results.forEach((r, i) => {
    const [k, swap] = owner[i];
    const mine = swap ? r.blue : r.red, t = swap ? r.tallyBlue : r.tallyRed;
    fit[k] += mine / matches;
    agg.hits += t.hits; agg.taken += t.taken; agg.falls += t.falls; agg.head += t.headSum; agg.steps += t.steps; agg.off += t.offEdge; agg.parries += t.parries; agg.n++;
  });
  // Blooper (Nima #236): every 10 gens keep one non-champion match where our fighter fell off the platform
  // (else the worst fighter's match), with the exact seed/opponent so render replays it identically.
  state.blooper = null;
  if ((g + 1) % (state.holdoutEvery ?? 10) === 0) {
    let pick = -1;
    for (let i = 0; i < results.length && pick < 0; i++) { const [, swap] = owner[i]; if (!swap && results[i].tallyRed.offEdge > 0) pick = i; }
    if (pick < 0) { let worst = Infinity; results.forEach((r, i) => { if (!owner[i][1] && r.red < worst) { worst = r.red; pick = i; } }); }
    if (pick >= 0) { const j = jobs[pick]; state.blooper = { weights: j.red, opponentWeights: j.blue, matchSeed: j.seed, stage, gen: g + 1, layers, fitness: results[pick].red, kind: results[pick].tallyRed.offEdge > 0 ? 'off_edge' : 'worst' }; }
  }
  const bi = es.tell(xs, fit);
  const gen = g + 1;
  const opp = stage === 3 ? (state.hof.length ? state.hof[state.hof.length - 1] : xs[(bi + 1) % pop]) : null;
  state.champ = { weights: xs[bi], opponentWeights: opp, matchSeed: epSeeds[0], stage, gen, layers, fitness: fit[bi] };
  // Holdout (Sina #208): every HOLDOUT_EVERY gens, re-test the top 5 on fixed unseen seeds; the champion becomes the most
  // robust of them (a per-gen 'best' is often one lucky round). Same seeds every time, so holdout_score is comparable across gens.
  let holdout = null;
  const every = state.holdoutEvery ?? 10;
  if (gen % every === 0) {
    const order = fit.map((f, i) => [f, i]).sort((a, b) => b[0] - a[0]).map((p) => p[1]).slice(0, 5);
    for (const k of order) {
      const h = evalHoldout(stage, xs[k], opp, state.holdoutRounds ?? 10);
      if (!holdout || h.score > holdout.score) holdout = { ...h, k };
    }
    state.champ = { weights: xs[holdout.k], opponentWeights: opp, matchSeed: HOLDOUT_SEED, stage, gen, layers, fitness: fit[holdout.k], holdout_score: holdout.score, holdout_falls: holdout.falls, holdout_head: holdout.head, holdout_hits: holdout.hits };
  }
  // Diverse samples for the comedy montage (Sina #177): first SAMPLE_GENS gens, N fighters spread across the fitness ranking.
  state.samples = null;
  if (gen <= (state.sampleGens ?? 3)) {
    const order = fit.map((f, i) => [f, i]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
    const n = Math.min(state.sampleCount ?? 6, pop);
    state.samples = Array.from({ length: n }, (_, j) => {
      const rank = Math.round((j * (pop - 1)) / Math.max(n - 1, 1)), k = order[rank];
      return { weights: xs[k], opponentWeights: opp, matchSeed: epSeeds[0], stage, gen, layers, fitness: fit[k], rank };
    });
  }
  if (stage === 3 && gen % 10 === 0) { state.hof.push(xs[bi]); if (state.hof.length > state.hofSize) state.hof.shift(); }
  return {
    gen, best: fit[bi], mean: fit.reduce((a, b) => a + b, 0) / pop,
    hits: agg.hits / agg.n, taken: agg.taken / agg.n, falls: agg.falls, parries: agg.parries,
    avg_head_height: agg.head / Math.max(agg.steps, 1), off_edge_losses: agg.off, sigma: es.sigma,
    holdout_score: holdout?.score ?? null, holdout_falls: holdout?.falls ?? null, holdout_head: holdout?.head ?? null, holdout_hits: holdout?.hits ?? null,
  };
}

const HOLDOUT_SEED = 900001;
export function evalHoldout(stage, w, opp = null, rounds = 10) {
  let score = 0, falls = 0, head = 0, hits = 0;
  for (let i = 0; i < rounds; i++) {
    const r = runEpisode(sim, { stage, seed: HOLDOUT_SEED + i, red: w, blue: stage === 3 ? opp : null, layers });
    score += r.red; falls += r.tallyRed.falls; head += r.tallyRed.headSum / Math.max(r.tallyRed.steps, 1); hits += r.tallyRed.hits;
  }
  return { score: score / rounds, falls, head: head / rounds, hits: hits / rounds };
}

export function champion(state) { return state.champ; }

// Extra fighters to render this gen (only for the first few gens), else []. Each has the champion() shape + rank/fitness.
export function blooper(state) { return state.blooper ?? null; }
export function samples(state) { return state.samples ?? []; }

export function serialize(state) {
  return JSON.stringify({ v: 1, seed: state.seed, stage: state.stage, population: state.population, matches: state.matches, hofSize: state.hofSize, es: state.es.save(), hof: state.hof, champ: state.champ });
}

export function deserialize(str) {
  const s = typeof str === 'string' ? JSON.parse(str) : str;
  const state = createState({ seed: s.seed, stage: s.stage, population: s.population, matches: s.matches, hofSize: s.hofSize });
  state.es.load(s.es); state.hof = s.hof ?? []; state.champ = s.champ ?? null;
  return state;
}

// Next stage warm-starts from the previous stage's champion: createState({ stage: 2, warmStart: champion(prevState) })
