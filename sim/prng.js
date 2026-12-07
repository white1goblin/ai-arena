'use strict';
// Deterministic PRNG (mulberry32). Never use Math.random in sim/brain.
function mulberry32(seed) {
  let a = seed >>> 0;
  const rng = function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.state = () => a;
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  return rng;
}
module.exports = { mulberry32 };
