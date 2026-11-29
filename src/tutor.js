// Personal tutor dashboard. Every number here comes from the learning-progress store,
// which only changes when the student answers practice questions. No placeholder stats.
import { escapeHtml } from "./store.js";
import * as L from "./learning.js";

const pct = (x) => `${Math.round(x * 100)}%`;
const LEVEL = { weak: "Needs work", improving: "Getting there", strong: "Strong", new: "Just started" };

function ring(value, max, label) {
  const p = max ? Math.min(1, value / max) : 0;
  const r = 34, c = 2 * Math.PI * r;
  return `<svg class="goal-ring" viewBox="0 0 84 84" role="img" aria-label="${label}">
    <circle cx="42" cy="42" r="${r}" class="track" />
    <circle cx="42" cy="42" r="${r}" class="fill" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 42 42)" />
    <text x="42" y="40" text-anchor="middle" class="big">${value}</text>
    <text x="42" y="56" text-anchor="middle" class="small">of ${max}</text>
  </svg>`;
}

function activityChart(days) {
  const max = Math.max(5, ...days.map((d) => d.answered));
  const W = 300, H = 110, bw = 26, gap = (W - bw * days.length) / (days.length - 1);
  const bars = days.map((d, i) => {
    const h = Math.round((d.answered / max) * 70);
    const hc = Math.round((d.correct / max) * 70);
    const x = Math.round(i * (bw + gap));
    return `<g><title>${d.label}: ${d.answered} answered, ${d.correct} right</title>
      <rect x="${x}" y="${80 - h}" width="${bw}" height="${h}" rx="5" class="b-all" />
      <rect x="${x}" y="${80 - hc}" width="${bw}" height="${hc}" rx="5" class="b-right" />
      <text x="${x + bw / 2}" y="98" text-anchor="middle">${d.label}</text>
      ${d.answered ? `<text x="${x + bw / 2}" y="${74 - h}" text-anchor="middle" class="v">${d.answered}</text>` : ""}</g>`;
  }).join("");
  return `<svg class="activity" viewBox="0 -4 ${W} ${H}" role="img" aria-label="Questions answered in the last 7 days">${bars}</svg>`;
}

