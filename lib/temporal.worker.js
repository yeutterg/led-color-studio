import { pstMeter, periodicPst } from "./flicker.js";
self.onmessage = ({ data }) => {
  try {
    const result = data.capture
      ? pstMeter(
          (i) => data.capture.values[i],
          data.capture.fs,
          data.capture.values.length,
        )
      : periodicPst(data.cycle, data.freq);
    self.postMessage({ result: result?.pst ?? null });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
