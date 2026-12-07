// Tiny MLP: in -> h1 -> h2 -> out, tanh everywhere. Output in [-1,1] = normalized joint torque.
export const DEFAULT_LAYERS = [26, 32, 32, 5]; // 26 = sim/world.js OBS_SIZE (Mohsen)

export function paramCount(layers = DEFAULT_LAYERS) {
  let n = 0;
  for (let i = 0; i < layers.length - 1; i++) n += layers[i] * layers[i + 1] + layers[i + 1];
  return n;
}

export function makeNet(params, layers = DEFAULT_LAYERS) {
  if (params.length !== paramCount(layers)) throw new Error(`expected ${paramCount(layers)} params, got ${params.length}`);
  const bufs = layers.map((n) => new Float64Array(n));
  return {
    layers,
    forward(input) {
      const x0 = bufs[0];
      for (let i = 0; i < layers[0]; i++) x0[i] = input[i] ?? 0;
      let p = 0;
      for (let l = 0; l < layers.length - 1; l++) {
        const nin = layers[l], nout = layers[l + 1], x = bufs[l], y = bufs[l + 1];
        for (let o = 0; o < nout; o++) {
          let s = 0;
          for (let i = 0; i < nin; i++) s += params[p++] * x[i];
          y[o] = s;
        }
        for (let o = 0; o < nout; o++) y[o] = Math.tanh(y[o] + params[p++]);
      }
      return bufs[layers.length - 1];
    },
  };
}
