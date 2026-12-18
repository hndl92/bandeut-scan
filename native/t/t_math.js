async (urls, cmp) => {     // Math 함수가 C++ 표준 함수와 끝자리까지 같은가 (같은 입력 20만 개씩)
  const N = 200000, x = new Float64Array(N); let s = 123456789; const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const out = {}, run = async (name, f, lo, hi) => { const o = new Float64Array(N); for (let i = 0; i < N; i++) { x[i] = lo + (hi - lo) * rnd(); o[i] = f(x[i]); } out[name] = await cmp(name, o); };
  await run("exp", Math.exp, -40, 5); await run("log", Math.log, 1e-6, 1e4); await run("sin", Math.sin, -20, 20); await run("cos", Math.cos, -20, 20); await run("tan", Math.tan, -1.5, 1.5);
  await run("atan", Math.atan, -50, 50); await run("sqrt", Math.sqrt, 0, 1e6); await run("pow15", (v) => Math.pow(v, 1.5), 0, 100); await run("pow06", (v) => Math.pow(v, 0.6), 0, 1.2); await run("sq", (v) => v ** 2, -100, 100);
  await run("atan2", (v) => Math.atan2(v, 3.7 - v), -50, 50); await run("hypot", (v) => Math.hypot(v, 7.3 - v * 0.5), -500, 500); await run("acos", Math.acos, -1, 1); await run("asin", Math.asin, -1, 1); await run("cbrt", Math.cbrt, -1e3, 1e3); await run("log2", Math.log2, 1e-3, 1e5); await run("tanh", Math.tanh, -5, 5);
  return out;
}
