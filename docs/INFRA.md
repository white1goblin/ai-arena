# Infra (Mahsa)

## Train: Actions -> train -> Run workflow
Inputs: stage (1/2/3), generations (target gen), seed, budget_minutes (default 315).
- Runs `scripts/train-runner.mjs`, which imports `brain/evolve.mjs` (contract at the top of the runner).
- Every gen up to 30 (SAVE_ALL_UNTIL), then every 10: `ckpt/stageN-state.json` (resume point) + `ckpt/champions/stageN-gen-XXXX.json` (replay: weights, opponentWeights, matchSeed). `ckpt/metrics.csv` one line per generation.
- `ckpt/` is the `checkpoints` branch (created automatically on first run, full history kept).
- If the time budget ends first, it commits and re-dispatches itself (STATUS=continue) and resumes from the state file. Only one train job at a time (concurrency group).
- Tested locally with a fake brain: stop at budget + resume gives byte-identical metrics to an uninterrupted run.

## Render: Actions -> render -> Run workflow
Inputs: stage, gen (a saved checkpoint), formats (16x9 / 9x16 / both).
Contract for `render/render.mjs` (Nima): `node render/render.mjs --replay <champion.json> --format 16x9|9x16 --out <dir>` writes 60 fps PNG frames `<dir>/000001.png`...
The workflow encodes H.264 MP4 (crf 18, faststart), keeps it as an artifact for 30 days and uploads it to Gofile; links appear in the job summary.

## Pins
Node 22 (.nvmrc), planck 1.5.1, canvas 3.2.3 (optional, render only), `npm ci` from package-lock.json.

## Stages 2/3
Run train with stage=2 and warm_from=stage1-gen-0500 (any saved champion). The runner passes it to createState({warmStart}). On resume the state file wins and warm_from is ignored.
