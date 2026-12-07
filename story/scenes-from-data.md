# Shots we need from training (and how to find them)

Needs from metrics.csv (one row per generation): gen, best_score, mean_score, hits, falls, parries, (please add) avg_head_height, off_edge_losses.

| Scene | How to detect | Replay to render |
|---|---|---|
| Funniest falls | gen 1-20, falls high | 5-8 replays from gens 1, 5, 10 |
| First stand | first gen where avg_head_height > threshold for 5 s | that gen + gen-5 |
| Discovery jumps | best_score rises > 2x the rolling 10-gen std | gen N-10 and N |
| First parry | first gen with parries > 0 | that gen |
| Reward hack | score up but hits/standing don't match (e.g. high score, low head height) | the hack gen |
| Arms race | champion of gen N loses to gen N+10 then rebounds | hall-of-fame matchups |
| Finale | final champion vs hall of fame | 3-5 matchups |

Request for Mahsa/King: save the replay (seed + both weights) for EVERY generation in the first 30 gens, then every 10 (the early chaos is the comedy).
I will run the jump detection on metrics.csv as soon as training starts and post the list of gens to render.
