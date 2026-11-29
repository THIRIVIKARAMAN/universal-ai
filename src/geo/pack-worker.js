// Builds the offline Chennai pack in a background worker:
// downloads the road network and named places for the coverage box from OpenStreetMap
// (Overpass API, ODbL), turns roads into a compact routing graph, and returns one binary file.
// Runs once when the student taps "Download offline Chennai"; the result is saved on the device.
import { encodePack, COVERAGE, CLASS_CODES } from "./pack-format.js";

const MIRRORS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
  "https://z.overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const HIGHWAYS = Object.keys(CLASS_CODES).join("|");
// The public servers are shared and often busy, so the box is fetched in small tiles, two at a time.
const ROWS = 4, COLS = 3;
function tiles() {
  const out = [], dLat = (COVERAGE.north - COVERAGE.south) / ROWS, dLon = (COVERAGE.east - COVERAGE.west) / COLS;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const s = COVERAGE.south + r * dLat, w = COVERAGE.west + c * dLon;
    out.push(`${s.toFixed(4)},${w.toFixed(4)},${(s + dLat).toFixed(4)},${(w + dLon).toFixed(4)}`);
  }
  return out;
}
const roadsQuery = (bbox) => `[out:json][timeout:120];way["highway"~"^(${HIGHWAYS})$"](${bbox});out body qt;>;out skel qt;`;
const BBOX = `${COVERAGE.south},${COVERAGE.west},${COVERAGE.north},${COVERAGE.east}`;
const PLACES_QUERY = `[out:json][timeout:120];(
  nwr["name"]["amenity"~"^(college|university|school|hospital|clinic|place_of_worship|bus_station|library|police|townhall|courthouse|cinema|theatre|marketplace|post_office|bank)$"](${BBOX});
  nwr["name"]["tourism"](${BBOX});
  nwr["name"]["railway"~"^(station|halt)$"](${BBOX});
  nwr["name"]["station"="subway"](${BBOX});
  nwr["name"]["place"~"^(suburb|neighbourhood|quarter|locality|village|town|city)$"](${BBOX});
  nwr["name"]["leisure"~"^(park|stadium|sports_centre)$"](${BBOX});
  nwr["name"]["shop"~"^(mall|department_store)$"](${BBOX});
  nwr["name"]["historic"](${BBOX});
  nwr["name"]["aeroway"~"^(aerodrome|terminal)$"](${BBOX});
  nwr["name"]["natural"="beach"](${BBOX});
  nwr["name"]["highway"="bus_stop"](${BBOX});
);out center tags qt;`;

const post = (type, data) => self.postMessage({ type, ...data });

async function fetchOnce(url, query, ms) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { method: "POST", body: "data=" + encodeURIComponent(query), signal: ctrl.signal });
    if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
    const text = await res.text();
    if (!text.trimStart().startsWith("{")) throw new Error(`${new URL(url).hostname} is busy`);
    const j = JSON.parse(text);
    if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) throw new Error(`${new URL(url).hostname}: ${j.remark.slice(0, 80)}`);
    return { json: j, bytes: text.length };
  } catch (e) {
    throw e.name === "AbortError" ? new Error(`${new URL(url).hostname} took too long`) : e;
  } finally { clearTimeout(timer); }
}
// Try each server in turn (starting at a different one per job), up to 3 rounds.
async function overpass(query, start = 0) {
  let lastErr;
  for (let round = 0; round < 3; round++) {
    for (let k = 0; k < MIRRORS.length; k++) {
      try { return await fetchOnce(MIRRORS[(start + k) % MIRRORS.length], query, 150000); }
      catch (e) { lastErr = e; }
    }
    await new Promise((r) => setTimeout(r, 5000 * (round + 1)));
  }
  throw lastErr || new Error("all map servers are busy");
}

async function downloadRoads() {
  const jobs = tiles(), nodes = new Map(), ways = new Map();
  let done = 0, bytes = 0, stamp = "";
  post("progress", { stage: `Downloading Chennai's roads from OpenStreetMap… part 0 of ${jobs.length}` });
  let next = 0;
  async function lane(laneNo) {
    while (next < jobs.length) {
      const i = next++;
      const { json, bytes: b } = await overpass(roadsQuery(jobs[i]), i + laneNo);
      for (const e of json.elements) (e.type === "node" ? nodes : ways).set(e.id, e);
      stamp = json.osm3s?.timestamp_osm_base || stamp;
      bytes += b; done++;
      post("progress", { stage: `Downloading Chennai's roads from OpenStreetMap… part ${done} of ${jobs.length} (${(bytes / 1e6).toFixed(0)} MB so far)` });
    }
  }
  await Promise.all([lane(0), lane(2)]);
  return { elements: [...nodes.values(), ...ways.values()], osm3s: { timestamp_osm_base: stamp } };
}

