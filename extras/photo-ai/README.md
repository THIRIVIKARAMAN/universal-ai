# Extra photo AI (switched off)

Engines and models for the neural photo tools: Real-ESRGAN upscaler (`models/`, ONNX Runtime in `ort/`),
MediaPipe background and face detection (`mediapipe/`), and the code in `src/superres.js`,
`src/matting.js`, `src/segment.js`, `src/facerestore.js`, `lab.html`, `lab-enhance.html`.

They run AI outside Firebase AI Logic, so for the #BuildHybridAI hackathon build they are switched off
(`EXTRA_PHOTO_AI = false` in `src/config.js`) and are not part of the built or hosted app.
The model files themselves are not in this repository. To use the tools again, put the `models/`, `ort/` and `mediapipe/` folders in `public/` and set `EXTRA_PHOTO_AI = true`.
