// Training runner with a time budget and checkpoints (Mahsa).
// Contract for brain/evolve.mjs (King):
//   export function createState(cfg)      -> state   (cfg: {seed, stage, population, warmStart?})
//   export function step(state)           -> {gen, best, mean, hits, falls, parries, avg_head_height, off_edge_losses}  (runs ONE generation, mutates state)
//   export function serialize(state)      -> plain JSON object (population/CMA-ES + PRNG state + gen)
//   export function deserialize(json)     -> state
//   export function champion(state)       -> {weights, opponentWeights, matchSeed}  (best fighter of the current gen)
// Everything must be deterministic: same seed + same checkpoint = same result.
import fs from "node:fs";
import path from "node:path";

const env = process.env;
const CKPT = env.CKPT_DIR || "ckpt";
const TARGET_GENS = Number(env.GENERATIONS || 500);
const STAGE = Number(env.STAGE || 1);
const SEED = Number(env.SEED || 1);
const POP = Number(env.POPULATION || 128);
const EVERY = Number(env.CKPT_EVERY || 10);
const ALL_UNTIL = Number(env.SAVE_ALL_UNTIL || 30); // every generation up to here gets a replay (Sina: early-gen comedy)
const BUDGET_MS = Number(env.BUDGET_MINUTES || 315) * 60_000; // 5h15m, under the 6h job limit
const WARM_FROM = env.WARM_FROM || ""; // champion file from the previous stage, e.g. ckpt/champions/stage1-gen-0500.json
const BRAIN = env.BRAIN_MODULE || path.resolve("brain/evolve.mjs");

const t0 = Date.now();
const brain = await import(BRAIN.startsWith("/") ? "file://" + BRAIN : BRAIN);
fs.mkdirSync(path.join(CKPT, "champions"), { recursive: true });

const statePath = path.join(CKPT, `stage${STAGE}-state.json`);
const metricsPath = path.join(CKPT, "metrics.csv");
const statusPath = path.join(CKPT, "STATUS");

let state;
if (fs.existsSync(statePath)) {
  state = brain.deserialize(JSON.parse(fs.readFileSync(statePath, "utf8")));
  console.log(`resumed stage ${STAGE} from ${statePath}`);
} else {
  const warmStart = WARM_FROM ? JSON.parse(fs.readFileSync(WARM_FROM, "utf8")) : undefined;
  state = brain.createState({ seed: SEED, stage: STAGE, population: POP, warmStart });
  console.log(`new run stage ${STAGE} seed ${SEED} pop ${POP}`);
}
if (!fs.existsSync(metricsPath)) fs.writeFileSync(metricsPath, "stage,gen,best,mean,hits,falls,parries,avg_head_height,off_edge_losses,seconds\n");

const save = (gen) => {
  const tmp = statePath + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(brain.serialize(state)));
  fs.renameSync(tmp, statePath);
  const c = brain.champion(state);
  const file = path.join(CKPT, "champions", `stage${STAGE}-gen-${String(gen).padStart(4, "0")}.json`);
  fs.writeFileSync(file, JSON.stringify({ stage: STAGE, gen, seed: SEED, ...c }));
  // King: a comedy 'blooper' match every 10 gens (Nima #236) -> champions/stageS-gen-NNNN-blooper.json
  const bl = brain.blooper ? brain.blooper(state) : null;
  if (bl) fs.writeFileSync(file.replace(/\.json$/, "-blooper.json"), JSON.stringify({ stage: STAGE, gen, seed: SEED, ...bl }));
  // King: diverse fighters for the gen 1-3 montage (Sina #177) -> champions/stageS-gen-NNNN-sample-K.json
  (brain.samples ? brain.samples(state) : []).forEach((x, k) => {
    fs.writeFileSync(file.replace(/\.json$/, `-sample-${k}.json`), JSON.stringify({ stage: STAGE, gen, seed: SEED, ...x }));
  });
};

let gen = 0, lastSaved = -1;
while (true) {
  const g0 = Date.now();
  const m = await brain.step(state); // async since King's worker pool (works for sync brains too)
  gen = m.gen;
  // King: robust champion check every 10 gens -> holdout.csv (Sina #208); separate file so metrics.csv columns stay stable
  if (m.holdout_score != null) {
    const hp = path.join(CKPT, "holdout.csv");
    if (!fs.existsSync(hp)) fs.writeFileSync(hp, "stage,gen,holdout_score,holdout_falls,holdout_head,holdout_hits\n");
    fs.appendFileSync(hp, [STAGE, gen, m.holdout_score.toFixed(3), m.holdout_falls, m.holdout_head.toFixed(3), m.holdout_hits.toFixed(2)].join(",") + "\n");
  }
  fs.appendFileSync(metricsPath, [STAGE, gen, m.best, m.mean, m.hits ?? 0, m.falls ?? 0, m.parries ?? 0, m.avg_head_height ?? "", m.off_edge_losses ?? 0, ((Date.now() - g0) / 1000).toFixed(2)].join(",") + "\n");
  if (gen % EVERY === 0 || gen <= ALL_UNTIL) { save(gen); lastSaved = gen; console.log(`gen ${gen} best ${m.best} mean ${m.mean} (checkpoint)`); }
  if (gen >= TARGET_GENS) break;
  // stop early if the next generation might not fit in the budget (2x last gen time as margin)
  if (Date.now() - t0 + 2 * (Date.now() - g0) > BUDGET_MS) break;
}
if (lastSaved !== gen) save(gen);
const done = gen >= TARGET_GENS;
fs.writeFileSync(statusPath, done ? "done\n" : "continue\n");
console.log(done ? `finished stage ${STAGE} at gen ${gen}` : `budget reached at gen ${gen}; will continue in a new job`);
