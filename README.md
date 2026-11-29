# Universal AI: an offline-first AI study companion

Universal AI is a free study helper for students in India, where mobile data is often slow or gone.
It answers doubts, writes practice tests from your own notes, tracks which topics you have mastered,
and keeps teaching when the internet disappears. It runs Gemini through **Firebase AI Logic hybrid
inference**: Gemini Nano inside Chrome on the device, and Gemini in the cloud.

- **Live app:** https://universal-5658e.web.app (Chrome on desktop)
- **Platform:** Web (Chrome), installable as an app (PWA)
- **License:** MIT

## What it does

| Feature | What it does | Offline |
|---|---|---|
| Ask a doubt | Step-by-step answers, follow-ups, plain-text maths, photo questions | Yes (Gemini Nano) |
| Personal tutor | Topic mastery, weak topics, streak, daily goal, revision plan, recent mistakes, all from your own answers | Yes |
| Exam practice | Timed multiple-choice tests from a topic or an uploaded PDF/DOCX/PPTX; navigation, mark for review, results by topic, answer review; a test in progress survives closing the app | Yes (Gemini Nano writes the questions) |
| Document AI | Summary, key points, quiz, translation and Q&A for PDF, Word, PowerPoint and Excel files | Yes |
| Hybrid AI page | Live status of Gemini Nano, the cloud and the network, the current routing decision, a log of recent requests with timings, and a local-only privacy switch | Yes |
| Voice | Speak a question, hear the answer | Depends on the browser |
| Schedule, projects, chat history | Saved on the device | Yes |
| Photo cleaner | Blur removal, background removal, upscaling (see "Image tools" below) | Yes |

## How Firebase AI Logic is used

All text and photo-question AI goes through the Firebase AI Logic Web SDK (`firebase/ai`):

- `getAI(app, { backend: new GoogleAIBackend() })`, then `getGenerativeModel` once per routing mode:
  `PREFER_ON_DEVICE`, `PREFER_IN_CLOUD`, `ONLY_ON_DEVICE`, `ONLY_IN_CLOUD` (`src/firebase.js`).
- **On device:** Gemini Nano via `onDeviceParams` (text and image inputs, a short system prompt written
  for a small model). `initializeDeviceModel` reports download progress.
- **In the cloud:** `gemini-3.5-flash-lite` via `inCloudParams`.
- **Truthful labels:** every answer reads `response.inferenceSource`, so an answer is only labelled
  "On this device" if it really came from Gemini Nano.
- **Firebase App Check** with reCAPTCHA Enterprise protects every cloud call.

### The hybrid router

`decideRoute()` in `src/main.js` picks where each request runs and records why:

| Situation | Runs on | Reason shown to the student |
|---|---|---|
| Local-only mode on | Device only | Nothing leaves this device |
| No internet | Device only | No internet, so Gemini Nano answers |
| Input over ~6,000 characters (long chats, big documents) | Cloud first | Too big for the on-device model |
| Weak signal (2G/3G/data saver) and Gemini Nano ready | Device first | No waiting for the network |
| Weak signal, Gemini Nano not ready | Cloud first | |
| Good signal | Cloud first | Most detailed answer |

Fallbacks: the device is only used once Gemini Nano is ready; requests have time limits (75 s device,
20 s cloud); if the device can't start (for example low memory) and there is signal, the cloud answers;
a broken one-word device answer is retried. Each answer shows where it ran, the model, the time, the
reason, and whether a fallback happened. The Hybrid AI page keeps a log of the last 40 requests.

### Personal tutor

Learning progress is stored separately from chat history (`src/learning.js`). It changes only when the
student answers practice questions. Mastery weighs the last 10 answers most, so it rises as the student
improves. Weak topics (under 60% after at least 3 answers) and topics due for spaced revision (1, 3 or
7 days depending on mastery) become "Study next" recommendations. Test difficulty adapts to mastery.
In chat, a one-line summary of weak topics is added to the prompt, and when a student says they don't
understand, the AI is asked to explain again in a simpler way.

### Exam practice

`src/exam.js` asks Gemini (through the same router) for questions as JSON, five at a time, each batch
from a different part of the study material so the test covers the whole file. Replies are parsed
defensively (code fences, letter answers, invalid items dropped). Questions are practice material, not
predictions of real exam questions.

## Privacy

- Chats, learning progress, test results and opened files are stored only in the browser.
- Local-only mode (Hybrid AI page) keeps every request on Gemini Nano; nothing is sent to the cloud.
- With local-only off, a question sent to the cloud (with its photo or document text) goes to Google's
  Gemini API through Firebase.
- The Firebase config in `src/firebase.js` is a public web config by design; App Check restricts use to
  this app's domains. There are no secret keys in the code.

## Image tools and the competition rules

The photo cleaner uses open-source image models that run in the browser **outside Firebase AI Logic**:
MODNet, MediaPipe (DeepLab, face detector), U-2-Netp, Real-ESRGAN (converted from the official BSD-3
release by `scripts/convert-realesrgan.py`) and RestoreFormer++ (Apache-2.0). They are image-processing
tools, not the app's generative AI, and are listed here so judges can assess them separately.
Test labs for them are in `lab.html` and `lab-enhance.html` (35 and 21 test photos):

| Test | Result |
|---|---|
| Background removal, 20 exact-answer tests | accuracy 0.66 → 0.88 |
| Upscale 2x vs plain resize, 21 photos | SSIM 0.888 → 0.905, better on 18 of 21 |
| Upscale 4x vs plain resize | SSIM 0.729 → 0.766, better on 18 of 21 |
| Smart sharpen | SSIM 0.838 → 0.864, better on 21 of 21 |
| Blur removal, medium blur | SSIM 0.710 → 0.758, better on 19 of 21 |

Restored faces are redrawn by an AI and are labelled as such in the app.

## Tests

- Unit tests for question parsing and learning progress (18 checks): see `tests/`.
- Browser click-through of exam, tutor and hybrid pages in light/dark and phone size.
- Photo test labs as above.

## Run it locally

Requirements: Chrome on desktop. Gemini Nano needs Chrome on Windows, macOS or Linux with enough free
disk space and memory; on devices that can't run it, the app uses the cloud.

**Quick start, no install:** the built app is in `dist/`.
```bash
node serve.js        # then open http://localhost:5173 in Chrome
```
On Windows, double-click `run.bat`. `deploy.bat` publishes to Firebase Hosting; `publish.bat` pushes to GitHub.

**Rebuild from source:**
```bash
npm install
npm run dev
npm run build        # writes dist/ and the offline file list
```

App Check uses reCAPTCHA Enterprise; open the app with `?appcheckdebug` to use a debug token instead.

## License

MIT, see [LICENSE](LICENSE).
