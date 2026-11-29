// Unit tests: question parsing and learning progress. Run: node tests/unit.mjs
// Minimal localStorage for node
globalThis.localStorage = { _: {}, getItem(k) { return this._[k] ?? null; }, setItem(k, v) { this._[k] = String(v); }, removeItem(k) { delete this._[k]; } };
const { parseQuestions } = await import("../src/exam.js");
const L = await import("../src/learning.js");
let fails = 0; const check = (name, ok, extra = "") => { console.log(ok ? "PASS" : "FAIL", name, extra); if (!ok) fails++; };

// 1. Clean JSON
let q = parseQuestions('[{"q":"What is 2+2?","options":["3","4","5","6"],"answer":1,"why":"2+2=4","topic":"Arithmetic"}]');
check("clean JSON", q.length === 1 && q[0].answer === 1);
// 2. Code fence + chatter + trailing comma + letter answer + "A." prefixes
q = parseQuestions('Sure! Here are your questions:\n```json\n[{"question":"Unit of force?","options":["A. Joule","B. Newton","C. Watt","D. Pascal"],"answer":"B","explanation":"Force is in newtons",},]\n```\nGood luck!', "Physics");
check("fenced, letter answer, prefixes", q.length === 1 && q[0].answer === 1 && q[0].options[1] === "Newton" && q[0].topic === "Physics", JSON.stringify(q[0]?.options));
// 3. Answer given as option text
q = parseQuestions('[{"q":"Capital of India?","options":["Mumbai","New Delhi","Kolkata","Chennai"],"answer":"New Delhi"}]');
check("answer as text", q.length === 1 && q[0].answer === 1);
// 4. Bad items dropped: 3 options, answer out of range, duplicate options
q = parseQuestions('[{"q":"a","options":["1","2","3"],"answer":0},{"q":"b","options":["1","2","3","4"],"answer":7},{"q":"c","options":["x","x","y","z"],"answer":0},{"q":"d","options":["1","2","3","4"],"answer":2}]');
check("invalid items dropped", q.length === 1 && q[0].q === "d");
// 5. Not JSON at all
check("garbage", parseQuestions("I cannot help with that.").length === 0);

// Learning: new student
check("new student totals", L.totals().answered === 0 && L.streak() === 0 && L.recommendations().length === 0);
check("difficulty default", L.difficultyFor("Optics") === "medium");
// Repeated wrong answers on Optics, mostly right on Algebra
for (let i = 0; i < 5; i++) L.recordAnswer({ topic: "Optics", correct: i === 0, question: `optics q${i}`, chosen: "x", right: "y" });
for (let i = 0; i < 5; i++) L.recordAnswer({ topic: "algebra", correct: i !== 2 });
const t = L.topicsList();
check("weak topic found", L.weakTopics().length === 1 && L.weakTopics()[0].name === "Optics", t.map((x) => `${x.name}:${x.mastery.toFixed(2)}`).join(" "));
check("topic names tidied", t.some((x) => x.name === "Algebra"));
check("recommendation is Optics", L.recommendations()[0]?.topic === "Optics", L.recommendations()[0]?.why);
check("easy difficulty for weak topic", L.difficultyFor("optics") === "easy");
check("today counts", L.today().answered === 10 && L.today().correct === 5);
check("streak 1", L.streak() === 1);
check("mistakes stored", L.mistakes().length === 4, L.mistakes().length);
check("tutor context", /weak at Optics/.test(L.tutorContext()), L.tutorContext());
// Improvement: Optics gets 8 right in a row → mastery rises above weak
const before = L.topicsList().find((x) => x.name === "Optics").mastery;
for (let i = 0; i < 8; i++) L.recordAnswer({ topic: "Optics", correct: true });
const after = L.topicsList().find((x) => x.name === "Optics").mastery;
check("mastery rises with improvement", after > 0.6 && after > before, `${before.toFixed(2)} -> ${after.toFixed(2)}`);
check("no longer weak", L.weakTopics().length === 0);
// Persistence: reload module state from storage
const raw = JSON.parse(localStorage.getItem("universal-ai-learning"));
check("persisted to storage", raw.topics.optics.attempts === 13 && raw.days && raw.mistakes.length === 4);

