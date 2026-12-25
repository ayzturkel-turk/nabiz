Bu klasördeki dosyalar Google MediaPipe projesindendir (Apache License 2.0, https://github.com/google-ai-edge/mediapipe):

- `vision_bundle.mjs`, `vision_wasm_internal.js`, `vision_wasm_internal.wasm`: `@mediapipe/tasks-vision` 0.10.21
- `face_landmarker.task`: Face Landmarker modeli (float16, sürüm 1)

Uygulama bunları kendi adresinden yükler; hiçbir dış servise bağlanmaz.

Nabız modeli (görüntü telefonda işlenir, dışarı gitmez):

- `pulse_model.onnx`, `pulse_state.f16` (başlangıç durumu, 16 bit): ME-rPPG, https://github.com/KegangWangCCNU/ME-rPPG, MIT, © 2025 汪汪 (Kegang Wang)
- `ort.wasm.bundle.min.mjs`, `ort-wasm-simd-threaded.wasm`: onnxruntime-web 1.31.1, MIT, © Microsoft