export function renderTutor(root, { onPractise, onNewTest, onExplain, onReview }) {
  const tot = L.totals(), today = L.today(), goal = L.goal(), streak = L.streak();
  const topics = L.topicsList(), recs = L.recommendations(), exams = L.exams(), mistakes = L.mistakes();

  if (!tot.answered) {
    root.innerHTML = `
      <div class="page">
        <h1>Personal tutor</h1>
        <p class="lead">Your tutor learns from your practice tests: which topics you've mastered, which need work, and what to revise next. It's all saved on this device.</p>
        <div class="empty-card">
          <h2>Start with a 5-question test</h2>
          <p>Pick any topic you're studying. After the test, this page shows your topic mastery, weak spots, streak and a revision plan, built only from your own answers.</p>
          <button class="primary" data-act="new" type="button">Take my first test</button>
        </div>
      </div>`;
    root.querySelector("[data-act=new]").addEventListener("click", onNewTest);
    return;
  }

  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  root.innerHTML = `
    <div class="page tutor">
      <h1>${greet}</h1>
      <p class="lead">${recs.length ? `Next up: <strong>${escapeHtml(recs[0].topic)}</strong>. ${escapeHtml(recs[0].why)}.` : "Nothing is due for revision. Try a harder test or a new topic."}</p>

      <section class="tutor-top">
        <div class="stat-block goal">
          ${ring(today.answered, goal, `${today.answered} of ${goal} questions today`)}
          <div><strong>Today's goal</strong><span>${today.answered >= goal ? "Done for today" : `${goal - today.answered} questions to go`}</span>
            <label class="goal-pick">Daily goal <select id="goalPick">${[5, 10, 20, 30].map((n) => `<option ${n === goal ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
        </div>
        <div class="stat-block"><span class="num">${streak}</span><strong>Day streak</strong><span>${streak ? "Days in a row with practice" : "Practise today to start one"}</span></div>
        <div class="stat-block"><span class="num">${tot.accuracy == null ? "–" : pct(tot.accuracy)}</span><strong>Accuracy</strong><span>${tot.correct} of ${tot.answered} answers right</span></div>
        <div class="stat-block"><span class="num">${tot.tests}</span><strong>Tests taken</strong><span>${topics.length} topic${topics.length === 1 ? "" : "s"} tracked</span></div>
      </section>

      <section class="tutor-grid">
        <div class="panel">
          <h2>Study next</h2>
          ${recs.length ? `<ul class="recs">${recs.map((r) => `<li><div><strong>${escapeHtml(r.topic)}</strong><span>${escapeHtml(r.why)}</span></div><button class="secondary" type="button" data-practise="${escapeHtml(r.topic)}">${r.kind === "weak" ? "Practise" : "Revise"}</button></li>`).join("")}</ul>` : `<p class="muted">All caught up. Weak topics and revisions appear here as you practise.</p>`}
        </div>
        <div class="panel">
          <h2>Last 7 days</h2>
          ${activityChart(L.lastDays(7))}
          <p class="legend"><span class="sw all"></span> answered <span class="sw right"></span> right</p>
        </div>
      </section>

      <section class="panel">
        <h2>Topic mastery</h2>
        <p class="muted">Mastery weighs your last 10 answers most, so it rises as you improve. Topics need 3 answers before they're rated.</p>
        <table class="data-table mastery"><thead><tr><th>Topic</th><th>Mastery</th><th>Answers</th><th>Status</th><th></th></tr></thead><tbody>
          ${topics.map((t) => `<tr><td>${escapeHtml(t.name)}${t.due ? ` <span class="tag due">revise</span>` : ""}</td>
            <td><span class="bar"><span style="width:${t.mastery * 100}%" class="${t.level}"></span></span> ${pct(t.mastery)}</td>
            <td>${t.correct} / ${t.attempts}</td><td>${LEVEL[t.level]}</td>
            <td><button class="link-btn" type="button" data-practise="${escapeHtml(t.name)}">Practise</button></td></tr>`).join("")}
        </tbody></table>
      </section>

      <section class="tutor-grid">
        <div class="panel">
          <h2>Recent mistakes</h2>
          ${mistakes.length ? `<ul class="mistakes">${mistakes.slice(0, 5).map((m, i) => `<li><p>${escapeHtml(m.question)}</p><span>You chose: ${escapeHtml(m.chosen)} · Right: ${escapeHtml(m.right)}</span><button class="link-btn" type="button" data-explain="${i}">Explain it to me</button></li>`).join("")}</ul>` : `<p class="muted">No mistakes yet.</p>`}
        </div>
        <div class="panel">
          <h2>Recent tests</h2>
          <ul class="exam-history">${exams.slice(0, 6).map((x) => `<li><button type="button" data-review="${x.id}"><span class="label">${escapeHtml(x.title)}</span><span class="meta">${new Date(x.at).toLocaleDateString()} · ${x.score}/${x.total} (${Math.round((x.score / x.total) * 100)}%)</span></button></li>`).join("")}</ul>
          <button class="primary" data-act="new" type="button">New test</button>
        </div>
      </section>
      <p class="fine">Your progress is saved only on this device.</p>
    </div>`;
  root.querySelector("#goalPick").addEventListener("change", (e) => { L.setGoal(Number(e.target.value)); renderTutor(root, { onPractise, onNewTest, onExplain, onReview }); });
  root.querySelectorAll("[data-practise]").forEach((b) => b.addEventListener("click", () => onPractise(b.dataset.practise)));
  root.querySelectorAll("[data-explain]").forEach((b) => b.addEventListener("click", () => onExplain(mistakes[Number(b.dataset.explain)])));
  root.querySelectorAll("[data-review]").forEach((b) => b.addEventListener("click", () => onReview(b.dataset.review)));
  root.querySelector("[data-act=new]")?.addEventListener("click", onNewTest);
}
