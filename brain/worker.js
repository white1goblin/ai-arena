import { parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { runEpisode } from './episode.js';
const sim = await import(pathToFileURL(workerData.simPath).href);
parentPort.on('message', ({ id, jobs }) => {
  const out = jobs.map((j) => runEpisode(sim, j)).map((r) => ({ red: r.red, blue: r.blue, tallyRed: r.tallyRed, tallyBlue: r.tallyBlue, winner: r.winner }));
  parentPort.postMessage({ id, out });
});
