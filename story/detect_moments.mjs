// story/detect_moments.mjs (Sina) — finds the generations worth rendering from metrics.csv
// usage: node story/detect_moments.mjs ckpt/metrics.csv > story/moments.json
// columns read by name from the header: stage, gen, best, mean, hits, falls, parries, avg_head_height, off_edge_losses
import fs from 'fs';
const [,, path] = process.argv;
const lines = fs.readFileSync(path, 'utf8').trim().split('\n');
const head = lines[0].split(',').map(s => s.trim());
const rows = lines.slice(1).map(l => Object.fromEntries(l.split(',').map((v, i) => [head[i], +v])));
const out = [];
const seen = new Set(); const ONCE = new Set(['first_hit','first_parry','first_stand']);
const add = (type, r, why) => { const k = type + ':' + r.stage; if (ONCE.has(type) && seen.has(k)) return; seen.add(k); out.push({ type, stage: r.stage, gen: r.gen, why }); };
for (let i = 0; i < rows.length; i++) {
  const r = rows[i], prev = rows.slice(Math.max(0, i - 10), i);
  if (prev.length >= 5) {
    const m = prev.reduce((a, p) => a + p.best, 0) / prev.length;
    const sd = Math.sqrt(prev.reduce((a, p) => a + (p.best - m) ** 2, 0) / prev.length) || 1e-9;
    if (r.best - m > 2 * sd && r.best > 1.15 * Math.max(...prev.map(p => p.best))) add('discovery_jump', r, `best ${r.best.toFixed(2)} vs avg ${m.toFixed(2)} (+${((r.best - m) / sd).toFixed(1)} sd)`);
  }
  if (prev.length >= 5) {
    const mm = prev.reduce((a, p) => a + p.mean, 0) / prev.length;
    const lo = Math.min(...prev.map(p => p.falls));
    if (r.mean - mm > 1.0 && r.falls < 0.8 * lo) add('population_jump', r, `mean ${r.mean.toFixed(2)} vs avg ${mm.toFixed(2)}, falls ${r.falls}`);
  }
  const p = rows[i - 1];
  if (p && p.stage === r.stage) {
    if ((p.parries || 0) === 0 && r.parries > 0) add('first_parry', r, `parries ${r.parries}`);
    if (r.hits >= 0.1 && (p.hits || 0) < 0.1) add('first_hit', r, `hits per round ${r.hits}`);
    if ('avg_head_height' in r && r.best > p.best * 1.3 && r.avg_head_height < p.avg_head_height * 0.8) add('possible_reward_hack', r, `score up, head height down ${p.avg_head_height}->${r.avg_head_height}`);
  }
  if (r.stage === 1 && rows.find(x => x.stage === 1 && x.avg_head_height > 0.85) === r) add('first_stand', r, `head height ${r.avg_head_height}`);
}
const firstGens = rows.filter(r => r.gen <= 3).map(r => ({ type: 'comedy_falls', stage: r.stage, gen: r.gen, why: `falls ${r.falls}` }));
console.log(JSON.stringify([...firstGens, ...out], null, 1));
