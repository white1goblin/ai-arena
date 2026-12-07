// Bridges Mohsen's sim/world.js (CommonJS Match) to the brain contract (README "Contract").
// One episode = ONE round (ends at round_end or `seconds`), so a generation stays cheap:
// stage 1: 600 steps, stage 2/3: 900 steps. Blue is passive (zero actions) for opponent 'none'/'dummy'.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Match, C, OBS_SIZE, ACT_SIZE } = require('../sim/world.js');

export const CONSTS = { HEAD_STAND_Y: 1.73, MIN_HEAD_Y: C.MIN_HEAD_Y, DT: C.DT, OBS: OBS_SIZE, ACT: ACT_SIZE };
const ZERO = new Array(ACT_SIZE).fill(0);

// Position control on top of the sim's velocity motors (King, 2026-12-07).
// Raw actions = joint SPEEDS, so any small constant output makes joints drift and the fighter slowly folds
// (gen-100 'kneeling' champion). Here the network outputs a target ANGLE per joint; a P-controller turns it into
// motor speed. Output 0 = default standing pose, so 'stand still' is easy and every learned move is a deliberate pose.
// Set RAW_ACTIONS=1 to disable (old behavior).
const RAW = process.env.RAW_ACTIONS === '1';
const D = Math.PI / 180, KP = 12;
// [negative-side range, positive-side range] in radians, from the joint limits in sim/world.js (red frame)
const RANGE = [[-60 * D, 100 * D], [-150 * D, 0], [-60 * D, 100 * D], [-150 * D, 0], [-170 * D, 170 * D]];
function toMotor(a, obs) {
  if (RAW || !a) return a;
  const out = new Array(ACT_SIZE);
  for (let i = 0; i < ACT_SIZE; i++) {
    const v = Math.max(-1, Math.min(1, a[i] || 0));
    const target = v >= 0 ? v * RANGE[i][1] : -v * RANGE[i][0];
    const cmd = (KP * (target - obs[5 + i])) / C.MAX_SPEED; // obs[5..9] = mirrored joint angles
    out[i] = Math.max(-1, Math.min(1, cmd));
  }
  return out;
}

export function createMatch({ seed, opponent, seconds }) {
  const m = new Match(seed >>> 0);
  const maxSteps = Math.round(seconds / C.DT);
  let obs = m.observe(), steps = 0, logLen = 0;
  const act = { red: ZERO, blue: ZERO };
  const energy = (a) => { let e = 0; for (let i = 0; i < a.length; i++) e += a[i] * a[i]; return e; };
  const wrap = {
    done: false, winner: null,
    observe(side) { return obs[side]; },
    step({ red, blue }) {
      act.red = red ?? ZERO; act.blue = opponent === 'agent' && blue ? blue : ZERO;
      const r = m.step(toMotor(act.red, obs.red), toMotor(act.blue, obs.blue));
      steps++;
      const ev = { hits: [] };
      for (const e of r.events) {
        if (e.type === 'hit') ev.hits.push({ by: e.side, target: e.target });
        if (e.type === 'round_end') {
          if (e.reason === 'out') ev.offEdge = e.loser;
          if (e.reason === 'ko') ev.ko = e.loser;
          wrap.done = true;
          wrap.winner = e.loser ? (e.loser === 'red' ? 'blue' : 'red') : (m.score.red === m.score.blue ? 'draw' : m.score.red > m.score.blue ? 'red' : 'blue');
        }
      }
      for (; logLen < m.log.length; logLen++) if (m.log[logLen].type === 'parry') ev.parry = true;
      if (r.done || steps >= maxSteps) wrap.done = true;
      if (!wrap.done) obs = r.obs ?? m.observe();
      return ev;
    },
    info(side) {
      const f = m.f[side];
      return { headY: f.headPos().y, torsoOnGround: f.parts.torso.getPosition().y < C.KO_TORSO_Y, energy: energy(act[side]), x: f.parts.torso.getPosition().x };
    },
    snapshot() { return m.snapshot(); },
    get log() { return m.log; },
  };
  return wrap;
}
