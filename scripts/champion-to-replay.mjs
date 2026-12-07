// Champion checkpoint -> render replay JSON (render/FORMAT.md). (Mahsa)
// node scripts/champion-to-replay.mjs ckpt/champions/stage1-gen-0010.json > replay.json
// Re-runs the exact match (deterministic sim + brain), converts sim snapshots to the renderer's parts,
// and derives hit events from score changes (attacker's blade tip as the hit point).
import fs from "node:fs";
import { createRequire } from "node:module";
import { runEpisode } from "../brain/episode.js";

const require = createRequire(import.meta.url);
const { C } = require("../sim/world.js");
const sim = await import(new URL("../brain/sim-adapter.js", import.meta.url).href);

const file = process.argv[2];
if (!file) { console.error("usage: champion-to-replay.mjs <champion.json>"); process.exit(1); }
const c = JSON.parse(fs.readFileSync(file, "utf8"));
const ep = runEpisode(sim, { stage: c.stage, seed: c.matchSeed, red: c.weights, blue: c.opponentWeights?.length ? c.opponentWeights : null, layers: c.layers, record: true });

const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const V = Math.PI / 2; // vertical sim boxes -> renderer tubes are drawn along local x

function parts(s, dir) {
  if (!s) return [];
  const out = [];
  const [tx, ty, ta] = s.torso;
  out.push({ part: "torso", x: tx, y: ty, a: ta + V, len: 2 * C.TORSO_HH, r: C.TORSO_HW });
  for (const k of ["thighL", "shinL", "thighR", "shinR"]) {
    const [x, y, a] = s[k];
    out.push({ part: k.startsWith("thigh") ? "thigh" : "shin", x, y, a: a + V, len: k.startsWith("thigh") ? C.THIGH_L : C.SHIN_L, r: C.LIMB_HW });
  }
  const [hx, hy] = rot(0, C.TORSO_HH + C.HEAD_R, ta);
  out.push({ part: "head", x: tx + hx, y: ty + hy, r: C.HEAD_R });
  const [ax, ay, aa] = s.arm;
  out.push({ part: "arm", x: ax, y: ay, a: aa + (dir < 0 ? Math.PI : 0), len: C.ARM_L, r: C.LIMB_HW * 0.8 });
  const [bx, by] = rot(dir * (C.ARM_L / 2 + C.BLADE_L / 2), 0, aa);
  out.push({ part: "sword", x: ax + bx, y: ay + by, a: aa + (dir < 0 ? Math.PI : 0), len: C.BLADE_L });
  return out;
}

let prev = { red: 0, blue: 0 };
const frames = ep.frames.map((f) => {
  const events = [];
  for (const [side, by] of [["red", 0], ["blue", 1]]) {
    const d = (f.score?.[side] ?? 0) - (prev[side] ?? 0);
    if (d > 0 && f[side]?.tip) events.push({ type: "hit", by, zone: d >= C.HEAD_POINTS ? "head" : "body", x: f[side].tip[0], y: f[side].tip[1] });
  }
  prev = { ...f.score };
  return { t: f.t, gen: c.gen, score: [f.score?.red ?? 0, f.score?.blue ?? 0], bodies: [parts(f.red, 1), parts(f.blue, -1)], events };
});

process.stdout.write(JSON.stringify({
  fps: 60, arena: { width: 12 }, stage: c.stage, gen: c.gen,
  fighters: [{ name: "RED", color: "#ff3b3b" }, { name: "BLUE", color: "#2f7bff" }],
  frames,
}));
