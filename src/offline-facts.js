// Offline accuracy helpers. The small on-device model (Gemini Nano) is good at explaining but can
// slip on exact numbers and facts. So before asking it, the app checks two things on the device:
//  1. Calculations (arithmetic, percentages, powers, roots, HCF/LCM, primes, factorials, unit
//     conversions) are worked out exactly in code and answered directly.
//  2. A small checked fact list (capitals, elements, SI units, formulas, constants, India basics,
//     body and space facts) answers direct fact questions, and is also given to Nano as
//     "verified facts" when a question mentions one of these things.
// Everything here runs offline and never guesses: if a question isn't clearly one of these, it
// returns null and the question goes to the AI as usual.

/* ===================== number formatting ===================== */
export function fmtNum(x) {
  if (!Number.isFinite(x)) return String(x);
  if (Number.isInteger(x) && Math.abs(x) < 1e15) return x.toLocaleString("en-IN");
  const r = Number(x.toPrecision(10));
  if (Math.abs(r) >= 1e15 || (Math.abs(r) < 1e-6 && r !== 0)) return r.toExponential(6).replace(/\.?0+e/, "e");
  return String(r);
}

/* ===================== safe arithmetic evaluator ===================== */
// Supports + - * / ^ % (as "percent of" handled before), parentheses, unary minus, decimals,
// sqrt(), cbrt(). No variables, no eval().
function tokenize(s) {
  const out = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === " ") { i++; continue; }
    if (/[0-9.]/.test(c)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; const t = s.slice(i, j); if ((t.match(/\./g) || []).length > 1) return null; out.push({ t: "n", v: parseFloat(t) }); i = j; continue; }
    if ("+-*/^()".includes(c)) { out.push({ t: c }); i++; continue; }
    if (s.startsWith("sqrt", i)) { out.push({ t: "f", v: "sqrt" }); i += 4; continue; }
    if (s.startsWith("cbrt", i)) { out.push({ t: "f", v: "cbrt" }); i += 4; continue; }
    if (c === "!") { out.push({ t: "!" }); i++; continue; }
    return null;
  }
  return out;
}
function factorial(n) { if (!Number.isInteger(n) || n < 0 || n > 170) return NaN; let r = 1; for (let k = 2; k <= n; k++) r *= k; return r; }
export function evaluate(expr) {
  const toks = tokenize(expr);
  if (!toks || !toks.length) return null;
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  function primary() {
    const t = next();
    if (!t) throw 0;
    if (t.t === "n") return post(t.v);
    if (t.t === "-") return -power();
    if (t.t === "+") return power();
    if (t.t === "(") { const v = expr0(); if (next()?.t !== ")") throw 0; return post(v); }
    if (t.t === "f") { const v = primary(); return t.v === "sqrt" ? (v < 0 ? NaN : Math.sqrt(v)) : Math.cbrt(v); }
    throw 0;
  }
  function post(v) { while (peek()?.t === "!") { next(); v = factorial(v); } return v; }
  function power() { const b = primary(); if (peek()?.t === "^") { next(); return Math.pow(b, power()); } return b; }
  function term() {
    let v = power();
    for (;;) {
      const t = peek();
      if (t?.t === "*") { next(); v *= power(); }
      else if (t?.t === "/") { next(); const d = power(); if (d === 0) throw "div0"; v /= d; }
      else if (t && (t.t === "(" || t.t === "f" || t.t === "n")) v *= power(); // implicit multiply: 2(3+4)
      else return v;
    }
  }
  function expr0() { let v = term(); for (;;) { const t = peek(); if (t?.t === "+") { next(); v += term(); } else if (t?.t === "-") { next(); v -= term(); } else return v; } }
  try {
    const v = expr0();
    if (p !== toks.length || !Number.isFinite(v)) return null;
    return v;
  } catch (e) { return e === "div0" ? "div0" : null; }
}

