// Round-robin between saved champions: node brain/tournament.mjs dir g1 g2 ... (files <dir>/<g>.json or stage3-gen-<g>.json)
// Prints wins/losses/draws, hits per round, avg head height. Same seeds for every pair, both sides played.
import fs from 'node:fs';
import path from 'node:path';
import { runJobs, shutdown } from './evolve.mjs';
const [dir, ...G] = process.argv.slice(2);
const load = (g) => JSON.parse(fs.readFileSync(fs.existsSync(path.join(dir, g + '.json')) ? path.join(dir, g + '.json') : path.join(dir, `stage3-gen-${g}.json`), 'utf8')).weights;
const W = Object.fromEntries(G.map((g) => [g, load(g)]));
const SEEDS = Number(process.env.SEEDS || 4);
const jobs = [], meta = [];
for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) for (let s = 0; s < SEEDS; s++) {
  const sw = s % 2; jobs.push({ stage: 3, seed: 777 + s, red: sw ? W[G[j]] : W[G[i]], blue: sw ? W[G[i]] : W[G[j]] }); meta.push(sw ? [G[j], G[i]] : [G[i], G[j]]);
}
const R = await runJobs(jobs);
const P = Object.fromEntries(G.map((g) => [g, { w: 0, l: 0, d: 0, hits: 0, head: 0, n: 0 }]));
R.forEach((r, k) => {
  const [ra, rb] = meta[k];
  if (r.winner === 'red') { P[ra].w++; P[rb].l++; } else if (r.winner === 'blue') { P[rb].w++; P[ra].l++; } else { P[ra].d++; P[rb].d++; }
  P[ra].hits += r.tallyRed.hits; P[rb].hits += r.tallyBlue.hits;
  P[ra].head += r.tallyRed.headSum / r.tallyRed.steps; P[rb].head += r.tallyBlue.headSum / r.tallyBlue.steps; P[ra].n++; P[rb].n++;
});
for (const g of G) { const p = P[g]; console.log(`${g}\tW ${p.w}\tL ${p.l}\tD ${p.d}\thits/round ${(p.hits / p.n).toFixed(2)}\thead ${(p.head / p.n).toFixed(2)}`); }
await shutdown();
