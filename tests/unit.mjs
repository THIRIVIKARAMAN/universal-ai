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
console.log(fails ? `${fails} FAILED` : "ALL PASSED");
