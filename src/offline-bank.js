// 5,000 test questions for the offline answer path, with the correct answers worked out here
// independently (own arithmetic, own fact list). Used by tests/offline-5000.mjs (Node) and by
// offline-test.html (in Chrome, with Gemini Nano for the open questions).
// Each item: { q, cat, expect: { num } | { any: [words] } | { none: true, keywords? } }

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function buildBank(total = 5000, seed = 2026) {
  const r = rng(seed), int = (a, b) => a + Math.floor(r() * (b - a + 1)), pick = (arr) => arr[Math.floor(r() * arr.length)];
  const items = [];
  const add = (q, cat, expect) => items.push({ q, cat, expect });

  /* ---------- arithmetic (1,500) ---------- */
  const forms = {
    "+": ["what is {a} + {b}?", "{a} plus {b}", "calculate {a}+{b}", "what's {a} plus {b}", "{a} + {b} = ?", "add {a} and {b}", "find the sum of {a} and {b}"],
    "-": ["what is {a} - {b}?", "{a} minus {b}", "calculate {a}-{b}", "{a} - {b} = ?", "what is the difference between {a} and {b}"],
    "*": ["what is {a} x {b}?", "{a} times {b}", "{a} multiplied by {b}", "calculate {a}*{b}", "{a} × {b}", "multiply {a} by {b}", "what is the product of {a} and {b}"],
    "/": ["what is {a} / {b}?", "{a} divided by {b}", "calculate {a} ÷ {b}", "divide {a} by {b}"],
  };
  for (let i = 0; i < 1100; i++) {
    const op = pick(["+", "-", "*", "/"]);
    let a = int(2, 9999), b = int(2, op === "*" ? 999 : 9999);
    if (op === "/") { b = int(2, 99); a = b * int(2, 999); }
    const v = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
    add(pick(forms[op]).replace("{a}", a).replace("{b}", b), "arithmetic", { num: v });
  }
  for (let i = 0; i < 150; i++) { const a = int(2, 50), b = int(2, 50), c = int(2, 50); const t = int(0, 2);
    if (t === 0) add(`what is (${a} + ${b}) x ${c}?`, "arithmetic", { num: (a + b) * c });
    else if (t === 1) add(`calculate ${a} * ${b} + ${c}`, "arithmetic", { num: a * b + c });
    else add(`${a} + ${b} * ${c} = ?`, "arithmetic", { num: a + b * c }); }
  for (let i = 0; i < 100; i++) { const n = int(2, 99); add(pick([`what is ${n} squared`, `square of ${n}`, `${n}^2`, `what is ${n} to the power 2`]), "powers", { num: n * n }); }
  for (let i = 0; i < 60; i++) { const n = int(2, 20), e = int(2, 6); add(pick([`${n}^${e}`, `what is ${n} to the power of ${e}`, `${n} raised to ${e}`]), "powers", { num: Math.pow(n, e) }); }
  for (let i = 0; i < 60; i++) { const n = int(2, 120); add(pick([`square root of ${n * n}`, `what is the square root of ${n * n}?`, `√${n * n}`]), "roots", { num: n }); }
  for (let i = 0; i < 30; i++) { const n = int(2, 30); add(pick([`cube root of ${n ** 3}`, `what is the cube root of ${n ** 3}`]), "roots", { num: n }); }

  /* ---------- percent (400) ---------- */
  for (let i = 0; i < 300; i++) { const p = pick([5, 10, 12, 12.5, 15, 18, 20, 25, 30, 33, 40, 50, 60, 75, 80, 90, int(1, 99)]), n = int(10, 20000);
    add(pick([`${p}% of ${n}`, `what is ${p}% of ${n}?`, `what is ${p} percent of ${n}`, `calculate ${p}% of ${n}`]), "percent", { num: p * n / 100 }); }
  for (let i = 0; i < 100; i++) { const whole = int(2, 500) * 4, part = int(1, whole); add(pick([`${part} is what percent of ${whole}?`, `what percentage of ${whole} is ${part}`]), "percent", { num: part / whole * 100 }); }

  /* ---------- HCF / LCM / primes / factorial (650) ---------- */
  const g = (a, b) => (b ? g(b, a % b) : a);
  for (let i = 0; i < 300; i++) { const k = int(1, 24), a = k * int(1, 40), b = k * int(1, 40); const lcm = i % 2;
    add(lcm ? pick([`LCM of ${a} and ${b}`, `find the lcm of ${a} and ${b}`, `least common multiple of ${a} and ${b}`]) : pick([`HCF of ${a} and ${b}`, `find the HCF of ${a} and ${b}`, `gcd of ${a} and ${b}`, `highest common factor of ${a} and ${b}`]),
      lcm ? "lcm" : "hcf", { num: lcm ? a / g(a, b) * b : g(a, b) }); }
  const prime = (n) => { if (n < 2) return false; for (let d = 2; d <= Math.sqrt(n); d++) if (n % d === 0) return false; return true; };
  for (let i = 0; i < 300; i++) { const n = int(2, 20000); add(pick([`is ${n} prime?`, `is ${n} a prime number`, `${n} prime number`]), "prime", { any: [prime(n) ? "yes" : "no"] }); }
  for (let i = 0; i < 50; i++) { const n = int(0, 15); let f = 1; for (let k = 2; k <= n; k++) f *= k; add(pick([`${n}!`, `factorial of ${n}`, `what is ${n} factorial`]), "factorial", { num: f }); }

  /* ---------- unit conversion (400) ---------- */
  const L = { mm: 0.001, cm: 0.01, m: 1, km: 1000 }, M = { mg: 1e-6, g: 0.001, kg: 1 }, T = { seconds: 1, minutes: 60, hours: 3600 };
  for (let i = 0; i < 300; i++) { const tab = pick([L, M, T]); const keys = Object.keys(tab); let a = pick(keys), b = pick(keys); while (b === a) b = pick(keys); const v = int(1, 500);
    add(pick([`convert ${v} ${a} to ${b}`, `${v} ${a} in ${b}`, `${v} ${a} to ${b}`]), "conversion", { num: v * tab[a] / tab[b] }); }
  for (let i = 0; i < 100; i++) { const v = int(-40, 200); const t = i % 2;
    add(t ? `convert ${v} celsius to fahrenheit` : `${v} °F to celsius`, "temperature", { num: t ? v * 9 / 5 + 32 : (v - 32) * 5 / 9 }); }

  /* ---------- geometry and word problems (250) ---------- */
  for (let i = 0; i < 60; i++) { const rr = int(1, 50); add(`area of a circle with radius ${rr} cm`, "geometry", { num: Math.PI * rr * rr }); }
  for (let i = 0; i < 40; i++) { const rr = int(1, 50); add(`circumference of a circle with radius ${rr} m`, "geometry", { num: 2 * Math.PI * rr }); }
  for (let i = 0; i < 40; i++) { const l = int(1, 99), b = int(1, 99); add(`area of a rectangle with length ${l} cm and breadth ${b} cm`, "geometry", { num: l * b }); }
  for (let i = 0; i < 30; i++) { const s = int(1, 99); add(`area of a square with side ${s} m`, "geometry", { num: s * s }); }
  for (let i = 0; i < 30; i++) { const b = int(2, 60), h = int(2, 60); add(`area of a triangle with base ${b} cm and height ${h} cm`, "geometry", { num: b * h / 2 }); }
  for (let i = 0; i < 30; i++) { const P = int(10, 200) * 100, R = int(2, 15), Y = int(1, 10); add(`find the simple interest on rs ${P} at ${R}% per annum for ${Y} years`, "interest", { num: P * R * Y / 100 }); }
  for (let i = 0; i < 20; i++) { const t = int(1, 8), sp = int(10, 90); add(`a bus covers ${sp * t} km in ${t} hours. what is its speed?`, "speed", { num: sp }); }

  /* ---------- facts (written here independently) ---------- */
  const states = [["Tamil Nadu", "Chennai"], ["Kerala", "Thiruvananthapuram"], ["Karnataka", "Bengaluru"], ["Andhra Pradesh", "Amaravati"], ["Telangana", "Hyderabad"],
    ["Maharashtra", "Mumbai"], ["Gujarat", "Gandhinagar"], ["Rajasthan", "Jaipur"], ["Punjab", "Chandigarh"], ["Haryana", "Chandigarh"], ["Himachal Pradesh", "Shimla"],
    ["Uttarakhand", "Dehradun"], ["Uttar Pradesh", "Lucknow"], ["Bihar", "Patna"], ["Jharkhand", "Ranchi"], ["West Bengal", "Kolkata"], ["Odisha", "Bhubaneswar"],
    ["Chhattisgarh", "Raipur"], ["Madhya Pradesh", "Bhopal"], ["Goa", "Panaji"], ["Assam", "Dispur"], ["Arunachal Pradesh", "Itanagar"], ["Nagaland", "Kohima"],
    ["Manipur", "Imphal"], ["Mizoram", "Aizawl"], ["Tripura", "Agartala"], ["Meghalaya", "Shillong"], ["Sikkim", "Gangtok"], ["Ladakh", "Leh"], ["Lakshadweep", "Kavaratti"],
    ["Puducherry", "Puducherry"], ["Delhi", "New Delhi"], ["Jammu and Kashmir", "Srinagar"], ["Andaman and Nicobar Islands", "Sri Vijaya Puram"], ["Chandigarh", "Chandigarh"], ["Orissa", "Bhubaneswar"]];
  const countries = [["India", "New Delhi"], ["Japan", "Tokyo"], ["China", "Beijing"], ["France", "Paris"], ["Germany", "Berlin"], ["Italy", "Rome"], ["Spain", "Madrid"],
    ["Russia", "Moscow"], ["Australia", "Canberra"], ["Canada", "Ottawa"], ["USA", "Washington"], ["UK", "London"], ["Brazil", "Brasília"], ["Nepal", "Kathmandu"],
    ["Bhutan", "Thimphu"], ["Bangladesh", "Dhaka"], ["Pakistan", "Islamabad"], ["Sri Lanka", "Kotte"], ["Egypt", "Cairo"], ["South Africa", "Pretoria"],
    ["Turkey", "Ankara"], ["Saudi Arabia", "Riyadh"], ["UAE", "Abu Dhabi"], ["Switzerland", "Bern"], ["Indonesia", "Jakarta"], ["Thailand", "Bangkok"],
    ["Myanmar", "Naypyidaw"], ["New Zealand", "Wellington"], ["Kenya", "Nairobi"], ["Nigeria", "Abuja"], ["Argentina", "Buenos Aires"], ["Mexico", "Mexico City"]];
  const capForms = ["What is the capital of {x}?", "capital of {x}", "{x} capital", "what's the capital of {x}", "Which city is the capital of {x}?", "name the capital of {x}"];
  const elems = [["hydrogen", "H", 1], ["helium", "He", 2], ["carbon", "C", 6], ["nitrogen", "N", 7], ["oxygen", "O", 8], ["sodium", "Na", 11], ["magnesium", "Mg", 12],
    ["aluminium", "Al", 13], ["silicon", "Si", 14], ["phosphorus", "P", 15], ["sulphur", "S", 16], ["chlorine", "Cl", 17], ["potassium", "K", 19], ["calcium", "Ca", 20],
    ["iron", "Fe", 26], ["copper", "Cu", 29], ["zinc", "Zn", 30], ["silver", "Ag", 47], ["tin", "Sn", 50], ["iodine", "I", 53], ["gold", "Au", 79], ["mercury", "Hg", 80],
    ["lead", "Pb", 82], ["uranium", "U", 92], ["neon", "Ne", 10], ["argon", "Ar", 18], ["lithium", "Li", 3], ["fluorine", "F", 9], ["nickel", "Ni", 28], ["platinum", "Pt", 78]];
  const units = [["force", "newton"], ["energy", "joule"], ["work", "joule"], ["power", "watt"], ["pressure", "pascal"], ["electric current", "ampere"], ["charge", "coulomb"],
    ["resistance", "ohm"], ["frequency", "hertz"], ["temperature", "kelvin"], ["mass", "kilogram"], ["length", "metre"], ["time", "second"], ["capacitance", "farad"],
    ["magnetic field", "tesla"], ["potential difference", "volt"], ["luminous intensity", "candela"], ["amount of substance", "mole"], ["power of a lens", "dioptre"],
    ["acceleration", "m/s²"], ["velocity", "m/s"], ["momentum", "kg m/s"], ["density", "kg/m³"], ["inductance", "henry"], ["radioactivity", "becquerel"]];
  const formulas = [["water", "H₂O"], ["common salt", "NaCl"], ["carbon dioxide", "CO₂"], ["glucose", "C₆H₁₂O₆"], ["ammonia", "NH₃"], ["methane", "CH₄"], ["ethanol", "C₂H₅OH"],
    ["sulphuric acid", "H₂SO₄"], ["hydrochloric acid", "HCl"], ["baking soda", "NaHCO₃"], ["washing soda", "Na₂CO₃"], ["bleaching powder", "CaOCl₂"],
    ["plaster of paris", "CaSO₄"], ["quick lime", "CaO"], ["slaked lime", "Ca(OH)₂"], ["limestone", "CaCO₃"], ["caustic soda", "NaOH"], ["ozone", "O₃"], ["nitric acid", "HNO₃"], ["rust", "Fe₂O₃"]];
  const misc = [
    ["What is the national animal of India?", ["tiger"]], ["national bird of india", ["peacock", "peafowl"]], ["What is the national flower of India?", ["lotus"]],
    ["national tree of india", ["banyan"]], ["national fruit of india", ["mango"]], ["Who was the first Prime Minister of India?", ["nehru"]],
    ["Who was the first President of India?", ["rajendra prasad"]], ["Who is known as the father of the Indian Constitution?", ["ambedkar"]],
    ["When was the Indian constitution adopted?", ["26 november 1949"]], ["How many states are there in India?", ["28"]], ["how many union territories in india", ["8"]],
    ["largest state of india by area", ["rajasthan"]], ["smallest state in india", ["goa"]], ["longest river in india", ["ganga"]], ["highest peak in the world", ["everest"]],
    ["What is the largest ocean?", ["pacific"]], ["largest continent", ["asia"]], ["how many planets are there in the solar system", ["8"]], ["largest planet", ["jupiter"]],
    ["smallest planet", ["mercury"]], ["Which planet is known as the red planet?", ["mars"]], ["closest planet to the sun", ["mercury"]], ["hottest planet", ["venus"]],
    ["how many bones are there in an adult human body", ["206"]], ["largest organ of the human body", ["skin"]], ["largest gland in the human body", ["liver"]],
    ["smallest bone in the human body", ["stapes"]], ["longest bone in the human body", ["femur"]], ["how many chambers does the human heart have", ["4"]],
    ["What is the powerhouse of the cell?", ["mitochondria"]], ["suicide bag of the cell", ["lysosome"]], ["universal donor blood group", ["o negative"]],
    ["universal recipient", ["ab positive"]], ["which gas do plants absorb during photosynthesis", ["carbon dioxide"]], ["most abundant gas in the atmosphere", ["nitrogen"]],
    ["hardest natural substance", ["diamond"]], ["which metal is liquid at room temperature", ["mercury"]], ["pH of pure water", ["7"]], ["who discovered penicillin", ["fleming"]],
    ["who discovered the electron", ["thomson"]], ["who discovered the neutron", ["chadwick"]], ["who gave the laws of motion", ["newton"]], ["who proposed the theory of relativity", ["einstein"]],
    ["who invented the telephone", ["bell"]], ["father of the periodic table", ["mendeleev"]], ["who wrote the ramayana", ["valmiki"]], ["who wrote thirukkural", ["thiruvalluvar"]],
    ["who wrote jana gana mana", ["tagore"]], ["who wrote vande mataram", ["bankim"]], ["missile man of india", ["kalam"]], ["iron man of india", ["patel"]],
    ["how many days in a leap year", ["366"]], ["how many seconds in an hour", ["3,600", "3600"]], ["sum of angles of a triangle", ["180"]], ["area of a circle", ["πr²"]],
    ["What is Ohm's law?", ["v = i x r"]], ["newton's second law", ["f = m x a"]], ["speed of light", ["3 x 10⁸", "299,792,458"]], ["boiling point of water", ["100 °c"]],
    ["freezing point of water", ["0 °c"]], ["value of pi", ["3.14"]], ["avogadro's number", ["6.022"]], ["acceleration due to gravity", ["9.8"]], ["absolute zero", ["-273.15"]],
    ["when did india get independence", ["15 august 1947"]], ["When is Republic Day?", ["26 january"]], ["first indian in space", ["rakesh sharma"]],
    ["how many continents are there", ["7"]], ["how many oceans are there", ["5"]], ["normal body temperature", ["37"]], ["largest desert in india", ["thar"]],
    ["highest peak in india", ["kangchenjunga"]], ["first woman prime minister of india", ["indira"]], ["how many chromosomes do humans have", ["46"]], ["kitchen of the cell", ["chloroplast"]],
    ["formula for kinetic energy", ["½ m v²"]], ["pythagoras theorem", ["a² + b² = c²"]], ["national game of india", ["no officially declared"]],
  ];
  const facts = [];
  for (const [x, c] of states) for (const f of capForms) facts.push([f.replace("{x}", x), "capital-india", [c.toLowerCase()]]);
  for (const [x, c] of countries) for (const f of capForms.slice(0, 4)) facts.push([f.replace("{x}", x), "capital-world", [c.toLowerCase()]]);
  for (const [n, sym, z] of elems) {
    facts.push([`What is the atomic number of ${n}?`, "element", [String(z)]], [`atomic number of ${n}`, "element", [String(z)]]);
    facts.push([`What is the chemical symbol of ${n}?`, "element", [`**${sym}**`.toLowerCase()]], [`symbol of ${n}`, "element", [`**${sym}**`.toLowerCase()]]);
    facts.push([`Which element has the symbol ${sym}?`, "element", [n]], [`which element has atomic number ${z}`, "element", [n]]);
  }
  for (const [q, u] of units) facts.push([`What is the SI unit of ${q}?`, "si-unit", [u.toLowerCase()]], [`SI unit of ${q}`, "si-unit", [u.toLowerCase()]], [`unit of ${q}`, "si-unit", [u.toLowerCase()]]);
  for (const [q, f] of formulas) facts.push([`What is the chemical formula of ${q}?`, "formula", [f.toLowerCase()]], [`formula of ${q}`, "formula", [f.toLowerCase()]]);
  for (const [q, a] of misc) facts.push([q, "fact", a], [q.toLowerCase().replace(/\?$/, ""), "fact", a]);
  for (const [q, c, a] of facts) add(q, c, { any: a });

  /* ---------- open questions: the device must NOT fake an exact answer; Nano answers ---------- */
  const open = [
    ["Explain photosynthesis in simple words", ["sunlight", "carbon dioxide", "oxygen"]], ["What is Newton's first law of motion? Explain with an example", ["inertia", "rest", "force"]],
    ["Why is the sky blue?", ["scatter"]], ["What causes seasons on Earth?", ["tilt", "axis"]], ["Explain the water cycle", ["evaporation", "condensation", "precipitation"]],
    ["What is the difference between mitosis and meiosis?", ["mitosis", "meiosis"]], ["What is democracy?", ["people", "government", "vote"]],
    ["Who was Ashoka?", ["maurya", "emperor"]], ["What was the Quit India Movement?", ["1942", "gandhi"]], ["Explain Ohm's law with an example where V = 12 V and R = 4 ohm", ["3"]],
    ["What is an acid?", ["h+", "hydrogen ion", "ph", "sour"]], ["What is the function of the heart?", ["pump", "blood"]], ["Explain how a rainbow forms", ["refraction", "dispersion", "water"]],
    ["What is an ecosystem?", ["living", "environment"]], ["What is GDP?", ["gross domestic product"]], ["What is the role of chlorophyll?", ["light", "green"]],
    ["Explain the difference between speed and velocity", ["direction"]], ["What is a noun? Give examples", ["name", "person", "place"]],
    ["Write a short paragraph about Diwali", ["light", "festival"]], ["What is global warming?", ["temperature", "greenhouse"]],
    ["Solve 2x + 3 = 11", ["4"]], ["If a pen costs 12 rupees, how much do 7 pens cost?", ["84"]], ["What is the main function of the kidneys?", ["filter", "urine", "blood"]],
    ["What are renewable sources of energy?", ["solar", "wind"]], ["Explain the structure of an atom", ["proton", "electron", "neutron", "nucleus"]],
    ["What is the Preamble of the Indian Constitution?", ["sovereign", "socialist", "secular", "democratic", "republic"]], ["What is friction?", ["force", "oppos"]],
    ["what is 1947 known for in India", ["independence"]], ["Tell me about the Chola dynasty", ["chola", "tamil", "south"]], ["What is a prime number?", ["1", "itself"]],
    ["Why do we need sleep?", ["rest", "brain", "body"]], ["How does a computer work?", ["input", "process", "output", "cpu"]], ["What is an algorithm?", ["steps", "instruction"]],
    ["What is the difference between weather and climate?", ["long", "short"]], ["What are the three states of matter?", ["solid", "liquid", "gas"]],
    ["How do vaccines work?", ["immune", "antibod"]], ["What is inflation?", ["price", "rise"]], ["Explain refraction of light", ["bend", "medium"]],
    ["What is the theme of the poem 'The Road Not Taken'?", ["choice", "decision"]], ["Give me 3 tips to prepare for board exams", ["revise", "practice", "sleep", "schedule", "time"]],
  ];
  const openItems = open.map(([q, kw]) => ({ q, cat: "open", expect: { none: true, keywords: kw } }));

  // Fill to the total: facts and open questions are kept whole; calculations are trimmed to fit.
  const calc = items.filter((x) => !["capital-india", "capital-world", "element", "si-unit", "formula", "fact"].includes(x.cat));
  const factItems = items.filter((x) => !calc.includes(x));
  const room = total - factItems.length - openItems.length;
  const out = [...calc.slice(0, Math.max(0, room)), ...factItems, ...openItems];
  // If still short, add more arithmetic.
  while (out.length < total) { const a = int(2, 99999), b = int(2, 99999); out.splice(out.length - openItems.length, 0, { q: `what is ${a} + ${b}?`, cat: "arithmetic", expect: { num: a + b } }); }
  return out.slice(0, total);
}

// Grade an answer text against an item. Returns true/false.
export function grade(item, text) {
  const t = String(text || "").toLowerCase().replace(/ /g, " ");
  if (item.expect.num != null) {
    const want = item.expect.num;
    const nums = (t.match(/-?\d[\d,]*(?:\.\d+)?(?:e[+-]?\d+)?/g) || []).map((x) => parseFloat(x.replace(/,/g, "")));
    const bold = (t.match(/\*\*[^*]+\*\*/g) || []).flatMap((b) => (b.match(/-?\d[\d,]*(?:\.\d+)?(?:e[+-]?\d+)?/g) || []).map((x) => parseFloat(x.replace(/,/g, ""))));
    const pool = bold.length ? bold : nums;
    return pool.some((n) => Math.abs(n - want) <= Math.max(1e-6, Math.abs(want) * 1e-4) || Math.abs(n - Number(want.toFixed(4))) < 1e-9);
  }
  if (item.expect.any) return item.expect.any.some((w) => t.includes(w.toLowerCase()));
  if (item.expect.keywords) return item.expect.keywords.some((w) => t.includes(w.toLowerCase()));
  return false;
}
