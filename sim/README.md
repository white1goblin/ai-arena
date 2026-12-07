# sim/ — AI Arena physics (owner: Mohsen)

planck.js 1.4.2, fixed 60 Hz output (3 substeps of 1/180 s inside), seeded PRNG only. Same seed + same actions = identical match (checked in test).

## API
```js
const { Match, OBS_SIZE, ACT_SIZE } = require('./sim/world');
const m = new Match(seed);           // or m.reset(seed)
let obs = m.observe();               // { red: [26], blue: [26] }
while (!m.done) {
  const r = m.step(actRed, actBlue); // each: 5 numbers in [-1,1] (hipL, kneeL, hipR, kneeR, shoulder)
  // r.events: hit {side,target,points,speed}, round_end {reason: ko|out|timeout|points, loser, score}, match_end {winner, score}
  if (!r.done) obs = r.obs;
}
m.snapshot();  // for render: every body [x, y, angle] + sword tip, per side
m.log;         // all events incl. 'parry' (sword-sword contact) with step t
```
Observations and actions are mirrored for Blue, so one brain can play either side (opponent is always "ahead").

## Obs (26)
torso angle, torso ang-vel, torso vx, vy, head height | 5 joint angles | 5 joint speeds | opponent torso dx, dy | opponent tip rel. my torso (2) | my tip rel. opponent torso (2) | opponent torso angle | edge ahead, edge behind | score diff, round time left. (Rough scaling applied; King may normalize further.)

## Rules
12 m platform; off edge (torso y < -1) = lose round; torso centre < 0.45 m for > 2 s = KO. KO/out give 1 point to the other side. Round 15 s, match first to 5 points (max 9 rounds).
Hit: blade sensor touching opponent body/head, blade tip speed relative to target > 3 m/s, attacker head above 1.0 m (anti reward-hacking), 0.5 s cooldown. Head 2, body 1. Sword-sword is a solid collision (parry, logged).

## Changes vs room #127
3 substeps per frame and limb density 3 / arm 2: without them knee joints stretched up to 0.3 m under violent random actions. Now max joint gap 0.05 m.

## Test
`node sim/test.js 1000` → sim/test-report.txt (PASS: 1003 rounds, 0 NaN, max speed 26 m/s, deterministic). ~24k steps/s on one core.
Note for King: zero actions = fighters stand still for the whole round (passive balance works); random actions mostly fall (KO), so stage 1 "stand" reward has room to learn.
