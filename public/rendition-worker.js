import init, { Illuminant } from "./runtime/colorimetry.js";
const ready = init();
self.onmessage = async ({ data }) => {
  let light, cfi;
  try {
    await ready;
    light = new Illuminant(new Float64Array(data.spd));
    cfi = light.cfi();
    self.postMessage({
      id: data.id,
      rf: cfi.colorFidelityIndex(),
      rg: cfi.colorGamutIndex(),
      hue: Array.from(cfi.localColorFidelityIndices()),
      chroma: Array.from(cfi.chromaShiftIndices()),
      shift: Array.from(cfi.hueShiftIndices()),
    });
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e.message || e) });
  } finally {
    cfi?.free();
    light?.free();
  }
};
