// Nabız modelini ayrı iş parçacığında çalıştırır: her yüz karesi için bir dalga değeri üretir.
// Modelin hafızası (state) kareden kareye taşınır; bu yüzden kareler sırayla işlenir.
import * as ort from './vendor/ort.wasm.bundle.min.mjs';

const SHAPES = [["onnx::Mul_1",[1,1,36,36,32]],
  ["onnx::Mul_2",[1,1,36,36,32]],
  ["onnx::Gather_3",[1,1,4,32,128]],
  ["onnx::Slice_4",[1,4,384]],
  ["onnx::Mul_5",[1,1,36,36,32]],
  ["onnx::Mul_6",[1,1,36,36,32]],
  ["onnx::Gather_7",[1,1,4,32,128]],
  ["onnx::Slice_8",[1,4,384]],
  ["onnx::Mul_9",[1,1,18,18,32]],
  ["onnx::Mul_10",[1,1,18,18,32]],
  ["onnx::Gather_11",[1,1,4,32,128]],
  ["onnx::Slice_12",[1,4,384]],
  ["onnx::Mul_13",[1,1,18,18,32]],
  ["onnx::Mul_14",[1,1,18,18,32]],
  ["onnx::Gather_15",[1,1,4,32,128]],
  ["onnx::Slice_16",[1,4,384]],
  ["onnx::Mul_17",[1,1,9,9,32]],
  ["onnx::Mul_18",[1,1,9,9,32]],
  ["onnx::Gather_19",[1,1,4,32,128]],
  ["onnx::Slice_20",[1,4,384]],
  ["onnx::Mul_21",[1,1,9,9,32]],
  ["onnx::Mul_22",[1,1,9,9,32]],
  ["onnx::Gather_23",[1,1,4,32,128]],
  ["onnx::Slice_24",[1,4,384]],
  ["onnx::Mul_25",[1,1,5,5,32]],
  ["onnx::Mul_26",[1,1,5,5,32]],
  ["onnx::Gather_27",[1,1,4,32,128]],
  ["onnx::Slice_28",[1,4,384]],
  ["onnx::Mul_29",[1,1,5,5,32]],
  ["onnx::Mul_30",[1,1,5,5,32]],
  ["onnx::Gather_31",[1,1,4,32,128]],
  ["onnx::Slice_32",[1,4,384]],
  ["onnx::Gather_33",[1,1,2,32,128]],
  ["onnx::Slice_34",[1,4,320]],
  ["onnx::Gather_35",[1,1,2,32,128]],
  ["onnx::Slice_36",[1,4,320]]];
let model, start, state, last = null;

function half(h) { // 16 bitlik sayı → normal sayı
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * f * 2 ** -24 : s * (1 + f / 1024) * 2 ** (e - 15);
}

async function load() {
  const url = (f) => new URL('vendor/' + f, import.meta.url).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm: url('ort-wasm-simd-threaded.wasm') };
  const [m, s] = await Promise.all(['pulse_model.onnx', 'pulse_state.f16'].map(async (f) => {
    const r = await fetch(url(f));
    if (!r.ok) throw new Error(f + ': ' + r.status);
    return r.arrayBuffer();
  }));
  model = await ort.InferenceSession.create(new Uint8Array(m), { executionProviders: ['wasm'] });
  const all = Float32Array.from(new Uint16Array(s), half);
  let at = 0;
  start = SHAPES.map(([name, shape]) => {
    const n = shape.reduce((a, b) => a * b, 1);
    return [name, new ort.Tensor('float32', all.subarray(at, at += n), shape)];
  });
}

async function step({ tile, t, fresh }) {
  if (fresh || last === null || t - last > 1 || t <= last) { state = start; last = null; } // yeni ölçüm ya da uzun kopukluk
  const dt = last === null ? 1 / 30 : Math.max(1 / 90, t - last);
  last = t;
  const frame = model.inputNames[0], clock = model.inputNames[model.inputNames.length - 1];
  const out = await model.run({
    [frame]: new ort.Tensor('float32', tile, [1, 1, 36, 36, 3]),
    [clock]: new ort.Tensor('float32', [dt], []),
    ...Object.fromEntries(state),
  });
  state = SHAPES.map(([name], i) => [name, out[model.outputNames[i + 1]]]);
  return out[model.outputNames[0]].data[0];
}

let line = load().then(() => postMessage({ ready: true }), (e) => { postMessage({ error: String(e) }); throw e; });
onmessage = ({ data }) => {
  line = line.then(async () => postMessage({ id: data.id, value: await step(data) }));
  line = line.catch((e) => { postMessage({ id: data.id, error: String(e) }); });
};