/* ===================== calculation questions ===================== */
const NUM = String.raw`-?\d+(?:\.\d+)?`;
const lead = /^(?:please\s+)?(?:can you\s+|could you\s+)?(?:tell me\s+)?(?:what(?:'s| is| are)\s+|whats\s+|calculate\s+|compute\s+|find(?: out)?\s+|evaluate\s+|solve\s+|simplify\s+|work out\s+|how much is\s+)?(?:the\s+)?(?:value of\s+|answer (?:to|of)\s+|result of\s+)?/i;

function cleanMath(q) {
  let s = q.toLowerCase().trim();
  // A trailing "!" is factorial only in "5!" or "what is 5!"; otherwise it's just punctuation.
  s = /^(?:what is |what's |find |calculate )?\d+!$/.test(s) ? s : s.replace(/[?？!.]+$/g, "");
  s = s.replace(/[?？.]+$/g, "").replace(/,(?=\d{2,3}\b)/g, "").trim();
  s = s.replace(lead, "").trim();
  s = s.replace(/[×✕✖]/g, "*").replace(/[÷]/g, "/").replace(/[−–—]/g, "-").replace(/\*\*/g, "^");
  s = s.replace(/\bmultiplied by\b|\btimes\b|\binto\b(?=\s*\d)/g, "*").replace(/\bdivided by\b|\bover\b|\bby\b(?=\s*\d)/g, "/");
  s = s.replace(/\bplus\b|\badded to\b/g, "+").replace(/\bminus\b/g, "-");
  s = s.replace(/([\d)])\s*x\s*(?=[\d(])/g, "$1*");
  s = s.replace(/\b(?:to the power(?: of)?|raised to(?: the power(?: of)?)?|power)\b/g, "^");
  s = s.replace(/\b(?:the\s+)?square root of\s*/g, "sqrt ").replace(/\b(?:the\s+)?cube root of\s*/g, "cbrt ").replace(/√\s*/g, "sqrt ").replace(/∛\s*/g, "cbrt ");
  s = s.replace(/(\d+(?:\.\d+)?)\s*(?:squared|²)/g, "($1^2)").replace(/(\d+(?:\.\d+)?)\s*(?:cubed|³)/g, "($1^3)");
  s = s.replace(/\b(?:the\s+)?square of\s*(\d+(?:\.\d+)?)/g, "($1^2)").replace(/\b(?:the\s+)?cube of\s*(\d+(?:\.\d+)?)/g, "($1^3)");
  s = s.replace(/\bfactorial (?:of\s*)?(\d+)/g, "$1!").replace(/(\d+)\s*factorial\b/g, "$1!");
  s = s.replace(/=\s*$/, "").replace(/\s+/g, " ").trim();
  return s;
}

function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; }
function isPrime(n) { if (n < 2) return false; if (n % 2 === 0) return n === 2; for (let k = 3; k * k <= n; k += 2) if (n % k === 0) return false; return true; }
function smallestFactor(n) { if (n % 2 === 0) return 2; for (let k = 3; k * k <= n; k += 2) if (n % k === 0) return k; return n; }

const LEN = { mm: 0.001, millimetre: 0.001, millimeter: 0.001, cm: 0.01, centimetre: 0.01, centimeter: 0.01, m: 1, metre: 1, meter: 1, km: 1000, kilometre: 1000, kilometer: 1000, inch: 0.0254, in: 0.0254, foot: 0.3048, feet: 0.3048, ft: 0.3048, yard: 0.9144, mile: 1609.344 };
const MASS = { mg: 1e-6, milligram: 1e-6, g: 0.001, gram: 0.001, kg: 1, kilogram: 1, tonne: 1000, ton: 1000, quintal: 100, pound: 0.45359237, lb: 0.45359237 };
const TIME = { second: 1, sec: 1, s: 1, minute: 60, min: 60, hour: 3600, hr: 3600, day: 86400, week: 604800 };
const VOL = { ml: 0.001, millilitre: 0.001, milliliter: 0.001, l: 1, litre: 1, liter: 1, kl: 1000, kilolitre: 1000 };
const unitName = (u) => u.replace(/s$/, "").replace(/^(inche)$/, "inch");
function unitTable(u) { for (const T of [LEN, MASS, TIME, VOL]) if (u in T) return T; return null; }

function conversion(q) {
  const s = q.toLowerCase().replace(/[?.]+$/, "").replace(/,(?=\d{3}\b)/g, "");
  let m = s.match(new RegExp(String.raw`(${NUM})\s*(?:°|degrees?\s*)?\s*(c|celsius|centigrade|f|fahrenheit|k|kelvin)\b\s*(?:to|in|into|=|in terms of)\s*(?:°|degrees?\s*)?(celsius|centigrade|fahrenheit|kelvin|c|f|k)\b`));
  if (m) {
    const v = parseFloat(m[1]); const a = m[2][0], b = m[3][0];
    if (a === b) return null;
    const c = a === "c" ? v : a === "f" ? (v - 32) * 5 / 9 : v - 273.15;
    const r = b === "c" ? c : b === "f" ? c * 9 / 5 + 32 : c + 273.15;
    const nm = { c: "°C", f: "°F", k: "K" };
    const formula = { "cf": "°F = °C x 9/5 + 32", "fc": "°C = (°F - 32) x 5/9", "ck": "K = °C + 273.15", "kc": "°C = K - 273.15", "fk": "K = (°F - 32) x 5/9 + 273.15", "kf": "°F = (K - 273.15) x 9/5 + 32" }[a + b];
    return { value: r, text: `${fmtNum(v)} ${nm[a]} = **${fmtNum(Number(r.toFixed(4)))} ${nm[b]}**\n\nFormula: ${formula}` };
  }
  m = s.match(new RegExp(String.raw`(?:convert\s+)?(${NUM})\s*([a-z]+)\s*(?:to|in|into|=|equals how many|is how many)\s*([a-z]+)`)) ||
      s.match(new RegExp(String.raw`how many\s+([a-z]+)\s+(?:are\s+)?(?:there\s+)?in\s+(?:a\s+|an\s+|one\s+)?(${NUM})?\s*([a-z]+)`));
  if (!m) return null;
  let v, from, to;
  if (s.includes("how many")) { to = m[1]; v = m[2] ? parseFloat(m[2]) : 1; from = m[3]; }
  else { v = parseFloat(m[1]); from = m[2]; to = m[3]; }
  const known = (u) => u in LEN || u in MASS || u in TIME || u in VOL;
  const norm = (u) => (known(u) ? u : known(u.replace(/s$/, "")) ? u.replace(/s$/, "") : known(u.replace(/es$/, "")) ? u.replace(/es$/, "") : u);
  from = norm(from); to = norm(to);
  if (from === "feet") from = "feet";
  const T = unitTable(from);
  if (!T || unitTable(to) !== T || from === to) return null;
  const r = v * T[from] / T[to];
  const plural = (u, n) => (n === 1 ? unitName(u) : u.length <= 3 ? u : unitName(u) === "foot" ? "feet" : unitName(u) === "inch" ? "inches" : unitName(u) + "s");
  return { value: r, text: `${fmtNum(v)} ${plural(from, v)} = **${fmtNum(Number(r.toPrecision(12)))} ${plural(to, r)}**\n\n(1 ${unitName(from)} = ${fmtNum(Number((T[from] / T[to]).toPrecision(12)))} ${plural(to, 2)})` };
}

function geometry(s) {
  const n = (re) => { const m = s.match(re); return m ? parseFloat(m[1]) : null; };
  const unit = (s.match(/\b(mm|cm|km|m)\b/) || [])[1] || "";
  const u2 = unit ? ` ${unit}²` : " square units", u1 = unit ? ` ${unit}` : " units", u3 = unit ? ` ${unit}³` : " cubic units";
  const r0 = n(/radius (?:of |is |= ?)?(\d+(?:\.\d+)?)/), d0 = n(/diameter (?:of |is |= ?)?(\d+(?:\.\d+)?)/);
  const r = r0 ?? (d0 != null ? d0 / 2 : null);
  const show = (v) => fmtNum(Number(v.toFixed(4)));
  if (/area of (?:a )?circle/.test(s) && r != null) { const v = Math.PI * r * r; return { kind: "geometry", value: v, text: `Area = πr² = π x ${fmtNum(r)}² = **${show(v)}${u2}** (using π ≈ 3.14159; with π = 22/7 it is ${show(22 / 7 * r * r)}).` }; }
  if (/(?:circumference|perimeter) of (?:a )?circle/.test(s) && r != null) { const v = 2 * Math.PI * r; return { kind: "geometry", value: v, text: `Circumference = 2πr = 2 x π x ${fmtNum(r)} = **${show(v)}${u1}** (with π = 22/7 it is ${show(2 * 22 / 7 * r)}).` }; }
  if (/volume of (?:a )?sphere/.test(s) && r != null) { const v = 4 / 3 * Math.PI * r ** 3; return { kind: "geometry", value: v, text: `Volume = (4/3)πr³ = **${show(v)}${u3}**.` }; }
  const side = n(/side (?:of |is |= ?|length )?(\d+(?:\.\d+)?)/);
  if (/area of (?:a )?square/.test(s) && side != null) return { kind: "geometry", value: side * side, text: `Area = side² = ${fmtNum(side)}² = **${fmtNum(side * side)}${u2}**.` };
  if (/perimeter of (?:a )?square/.test(s) && side != null) return { kind: "geometry", value: 4 * side, text: `Perimeter = 4 x side = **${fmtNum(4 * side)}${u1}**.` };
  if (/volume of (?:a )?cube/.test(s) && side != null) return { kind: "geometry", value: side ** 3, text: `Volume = side³ = **${fmtNum(side ** 3)}${u3}**.` };
  const L = n(/length (?:of |is |= ?)?(\d+(?:\.\d+)?)/), B = n(/(?:breadth|width) (?:of |is |= ?)?(\d+(?:\.\d+)?)/);
  if (/area of (?:a )?rectangle/.test(s) && L != null && B != null) return { kind: "geometry", value: L * B, text: `Area = length x breadth = ${fmtNum(L)} x ${fmtNum(B)} = **${fmtNum(L * B)}${u2}**.` };
  if (/perimeter of (?:a )?rectangle/.test(s) && L != null && B != null) return { kind: "geometry", value: 2 * (L + B), text: `Perimeter = 2 x (length + breadth) = **${fmtNum(2 * (L + B))}${u1}**.` };
  const base = n(/base (?:of |is |= ?)?(\d+(?:\.\d+)?)/), h = n(/height (?:of |is |= ?)?(\d+(?:\.\d+)?)/);
  if (/area of (?:a )?triangle/.test(s) && base != null && h != null) return { kind: "geometry", value: base * h / 2, text: `Area = ½ x base x height = ½ x ${fmtNum(base)} x ${fmtNum(h)} = **${fmtNum(base * h / 2)}${u2}**.` };
  // simple interest: principal/rate/time
  if (/simple interest/.test(s)) {
    const P = n(/(?:principal|rs\.?|₹|rupees)\s*(?:of |is |= ?)?(\d+(?:\.\d+)?)/), R = n(/(\d+(?:\.\d+)?)\s*%/) ?? n(/rate (?:of |is |= ?)?(\d+(?:\.\d+)?)/), T = n(/(\d+(?:\.\d+)?)\s*years?/);
    if (P != null && R != null && T != null) { const v = P * R * T / 100; return { kind: "interest", value: v, text: `Simple interest = P x R x T / 100 = ${fmtNum(P)} x ${fmtNum(R)} x ${fmtNum(T)} / 100 = **₹${fmtNum(v)}**. Amount = ₹${fmtNum(P + v)}.` }; }
  }
  // speed = distance / time
  let m = s.match(/^(?:a .+? )?(?:covers|travels|goes|runs|drives)\s+(\d+(?:\.\d+)?)\s*(km|m)\s+in\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|seconds?|s)\b.*(?:speed|how fast)/);
  if (m) { const dist = +m[1], t = +m[3], tu = m[4][0]; const spd = dist / t; const tl = tu === "h" ? "h" : tu === "m" ? "min" : "s";
    return { kind: "speed", value: spd, text: `Speed = distance ÷ time = ${fmtNum(dist)} ${m[2]} ÷ ${fmtNum(t)} ${tl} = **${fmtNum(Number(spd.toFixed(4)))} ${m[2]}/${tl}**.` }; }
  return null;
}

export function solveCalculation(q) {
  const raw = q.trim();
  if (raw.length > 160) return null;
  const s0 = raw.toLowerCase().replace(/[?.!]+$/, "").replace(/,(?=\d{3}\b)/g, "");

  const conv = conversion(raw);
  if (conv) return { kind: "conversion", ...conv };

  // a% of b  /  a percent of b
  let m = s0.match(new RegExp(String.raw`^(?:what(?:'s| is)\s+|calculate\s+|find\s+)?(${NUM})\s*(?:%|percent|per cent)\s+of\s+(${NUM})$`));
  if (m) { const a = +m[1], b = +m[2], r = a * b / 100; return { kind: "percent", value: r, text: `${fmtNum(a)}% of ${fmtNum(b)} = **${fmtNum(r)}**\n\nWorking: ${fmtNum(a)} ÷ 100 x ${fmtNum(b)} = ${fmtNum(r)}` }; }
  // a is what percent of b
  m = s0.match(new RegExp(String.raw`^(?:what percent(?:age)? of\s+(${NUM})\s+is\s+(${NUM})|(${NUM})\s+is what percent(?:age)? of\s+(${NUM}))$`));
  if (m) { const part = +(m[2] ?? m[3]), whole = +(m[1] ?? m[4]); if (!whole) return null; const r = part / whole * 100; return { kind: "percent", value: r, text: `${fmtNum(part)} is **${fmtNum(Number(r.toFixed(4)))}%** of ${fmtNum(whole)}\n\nWorking: ${fmtNum(part)} ÷ ${fmtNum(whole)} x 100 = ${fmtNum(Number(r.toFixed(4)))}%` }; }
  // HCF / GCD / LCM
  m = s0.match(/^(?:what is |find |calculate )?(?:the )?(hcf|gcd|gcf|lcm|highest common factor|greatest common divisor|least common multiple|lowest common multiple)\s+of\s+([\d,\sand]+)$/);
  if (m) {
    const nums = m[2].split(/,|\band\b|\s+/).map((x) => x.trim()).filter(Boolean).map(Number);
    if (nums.length >= 2 && nums.every((n) => Number.isInteger(n) && n > 0 && n < 1e12)) {
      const lcm = /lcm|least|lowest/.test(m[1]);
      const r = lcm ? nums.reduce((a, b) => a / gcd(a, b) * b) : nums.reduce(gcd);
      return { kind: lcm ? "lcm" : "hcf", value: r, text: `The ${lcm ? "LCM" : "HCF"} of ${nums.join(", ")} is **${fmtNum(r)}**.` };
    }
  }
  // prime?
  m = s0.match(/^(?:is\s+)?(\d+)\s+(?:a\s+)?prime(?: number)?$/) || s0.match(/^is\s+(\d+)\s+(?:a\s+)?prime(?: number)?$/);
  if (m) { const n = +m[1]; if (n > 1e12) return null; const p = isPrime(n); const f = p || n < 2 ? null : smallestFactor(n);
    return { kind: "prime", value: p, text: p ? `**Yes**, ${n} is a prime number (its only factors are 1 and ${n}).` : n < 2 ? `**No**, ${n} is not a prime number (prime numbers start at 2).` : `**No**, ${n} is not a prime number. ${n} = ${f} x ${n / f}.` }; }
  // even/odd
  m = s0.match(/^is\s+(-?\d+)\s+(?:an?\s+)?(even|odd)(?: number)?$/);
  if (m) { const n = +m[1], even = n % 2 === 0, yes = (m[2] === "even") === even; return { kind: "parity", value: yes, text: `**${yes ? "Yes" : "No"}**, ${n} is ${even ? "even" : "odd"}.` }; }

  // word forms: sum/product/difference, add/subtract/multiply/divide
  m = s0.match(new RegExp(String.raw`^(?:what is |find |calculate )?(?:the )?(sum|product|difference|quotient) (?:of|between) (${NUM}) and (${NUM})$`));
  if (m) { const a = +m[2], b = +m[3]; const r = { sum: a + b, product: a * b, difference: a - b, quotient: b ? a / b : NaN }[m[1]];
    if (Number.isFinite(r)) return { kind: "arithmetic", value: r, text: `The ${m[1]} of ${fmtNum(a)} and ${fmtNum(b)} is **${fmtNum(r)}**.` }; }
  m = s0.match(new RegExp(String.raw`^(add|multiply|divide|subtract) (${NUM}) (?:and|by|to|from) (${NUM})$`));
  if (m) { const a = +m[2], b = +m[3]; const r = m[1] === "add" ? a + b : m[1] === "multiply" ? a * b : m[1] === "divide" ? (b ? a / b : NaN) : b - a;
    if (Number.isFinite(r)) return { kind: "arithmetic", value: r, text: `${m[1] === "subtract" ? `${fmtNum(b)} - ${fmtNum(a)}` : m[1] === "add" ? `${fmtNum(a)} + ${fmtNum(b)}` : m[1] === "multiply" ? `${fmtNum(a)} x ${fmtNum(b)}` : `${fmtNum(a)} ÷ ${fmtNum(b)}`} = **${fmtNum(r)}**` }; }
  // geometry and everyday formulas with numbers
  const geo = geometry(s0);
  if (geo) return geo;

  // plain arithmetic
  const expr = cleanMath(raw);
  if (!/\d/.test(expr) || !/^[\d\s.+\-*/^()!a-z]*$/.test(expr) || /[a-z]/.test(expr.replace(/sqrt|cbrt/g, ""))) return null;
  // Must contain an operation, not just a number (e.g. "what is 1947" is a history question).
  if (!/[+\-*/^!]|sqrt|cbrt/.test(expr.replace(/^-/, ""))) return null;
  const v = evaluate(expr);
  if (v === "div0") return { kind: "arithmetic", value: NaN, text: "Division by zero is **not defined**, so this has no answer." };
  if (v == null) return null;
  const pretty = expr.replace(/\*/g, " x ").replace(/\//g, " ÷ ").replace(/\s+/g, " ").replace(/sqrt ?/g, "√").replace(/cbrt ?/g, "∛");
  return { kind: "arithmetic", value: v, text: `${pretty} = **${fmtNum(v)}**` };
}

/* ===================== checked facts ===================== */
// Indian states and union territories (2026): capital.
export const INDIA_CAPITALS = {
  "andhra pradesh": "Amaravati", "arunachal pradesh": "Itanagar", "assam": "Dispur", "bihar": "Patna",
  "chhattisgarh": "Raipur", "goa": "Panaji", "gujarat": "Gandhinagar", "haryana": "Chandigarh",
  "himachal pradesh": "Shimla", "jharkhand": "Ranchi", "karnataka": "Bengaluru", "kerala": "Thiruvananthapuram",
  "madhya pradesh": "Bhopal", "maharashtra": "Mumbai", "manipur": "Imphal", "meghalaya": "Shillong",
  "mizoram": "Aizawl", "nagaland": "Kohima", "odisha": "Bhubaneswar", "punjab": "Chandigarh",
  "rajasthan": "Jaipur", "sikkim": "Gangtok", "tamil nadu": "Chennai", "telangana": "Hyderabad",
  "tripura": "Agartala", "uttar pradesh": "Lucknow", "uttarakhand": "Dehradun", "west bengal": "Kolkata",
  "andaman and nicobar islands": "Sri Vijaya Puram (formerly Port Blair)", "chandigarh": "Chandigarh",
  "dadra and nagar haveli and daman and diu": "Daman", "delhi": "New Delhi", "jammu and kashmir": "Srinagar (summer) and Jammu (winter)",
  "ladakh": "Leh", "lakshadweep": "Kavaratti", "puducherry": "Puducherry",
};
const STATE_ALIASES = { "orissa": "odisha", "pondicherry": "puducherry", "tn": "tamil nadu", "up": "uttar pradesh", "mp": "madhya pradesh", "ap": "andhra pradesh", "wb": "west bengal", "j&k": "jammu and kashmir", "jammu & kashmir": "jammu and kashmir", "uttaranchal": "uttarakhand", "andaman": "andaman and nicobar islands", "andaman & nicobar": "andaman and nicobar islands", "nct of delhi": "delhi", "new delhi": "delhi" };
export const WORLD_CAPITALS = {
  "india": "New Delhi", "pakistan": "Islamabad", "bangladesh": "Dhaka", "nepal": "Kathmandu", "bhutan": "Thimphu",
  "sri lanka": "Sri Jayawardenepura Kotte (official); Colombo is the commercial capital", "maldives": "Malé", "myanmar": "Naypyidaw",
  "afghanistan": "Kabul", "china": "Beijing", "japan": "Tokyo", "south korea": "Seoul", "north korea": "Pyongyang",
  "indonesia": "Jakarta", "malaysia": "Kuala Lumpur", "singapore": "Singapore", "thailand": "Bangkok", "vietnam": "Hanoi",
  "philippines": "Manila", "australia": "Canberra", "new zealand": "Wellington", "united states": "Washington, D.C.",
  "canada": "Ottawa", "mexico": "Mexico City", "brazil": "Brasília", "argentina": "Buenos Aires", "united kingdom": "London",
  "france": "Paris", "germany": "Berlin", "italy": "Rome", "spain": "Madrid", "portugal": "Lisbon", "russia": "Moscow",
  "ukraine": "Kyiv", "egypt": "Cairo", "south africa": "Pretoria (executive), Cape Town (legislative), Bloemfontein (judicial)",
  "nigeria": "Abuja", "kenya": "Nairobi", "saudi arabia": "Riyadh", "united arab emirates": "Abu Dhabi", "iran": "Tehran",
  "iraq": "Baghdad", "israel": "Jerusalem (proclaimed; most embassies are in Tel Aviv)", "turkey": "Ankara", "greece": "Athens",
  "netherlands": "Amsterdam", "belgium": "Brussels", "switzerland": "Bern", "sweden": "Stockholm", "norway": "Oslo",
  "denmark": "Copenhagen", "finland": "Helsinki", "poland": "Warsaw", "austria": "Vienna", "ireland": "Dublin", "qatar": "Doha",
};
const COUNTRY_ALIASES = { "usa": "united states", "us": "united states", "america": "united states", "united states of america": "united states", "uk": "united kingdom", "britain": "united kingdom", "great britain": "united kingdom", "england": "united kingdom", "uae": "united arab emirates", "burma": "myanmar", "korea": "south korea", "holland": "netherlands", "türkiye": "turkey" };

// [symbol, name, atomic number]
export const ELEMENTS = [
  ["H", "hydrogen", 1], ["He", "helium", 2], ["Li", "lithium", 3], ["Be", "beryllium", 4], ["B", "boron", 5], ["C", "carbon", 6],
  ["N", "nitrogen", 7], ["O", "oxygen", 8], ["F", "fluorine", 9], ["Ne", "neon", 10], ["Na", "sodium", 11], ["Mg", "magnesium", 12],
  ["Al", "aluminium", 13], ["Si", "silicon", 14], ["P", "phosphorus", 15], ["S", "sulphur", 16], ["Cl", "chlorine", 17], ["Ar", "argon", 18],
  ["K", "potassium", 19], ["Ca", "calcium", 20], ["Sc", "scandium", 21], ["Ti", "titanium", 22], ["V", "vanadium", 23], ["Cr", "chromium", 24],
  ["Mn", "manganese", 25], ["Fe", "iron", 26], ["Co", "cobalt", 27], ["Ni", "nickel", 28], ["Cu", "copper", 29], ["Zn", "zinc", 30],
  ["Ga", "gallium", 31], ["Ge", "germanium", 32], ["As", "arsenic", 33], ["Se", "selenium", 34], ["Br", "bromine", 35], ["Kr", "krypton", 36],
  ["Rb", "rubidium", 37], ["Sr", "strontium", 38], ["Ag", "silver", 47], ["Sn", "tin", 50], ["I", "iodine", 53], ["Xe", "xenon", 54],
  ["Cs", "caesium", 55], ["Ba", "barium", 56], ["W", "tungsten", 74], ["Pt", "platinum", 78], ["Au", "gold", 79], ["Hg", "mercury", 80],
  ["Pb", "lead", 82], ["Rn", "radon", 86], ["Ra", "radium", 88], ["U", "uranium", 92], ["Pu", "plutonium", 94],
];
const ELEMENT_ALIASES = { "aluminum": "aluminium", "sulfur": "sulphur", "cesium": "caesium" };

export const SI_UNITS = {
  "force": "newton (N)", "work": "joule (J)", "energy": "joule (J)", "heat": "joule (J)", "power": "watt (W)", "pressure": "pascal (Pa)",
  "electric current": "ampere (A)", "current": "ampere (A)", "electric charge": "coulomb (C)", "charge": "coulomb (C)",
  "potential difference": "volt (V)", "voltage": "volt (V)", "electric potential": "volt (V)", "emf": "volt (V)", "resistance": "ohm (Ω)",
  "electrical resistance": "ohm (Ω)", "resistivity": "ohm metre (Ω m)", "conductance": "siemens (S)", "capacitance": "farad (F)", "inductance": "henry (H)",
  "magnetic field": "tesla (T)", "magnetic flux density": "tesla (T)", "magnetic flux": "weber (Wb)", "frequency": "hertz (Hz)",
  "temperature": "kelvin (K)", "thermodynamic temperature": "kelvin (K)", "mass": "kilogram (kg)", "length": "metre (m)", "distance": "metre (m)",
  "displacement": "metre (m)", "time": "second (s)", "amount of substance": "mole (mol)", "luminous intensity": "candela (cd)",
  "speed": "metre per second (m/s)", "velocity": "metre per second (m/s)", "acceleration": "metre per second squared (m/s²)",
  "momentum": "kilogram metre per second (kg m/s)", "impulse": "newton second (N s)", "density": "kilogram per cubic metre (kg/m³)",
  "area": "square metre (m²)", "volume": "cubic metre (m³)", "torque": "newton metre (N m)", "moment of force": "newton metre (N m)",
  "angular velocity": "radian per second (rad/s)", "plane angle": "radian (rad)", "angle": "radian (rad)", "solid angle": "steradian (sr)",
  "radioactivity": "becquerel (Bq)", "activity": "becquerel (Bq)", "absorbed dose": "gray (Gy)", "illuminance": "lux (lx)", "luminous flux": "lumen (lm)",
  "power of a lens": "dioptre (D); 1 D = 1 m⁻¹", "lens power": "dioptre (D); 1 D = 1 m⁻¹", "weight": "newton (N)", "work done": "joule (J)",
  "specific heat capacity": "joule per kilogram per kelvin (J kg⁻¹ K⁻¹)", "surface tension": "newton per metre (N/m)", "viscosity": "pascal second (Pa s)",
  "wavelength": "metre (m)", "electric field": "volt per metre (V/m), same as newton per coulomb (N/C)",
};

export const FORMULAS = {
  "water": "H₂O", "common salt": "NaCl", "table salt": "NaCl", "sodium chloride": "NaCl", "carbon dioxide": "CO₂", "carbon monoxide": "CO",
  "glucose": "C₆H₁₂O₆", "sucrose": "C₁₂H₂₂O₁₁", "table sugar": "C₁₂H₂₂O₁₁ (sucrose)", "ammonia": "NH₃", "methane": "CH₄", "ethane": "C₂H₆",
  "ethanol": "C₂H₅OH", "ethyl alcohol": "C₂H₅OH", "methanol": "CH₃OH", "acetic acid": "CH₃COOH", "ethanoic acid": "CH₃COOH",
  "sulphuric acid": "H₂SO₄", "sulfuric acid": "H₂SO₄", "hydrochloric acid": "HCl", "nitric acid": "HNO₃", "ozone": "O₃",
  "baking soda": "NaHCO₃ (sodium hydrogen carbonate)", "sodium bicarbonate": "NaHCO₃", "sodium hydrogen carbonate": "NaHCO₃",
  "washing soda": "Na₂CO₃·10H₂O (sodium carbonate decahydrate)", "sodium carbonate": "Na₂CO₃", "bleaching powder": "CaOCl₂",
  "plaster of paris": "CaSO₄·½H₂O", "gypsum": "CaSO₄·2H₂O", "quick lime": "CaO", "quicklime": "CaO", "slaked lime": "Ca(OH)₂",
  "lime water": "Ca(OH)₂ solution", "limestone": "CaCO₃", "calcium carbonate": "CaCO₃", "marble": "CaCO₃", "chalk": "CaCO₃",
  "caustic soda": "NaOH", "sodium hydroxide": "NaOH", "potassium hydroxide": "KOH", "hydrogen peroxide": "H₂O₂", "rust": "Fe₂O₃·xH₂O",
  "nitrogen gas": "N₂", "oxygen gas": "O₂", "hydrogen gas": "H₂", "sulphur dioxide": "SO₂", "sulfur dioxide": "SO₂", "nitrous oxide": "N₂O",
  "laughing gas": "N₂O", "blue vitriol": "CuSO₄·5H₂O", "copper sulphate": "CuSO₄", "copper sulfate": "CuSO₄", "silver nitrate": "AgNO₃",
  "potassium permanganate": "KMnO₄", "magnesium oxide": "MgO", "zinc oxide": "ZnO", "sand": "SiO₂ (silicon dioxide)", "silica": "SiO₂",
  "heavy water": "D₂O", "benzene": "C₆H₆", "propane": "C₃H₈", "butane": "C₄H₁₀", "calcium hydroxide": "Ca(OH)₂", "iron oxide": "Fe₂O₃ (iron(III) oxide)",
};

export const CONSTANTS = {
  "speed of light": "about 3 x 10⁸ m/s in a vacuum (exactly 299,792,458 m/s)",
  "acceleration due to gravity": "about 9.8 m/s² on Earth's surface (standard value 9.80665 m/s²)",
  "g": "about 9.8 m/s² (acceleration due to gravity on Earth)",
  "gravitational constant": "G = 6.674 x 10⁻¹¹ N m² kg⁻²",
  "avogadro number": "6.022 x 10²³ per mole", "avogadro's number": "6.022 x 10²³ per mole", "avogadro constant": "6.022 x 10²³ mol⁻¹",
  "planck's constant": "h = 6.626 x 10⁻³⁴ J s", "planck constant": "h = 6.626 x 10⁻³⁴ J s",
  "charge of an electron": "-1.602 x 10⁻¹⁹ C", "charge on an electron": "-1.602 x 10⁻¹⁹ C", "electron charge": "-1.602 x 10⁻¹⁹ C",
  "mass of an electron": "9.109 x 10⁻³¹ kg", "mass of a proton": "1.673 x 10⁻²⁷ kg", "mass of a neutron": "1.675 x 10⁻²⁷ kg",
  "speed of sound in air": "about 343 m/s at 20 °C (about 331 m/s at 0 °C)",
  "boiling point of water": "100 °C (373.15 K) at normal atmospheric pressure",
  "freezing point of water": "0 °C (273.15 K) at normal atmospheric pressure", "melting point of ice": "0 °C (273.15 K)",
  "absolute zero": "0 K = -273.15 °C", "normal body temperature": "about 37 °C (98.6 °F)", "human body temperature": "about 37 °C (98.6 °F)",
  "pi": "π ≈ 3.14159 (22/7 is a common approximation)", "value of pi": "π ≈ 3.14159 (22/7 is a common approximation)",
  "atmospheric pressure": "1 atm = 101,325 Pa (about 1.013 x 10⁵ Pa)", "gas constant": "R = 8.314 J mol⁻¹ K⁻¹",
  "boltzmann constant": "k = 1.381 x 10⁻²³ J/K", "density of water": "1000 kg/m³ (1 g/cm³) at about 4 °C",
  "escape velocity of earth": "about 11.2 km/s", "earth's escape velocity": "about 11.2 km/s",
};

// General checked facts: [question patterns, answer]
export const FACTS = [
  [[/national animal of india/], "The national animal of India is the **Bengal tiger**."],
  [[/national bird of india/], "The national bird of India is the **Indian peafowl (peacock)**."],
  [[/national flower of india/], "The national flower of India is the **lotus**."],
  [[/national tree of india/], "The national tree of India is the **banyan tree**."],
  [[/national fruit of india/], "The national fruit of India is the **mango**."],
  [[/national river of india/], "The national river of India is the **Ganga**."],
  [[/national aquatic animal of india/], "The national aquatic animal of India is the **Ganges river dolphin**."],
  [[/national heritage animal of india/], "The national heritage animal of India is the **elephant**."],
  [[/national (song|anthem) of india|who wrote (the )?(indian )?national anthem|who wrote jana gana mana/], "India's national anthem, **Jana Gana Mana**, was written by **Rabindranath Tagore**. The national song, **Vande Mataram**, was written by **Bankim Chandra Chatterjee**."],
  [[/national song of india|who wrote vande mataram/], "India's national song is **Vande Mataram**, written by **Bankim Chandra Chatterjee**."],
  [[/national (emblem) of india/], "India's national emblem is the **Lion Capital of Ashoka** at Sarnath, with the motto **Satyameva Jayate**."],
  [[/national (calendar) of india/], "India's national calendar is the **Saka calendar**."],
  [[/national game of india|national sport of india/], "India has **no officially declared national game**. Hockey is often called the national game, but the Government of India has said no sport has that status."],
  [[/first prime minister of india/], "India's first Prime Minister was **Jawaharlal Nehru** (1947–1964)."],
  [[/first president of india/], "India's first President was **Dr. Rajendra Prasad** (1950–1962)."],
  [[/first woman prime minister of india/], "India's first woman Prime Minister was **Indira Gandhi**."],
  [[/first woman president of india/], "India's first woman President was **Pratibha Patil** (2007–2012)."],
  [[/first (indian )?(man |person )?(in|to go to) space|first indian astronaut/], "The first Indian in space was **Rakesh Sharma** (1984, Soyuz T-11)."],
  [[/father of (the )?(indian )?constitution|architect of (the )?indian constitution/], "**Dr. B. R. Ambedkar** is called the father of the Indian Constitution; he chaired its Drafting Committee."],
  [[/father of the nation.*india|father of (our|the indian) nation/], "**Mahatma Gandhi** is called the Father of the Nation in India."],
  [[/when was (the )?(indian )?constitution adopted|constitution of india (was )?adopted/], "The Constitution of India was **adopted on 26 November 1949** and **came into force on 26 January 1950** (Republic Day)."],
  [[/when did (the )?(indian )?constitution come into (force|effect)/], "The Constitution of India **came into force on 26 January 1950**. It was adopted on 26 November 1949."],
  [[/when (did|was) india (get|gain|become) independen|india('s)? independence day|year (of )?(india'?s )?independence/], "India became independent on **15 August 1947**."],
  [[/when is republic day|republic day (is )?(celebrated|on)/], "India's Republic Day is on **26 January**, the day the Constitution came into force in 1950."],
  [[/how many states (are there )?in india|number of states in india/], "India has **28 states** and **8 union territories**."],
  [[/how many union territories|number of union territories/], "India has **8 union territories**: Andaman and Nicobar Islands, Chandigarh, Dadra and Nagar Haveli and Daman and Diu, Delhi, Jammu and Kashmir, Ladakh, Lakshadweep, and Puducherry."],
  [[/largest state (of|in) india( by area)?$|largest state (of|in) india by area|biggest state (of|in) india/], "By area, the largest state of India is **Rajasthan**. By population, it is **Uttar Pradesh**."],
  [[/most populous state|largest state (of|in) india by population/], "The most populous state of India is **Uttar Pradesh**."],
  [[/smallest state (of|in) india/], "By area, the smallest state of India is **Goa**. By population, it is **Sikkim**."],
  [[/longest river (of|in) india/], "The longest river flowing in India is the **Ganga** (about 2,525 km)."],
  [[/longest river (in|of) the world/], "The **Nile** is usually listed as the longest river in the world (about 6,650 km); some measurements put the **Amazon** slightly longer."],
  [[/highest (mountain )?peak (in|of) the world|highest mountain (in|of) the world|tallest mountain (in|of) the world/], "The highest mountain in the world is **Mount Everest**, 8,849 m above sea level."],
  [[/highest (mountain )?peak (in|of) india/], "The highest mountain peak in India is **Kangchenjunga** (8,586 m), on the Sikkim–Nepal border."],
  [[/largest ocean/], "The largest ocean is the **Pacific Ocean**."],
  [[/largest continent/], "The largest continent is **Asia**."],
  [[/smallest continent/], "The smallest continent is **Australia** (Oceania)."],
  [[/largest desert (in|of) the world/], "The largest desert is **Antarctica** (a cold desert). The largest hot desert is the **Sahara**."],
  [[/largest desert (in|of) india/], "The largest desert in India is the **Thar Desert** (Great Indian Desert)."],
  [[/how many continents/], "There are **7 continents**: Asia, Africa, North America, South America, Antarctica, Europe and Australia (Oceania)."],
  [[/how many oceans/], "There are **5 oceans**: Pacific, Atlantic, Indian, Southern (Antarctic) and Arctic."],
  [[/how many planets/], "There are **8 planets** in our solar system: Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus and Neptune."],
  [[/largest planet/], "The largest planet in our solar system is **Jupiter**."],
  [[/smallest planet/], "The smallest planet in our solar system is **Mercury**."],
  [[/(planet )?(closest|nearest) (planet )?to the sun/], "The planet closest to the Sun is **Mercury**."],
  [[/(farthest|furthest) planet from the sun/], "The planet farthest from the Sun is **Neptune**."],
  [[/hottest planet/], "The hottest planet is **Venus**, because its thick carbon dioxide atmosphere traps heat."],
  [[/red planet/], "**Mars** is called the Red Planet, because of iron oxide (rust) on its surface."],
  [[/blue planet/], "**Earth** is called the Blue Planet, because about 71% of its surface is water."],
  [[/(planet )?with (the )?(most )?rings|ringed planet/], "**Saturn** has the most prominent ring system."],
  [[/(nearest|closest) star (to (the )?earth)?$|(nearest|closest) star to (the )?earth/], "The nearest star to Earth is the **Sun**. After the Sun, it is **Proxima Centauri** (about 4.24 light years away)."],
  [[/how (long|much time) does (it take )?(sun)?light (take )?(from the sun )?to reach (the )?earth/], "Sunlight takes about **8 minutes 20 seconds** to reach Earth."],
  [[/natural satellite of (the )?earth/], "Earth's natural satellite is the **Moon**."],
  [[/how many bones (are )?(there )?(are )?in (an adult|the adult|the human|a human|human|the|our)\b/], "An adult human body has **206 bones**. A newborn baby has about 270–300, many of which fuse later."],
  [[/largest organ (of|in) the (human )?body/], "The largest organ of the human body is the **skin**."],
  [[/largest (internal )?organ/], "The largest internal organ is the **liver**. The largest organ overall is the skin."],
  [[/largest gland/], "The largest gland in the human body is the **liver**."],
  [[/smallest bone/], "The smallest bone in the human body is the **stapes** (stirrup), in the middle ear."],
  [[/longest bone/], "The longest bone in the human body is the **femur** (thigh bone)."],
  [[/how many chambers (are there )?(in|does) the (human )?heart/], "The human heart has **4 chambers**: two atria and two ventricles."],
  [[/powerhouse of the cell/], "The **mitochondria** are called the powerhouse of the cell, because they release energy (ATP) through respiration."],
  [[/(unit of life|basic unit of life|structural and functional unit of life)/], "The **cell** is the basic structural and functional unit of life."],
  [[/suicide bags? of the cell/], "**Lysosomes** are called the suicide bags of the cell."],
  [[/control (centre|center) of the cell|brain of the cell/], "The **nucleus** is the control centre of the cell."],
  [[/kitchen of the cell/], "**Chloroplasts** are called the kitchen of the cell, because photosynthesis happens there."],
  [[/how many chromosomes (do|does) (a )?(normal )?humans? have|number of chromosomes in humans/], "A normal human body cell has **46 chromosomes** (23 pairs)."],
  [[/universal donor/], "Blood group **O negative** is the universal donor for red blood cells."],
  [[/universal (recipient|acceptor)/], "Blood group **AB positive** is the universal recipient for red blood cells."],
  [[/normal blood pressure/], "Normal adult blood pressure is about **120/80 mmHg**."],
  [[/which gas do plants (absorb|take in) (in|during|for) photosynthesis|gas (used|absorbed) in photosynthesis/], "Plants absorb **carbon dioxide (CO₂)** in photosynthesis and release oxygen."],
  [[/which gas (is )?(released|given out|produced) (in|during) photosynthesis/], "Photosynthesis releases **oxygen (O₂)**."],
  [[/most abundant gas in (the )?(earth'?s )?atmosphere/], "The most abundant gas in Earth's atmosphere is **nitrogen** (about 78%). Oxygen is about 21%."],
  [[/hardest (natural )?substance/], "The hardest natural substance is **diamond**."],
  [[/(only )?liquid metal|metal (that is |which is )?(is )?liquid at room temperature/], "**Mercury** is the metal that is liquid at room temperature."],
  [[/(lightest|first) element/], "The lightest element is **hydrogen** (atomic number 1)."],
  [[/most abundant element in the (earth'?s )?crust/], "The most abundant element in Earth's crust is **oxygen**; the most abundant metal is **aluminium**."],
  [[/most abundant element in the universe/], "The most abundant element in the universe is **hydrogen**."],
  [[/ph of (pure )?water/], "Pure water has a pH of **7** (neutral) at 25 °C."],
  [[/who (discovered|invented) gravity|who gave the (law|laws) of gravitation/], "**Isaac Newton** gave the universal law of gravitation (1687)."],
  [[/who (gave|proposed|discovered) (the )?(theory of )?relativity/], "**Albert Einstein** proposed the theory of relativity (special 1905, general 1915)."],
  [[/who discovered penicillin/], "**Alexander Fleming** discovered penicillin in 1928."],
  [[/who (discovered|invented) (the )?electron/], "**J. J. Thomson** discovered the electron in 1897."],
  [[/who discovered (the )?proton/], "**Ernest Rutherford** is credited with discovering the proton (1917–1919)."],
  [[/who discovered (the )?neutron/], "**James Chadwick** discovered the neutron in 1932."],
  [[/who (discovered|proposed) (the )?(atomic )?nucleus/], "**Ernest Rutherford** discovered the atomic nucleus (gold foil experiment, 1911)."],
  [[/who invented the telephone/], "**Alexander Graham Bell** is credited with inventing the telephone (patent 1876)."],
  [[/who invented the (electric )?(light )?bulb/], "**Thomas Edison** developed the first practical long-lasting light bulb (1879); others, like Joseph Swan, built earlier versions."],
  [[/who (gave|proposed|discovered) (the )?(law|laws) of motion/], "**Isaac Newton** gave the three laws of motion (1687)."],
  [[/who (proposed|gave) (the )?periodic table|father of (the )?periodic table/], "**Dmitri Mendeleev** created the periodic table (1869)."],
  [[/who (discovered|proposed) (the )?cell/], "**Robert Hooke** discovered and named the cell in 1665."],
  [[/who (proposed|gave) (the )?theory of evolution/], "**Charles Darwin** proposed the theory of evolution by natural selection (1859)."],
  [[/who (wrote|is the author of) (the )?ramayana/], "The Ramayana was written by **Valmiki**."],
  [[/who (wrote|is the author of) (the )?mahabharata/], "The Mahabharata is traditionally credited to **Ved Vyasa**."],
  [[/who wrote (the )?thirukkural|author of (the )?thirukkural/], "The Thirukkural was written by **Thiruvalluvar**."],
  [[/who wrote (the )?gitanjali/], "Gitanjali was written by **Rabindranath Tagore**; he won the Nobel Prize in Literature in 1913."],
  [[/first indian (to win|nobel)|first nobel (prize )?(winner|laureate) (from|of) india/], "The first Indian Nobel laureate was **Rabindranath Tagore** (Literature, 1913)."],
  [[/missile man of india/], "**Dr. A. P. J. Abdul Kalam** is called the Missile Man of India."],
  [[/iron man of india/], "**Sardar Vallabhbhai Patel** is called the Iron Man of India."],
  [[/how many days (are there )?in a leap year/], "A leap year has **366 days**."],
  [[/how many days (are there )?in a year/], "A normal year has **365 days**; a leap year has 366."],
  [[/how many (seconds|secs) (are there )?in (a|an|one) hour/], "There are **3,600 seconds** in an hour."],
  [[/how many (minutes|mins) (are there )?in (a|one) day/], "There are **1,440 minutes** in a day."],
  [[/how many (seconds|secs) (are there )?in (a|one) day/], "There are **86,400 seconds** in a day."],
  [[/how many hours (are there )?in (a|one) week/], "There are **168 hours** in a week."],
  [[/how many sides (does )?(a|an) hexagon/], "A hexagon has **6 sides**."],
  [[/how many sides (does )?(a|an) pentagon/], "A pentagon has **5 sides**."],
  [[/how many sides (does )?(a|an) octagon/], "An octagon has **8 sides**."],
  [[/sum of (the )?(interior )?angles (of|in) a triangle/], "The angles of a triangle add up to **180°**."],
  [[/sum of (the )?(interior )?angles (of|in) a (quadrilateral|rectangle|square)/], "The interior angles of a quadrilateral add up to **360°**."],
  [[/area of (a )?circle/], "Area of a circle = **πr²** (r = radius)."],
  [[/(circumference|perimeter) of (a )?circle/], "Circumference of a circle = **2πr** (r = radius)."],
  [[/area of (a )?triangle/], "Area of a triangle = **½ x base x height**."],
  [[/area of (a )?rectangle/], "Area of a rectangle = **length x breadth**."],
  [[/perimeter of (a )?rectangle/], "Perimeter of a rectangle = **2 x (length + breadth)**."],
  [[/area of (a )?square/], "Area of a square = **side²**."],
  [[/perimeter of (a )?square/], "Perimeter of a square = **4 x side**."],
  [[/volume of (a )?sphere/], "Volume of a sphere = **(4/3)πr³**."],
  [[/surface area of (a )?sphere/], "Surface area of a sphere = **4πr²**."],
  [[/volume of (a )?cylinder/], "Volume of a cylinder = **πr²h**."],
  [[/volume of (a )?cone/], "Volume of a cone = **(1/3)πr²h**."],
  [[/volume of (a )?cube/], "Volume of a cube = **side³**."],
  [[/pythagoras theorem|pythagorean theorem/], "Pythagoras theorem: in a right-angled triangle, **hypotenuse² = base² + perpendicular²** (a² + b² = c²)."],
  [[/quadratic formula/], "For ax² + bx + c = 0: **x = (-b ± √(b² - 4ac)) / 2a**."],
  [[/ohm'?s law/], "Ohm's law: **V = I x R** (voltage = current x resistance), at constant temperature."],
  [[/newton'?s second law/], "Newton's second law: **F = m x a** (force = mass x acceleration)."],
  [[/newton'?s first law/], "Newton's first law: an object stays at rest or keeps moving in a straight line at constant speed **unless an external force acts on it** (law of inertia)."],
  [[/newton'?s third law/], "Newton's third law: **every action has an equal and opposite reaction**."],
  [[/formula (for|of) (kinetic energy)|kinetic energy formula/], "Kinetic energy = **½ m v²**."],
  [[/formula (for|of) (potential energy)|potential energy formula/], "Gravitational potential energy = **m g h**."],
  [[/formula (for|of) (speed)|speed formula/], "Speed = **distance ÷ time**."],
  [[/formula (for|of) (density)|density formula/], "Density = **mass ÷ volume**."],
  [[/formula (for|of) (power)|power formula/], "Power = **work ÷ time** (P = W/t). In circuits, P = V x I."],
  [[/formula (for|of) (work)|work formula|work done formula/], "Work = **force x displacement** in the direction of the force (W = F x s)."],
  [[/formula (for|of) (pressure)|pressure formula/], "Pressure = **force ÷ area** (P = F/A)."],
  [[/formula (for|of) (momentum)|momentum formula/], "Momentum = **mass x velocity** (p = m v)."],
  [[/einstein'?s (mass energy )?(equation|formula)|e ?= ?mc/], "Einstein's mass–energy relation: **E = mc²**."],
  [[/(formula|equation) (for|of) photosynthesis|photosynthesis (equation|formula)/], "Photosynthesis: **6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂** (in the presence of sunlight and chlorophyll)."],
];

/* ===================== fact lookups ===================== */
const tidy = (q) => q.toLowerCase().replace(/[’`]/g, "'").replace(/[?!.]+$/g, "").replace(/\s+/g, " ").trim();
const titleCase = (s) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, "and");

function capitalAnswer(place) {
  let p = place.replace(/^the /, "").replace(/ state$/, "").trim();
  p = STATE_ALIASES[p] || p;
  if (INDIA_CAPITALS[p]) {
    const ut = ["andaman and nicobar islands", "chandigarh", "dadra and nagar haveli and daman and diu", "delhi", "jammu and kashmir", "ladakh", "lakshadweep", "puducherry"].includes(p);
    const extra = p === "haryana" || p === "punjab" ? " Chandigarh is also a union territory and is shared by Punjab and Haryana." : p === "andhra pradesh" ? " (Hyderabad was its shared capital until 2024.)" : "";
    return `The capital of ${titleCase(p)}${ut ? " (union territory)" : ""} is **${INDIA_CAPITALS[p]}**.${extra}`;
  }
  p = COUNTRY_ALIASES[p] || p;
  if (WORLD_CAPITALS[p]) return `The capital of ${p === "united states" ? "the United States" : p === "united kingdom" ? "the United Kingdom" : p === "united arab emirates" ? "the United Arab Emirates" : p === "netherlands" ? "the Netherlands" : p === "philippines" ? "the Philippines" : titleCase(p)} is **${WORLD_CAPITALS[p]}**.`;
  return null;
}
function findElement(word) {
  const w = (ELEMENT_ALIASES[word] || word).toLowerCase();
  return ELEMENTS.find((e) => e[1] === w) || null;
}

export function lookupFact(q) {
  const s = tidy(q).replace(/^(please |can you |could you )?(tell me |say )?/, "");
  if (s.length > 140) return null;
  let m;
  // capital of X / X's capital / X capital
  if ((m = s.match(/^(?:what|which)(?: city)? is the capital (?:city )?of (.+)$/) || s.match(/^(?:what is |what's |name )?(?:the )?capital (?:city )?of (.+)$/) || s.match(/^(.+?)(?:'s)? capital(?: city)?(?: is| name)?$/))) {
    const a = capitalAnswer(m[1]); if (a) return a;
  }
  // which state/country has capital X
  if ((m = s.match(/^(.+?) is the capital of which (state|country|union territory)$/))) {
    const city = m[1].trim();
    const hits = [...Object.entries(INDIA_CAPITALS), ...Object.entries(WORLD_CAPITALS)].filter(([, c]) => c.toLowerCase().startsWith(city));
    if (hits.length) return `${titleCase(city)} is the capital of **${hits.map(([k]) => titleCase(k)).join(" and ")}**.`;
  }
  // elements
  if ((m = s.match(/^(?:what is |what's )?(?:the )?atomic number of ([a-z]+)$/))) { const e = findElement(m[1]); if (e) return `The atomic number of ${titleCase(e[1])} (${e[0]}) is **${e[2]}**.`; }
  if ((m = s.match(/^(?:what is |what's )?(?:the )?(?:chemical )?symbol (?:of|for) ([a-z]+)$/))) { const e = findElement(m[1]); if (e) return `The chemical symbol of ${titleCase(e[1])} is **${e[0]}** (atomic number ${e[2]}).`; }
  if ((m = s.match(/^(?:which|what) element (?:has|is) (?:the )?(?:chemical )?symbol ([a-z]{1,2})$/)) || (m = s.match(/^([a-z]{1,2}) is the symbol (?:of|for) which element$/))) {
    const e = ELEMENTS.find((x) => x[0].toLowerCase() === m[1]); if (e) return `**${e[0]}** is the symbol of **${titleCase(e[1])}** (atomic number ${e[2]}).`;
  }
  if ((m = s.match(/^(?:which|what) element has (?:the )?atomic number (\d+)$/))) { const e = ELEMENTS.find((x) => x[2] === +m[1]); if (e) return `The element with atomic number ${e[2]} is **${titleCase(e[1])} (${e[0]})**.`; }
  // SI unit
  if ((m = s.match(/^(?:what is |what's |write |name )?(?:the )?(?:si |s\.i\. |standard )?unit (?:of|for) (.+)$/))) {
    const k = m[1].replace(/^the /, "").replace(/ in si( units?)?$/, "").trim();
    if (SI_UNITS[k]) return `The SI unit of ${k} is the **${SI_UNITS[k]}**.`;
  }
  // chemical formula
  if ((m = s.match(/^(?:what is |what's |write )?(?:the )?(?:chemical |molecular )?formula (?:of|for) (.+)$/))) {
    const k = m[1].replace(/^the /, "").trim();
    if (FORMULAS[k]) return `The chemical formula of ${k} is **${FORMULAS[k]}**.`;
  }
  // constants
  if ((m = s.match(/^(?:what is |what's )?(?:the )?(?:value of )?(?:the )?(.+?)(?: value)?$/))) {
    const k = m[1].replace(/^the /, "").trim();
    if (CONSTANTS[k] && k !== "g") return `The ${k} is **${CONSTANTS[k]}**.`;
  }
  // general facts
  const hasNumbers = /\d/.test(s);
  for (const [pats, ans] of FACTS) {
    if (!pats.some((r) => r.test(s))) continue;
    if (hasNumbers && /=|formula|law|theorem/i.test(ans) && !/\b(e ?= ?mc)/.test(s)) return null; // a problem to solve, not a definition
    return ans;
  }
  return null;
}

/* ===================== grounding for the AI ===================== */
// For questions the device can't answer exactly, pass checked facts that the question mentions.
export function groundingFor(q) {
  const s = ` ${tidy(q)} `;
  const lines = [];
  for (const [k, v] of Object.entries(INDIA_CAPITALS)) if (s.includes(` ${k} `)) lines.push(`Capital of ${titleCase(k)}: ${v}`);
  for (const [k, v] of Object.entries(WORLD_CAPITALS)) if (s.includes(` ${k} `) && k !== "india") lines.push(`Capital of ${titleCase(k)}: ${v}`);
  for (const e of ELEMENTS) if (s.includes(` ${e[1]} `)) lines.push(`${titleCase(e[1])}: symbol ${e[0]}, atomic number ${e[2]}`);
  for (const [k, v] of Object.entries(SI_UNITS)) if (k.length > 4 && s.includes(` ${k} `)) lines.push(`SI unit of ${k}: ${v}`);
  for (const [k, v] of Object.entries(FORMULAS)) if (k.length > 4 && s.includes(` ${k} `)) lines.push(`Formula of ${k}: ${v}`);
  for (const [k, v] of Object.entries(CONSTANTS)) if (k.length > 3 && s.includes(` ${k} `)) lines.push(`${titleCase(k)}: ${v}`);
  for (const [pats, ans] of FACTS) if (pats.some((r) => r.test(s.trim()))) lines.push(ans.replace(/\*\*/g, ""));
  // Any calculation inside the question, worked out exactly.
  for (const expr of s.match(/\d+(?:\.\d+)?\s*[x*×/÷+\-^]\s*\d+(?:\.\d+)?(?:\s*[x*×/÷+\-^]\s*\d+(?:\.\d+)?)*/g) || []) {
    const v = evaluate(expr.replace(/[x×]/g, "*").replace(/÷/g, "/"));
    if (typeof v === "number") lines.push(`${expr.trim()} = ${fmtNum(v)}`);
  }
  return [...new Set(lines)].slice(0, 6);
}

/* ===================== entry point ===================== */
// Returns { text, kind } when the device can answer exactly, else null.
export function answerOffline(q) {
  if (!q || q.length > 200) return null;
  const calc = solveCalculation(q);
  if (calc) return { text: calc.text, kind: calc.kind, value: calc.value };
  // "Explain…", "why…", "with an example": the student wants an explanation, so the AI answers
  // (it still gets the checked facts as grounding).
  const wantsExplanation = /\b(explain|why|how does|how do|how is|example|describe|difference between|compare|discuss|essay|paragraph|in detail|elaborate|derive|prove)\b/i.test(q);
  const fact = wantsExplanation ? null : lookupFact(q);
  if (fact) return { text: fact, kind: "fact" };
  return null;
}
