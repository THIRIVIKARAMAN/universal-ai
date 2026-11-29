// Runs the 5,000-question offline bank through the device's exact-answer engine.
// Calculations and checked facts must be answered and correct; open questions must be left to the AI.
import { buildBank, grade } from "../src/offline-bank.js";
import { answerOffline } from "../src/offline-facts.js";
const bank = buildBank(5000);
const by = {}; const wrong = [];
for (const it of bank) {
  const a = answerOffline(it.q);
  const c = (by[it.cat] ||= { n: 0, ok: 0 }); c.n++;
  let ok;
  if (it.expect.none) ok = a === null;
  else ok = a !== null && grade(it, a.text);
  if (ok) c.ok++; else wrong.push([it.cat, it.q, a ? a.text.split("\n")[0] : "(not answered)", JSON.stringify(it.expect)]);
}
let n = 0, ok = 0;
for (const [k, v] of Object.entries(by)) { n += v.n; ok += v.ok; console.log(`${k.padEnd(14)} ${String(v.ok).padStart(5)} / ${v.n}`); }
console.log(`TOTAL ${ok} / ${n} (${(ok / n * 100).toFixed(2)}%)`);
for (const w of wrong.slice(0, 60)) console.log("WRONG", w.join(" | "));
process.exitCode = wrong.length ? 1 : 0;
