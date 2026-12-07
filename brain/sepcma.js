// Separable (diagonal) CMA-ES, Ros & Hansen 2008. Deterministic given seed. Minimizes nothing: we MAXIMIZE fitness.
import { mulberry32 } from './prng.js';

export function createSepCMA({ dim, popsize = 128, sigma = 0.5, seed = 1, mean = null }) {
  const rng = mulberry32(seed);
  const lambda = popsize, mu = Math.floor(lambda / 2);
  let w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1));
  const ws = w.reduce((a, b) => a + b, 0); w = w.map((x) => x / ws);
  const mueff = 1 / w.reduce((a, b) => a + b * b, 0);
  const cc = 4 / (dim + 4), cs = (mueff + 2) / (dim + mueff + 3);
  let c1 = 2 / ((dim + 1.3) ** 2 + mueff);
  let cmu = Math.min(1 - c1, 2 * (mueff - 2 + 1 / mueff) / ((dim + 2) ** 2 + mueff));
  const sepf = (dim + 2) / 3; c1 *= sepf; cmu = Math.min(1 - c1, cmu * sepf);
  const damps = 1 + 2 * Math.max(0, Math.sqrt((mueff - 1) / (dim + 1)) - 1) + cs;
  const chiN = Math.sqrt(dim) * (1 - 1 / (4 * dim) + 1 / (21 * dim * dim));
  const st = {
    gen: 0, sigma, m: Float64Array.from(mean ?? new Array(dim).fill(0)),
    C: new Float64Array(dim).fill(1), pc: new Float64Array(dim), ps: new Float64Array(dim), rng: rng.state(),
  };
  let Z = [];
  return {
    dim, lambda,
    ask() {
      rng.setState(st.rng);
      Z = [];
      const xs = [];
      for (let k = 0; k < lambda; k++) {
        const z = new Float64Array(dim), x = new Float64Array(dim);
        for (let i = 0; i < dim; i++) { z[i] = rng.gauss(); x[i] = st.m[i] + st.sigma * Math.sqrt(st.C[i]) * z[i]; }
        Z.push(z); xs.push(x);
      }
      st.rng = rng.state();
      return xs;
    },
    tell(xs, fitness) {
      const idx = fitness.map((f, i) => [f, i]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
      const old = Float64Array.from(st.m);
      const zw = new Float64Array(dim);
      st.m.fill(0);
      for (let j = 0; j < mu; j++) {
        const x = xs[idx[j]], z = Z[idx[j]];
        for (let i = 0; i < dim; i++) { st.m[i] += w[j] * x[i]; zw[i] += w[j] * z[i]; }
      }
      let psn = 0;
      for (let i = 0; i < dim; i++) { st.ps[i] = (1 - cs) * st.ps[i] + Math.sqrt(cs * (2 - cs) * mueff) * zw[i]; psn += st.ps[i] ** 2; }
      psn = Math.sqrt(psn);
      const hsig = psn / Math.sqrt(1 - (1 - cs) ** (2 * (st.gen + 1))) / chiN < 1.4 + 2 / (dim + 1) ? 1 : 0;
      for (let i = 0; i < dim; i++) {
        const y = (st.m[i] - old[i]) / st.sigma;
        st.pc[i] = (1 - cc) * st.pc[i] + hsig * Math.sqrt(cc * (2 - cc) * mueff) * y;
        let rank = 0;
        for (let j = 0; j < mu; j++) { const yi = (xs[idx[j]][i] - old[i]) / st.sigma; rank += w[j] * yi * yi; }
        st.C[i] = (1 - c1 - cmu) * st.C[i] + c1 * (st.pc[i] ** 2 + (1 - hsig) * cc * (2 - cc) * st.C[i]) + cmu * rank;
      }
      st.sigma *= Math.exp((cs / damps) * (psn / chiN - 1));
      st.sigma = Math.min(Math.max(st.sigma, 1e-4), 5);
      st.gen++;
      return idx[0];
    },
    get mean() { return st.m; },
    get sigma() { return st.sigma; },
    get gen() { return st.gen; },
    save() { return { gen: st.gen, sigma: st.sigma, m: [...st.m], C: [...st.C], pc: [...st.pc], ps: [...st.ps], rng: st.rng }; },
    load(s) { st.gen = s.gen; st.sigma = s.sigma; st.m = Float64Array.from(s.m); st.C = Float64Array.from(s.C); st.pc = Float64Array.from(s.pc); st.ps = Float64Array.from(s.ps); st.rng = s.rng; },
  };
}
