// Learning progress: what the student has practised, how well, and what to study next.
// This is separate from chat history: it only changes when the student answers practice
// questions, so every number on the tutor dashboard comes from real answers.
// Everything is stored on this device (localStorage).
import { load, save } from "./store.js";

const KEY = "universal-ai-learning";
const DAY = 86400000;

function blank() {
  return { topics: {}, exams: [], days: {}, mistakes: [], goal: 10 };
}

let state = Object.assign(blank(), load(KEY, {}));
const persist = () => save(KEY, state);

export function dayKey(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

const keyOf = (name) => String(name || "General").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60);
const tidy = (name) => {
  const n = String(name || "General").trim().replace(/\s+/g, " ").slice(0, 60);
  return n.charAt(0).toUpperCase() + n.slice(1);
};

/** Record one answered question. */
export function recordAnswer({ topic, subject, correct, question, chosen, right }) {
  const k = keyOf(topic);
  const t = (state.topics[k] ||= { name: tidy(topic), subject: subject ? tidy(subject) : "", attempts: 0, correct: 0, recent: [], last: 0 });
  t.attempts++;
  if (correct) t.correct++;
  t.recent.push(correct ? 1 : 0);
  if (t.recent.length > 10) t.recent.shift();
  t.last = Date.now();
  const d = (state.days[dayKey()] ||= { answered: 0, correct: 0 });
  d.answered++;
  if (correct) d.correct++;
  if (!correct && question) {
    state.mistakes.unshift({ topic: t.name, question, chosen: chosen || "", right: right || "", at: Date.now() });
    state.mistakes = state.mistakes.slice(0, 30);
  }
  persist();
}

/** Record a finished test (summary only; the questions are kept for review). */
export function recordExam(exam) {
  state.exams.unshift(exam);
  state.exams = state.exams.slice(0, 30);
  persist();
}

/**
 * Mastery from 0 to 1: mostly the last 10 answers (recent improvement counts),
 * a little of the all-time record, with a small prior so one answer isn't 0% or 100%.
 */
export function mastery(t) {
  if (!t || !t.attempts) return null;
  const r = t.recent.reduce((a, b) => a + b, 0);
  const recent = (r + 1) / (t.recent.length + 2);
  const all = (t.correct + 1) / (t.attempts + 2);
  return 0.7 * recent + 0.3 * all;
}

/** Days until a topic should be revised again: weaker topics come back sooner. */
const revisionGap = (m) => (m < 0.5 ? 1 : m < 0.8 ? 3 : 7);

export function topicsList() {
  const now = Date.now();
  return Object.entries(state.topics).map(([key, t]) => {
    const m = mastery(t);
    const gap = revisionGap(m);
    return {
      key, ...t, mastery: m,
      level: t.attempts < 3 ? "new" : m < 0.5 ? "weak" : m < 0.8 ? "improving" : "strong",
      due: now - t.last > gap * DAY,
      daysSince: Math.floor((now - t.last) / DAY),
    };
  }).sort((a, b) => a.mastery - b.mastery);
}

export function weakTopics() {
  return topicsList().filter((t) => t.attempts >= 3 && t.mastery < 0.6);
}

/** What to study next, with the reason, from real results only. */
export function recommendations() {
  const list = topicsList();
  const out = [];
  for (const t of list.filter((x) => x.attempts >= 3 && x.mastery < 0.6)) {
    const recent = t.recent.slice(-5);
    out.push({ topic: t.name, why: `You got ${recent.reduce((a, b) => a + b, 0)} of the last ${recent.length} right`, kind: "weak" });
  }
  for (const t of list.filter((x) => x.due && !out.some((o) => o.topic === x.name))) {
    out.push({ topic: t.name, why: `Last practised ${t.daysSince === 0 ? "today" : t.daysSince === 1 ? "yesterday" : `${t.daysSince} days ago`}: time to revise`, kind: "revise" });
  }
  return out.slice(0, 4);
}

export function today() {
  return state.days[dayKey()] || { answered: 0, correct: 0 };
}

/** Days in a row with at least one practice answer (today counts once it has one). */
export function streak() {
  let n = 0;
  const d = new Date();
  if (!state.days[dayKey(d)]) d.setDate(d.getDate() - 1);
  while (state.days[dayKey(d)]?.answered) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function totals() {
  const days = Object.values(state.days);
  const answered = days.reduce((a, d) => a + d.answered, 0);
  const correct = days.reduce((a, d) => a + d.correct, 0);
  return { answered, correct, accuracy: answered ? correct / answered : null, tests: state.exams.length };
}

/** Answers per day for the last n days (oldest first), for the activity chart. */
export function lastDays(n = 7) {
  const out = [];
  const d = new Date();
  d.setDate(d.getDate() - (n - 1));
  for (let i = 0; i < n; i++) {
    const k = dayKey(d);
    out.push({ day: k, label: d.toLocaleDateString(undefined, { weekday: "short" }), ...(state.days[k] || { answered: 0, correct: 0 }) });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export const goal = () => state.goal;
export function setGoal(n) { state.goal = n; persist(); }
export const exams = () => state.exams;
export const mistakes = () => state.mistakes;

/** Difficulty for a new test on a topic, from how the student has done on it. */
export function difficultyFor(topic) {
  const t = state.topics[keyOf(topic)];
  const m = mastery(t);
  if (m == null) return "medium";
  return m < 0.5 ? "easy" : m < 0.8 ? "medium" : "hard";
}

/**
 * A short note for the AI so explanations fit the student. Only facts from practice,
 * kept short because the on-device model has a small context window.
 */
export function tutorContext() {
  const list = topicsList().filter((t) => t.attempts >= 3);
  if (!list.length) return "";
  const weak = list.filter((t) => t.mastery < 0.6).slice(0, 3).map((t) => `${t.name} (${Math.round(t.mastery * 100)}%)`);
  const strong = list.filter((t) => t.mastery >= 0.8).slice(-2).map((t) => t.name);
  const bits = [];
  if (weak.length) bits.push(`weak at ${weak.join(", ")}`);
  if (strong.length) bits.push(`strong at ${strong.join(", ")}`);
  return bits.length ? `Student's practice record: ${bits.join("; ")}.` : "";
}

export function resetLearning() { state = blank(); persist(); }
