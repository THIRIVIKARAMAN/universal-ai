// Offline routing on the device: A* over the Chennai road graph from the offline pack.
// "Shortest" minimises distance; "fastest" minimises estimated time from road-class speeds
// (an estimate: the pack has no live traffic). Alternatives come from penalising the roads
// the first route used and searching again.
import { decodePack, DRIVE_KMH, WALK_KMH, COVERAGE } from "./pack-format.js";

const R = 6371008.8, rad = Math.PI / 180;
export function haversine(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const inCoverage = (lat, lon, c = COVERAGE) => lat >= c.south && lat <= c.north && lon >= c.west && lon <= c.east;

const CELL = 0.005; // ~550 m grid cells for nearest-junction lookup

export function loadGraph(buffer) {
  const p = decodePack(buffer);
  const { J, E, from, to } = p;
  // CSR adjacency: every edge appears at both ends, as edge*2 (forward) or edge*2+1 (backward).
  const deg = new Uint32Array(J + 1);
  for (let e = 0; e < E; e++) { deg[from[e] + 1]++; deg[to[e] + 1]++; }
  for (let i = 0; i < J; i++) deg[i + 1] += deg[i];
  const adj = new Uint32Array(E * 2), fill = deg.slice(0, J);
  for (let e = 0; e < E; e++) { adj[fill[from[e]]++] = e * 2; adj[fill[to[e]]++] = e * 2 + 1; }
  const lat = new Float64Array(J), lon = new Float64Array(J);
  for (let i = 0; i < J; i++) { lat[i] = p.jLat[i] / 1e6; lon[i] = p.jLon[i] / 1e6; }
  // Junction grid, only of junctions that some edge touches.
  const grid = new Map();
  for (let i = 0; i < J; i++) {
    if (deg[i + 1] === deg[i]) continue;
    const k = cellKey(lat[i], lon[i]);
    let c = grid.get(k); if (!c) grid.set(k, (c = []));
    c.push(i);
  }
  const g = { ...p, lat, lon, start: deg, adj, grid };
  // Main road network per mode: snapping only to it avoids starting inside a closed campus or a
  // private lane that doesn't connect to anything (the route would then be impossible).
  g.main = { walk: mainComponent(g, "walk"), drive: mainComponent(g, "drive") };
  return g;
}

function mainComponent(g, mode) {
  const comp = new Int32Array(g.J).fill(-1), sizes = [];
  const stack = new Int32Array(g.J);
  for (let s = 0; s < g.J; s++) {
    if (comp[s] >= 0 || g.start[s] === g.start[s + 1]) continue;
    const id = sizes.length; let n = 0, top = 0;
    stack[top++] = s; comp[s] = id;
    while (top) {
      const u = stack[--top]; n++;
      for (let k = g.start[u]; k < g.start[u + 1]; k++) {
        const a = g.adj[k], e = a >> 1;
        if (!allowed(g, e, 0, mode) && !allowed(g, e, 1, mode)) continue;
        const v = (a & 1) === 0 ? g.to[e] : g.from[e];
        if (comp[v] < 0) { comp[v] = id; stack[top++] = v; }
      }
    }
    sizes.push(n);
  }
  let best = 0; for (let i = 1; i < sizes.length; i++) if (sizes[i] > sizes[best]) best = i;
  const keep = new Uint8Array(g.J);
  for (let i = 0; i < g.J; i++) keep[i] = comp[i] === best ? 1 : 0;
  return keep;
}

const cellKey = (la, lo) => `${Math.floor(la / CELL)},${Math.floor(lo / CELL)}`;

// Edge e can be used from its "from" end (dir 0) or "to" end (dir 1) in this mode?
function allowed(g, e, dir, mode) {
  const f = g.flags[e];
  if (mode === "walk") return (f & 4) !== 0;
  return dir === 0 ? (f & 1) !== 0 : (f & 2) !== 0;
}

// Nearest junction that has at least one road usable in this mode.
export function nearestNode(g, la, lo, mode = "drive", maxM = 1500) {
  const cy = Math.floor(la / CELL), cx = Math.floor(lo / CELL);
  let best = -1, bestD = Infinity;
  for (let r = 0; r <= 3; r++) {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (r && Math.abs(y - cy) !== r && Math.abs(x - cx) !== r) continue;
      for (const i of g.grid.get(`${y},${x}`) || []) {
        const d = haversine(la, lo, g.lat[i], g.lon[i]);
        if (d >= bestD) continue;
        if (g.main && !g.main[mode][i]) continue;
        let ok = false;
        for (let k = g.start[i]; k < g.start[i + 1] && !ok; k++) ok = allowed(g, g.adj[k] >> 1, g.adj[k] & 1, mode) || allowed(g, g.adj[k] >> 1, 1 - (g.adj[k] & 1), mode);
        if (ok) { best = i; bestD = d; }
      }
    }
    if (best >= 0 && bestD < r * CELL * 111000) break;
  }
  return best >= 0 && bestD <= maxM ? { node: best, dist: bestD } : null;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

const speedMs = (g, e, mode) => (mode === "walk" ? WALK_KMH : DRIVE_KMH[g.cls[e]] ?? 18) / 3.6;

function astar(g, s, t, mode, metric, penalty) {
  const J = g.J;
  const dist = new Float64Array(J).fill(Infinity);
  const via = new Int32Array(J).fill(-1); // edge*2+dir used to reach the node
  const done = new Uint8Array(J);
  const vmax = mode === "walk" ? WALK_KMH / 3.6 : 60 / 3.6;
  const h = (i) => { const d = haversine(g.lat[i], g.lon[i], g.lat[t], g.lon[t]); return metric === "fastest" ? d / vmax : d; };
  const heap = new Heap();
  dist[s] = 0; heap.push(h(s), s);
  let settled = 0;
  while (heap.size) {
    const u = heap.pop();
    if (done[u]) continue;
    done[u] = 1; settled++;
    if (u === t) break;
    for (let k = g.start[u]; k < g.start[u + 1]; k++) {
      const a = g.adj[k], e = a >> 1, dir = a & 1;
      if (!allowed(g, e, dir, mode)) continue;
      const v = dir === 0 ? g.to[e] : g.from[e];
      if (done[v]) continue;
      let c = metric === "fastest" ? g.len[e] / speedMs(g, e, mode) : g.len[e];
      if (penalty && penalty.has(e)) c *= penalty.get(e);
      const nd = dist[u] + c;
      if (nd < dist[v]) { dist[v] = nd; via[v] = a; heap.push(nd + h(v), v); }
    }
  }
  if (!done[t]) return null;
  const path = [];
  for (let v = t; v !== s; ) { const a = via[v]; path.push(a); const e = a >> 1; v = (a & 1) === 0 ? g.from[e] : g.to[e]; }
  path.reverse();
  return { path, settled };
}

function describe(g, path, mode, pre, post) {
  const coords = [pre.from];
  let metres = pre.dist, secs = pre.dist / (mode === "walk" ? WALK_KMH / 3.6 : 5);
  for (const a of path) {
    const e = a >> 1, s = g.gStart[e], n = g.gLen[e];
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([g.gLat[s + i] / 1e6, g.gLon[s + i] / 1e6]);
    if (a & 1) pts.reverse();
    for (const p of pts) coords.push(p);
    metres += g.len[e];
    secs += g.len[e] / speedMs(g, e, mode);
  }
  coords.push(post.to);
  metres += post.dist; secs += post.dist / (mode === "walk" ? WALK_KMH / 3.6 : 5);
  return { coords, distance: metres, duration: secs, edges: path.map((a) => a >> 1) };
}

function overlap(a, b) {
  const s = new Set(a.edges);
  let shared = 0, total = 0;
  for (const e of b.edges) { total++; if (s.has(e)) shared++; }
  return total ? shared / total : 1;
}

// Plan offline routes. from/to are [lat, lon]. Returns up to 3 routes, best first, or throws a plain-language Error.
export function planOffline(g, from, to, { mode = "drive", metric = "fastest", alternatives = 2 } = {}) {
  for (const [p, label] of [[from, "Your start"], [to, "That destination"]]) {
    if (!inCoverage(p[0], p[1], g.meta.coverage)) throw Object.assign(new Error(`${label} is outside the offline Chennai area, so it can't be routed without internet.`), { code: "outside" });
  }
  const a = nearestNode(g, from[0], from[1], mode), b = nearestNode(g, to[0], to[1], mode);
  if (!a || !b) throw Object.assign(new Error(`No ${mode === "walk" ? "walkable" : "drivable"} road was found near ${!a ? "the start" : "the destination"} in the offline map.`), { code: "noroad" });
  const pre = { from, dist: a.dist }, post = { to, dist: b.dist };
  if (a.node === b.node) return [{ coords: [from, [g.lat[a.node], g.lon[a.node]], to], distance: a.dist + b.dist, duration: (a.dist + b.dist) / (mode === "walk" ? WALK_KMH / 3.6 : 5), edges: [], metric, mode, offline: true }];
  const first = astar(g, a.node, b.node, mode, metric);
  if (!first) throw Object.assign(new Error(`The offline map has no ${mode === "walk" ? "walking" : "driving"} connection between these two points (for example one-way streets or a road missing from the map).`), { code: "noroute" });
  const routes = [{ ...describe(g, first.path, mode, pre, post), metric, mode, offline: true }];
  const penalty = new Map();
  for (let k = 0; k < alternatives && routes.length < alternatives + 1; k++) {
    for (const r of routes) for (const e of r.edges) penalty.set(e, (penalty.get(e) || 1) * 1.6);
    const alt = astar(g, a.node, b.node, mode, metric, penalty);
    if (!alt) break;
    const d = { ...describe(g, alt.path, mode, pre, post), metric, mode, offline: true };
    const key = metric === "fastest" ? "duration" : "distance";
    if (routes.every((r) => overlap(r, d) < 0.75) && d[key] < routes[0][key] * 1.5) routes.push(d);
  }
  return routes;
}

/* ----- offline place search and "where am I" ----- */
const norm = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

export function buildPlaceIndex(places) {
  // Each place: [name, lat, lon, kind, other names separated by "|"] (other names: alt, short, old, Tamil).
  return places.map(([name, lat, lon, kind, also = ""]) => ({ name, lat, lon, kind, key: norm(name), alts: also ? also.split("|").map(norm).filter(Boolean) : [] }));
}

const KIND_WEIGHT = { area: 3, station: 3, airport: 3, sight: 2, historic: 2, college: 2, university: 2, hospital: 2, "place of worship": 1.5, mall: 2, beach: 3, park: 1.5, road: 0.5, "bus stop": 0.8 };

export function searchPlaces(index, q, limit = 8, near) {
  const nq = norm(q);
  if (!nq) return [];
  const words = nq.split(" ");
  const out = [];
  for (const p of index) {
    let score = 0;
    for (const [k, w] of [[p.key, 1], ...p.alts.map((a) => [a, 0.95])]) {
      let sc = 0;
      if (k === nq) sc = 100;
      else if (k.startsWith(nq)) sc = 60;
      else if (k.includes(" " + nq)) sc = 45;
      else if (k.includes(nq)) sc = 30;
      else if (words.length > 1 && words.every((x) => k.includes(x))) sc = 25;
      score = Math.max(score, sc * w);
    }
    if (!score) continue;
    score += KIND_WEIGHT[p.kind] ?? 1;
    score -= p.key.length / 40;
    if (near) score -= Math.min(10, haversine(near[0], near[1], p.lat, p.lon) / 3000);
    out.push([score, p]);
  }
  out.sort((x, y) => y[0] - x[0]);
  const seen = new Set(), res = [];
  for (const [, p] of out) {
    const k = p.key + "|" + p.kind;
    if (seen.has(k)) continue;
    seen.add(k); res.push(p);
    if (res.length >= limit) break;
  }
  return res;
}

// Offline "where am I": the nearest named area, plus the nearest named road.
export function nearestPlaceName(index, lat, lon) {
  let area = null, ad = Infinity, road = null, rd = Infinity;
  for (const p of index) {
    const d = haversine(lat, lon, p.lat, p.lon);
    if (p.kind === "area" && d < ad) { ad = d; area = p; }
    else if (p.kind === "road" && d < rd) { rd = d; road = p; }
  }
  const parts = [];
  if (road && rd < 400) parts.push(`near ${road.name}`);
  if (area && ad < 4000) parts.push(area.name);
  return parts.join(", ") || null;
}
