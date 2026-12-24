// Gerçek insan yüzleriyle eğitilmiş yüz modeli (Google MediaPipe Face Landmarker, Apache 2.0).
// Dosyaları vendor/ klasöründen yüklenir ve telefonun içinde çalışır; görüntü dışarı gitmez.
(function () {
  'use strict';
  const url = (f) => new URL('vendor/' + f, document.baseURI).href;

  // → { find(canvas) → [{x, y} × 478] (0..1) | null }
  window.loadFaceModel = async function () {
    const { FaceLandmarker } = await import(url('vision_bundle.mjs'));
    const model = await FaceLandmarker.createFromOptions(
      { wasmLoaderPath: url('vision_wasm_internal.js'), wasmBinaryPath: url('vision_wasm_internal.wasm') },
      {
        baseOptions: { modelAssetPath: url('face_landmarker.task'), delegate: 'CPU' },
        runningMode: 'VIDEO', numFaces: 1,
        minFaceDetectionConfidence: 0.3, minFacePresenceConfidence: 0.3, minTrackingConfidence: 0.3,
      });
    let clock = 0;
    return { find: (canvas) => model.detectForVideo(canvas, (clock += 33)).faceLandmarks[0] || null };
  };
})();