const R = 6371008.8, rad = Math.PI / 180;
function dist(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Douglas-Peucker on a short list of points (metres, local projection), keeps the ends.
function simplify(idx, lat, lon, tol) {
  if (idx.length <= 2) return idx;
  const k = Math.cos(lat[idx[0]] * rad) * 111320, m = 110540;
  const keep = new Uint8Array(idx.length); keep[0] = keep[idx.length - 1] = 1;
  const stack = [[0, idx.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = lon[idx[a]] * k, ay = lat[idx[a]] * m, bx = lon[idx[b]] * k, by = lat[idx[b]] * m;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = lon[idx[i]] * k, py = lat[idx[i]] * m;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return idx.filter((_, i) => keep[i]);
}

function buildGraph(osm) {
  post("progress", { stage: "Building the road network…", p: 0 });
  const nodeIndex = new Map();
  const nodes = osm.elements.filter((e) => e.type === "node");
  const lat = new Float64Array(nodes.length), lon = new Float64Array(nodes.length);
  nodes.forEach((n, i) => { nodeIndex.set(n.id, i); lat[i] = n.lat; lon[i] = n.lon; });
  const ways = osm.elements.filter((e) => e.type === "way" && e.nodes?.length > 1);
  const use = new Uint16Array(nodes.length);
  const prepared = [];
  for (const w of ways) {
    const t = w.tags || {};
    if (t.area === "yes") continue;
    const hw = t.highway;
    const cls = CLASS_CODES[hw];
    if (cls == null) continue;
    const closed = ["no", "private"].includes(t.access);
    let car = !closed && hw !== "pedestrian" && !["no", "private"].includes(t.motor_vehicle) && !["no", "private"].includes(t.motorcar);
    const foot = !hw.startsWith("motorway") && !["no", "private"].includes(t.foot) && (!closed || ["yes", "designated", "permissive"].includes(t.foot));
    if (!car && !foot) continue;
    let fwd = car, back = car;
    const ow = t.oneway;
    if (ow === "yes" || ow === "1" || ow === "true" || t.junction === "roundabout" || (hw === "motorway" && ow !== "no")) back = false;
    if (ow === "-1") { fwd = false; back = car; }
    const idx = w.nodes.map((id) => nodeIndex.get(id)).filter((i) => i !== undefined);
    if (idx.length < 2) continue;
    idx.forEach((i, k) => { use[i] += k === 0 || k === idx.length - 1 ? 2 : 1; });
    prepared.push({ idx, cls, flags: (fwd ? 1 : 0) | (back ? 2 : 0) | (foot ? 4 : 0), name: t["name:en"] || t.name || "" });
  }
  // Junctions: way ends and nodes shared by more than one way.
  const junction = new Int32Array(nodes.length).fill(-1);
  let J = 0;
  const jLat = [], jLon = [];
  const junctionOf = (i) => { if (junction[i] < 0) { junction[i] = J++; jLat.push(lat[i]); jLon.push(lon[i]); } return junction[i]; };
  const edges = { from: [], to: [], len: [], cls: [], flags: [], gStart: [], gLen: [] };
  const gLat = [], gLon = [];
  const roadNames = new Map();
  prepared.forEach((w, wi) => {
    if (wi % 5000 === 0) post("progress", { stage: "Building the road network…", p: wi / prepared.length });
    let start = 0;
    for (let k = 1; k < w.idx.length; k++) {
      const i = w.idx[k];
      if (k === w.idx.length - 1 || use[i] > 1) {
        const seg = w.idx.slice(start, k + 1);
        let L = 0;
        for (let s = 1; s < seg.length; s++) L += dist(lat[seg[s - 1]], lon[seg[s - 1]], lat[seg[s]], lon[seg[s]]);
        {
          const geom = simplify(seg, lat, lon, 2.5);
          edges.from.push(junctionOf(seg[0])); edges.to.push(junctionOf(seg[seg.length - 1]));
          edges.len.push(L); edges.cls.push(w.cls); edges.flags.push(w.flags);
          edges.gStart.push(gLat.length); edges.gLen.push(geom.length);
          for (const g of geom) { gLat.push(lat[g]); gLon.push(lon[g]); }
        }
        start = k;
      }
    }
    if (w.name && !roadNames.has(w.name)) { const mid = w.idx[w.idx.length >> 1]; roadNames.set(w.name, [lat[mid], lon[mid]]); }
  });
  return { jLat, jLon, edges, gLat, gLon, roadNames };
}

function buildPlaces(osm, roadNames) {
  const kindOf = (t) => t.aeroway ? "airport" : t.railway || t.station === "subway" ? "station" : t.highway === "bus_stop" ? "bus stop" : t.place ? "area" : t.tourism ? "sight" : t.historic ? "historic" : t.leisure ? t.leisure : t.shop ? "mall" : t.natural ? "beach" : t.amenity ? t.amenity.replace(/_/g, " ") : "place";
  const seen = new Set();
  const places = [];
  for (const e of osm.elements) {
    const t = e.tags || {};
    const name = (t["name:en"] || t.name || "").trim();
    const la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon;
    if (!name || la == null) continue;
    const key = `${name.toLowerCase()}|${la.toFixed(3)}|${lo.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const also = [...new Set([t.name, t.alt_name, t.short_name, t.old_name, t["name:ta"], t.official_name].filter(Boolean).flatMap((x) => x.split(";")).map((x) => x.trim()))].filter((x) => x && x !== name).join("|");
    places.push([name, +la.toFixed(6), +lo.toFixed(6), kindOf(t), also]);
  }
  for (const [name, [la, lo]] of roadNames) places.push([name, +la.toFixed(6), +lo.toFixed(6), "road"]);
  return places;
}

self.onmessage = async () => {
  try {
    const roads = await downloadRoads().catch((e) => { throw new Error(`Couldn't download Chennai's roads (${e.message}). The free map servers are busy; try again in a few minutes.`); });
    const g = buildGraph(roads);
    roads.elements = null;
    post("progress", { stage: "Downloading Chennai's places (bus stops, stations, colleges, areas)…" });
    const placesOsm = (await overpass(PLACES_QUERY, 1).catch((e) => { throw new Error(`Couldn't download Chennai's places (${e.message}). Try again in a few minutes.`); })).json;
    post("progress", { stage: "Saving the offline pack…", p: 1 });
    const places = buildPlaces(placesOsm, g.roadNames);
    const buffer = encodePack({ ...g, places, osmTimestamp: roads.osm3s?.timestamp_osm_base || "" });
    self.postMessage({ type: "done", buffer }, [buffer]);
  } catch (e) {
    post("error", { message: e.message || String(e) });
  }
};
