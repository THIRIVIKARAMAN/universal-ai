// Build switches.
// EXTRA_PHOTO_AI: neural photo models that run outside Firebase AI Logic (Real-ESRGAN upscaler,
// MODNet / U-2-Net / MediaPipe background removal, RestoreFormer++ face restore). The hackathon
// rules say all of an app's AI must run through Firebase AI Logic, so they are OFF in this build.
// With it off, photo edits use plain image processing on the device, or Gemini through
// Firebase AI Logic for edits that need AI.
export const EXTRA_PHOTO_AI = false;
