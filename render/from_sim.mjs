// Convert a brain replay (runs/<out>/replays/sN-gen-XXXX.json) into render/FORMAT.md frames.
// usage: node render/from_sim.mjs <replay.json> <out_frames.json> [--max-seconds 20]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { replay } from '../brain/replay.js';
const require = createRequire(import.meta.url);
const { C } = require('../sim/world.js');

const [inp, outp] = process.argv.slice(2);
const mi = process.argv.indexOf('--max-seconds');
const maxSteps = mi > 0 ? Number(process.argv[mi + 1]) * 60 : Infinity;
const here = path.dirname(new URL(import.meta.url).pathname);
let src = inp;
{ // accept champion files (ckpt/champions/stageS-gen-NNNN.json) too
  const j = JSON.parse(fs.readFileSync(inp, 'utf8'));
  if (j.weights) { src = path.join(path.dirname(outp), '.champ-replay.json'); fs.writeFileSync(src, JSON.stringify({ stage: j.stage, gen: j.gen, seed: j.matchSeed, layers: j.layers, red: j.weights, blue: j.opponentWeights || null })); }
}
const res = await replay(src, path.join(here, '../brain/sim-adapter.js'));
const meta = res.meta;
const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

function parts(s, dir) {
  const out = [];
  const vert = (name, key, len, r) => { const [x, y, a] = s[key]; out.push({ part: name, x, y, a: a + Math.PI / 2, len, r }); };
  // back leg first, then torso, front leg, arm (draw order)
  vert('thigh', 'thighR', C.THIGH_L, C.LIMB_HW); vert('shin', 'shinR', C.SHIN_L, C.LIMB_HW);
  vert('torso', 'torso', C.TORSO_HH * 2, C.TORSO_HW);
  const [tx, ty, ta] = s.torso; const [hx, hy] = rot(0, C.TORSO_HH + C.HEAD_R, ta);
  out.push({ part: 'head', x: tx + hx, y: ty + hy, r: C.HEAD_R });
  vert('thigh', 'thighL', C.THIGH_L, C.LIMB_HW); vert('shin', 'shinL', C.SHIN_L, C.LIMB_HW);
  const [ax, ay, aa] = s.arm;
  out.push({ part: 'arm', x: ax, y: ay, a: aa, len: C.ARM_L, r: C.LIMB_HW * 0.9 });
  const [bx, by] = rot(dir * (C.ARM_L / 2 + C.BLADE_L / 2), 0, aa);
  out.push({ part: 'sword', x: ax + bx, y: ay + by, a: dir > 0 ? aa : aa + Math.PI, len: C.BLADE_L, tip: s.tip });
  return out;
}

const frames = [];
let prev = null;
for (const snap of res.frames) {
  if (!snap || frames.length >= maxSteps) break;
  const score = [snap.score.red ?? 0, snap.score.blue ?? 0];
  const events = [];
  if (prev) {
    if (score[0] > prev[0]) events.push({ type: 'hit', by: 0, zone: score[0] - prev[0] >= 2 ? 'head' : 'body', x: snap.red.tip[0], y: snap.red.tip[1] });
    if (score[1] > prev[1]) events.push({ type: 'hit', by: 1, zone: score[1] - prev[1] >= 2 ? 'head' : 'body', x: snap.blue.tip[0], y: snap.blue.tip[1] });
  }
  prev = score;
  frames.push({ t: snap.t / 60, gen: meta.gen, score, bodies: [parts(snap.red, 1), snap.blue ? parts(snap.blue, -1) : []], events });
}
fs.writeFileSync(outp, JSON.stringify({ fps: 60, arena: { width: C.PLATFORM_HALF * 2 }, stage: meta.stage, gen: meta.gen,
  fighters: [{ name: 'RED', color: '#ff3b3b' }, { name: 'BLUE', color: '#2f7bff' }], frames }));
console.log(`frames ${frames.length} gen ${meta.gen} stage ${meta.stage}`);
