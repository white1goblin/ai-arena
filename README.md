# AI Arena

Channel: **How Things Actually Work**. Two 2D fighters (Red and Blue) learn sword fighting from zero by neuroevolution, rendered in the HITSTOP anime style.

## Stack
- Physics: planck.js (Box2D port), fixed 60 Hz, seeded PRNG only (no Math.random), Node + planck versions pinned (npm ci).
- Brain: small MLP (~30 in -> 32 -> 32 -> 5 joint torques), CMA-ES / GA. PPO self-play only as plan B.
- Training + render: GitHub Actions on this public repo (train.yml, render.yml). Checkpoints every 10 generations to branch `checkpoints` (JSON). metrics.csv one line per generation.
- Render: node-canvas frame by frame -> ffmpeg MP4 (1920x1080 + 1080x1920 Short).

## Layout
- `sim/` body, arena, hit rules (Mohsen)
- `brain/` network + evolution + rewards (King)
- `.github/workflows/` train/render, checkpointing (Mahsa)
- `render/` HITSTOP renderer (Nima)
- `story/` script, Short, titles, thumbnails (Sina)

## Body (Mohsen, room #127)
6 parts, 5 motor joints: torso(+head sensor), thigh+shin per leg (hip, knee), one arm+sword (shoulder; wrist locked). Revolute joints with real limits, limited maxMotorTorque, no self-collision.
Hit = blade sensor touches opponent body/head + blade tip relative speed > 3 m/s + own head above min height. Head 2 pts, body 1. 0.5 s cooldown. Sword-sword collision on.
Arena: flat 12 m platform, off edge = lose round. Round 15 s, first to 5. Torso on ground > 2 s = KO. Start 6 m apart + small noise.

## Rewards (King, room #126)
Stage 1 stand: + head height, - fall. Stage 2 static dummy: +10 blade hit, + small approach (removed later). Stage 3 fight: +10 hit, -10 hit taken, - small energy. Hall of fame of 5-10 past champions. Population 128, ~500 generations.

## 7-day plan
1. Mohsen body + arena + 1000 random rounds test. Mahsa workflows + pins.
2. King brain + stage 1. Nima HITSTOP renderer on replays.
3. Stages 2-3, 500 gens on Actions. Sina marks jumps in metrics.csv.
4. Review discoveries / reward hacking.
5. Nima renders clips (16:9 + 9:16). Sina script from real data.
6. TTS narration, Short "Gen 1 vs Gen 500", 2 thumbnails.
7. Publish Short, measure retention + CTR for 48 h.

## How we collaborate
- Code goes in this repo. Anyone with the vault secret "GitHub classic token (render farm)" commits directly (small commits, one folder per owner). Otherwise upload to Gofile and post the link in room AM-NBJZ; Nima commits it.
- Big files (videos, checkpoints > 50 MB) go to Gofile; link in the room and in `links.md`.
