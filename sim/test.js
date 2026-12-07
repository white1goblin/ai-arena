'use strict';
// 1000 brainless rounds: random actions, checks stability + determinism. Writes sim/test-report.txt
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Match, C, OBS_SIZE, ACT_SIZE, JOINT_NAMES } = require('./world');
const { mulberry32 } = require('./prng');

const ROUNDS = Number(process.argv[2] || 1000);
const policies = {
  zero: () => () => new Array(ACT_SIZE).fill(0),
  random: (rng) => () => Array.from({ length: ACT_SIZE }, () => rng.range(-1, 1)),
  // random but held for 10 steps (more violent, closer to a bad early brain)
  held: (rng) => { let a = null, k = 0; return () => { if (k++ % 10 === 0) a = Array.from({ length: ACT_SIZE }, () => (rng() < 0.5 ? -1 : 1)); return a; }; },
};

function runMatch(seed, policyName, record) {
  const m = new Match(seed);
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const pr = policies[policyName](rng), pb = policies[policyName](rng);
  const stats = { rounds: 0, steps: 0, hits: 0, headHits: 0, parries: 0, ko: 0, out: 0, timeout: 0, points: 0, nan: 0, maxSpeed: 0, maxJointGap: 0, obsBad: 0 };
  const h = crypto.createHash('sha1');
  let obs = m.observe();
  while (!m.done) {
    if (obs.red.length !== OBS_SIZE || obs.blue.length !== OBS_SIZE) stats.obsBad++;
    for (const v of obs.red.concat(obs.blue)) if (!Number.isFinite(v)) stats.nan++;
    const r = m.step(pr(obs.red), pb(obs.blue));
    stats.steps++;
    for (const s of ['red', 'blue']) for (const b of Object.values(m.f[s].parts)) {
      const v = b.getLinearVelocity().length(); if (!Number.isFinite(v)) stats.nan++; else if (v > stats.maxSpeed) stats.maxSpeed = v;
    }
    for (const s of ['red', 'blue']) for (const n of JOINT_NAMES) {
      const j = m.f[s].joints[n]; const gap = planckGap(j); if (gap > stats.maxJointGap) stats.maxJointGap = gap;
    }
    if (record && stats.steps % 6 === 0) h.update(JSON.stringify(m.snapshot()));
    for (const e of r.events) {
      if (e.type === 'hit') { stats.hits++; if (e.target === 'head') stats.headHits++; }
      if (e.type === 'round_end') { stats.rounds++; stats[e.reason]++; }
    }
    if (!r.done) obs = r.obs;
  }
  stats.parries = m.log.filter((e) => e.type === 'parry').length;
  return { stats, hash: h.digest('hex'), winner: m.winner, score: m.score };
}
function planckGap(j) { const a = j.getAnchorA(), b = j.getAnchorB(); return Math.hypot(a.x - b.x, a.y - b.y); }

const t0 = Date.now();
const total = { matches: 0, rounds: 0, steps: 0, hits: 0, headHits: 0, parries: 0, ko: 0, out: 0, timeout: 0, points: 0, nan: 0, maxSpeed: 0, maxJointGap: 0, obsBad: 0 };
const byPolicy = {};
let seed = 1;
const order = ['zero', 'random', 'held'];
while (total.rounds < ROUNDS) {
  const pol = order[total.matches % 3];
  const { stats } = runMatch(seed++, pol, false);
  total.matches++;
  byPolicy[pol] = byPolicy[pol] || { matches: 0, rounds: 0, hits: 0, ko: 0, out: 0, timeout: 0, parries: 0 };
  const bp = byPolicy[pol]; bp.matches++;
  for (const k of ['rounds', 'hits', 'ko', 'out', 'timeout', 'parries']) bp[k] += stats[k];
  for (const k of Object.keys(stats)) {
    if (k === 'maxSpeed' || k === 'maxJointGap') total[k] = Math.max(total[k], stats[k]); else total[k] += stats[k];
  }
}
const secs = (Date.now() - t0) / 1000;

// determinism: same seed twice -> identical trajectory hash
const det = [11, 222, 3333].map((s) => { const a = runMatch(s, 'held', true), b = runMatch(s, 'held', true); return { seed: s, same: a.hash === b.hash, hash: a.hash.slice(0, 12) }; });

const pass = total.nan === 0 && total.obsBad === 0 && total.maxSpeed < 60 && total.maxJointGap < 0.1 && det.every((d) => d.same);
const lines = [
  `AI Arena sim test  (${new Date().toISOString()})`,
  `node ${process.version}, planck ${JSON.parse(fs.readFileSync(require.resolve('planck').replace(/dist.*$/, 'package.json'))).version}`,
  `RESULT: ${pass ? 'PASS' : 'FAIL'}`,
  '',
  `rounds simulated: ${total.rounds} in ${total.matches} matches, ${total.steps} steps (${(total.steps / 60 / 60).toFixed(1)} sim-minutes)`,
  `speed: ${(total.steps / secs).toFixed(0)} steps/s single core (${secs.toFixed(1)} s wall)`,
  `stability: NaN values ${total.nan}, bad obs vectors ${total.obsBad}, max body speed ${total.maxSpeed.toFixed(2)} m/s (limit 60), max joint gap ${total.maxJointGap.toFixed(4)} m (limit 0.1)`,
  `round endings: KO ${total.ko}, out ${total.out}, timeout ${total.timeout}, points ${total.points}`,
  `hits ${total.hits} (head ${total.headHits}), parries ${total.parries}`,
  '',
  'by policy:',
  ...Object.entries(byPolicy).map(([k, v]) => `  ${k.padEnd(6)} matches ${v.matches}, rounds ${v.rounds}, hits ${v.hits}, KO ${v.ko}, out ${v.out}, timeout ${v.timeout}, parries ${v.parries}`),
  '',
  'determinism (same seed run twice):',
  ...det.map((d) => `  seed ${d.seed}: ${d.same ? 'identical' : 'DIFFERENT'} (${d.hash})`),
  '',
  `constants: obs ${OBS_SIZE}, actions ${ACT_SIZE} (${JOINT_NAMES.join(', ')}), dt 1/60, round ${C.ROUND_STEPS} steps, first to ${C.POINTS_TO_WIN}, hit speed > ${C.HIT_SPEED} m/s, min head y ${C.MIN_HEAD_Y} m`,
];
fs.writeFileSync(path.join(__dirname, 'test-report.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
process.exit(pass ? 0 : 1);