// ---------- Offline routing (synthetic 5x5 street grid inside the coverage box) ----------
const { encodePack, decodePack, COVERAGE } = await import("../src/geo/pack-format.js");
const Rt = await import("../src/geo/router.js");
{
  const N = 5, base = [13.0, 80.2], step = 0.002;
  const jLat = [], jLon = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { jLat.push(base[0] + r * step); jLon.push(base[1] + c * step); }
  const edges = { from: [], to: [], len: [], cls: [], flags: [], gStart: [], gLen: [] }, gLat = [], gLon = [];
  const id = (r, c) => r * N + c;
  const add = (a, b, cls, flags = 7) => {
    edges.from.push(a); edges.to.push(b); edges.cls.push(cls); edges.flags.push(flags);
    edges.len.push(Rt.haversine(jLat[a], jLon[a], jLat[b], jLon[b]));
    edges.gStart.push(gLat.length); edges.gLen.push(2); gLat.push(jLat[a], jLat[b]); gLon.push(jLon[a], jLon[b]);
  };
  for (let r = 0; r < N; r++) for (let c = 0; c < N - 1; c++) add(id(r, c), id(r, c + 1), r === 0 ? 2 : r === 2 ? 7 : 6, r === 2 && c === 1 ? 1 | 4 : 7);
  for (let r = 0; r < N - 1; r++) for (let c = 0; c < N; c++) add(id(r, c), id(r + 1, c), 6);
  const places = [["Test Nagar", 13.004, 80.204, "area"], ["Long Street", 13.004, 80.2041, "road"], ["Test College", 13.0081, 80.2081, "college"]];
  const buf = encodePack({ jLat, jLon, edges, gLat, gLon, places });
  const d = decodePack(buf);
  check("pack round trip", d.J === 25 && d.E === 40 && d.places.length === 3 && Math.abs(d.jLat[7] / 1e6 - jLat[7]) < 1e-6 && d.meta.coverage.north === COVERAGE.north);
  const g = Rt.loadGraph(buf);
  const A = [jLat[id(2, 0)], jLon[id(2, 0)]], B = [jLat[id(2, 4)], jLon[id(2, 4)]];
  const sh = Rt.planOffline(g, A, B, { mode: "drive", metric: "shortest" })[0];
  const fa = Rt.planOffline(g, A, B, { mode: "drive", metric: "fastest" })[0];
  check("shortest goes straight", Math.abs(sh.distance - 4 * edges.len[0]) < 5, `${sh.distance.toFixed(0)} m`);
  check("fastest avoids the slow street", fa.duration < sh.duration && fa.distance > sh.distance, `${fa.duration.toFixed(0)}s/${fa.distance.toFixed(0)}m vs ${sh.duration.toFixed(0)}s/${sh.distance.toFixed(0)}m`);
  check("route polyline starts and ends at the points", sh.coords[0] === A && sh.coords[sh.coords.length - 1] === B);
  const back = Rt.planOffline(g, B, A, { mode: "drive", metric: "shortest" })[0];
  check("one-way street respected when driving", back.distance > sh.distance + 100, `${back.distance.toFixed(0)} m`);
  const walkBack = Rt.planOffline(g, B, A, { mode: "walk", metric: "shortest" })[0];
  check("walking ignores one-way", Math.abs(walkBack.distance - sh.distance) < 5 && walkBack.duration > back.duration);
  const alts = Rt.planOffline(g, [jLat[0], jLon[0]], [jLat[24], jLon[24]], { mode: "walk", metric: "shortest", alternatives: 2 });
  check("alternative routes offered", alts.length >= 2 && alts[1].distance >= alts[0].distance, alts.map((r) => r.distance.toFixed(0)).join(","));
  let outside = null; try { Rt.planOffline(g, A, [13.3, 80.2]); } catch (e) { outside = e; }
  check("outside coverage explained", outside?.code === "outside" && /outside the offline Chennai area/.test(outside.message));
  let far = null; try { Rt.planOffline(g, A, [13.1, 80.25]); } catch (e) { far = e; }
  check("no road nearby explained", far?.code === "noroad");
  const idx = Rt.buildPlaceIndex(d.places);
  check("offline place search", Rt.searchPlaces(idx, "test col")[0]?.name === "Test College" && Rt.searchPlaces(idx, "nagar")[0]?.name === "Test Nagar");
  check("offline where-am-I", Rt.nearestPlaceName(idx, 13.0042, 80.2043) === "near Long Street, Test Nagar", Rt.nearestPlaceName(idx, 13.0042, 80.2043));
}

// ---------- Real Chennai pack shipped with the app ----------
{
  const fs = await import("node:fs");
  const file = new URL("../public/offline-maps/chennai-roads.pack", import.meta.url);
  if (fs.existsSync(file)) {
    const b = fs.readFileSync(file);
    const g = Rt.loadGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const idx = Rt.buildPlaceIndex(g.places);
    const first = (q) => Rt.searchPlaces(idx, q, 1)[0];
    check("real pack loads", g.E > 100000 && g.places.length > 10000, `${g.E} roads, ${g.places.length} places`);
    check("real search: T. Nagar, IIT Madras, Central", /Nagar/.test(first("T. Nagar")?.name) && /Indian Institute of Technology/.test(first("IIT Madras")?.name) && /Central/.test(first("Chennai Central")?.name));
    const air = first("Chennai International Airport"), cen = first("Chennai Central");
    const r = Rt.planOffline(g, [air.lat, air.lon], [cen.lat, cen.lon], { mode: "drive", metric: "fastest" })[0];
    const straight = Rt.haversine(air.lat, air.lon, cen.lat, cen.lon);
    check("real route airport → Central is plausible", r.distance > straight && r.distance < straight * 1.6 && r.duration > 15 * 60, `${(r.distance / 1000).toFixed(1)} km, ${Math.round(r.duration / 60)} min`);
  } else check("real pack present", false, "public/offline-maps/chennai-roads.pack missing");
}
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
