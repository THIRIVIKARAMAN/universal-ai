// Offline answer test page: same path as the app's offline chat (exact engine first, then Gemini Nano
// with checked facts as grounding), graded against the answers in src/offline-bank.js.
// Gemini Nano is called through Firebase AI Logic (InferenceMode.ONLY_ON_DEVICE), exactly like the
// app, with the same on-device system prompt (set in src/firebase.js).
import { buildBank, grade } from "./offline-bank.js";
import { answerOffline, groundingFor } from "./offline-facts.js";
import { models, InferenceMode } from "./firebase.js";

const $ = (id) => document.getElementById(id);
let stop = false, results = [];

async function nanoStatus() {
  if (typeof LanguageModel === "undefined") return "missing";
  try { return await LanguageModel.availability(); } catch { return "error"; }
}
(async () => {
  const s = await nanoStatus();
  $("nano").textContent = s === "available" ? `Gemini Nano is ready on this device. Internet: ${navigator.onLine ? "on" : "off"}.`
    : `Gemini Nano status: ${s}. Questions that need the AI will be marked "not answered". Use Chrome with Gemini Nano downloaded.`;
})();

const nanoModel = models[InferenceMode.ONLY_ON_DEVICE];
async function askNano(prompt) {
  const res = await Promise.race([
    nanoModel.generateContent(prompt),
    new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 60000)),
  ]);
  if (res.response.inferenceSource && res.response.inferenceSource !== "on_device") throw new Error("Answer didn't come from the device");
  return res.response.text();
}
// Same wording the app uses when it adds checked facts.
function withGrounding(q) {
  const facts = groundingFor(q);
  return facts.length ? `Verified facts (correct; use them if they are relevant):\n- ${facts.join("\n- ")}\n\n${q}` : q;
}

function render(done, total) {
  $("fill").style.width = `${(done / total * 100).toFixed(1)}%`;
  const groups = {};
  for (const r of results) { const k = `${r.cat}|${r.by}`; (groups[k] ||= { cat: r.cat, by: r.by, ok: 0, n: 0 }); groups[k].n++; if (r.ok) groups[k].ok++; }
  const rows = Object.values(groups).sort((a, b) => a.cat.localeCompare(b.cat) || a.by.localeCompare(b.by));
  const all = results.length, ok = results.filter((r) => r.ok).length;
  $("table").innerHTML = `<tr><th>Type</th><th>Answered by</th><th class="num">Correct</th><th class="num">Total</th><th class="num">%</th></tr>` +
    rows.map((g) => `<tr><td>${g.cat}</td><td>${g.by}</td><td class="num">${g.ok}</td><td class="num">${g.n}</td><td class="num ${g.ok === g.n ? "ok" : "bad"}">${(g.ok / g.n * 100).toFixed(1)}</td></tr>`).join("") +
    `<tr><th>All</th><th></th><th class="num">${ok}</th><th class="num">${all}</th><th class="num">${all ? (ok / all * 100).toFixed(2) : "–"}</th></tr>`;
  const wrong = results.filter((r) => !r.ok);
  $("wrong").innerHTML = wrong.length ? wrong.slice(-80).reverse().map((r) => `<details><summary class="bad">[${r.cat} · ${r.by}] ${escapeHtml(r.q)}</summary><pre>Expected: ${escapeHtml(JSON.stringify(r.expect))}\n\n${escapeHtml(r.answer || "(no answer)")}</pre></details>`).join("") : "None.";
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

$("start").onclick = async () => {
  stop = false; results = [];
  $("start").disabled = true; $("stop").disabled = false; $("save").disabled = true;
  const total = Math.min(5000, Math.max(10, Number($("count").value) || 5000));
  const bank = buildBank(total);
  const nanoOk = (await nanoStatus()) === "available";
  const extra = $("nanoAll").checked && nanoOk ? bank.filter((x) => !x.expect.none).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / Number($("nanoN").value || 1))) === 0).slice(0, Number($("nanoN").value || 0)) : [];
  const jobs = [...bank.map((it) => ({ it, mode: "app" })), ...extra.map((it) => ({ it, mode: "nano-alone" }))];
  const t0 = performance.now();
  for (let i = 0; i < jobs.length && !stop; i++) {
    const { it, mode } = jobs[i];
    let answer = "", by = "", ok = false;
    try {
      const exact = mode === "app" ? answerOffline(it.q) : null;
      if (exact) { answer = exact.text; by = "calculator / fact list"; }
      else if (nanoOk) { answer = await askNano(mode === "app" ? withGrounding(it.q) : it.q); by = mode === "app" ? "Gemini Nano + checked facts" : "Gemini Nano alone"; }
      else { by = "not answered (Nano not ready)"; }
      ok = it.expect.none && mode === "app" ? (by.startsWith("Gemini") && grade(it, answer)) : answer ? grade(it, answer) : false;
    } catch (e) { answer = `Error: ${e.message}`; by = by || "error"; }
    results.push({ q: it.q, cat: it.cat, expect: it.expect, by, ok, answer });
    if (i % 25 === 0 || by.startsWith("Gemini") || i === jobs.length - 1) {
      render(i + 1, jobs.length);
      const secs = (performance.now() - t0) / 1000;
      $("status").textContent = `${i + 1} of ${jobs.length} done in ${secs.toFixed(0)} s. Internet: ${navigator.onLine ? "on" : "off"}.`;
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  render(results.length, jobs.length);
  $("status").textContent += stop ? " Stopped." : " Finished.";
  $("start").disabled = false; $("stop").disabled = true; $("save").disabled = false;
  try { localStorage.setItem("universal-ai-offline-test", JSON.stringify({ at: Date.now(), results })); } catch {}
};
$("stop").onclick = () => { stop = true; };
$("save").onclick = () => {
  const blob = new Blob([JSON.stringify({ at: new Date().toISOString(), online: navigator.onLine, results }, null, 1)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "universal-ai-offline-test.json" });
  a.click();
};
