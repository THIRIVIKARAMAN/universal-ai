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
| Explore Map | Chennai map with routes: "Find my location" (asks only when tapped), start and destination search with suggestions, pick on the map, walking or driving, fastest or shortest, alternative routes, simple navigation (remaining distance and time, recalculate, stop). Merges the old "Find my way back" (save a spot, route back to it) | Yes, after a one-time "Download offline Chennai" (roads + places from OpenStreetMap, stored on the device): offline search, offline routes worked out on the device, offline road map, GPS navigation. Covers Ennore–Tambaram, Poonamallee–coast only |
| Voice | Speak a question, hear the answer | Depends on the browser |
| Schedule, projects, chat history | Saved on the device | Yes |
| Photo cleaner | Scan clean-up, brightening, blur removal and enlarging with plain image processing (no AI model); other edits such as background removal use Gemini through Firebase AI Logic | Clean-up, blur removal and enlarging: yes |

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

**All of the app's AI runs through Firebase AI Logic.** The photo tools that work on the device are plain
image processing, not AI models: shadow removal and contrast for scans, blur measurement and
deconvolution (`src/deblur.js`), smart sharpening and smooth resizing (`src/sharpen.js`). Edits that need
AI, such as removing a background, are sent to Gemini through Firebase AI Logic (`editImageInCloud` in
`src/firebase.js`).

Earlier in the project the app also had neural photo models running outside Firebase AI Logic (Real-ESRGAN,
MODNet, U-2-Netp, MediaPipe, RestoreFormer++). To follow the rule they are **switched off and left out of
the built and hosted app** (`EXTRA_PHOTO_AI = false` in `src/config.js`; model files are not in the repo, see `extras/photo-ai/README.md`).
The `offline-test.html` page also calls Gemini Nano only through Firebase AI Logic.

## Tests

- Unit tests for question parsing and learning progress (18 checks): see `tests/`.
- Browser click-through of exam, tutor and hybrid pages in light/dark and phone size.
- Photo tools: plain image processing on the device (see "Image tools" above).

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

## Explore Map: how routing works

| | Online | Offline |
|---|---|---|
| Search | OpenStreetMap Nominatim (on Enter, max 1 request/second, Chennai only) plus the offline place list | Offline place list on the device (areas, stations, colleges, hospitals, sights, named roads) |
| Routes | OSRM on routing.openstreetmap.de (FOSSGIS), car and foot profiles, up to 3 alternatives | A* search on this device over the offline road graph (`src/geo/router.js`); no network request |
| "Fastest" | OSRM's normal-speed estimate | Road-class speed estimate (e.g. primary 35 km/h, residential 18 km/h, walking 4.8 km/h) |
| "Shortest" | Shortest of OSRM's alternatives | True shortest distance on the graph |
| Traffic | None. We never show traffic | None |
| Location | Only after "Find my location" (one reading) or while navigation runs; stopped by Stop or on arrival | Same (GPS works without internet) |

- The offline pack is built on the device from OpenStreetMap (Overpass API) in 12 tiles, then saved in the Cache API store `universal-ai-offline-maps`, which app updates never delete. The app asks the browser for persistent storage.
- If a start or destination is outside the offline box, the app says so instead of guessing.
- Map routing is completely separate from the AI: no location or map data is sent to Gemini.
- Map data © OpenStreetMap contributors (ODbL). Routes online: FOSSGIS OSRM. Tiles: OSM, HOT, OpenTopoMap, OpenRailwayMap.

## Offline answer accuracy

Gemini Nano is small, so offline the app doesn't let it guess exact things:

- **Calculator on the device** (`src/offline-facts.js`): arithmetic, brackets, powers, roots, percentages, HCF/LCM, primes, factorials, unit and temperature conversions, circle/rectangle/square/triangle areas, simple interest, speed. Answered exactly and labelled "Calculator (this device)".
- **Checked fact list on the device**: capitals of all Indian states and union territories and 55 countries, 53 elements (symbol and atomic number), SI units, chemical formulas, physical constants, India basics, human body and space facts, standard formulas. Labelled "Checked fact list (this device)".
- **Everything else goes to Gemini Nano**, with any checked facts and exact sums from the question added as "verified facts", so explanations use correct numbers.
- **Test:** `npm run test:offline` runs 5,000 questions (calculations, facts, and open questions that must be left to Nano). Result: 5,000 / 5,000; also 15,000 / 15,000 on three other random sets. `offline-test.html` (linked from the Hybrid AI page) runs the same 5,000 in Chrome, including Gemini Nano for the open questions, and grades its answers.
