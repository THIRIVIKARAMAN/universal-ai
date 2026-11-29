// Explore Map: Chennai map, routes and simple navigation in one place.
//  - Map: Leaflet (BSD-2) with OpenStreetMap tiles. Tiles the student views are saved by the service worker.
//  - Search: OpenStreetMap Nominatim online (only on Enter, max 1 request per second, Chennai only),
//    and the offline Chennai pack's place list on the device.
//  - Routes online: OSRM on routing.openstreetmap.de (FOSSGIS). Routes offline: A* on this device over
//    the offline pack's road graph (src/geo/router.js). No traffic data anywhere, and we say so.
//  - Location: only when the student taps "Find my location" (one reading) or starts navigation
//    (live updates until they stop). Nothing is stored except a place they choose to save.
// This is separate from the AI: no map data or location is sent to Gemini.
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { escapeHtml, load, save } from "./store.js";
import { loadGraph, planOffline, buildPlaceIndex, searchPlaces, nearestPlaceName, inCoverage, haversine } from "./geo/router.js";
import { COVERAGE } from "./geo/pack-format.js";

const CHENNAI = { center: [13.0827, 80.2707], zoom: 12 };
// Greater Chennai: west, north, east, south. Search and map picks are limited to this box.
const CHENNAI_BOX = [80.05, 13.26, 80.36, 12.78];
const inChennai = (la, lo) => la <= CHENNAI_BOX[1] && la >= CHENNAI_BOX[3] && lo >= CHENNAI_BOX[0] && lo <= CHENNAI_BOX[2];
const TILE_CACHE = "universal-ai-map-tiles";
const PACK_CACHE = "universal-ai-offline-maps"; // not a "universal-ai-v*" name, so app updates keep it
const PACK_URL = "/offline-maps/chennai-roads.pack";
const SAVED_KEY = "universal-ai-home"; // the "Find my way back" saved place, kept from the old screen
const PREFS_KEY = "universal-ai-route-prefs";

const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const LAYERS = {
  standard: { name: "Standard", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", opts: { maxZoom: 19, attribution: OSM_ATTR } },
  night: { name: "Night", url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", opts: { maxZoom: 19, attribution: OSM_ATTR, className: "tiles-night" } },
  humanitarian: { name: "Humanitarian", url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", opts: { maxZoom: 19, subdomains: "abc", attribution: `${OSM_ATTR}, tiles by <a href="https://www.hotosm.org/" target="_blank" rel="noopener">HOT</a>` } },
  topo: { name: "Topographic", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", opts: { maxZoom: 17, subdomains: "abc", attribution: `${OSM_ATTR}, SRTM | style &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)` } },
};
const RAIL = { url: "https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png", opts: { maxZoom: 19, subdomains: "abc", opacity: 0.85, attribution: 'Railways: <a href="https://www.openrailwaymap.org/" target="_blank" rel="noopener">OpenRailwayMap</a>' } };
const OSRM = { drive: "https://routing.openstreetmap.de/routed-car/route/v1/driving/", walk: "https://routing.openstreetmap.de/routed-foot/route/v1/foot/" };

const fmtDist = (m) => (m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`);
const fmtTime = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const clock = (s) => new Date(Date.now() + s * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const icon = (cls) => L.divIcon({ className: `map-pin ${cls}`, html: "<span></span>", iconSize: [26, 26], iconAnchor: [13, 26], popupAnchor: [0, -24] });
const ICON = { from: icon("pin-from"), to: icon("pin-to"), place: icon("") };
const meIcon = L.divIcon({ className: "map-me", html: "<span></span>", iconSize: [22, 22], iconAnchor: [11, 11] });

export function initMap(root, { toast }) {
  root.innerHTML = `
    <div class="map-wrap">
      <div id="mapCanvas" class="map-canvas" role="application" aria-label="Map of Chennai. Drag to move, use + and - or the mouse wheel to zoom."></div>

      <div class="map-panel">
        <div class="route-box">
          <div class="route-field">
            <span class="dot dot-from" aria-hidden="true"></span>
            <input id="fromInput" type="search" placeholder="Start: your location or a place" aria-label="Start" autocomplete="off" />
            <button class="icon-btn" id="locateBtn" type="button" title="Find my location" aria-label="Find my location">
              <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>
            </button>
          </div>
          <div class="route-field">
            <span class="dot dot-to" aria-hidden="true"></span>
            <input id="toInput" type="search" placeholder="Where to? Search Chennai" aria-label="Destination" autocomplete="off" />
            <button class="icon-btn" id="swapBtn" type="button" title="Swap start and destination" aria-label="Swap start and destination">
              <svg viewBox="0 0 24 24"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>
            </button>
          </div>
          <ul class="map-results" id="suggest" hidden role="listbox"></ul>
        </div>
        <div class="map-chips">
          <span class="net-chip" id="mapNet"></span>
          <button type="button" class="pill-btn" id="pickFrom">Pick start on map</button>
          <button type="button" class="pill-btn" id="pickTo">Pick destination on map</button>
        </div>
      </div>

      <div class="map-tools">
        <button class="map-btn" id="mapHome" type="button" title="Back to Chennai" aria-label="Back to Chennai"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7M6 9.5V20h12V9.5" /></svg></button>
        <details class="map-layers-box">
          <summary class="map-btn" title="Map style" aria-label="Map style"><svg viewBox="0 0 24 24"><path d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5"/></svg></summary>
          <div class="map-layers" role="group" aria-label="Map style">
            ${Object.entries(LAYERS).map(([k, l]) => `<button type="button" data-layer="${k}">${l.name}</button>`).join("")}
            <label class="map-overlay"><input type="checkbox" id="mapRail" /> Railways</label>
            <label class="map-overlay"><input type="checkbox" id="mapRoads" /> Offline roads</label>
          </div>
        </details>
      </div>

      <div class="map-sheet" id="sheet">
        <div class="sheet-row">
          <div class="seg" role="group" aria-label="Travel mode">
            <button type="button" data-mode="walk">Walk</button><button type="button" data-mode="drive">Drive</button>
          </div>
          <div class="seg" role="group" aria-label="Route type">
            <button type="button" data-metric="fastest">Fastest</button><button type="button" data-metric="shortest">Shortest</button>
          </div>
        </div>
        <div id="routeArea"><p class="sheet-hint">Choose a start and a destination to see routes.</p></div>
        <div class="nav-panel" id="navPanel" hidden>
          <div class="nav-big"><strong id="navLeft">–</strong><span id="navEta"></span></div>
          <p class="sheet-hint" id="navMsg"></p>
          <div class="sheet-actions">
            <button class="secondary" type="button" id="recalcBtn">Recalculate</button>
            <button class="primary danger" type="button" id="stopBtn">Stop</button>
          </div>
        </div>
        <details class="pack-box" id="packBox">
          <summary id="packSummary">Offline Chennai</summary>
          <div id="packBody"></div>
        </details>
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  const map = L.map($("#mapCanvas"), { zoomControl: false, minZoom: 9, maxBounds: [[12.4, 79.6], [13.7, 80.8]], maxBoundsViscosity: 0.8 }).setView(CHENNAI.center, CHENNAI.zoom);
  L.control.zoom({ position: "topright" }).addTo(map);
  L.control.scale({ position: "bottomleft", imperial: false }).addTo(map);
  map.attributionControl.addAttribution('Routes: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">FOSSGIS OSRM</a> online, this device offline');

  /* ---------------- base layers ---------------- */
  let base = null;
  const failures = { count: 0, at: 0 };
  function useLayer(k) {
    if (base) map.removeLayer(base);
    base = L.tileLayer(LAYERS[k].url, { ...LAYERS[k].opts, crossOrigin: true, zIndex: 2 }).addTo(map);
    base.on("tileerror", () => { failures.count++; failures.at = Date.now(); updateStatus(); });
    base.on("tileload", () => { if (Date.now() - failures.at > 4000) failures.count = 0; });
    root.querySelectorAll("[data-layer]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.layer === k)));
    try { localStorage.setItem("universal-ai-map-layer", k); } catch {}
  }
  let savedLayer = null;
  try { savedLayer = localStorage.getItem("universal-ai-map-layer"); } catch {}
  const dark = document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  useLayer(LAYERS[savedLayer] ? savedLayer : dark ? "night" : "standard");
  root.querySelectorAll("[data-layer]").forEach((b) => b.addEventListener("click", () => useLayer(b.dataset.layer)));
  let rail = null;
  $("#mapRail").addEventListener("change", (e) => {
    if (e.target.checked) rail = L.tileLayer(RAIL.url, { ...RAIL.opts, crossOrigin: true, zIndex: 3 }).addTo(map);
    else if (rail) { map.removeLayer(rail); rail = null; }
  });
  $("#mapHome").addEventListener("click", () => map.flyTo(CHENNAI.center, CHENNAI.zoom, { duration: 0.8 }));

  /* ---------------- offline pack ---------------- */
  let graph = null, places = null, roadsLayer = null, coverageBox = null;
  const packState = { status: "checking", info: null, progress: "" };

  async function readPack() {
    try {
      const res = await (await caches.open(PACK_CACHE)).match(PACK_URL);
      if (!res) return null;
      return await res.arrayBuffer();
    } catch { return null; }
  }
  function usePack(buf) {
    graph = loadGraph(buf);
    places = buildPlaceIndex(graph.places);
    packState.status = "ready";
    packState.info = { mb: buf.byteLength / 1e6, built: graph.meta.built, osm: graph.meta.osmTimestamp, junctions: graph.J, roads: graph.E, places: graph.places.length };
    if (!coverageBox) coverageBox = L.rectangle([[COVERAGE.south, COVERAGE.west], [COVERAGE.north, COVERAGE.east]], { color: "#0b8f68", weight: 1.5, dashArray: "6 6", fill: false, interactive: false }).addTo(map);
    roadsLayer = makeRoadsLayer(graph);
    syncRoadsLayer();
  }
  async function checkPack() {
    const buf = await readPack();
    if (buf) { try { usePack(buf); } catch (e) { packState.status = "broken"; packState.progress = e.message; } }
    else packState.status = "none";
    renderPack(); updateStatus();
  }
  async function savePack(buffer) {
    await (await caches.open(PACK_CACHE)).put(PACK_URL, new Response(buffer.slice(0), { headers: { "Content-Type": "application/octet-stream", "X-Saved": new Date().toISOString() } }));
    try { await navigator.storage?.persist?.(); } catch {}
    usePack(buffer);
    toast(`Offline Chennai saved on this device (${(buffer.byteLength / 1e6).toFixed(1)} MB).`);
  }
  // Fast path: the ready-made pack that ships with the app (built from OpenStreetMap, see README).
  async function downloadPack() {
    if (!navigator.onLine) { toast("Connect to the internet once to download offline Chennai."); return; }
    packState.status = "downloading"; packState.progress = "Downloading the offline Chennai pack…"; renderPack();
    try {
      const res = await fetch(PACK_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(`not found (${res.status})`);
      const buf = await res.arrayBuffer();
      loadGraph(buf); // check it reads before saving
      await savePack(buf);
      renderPack(); updateStatus();
      return;
    } catch (e) {
      packState.progress = "Building it from OpenStreetMap instead (takes several minutes)…"; renderPack();
    }
    buildPack();
  }
  // Slow path, also used by "Update": build a fresh pack from OpenStreetMap on this device.
  function buildPack() {
    if (!navigator.onLine) { toast("Connect to the internet to update offline Chennai."); return; }
    packState.status = "downloading"; if (!packState.progress) packState.progress = "Starting…"; renderPack();
    const worker = new Worker(new URL("./geo/pack-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = async ({ data }) => {
      if (data.type === "progress") { packState.progress = data.stage; renderPack(); }
      else if (data.type === "error") { packState.status = graph ? "ready" : "none"; packState.progress = ""; worker.terminate(); renderPack(); toast(data.message); }
      else if (data.type === "done") {
        worker.terminate();
        try { await savePack(data.buffer); } catch (e) { packState.status = "none"; toast(`Couldn't save the offline map: ${e.message}`); }
        renderPack(); updateStatus();
      }
    };
    worker.onerror = (e) => { packState.status = graph ? "ready" : "none"; renderPack(); toast(`Offline map download failed: ${e.message || "worker error"}`); };
    worker.postMessage("start");
  }
  async function deletePack() {
    try { await (await caches.open(PACK_CACHE)).delete(PACK_URL); } catch {}
    graph = null; places = null;
    if (roadsLayer) { map.removeLayer(roadsLayer); roadsLayer = null; }
    if (coverageBox) { map.removeLayer(coverageBox); coverageBox = null; }
    packState.status = "none"; renderPack(); updateStatus();
  }
  function renderPack() {
    const s = packState, body = $("#packBody"), sum = $("#packSummary");
    if (s.status === "ready") {
      const i = s.info;
      sum.innerHTML = `Offline Chennai <b class="ok">saved</b>`;
      body.innerHTML = `<p>${i.roads.toLocaleString()} road pieces, ${i.places.toLocaleString()} places, ${i.mb.toFixed(1)} MB on this device. Map data from ${escapeHtml((i.osm || i.built).slice(0, 10))}.</p>
        <p class="sheet-hint">Covers the green dashed box: about Ennore to Tambaram and Poonamallee to the coast. Places outside it need internet. Offline times are estimates from road types; there is no traffic data.</p>
        <div class="sheet-actions"><button class="secondary" type="button" id="packUpdate">Update from OpenStreetMap</button><button class="link-btn" type="button" id="packDelete">Delete</button></div>`;
      $("#packUpdate").onclick = () => { packState.progress = ""; buildPack(); }; $("#packDelete").onclick = deletePack;
    } else if (s.status === "downloading") {
      sum.innerHTML = `Offline Chennai <b>downloading…</b>`;
      body.innerHTML = `<p class="sheet-hint" aria-live="polite">${escapeHtml(s.progress)}</p><div class="bar"><span class="indeterminate"></span></div>`;
      $("#packBox").open = true;
    } else {
      sum.innerHTML = `Offline Chennai <b class="warn">not saved</b>`;
      body.innerHTML = `<p>Download Chennai's roads and places once to search and get routes with no internet.</p>
        <p class="sheet-hint">Data: © OpenStreetMap contributors (ODbL). Only the area in the box is downloaded.</p>
        ${s.status === "broken" ? `<p class="sheet-hint">The saved copy couldn't be read (${escapeHtml(s.progress)}). Download it again.</p>` : ""}
        <button class="primary" type="button" id="packGet">Download offline Chennai</button>`;
      $("#packGet").onclick = downloadPack;
    }
  }

  // Road layer drawn from the offline pack, so the map still shows streets where no tiles were saved.
  function makeRoadsLayer(g) {
    const CELL = 0.01, buckets = new Map();
    for (let e = 0; e < g.E; e++) {
      const s = g.gStart[e];
      const k = `${Math.floor(g.gLat[s] / 1e6 / CELL)},${Math.floor(g.gLon[s] / 1e6 / CELL)}`;
      let b = buckets.get(k); if (!b) buckets.set(k, (b = [])); b.push(e);
    }
    const areas = places.filter((p) => p.kind === "area");
    const Layer = L.GridLayer.extend({
      createTile(c) {
        const tile = document.createElement("canvas"), size = this.getTileSize();
        tile.width = size.x; tile.height = size.y;
        const ctx = tile.getContext("2d"), z = c.z;
        const nw = map.unproject([c.x * size.x, c.y * size.y], z), se = map.unproject([(c.x + 1) * size.x, (c.y + 1) * size.y], z);
        const nightish = document.documentElement.dataset.theme === "dark";
        ctx.fillStyle = nightish ? "#1b2130" : "#f2efe9"; ctx.fillRect(0, 0, size.x, size.y);
        const minCls = z >= 15 ? 99 : z >= 14 ? 7 : z >= 13 ? 5 : 4;
        const px = (la, lo) => { const p = map.project([la, lo], z); return [p.x - c.x * size.x, p.y - c.y * size.y]; };
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        for (let y = Math.floor(se.lat / CELL) - 1; y <= Math.floor(nw.lat / CELL) + 1; y++) for (let x = Math.floor(nw.lng / CELL) - 1; x <= Math.floor(se.lng / CELL) + 1; x++) {
          for (const e of buckets.get(`${y},${x}`) || []) {
            const cl = g.cls[e];
            const major = cl <= 2 || cl === 8 || cl === 9 || cl === 10;
            if (cl > minCls && !(minCls >= 4 && cl <= 4)) continue;
            ctx.strokeStyle = major ? (nightish ? "#c7a24a" : "#e8b04a") : cl <= 4 ? (nightish ? "#8890a3" : "#ffffff") : (nightish ? "#5a6275" : "#ffffff");
            ctx.lineWidth = major ? (z >= 15 ? 6 : 3.5) : cl <= 4 ? (z >= 15 ? 4.5 : 2.5) : z >= 16 ? 3.5 : 1.6;
            ctx.beginPath();
            const s = g.gStart[e], n = g.gLen[e];
            for (let i = 0; i < n; i++) { const [a, b] = px(g.gLat[s + i] / 1e6, g.gLon[s + i] / 1e6); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }
            if (!nightish && !major) { ctx.save(); ctx.strokeStyle = "#cfc8bb"; ctx.lineWidth += 1.4; ctx.stroke(); ctx.restore(); }
            ctx.stroke();
          }
        }
        if (z >= 13) {
          ctx.font = `600 ${z >= 15 ? 13 : 11.5}px Mukta, system-ui, sans-serif`; ctx.textAlign = "center";
          ctx.fillStyle = nightish ? "#c9d0de" : "#4a5468"; ctx.strokeStyle = nightish ? "#1b2130" : "#f2efe9"; ctx.lineWidth = 3;
          for (const a of areas) {
            if (a.lat > nw.lat || a.lat < se.lat || a.lon < nw.lng || a.lon > se.lng) continue;
            const [x, y] = px(a.lat, a.lon); ctx.strokeText(a.name, x, y); ctx.fillText(a.name, x, y);
          }
        }
        return tile;
      },
    });
    return new Layer({ zIndex: 1, minZoom: 11, maxZoom: 19, attribution: OSM_ATTR, bounds: [[COVERAGE.south, COVERAGE.west], [COVERAGE.north, COVERAGE.east]] });
  }
  // Offline roads appear when the student ticks them, and on their own when the device is offline.
  function syncRoadsLayer() {
    if (!roadsLayer) { $("#mapRoads").disabled = true; return; }
    $("#mapRoads").disabled = false;
    const want = $("#mapRoads").checked || !navigator.onLine;
    if (want && !map.hasLayer(roadsLayer)) roadsLayer.addTo(map);
    if (!want && map.hasLayer(roadsLayer)) map.removeLayer(roadsLayer);
    // Under the saved tiles offline, above them (as the only layer) when ticked online.
    roadsLayer.setZIndex($("#mapRoads").checked ? 4 : 1);
  }
  $("#mapRoads").addEventListener("change", syncRoadsLayer);

  /* ---------------- start / destination ---------------- */
  const pts = { from: null, to: null };
  const mk = { from: null, to: null };
  let savedPlace = load(SAVED_KEY, null); // {lat, lng, at}
  let prefs = { mode: "drive", metric: "fastest", ...load(PREFS_KEY, {}) };
  let pickTarget = null;

  function setPoint(which, p, { fly = true, quiet = false } = {}) {
    if (p && !inChennai(p.lat, p.lon)) { toast("That's outside Chennai. This map only works within Chennai."); return; }
    pts[which] = p;
    if (mk[which]) { map.removeLayer(mk[which]); mk[which] = null; }
    $(which === "from" ? "#fromInput" : "#toInput").value = p ? p.name : "";
    if (p) {
      mk[which] = L.marker([p.lat, p.lon], { icon: ICON[which], title: p.name, draggable: true, keyboard: false }).addTo(map)
        .bindTooltip(which === "from" ? "Start" : "Destination", { direction: "top", offset: [0, -24] });
      mk[which].on("dragend", (e) => { const ll = e.target.getLatLng(); describePoint(ll.lat, ll.lng).then((name) => setPoint(which, { lat: ll.lat, lon: ll.lng, name })); });
      if (fly && !(pts.from && pts.to)) map.flyTo([p.lat, p.lon], Math.max(map.getZoom(), 15), { duration: 0.7 });
    }
    if (!quiet) planRoutes();
  }
  $("#swapBtn").addEventListener("click", () => { const a = pts.from, b = pts.to; setPoint("from", b, { quiet: true, fly: false }); setPoint("to", a, { fly: false }); });

  async function describePoint(lat, lon) {
    if (places) { const n = nearestPlaceName(places, lat, lon); if (n && (!navigator.onLine || inCoverage(lat, lon))) return n; }
    if (navigator.onLine) {
      try {
        await nominatimTurn();
        const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=en&lat=${lat}&lon=${lon}`, { headers: { Accept: "application/json" } });
        if (r.ok) { const j = await r.json(); const a = j.address || {}; const bits = [j.name || a.road, a.suburb || a.neighbourhood || a.city_district].filter(Boolean); if (bits.length) return [...new Set(bits)].join(", "); }
      } catch {}
    }
    return `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  }

  /* ---------------- find my location (one reading, on tap only) ---------------- */
  let meMarker = null, meCircle = null;
  function showMe(lat, lon, acc) {
    if (!meMarker) { meMarker = L.marker([lat, lon], { icon: meIcon, interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(map); meCircle = L.circle([lat, lon], { radius: acc, color: "#3563e0", weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map); }
    else { meMarker.setLatLng([lat, lon]); meCircle.setLatLng([lat, lon]).setRadius(acc); }
  }
  function getPosition(highAccuracy = true) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("This browser can't share your location. Choose your start on the map instead."));
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
        (e) => reject(new Error(e.code === 1
          ? "Location permission was not given. You can allow it in the browser's address bar, or pick your start on the map."
          : "Couldn't get your location. Turn on GPS or Wi-Fi and try again, or pick your start on the map.")),
        { enableHighAccuracy: highAccuracy, timeout: 20000, maximumAge: 15000 }
      );
    });
  }
  $("#locateBtn").addEventListener("click", async () => {
    const btn = $("#locateBtn"); btn.classList.add("busy");
    try {
      const p = await getPosition();
      showMe(p.lat, p.lon, p.acc);
      if (!inChennai(p.lat, p.lon)) {
        map.flyTo(CHENNAI.center, CHENNAI.zoom);
        toast("You seem to be outside Chennai. Routes work only within Chennai; pick a start on the map.");
        return;
      }
      const name = await describePoint(p.lat, p.lon);
      setPoint("from", { lat: p.lat, lon: p.lon, name: `My location (${name})`, mine: true });
      map.flyTo([p.lat, p.lon], 16, { duration: 0.7 });
      toast(`Found you: ${name}. Accuracy about ${Math.round(p.acc)} m.`);
    } catch (e) { toast(e.message); }
    finally { btn.classList.remove("busy"); }
  });

  /* ---------------- search with suggestions ---------------- */
  let lastNominatim = 0;
  const nominatimTurn = async () => { const w = 1100 - (Date.now() - lastNominatim); if (w > 0) await new Promise((r) => setTimeout(r, w)); lastNominatim = Date.now(); };
  let activeField = null, suggestions = [];
  const sug = $("#suggest");

  function localSuggestions(q) {
    if (!places) return [];
    const near = pts.from ? [pts.from.lat, pts.from.lon] : null;
    return searchPlaces(places, q, 6, near).map((p) => ({ lat: p.lat, lon: p.lon, name: p.name, sub: p.kind === "road" ? "Road" : p.kind.replace(/^\w/, (c) => c.toUpperCase()), src: "offline" }));
  }
  function showSuggestions(field, q) {
    activeField = field;
    const items = [];
    if (field === "from") items.push({ action: "locate", name: "Use my location", sub: "Asks for permission once" });
    if (savedPlace) items.push({ lat: savedPlace.lat, lon: savedPlace.lng, name: "Saved place", sub: `Saved ${new Date(savedPlace.at).toLocaleDateString()}`, src: "saved" });
    if (q.trim().length >= 2) items.push(...localSuggestions(q));
    if (q.trim().length >= 2 && navigator.onLine) items.push({ action: "online", name: `Search online for “${q.trim()}”`, sub: "Press Enter · OpenStreetMap Nominatim, Chennai only" });
    if (q.trim().length >= 2 && !navigator.onLine && !places) items.push({ action: "none", name: "Offline: download offline Chennai to search places without internet", sub: "" });
    items.push({ action: "pick", name: "Choose on the map", sub: "Tap the spot" });
    suggestions = items;
    sug.innerHTML = items.map((it, i) => `<li><button type="button" role="option" data-i="${i}"><strong>${escapeHtml(it.name)}</strong>${it.sub ? `<span>${escapeHtml(it.sub)}</span>` : ""}${it.src === "offline" ? "<em>on this device</em>" : ""}</button></li>`).join("");
    sug.hidden = false;
    sug.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); choose(Number(b.dataset.i)); }));
  }
  async function choose(i) {
    const it = suggestions[i]; if (!it) return;
    const field = activeField;
    if (it.action === "locate") { sug.hidden = true; $("#locateBtn").click(); return; }
    if (it.action === "pick") { sug.hidden = true; startPick(field); return; }
    if (it.action === "online") { onlineSearch(field, $(field === "from" ? "#fromInput" : "#toInput").value); return; }
    if (it.action === "none") return;
    sug.hidden = true;
    setPoint(field, { lat: it.lat, lon: it.lon, name: it.name });
    document.activeElement?.blur();
  }
  async function onlineSearch(field, q) {
    q = q.trim(); if (!q) return;
    if (!navigator.onLine) {
      const local = localSuggestions(q);
      if (local.length) { sug.hidden = true; setPoint(field, local[0]); return; }
      sug.innerHTML = `<li class="map-note">${places ? `No place called “${escapeHtml(q)}” in offline Chennai.` : "Search needs internet, or download offline Chennai first."}</li>`; sug.hidden = false; return;
    }
    sug.innerHTML = `<li class="map-note">Searching…</li>`; sug.hidden = false;
    try {
      await nominatimTurn();
      const params = new URLSearchParams({ q, format: "jsonv2", limit: "7", "accept-language": "en", countrycodes: "in", viewbox: CHENNAI_BOX.join(","), bounded: "1" });
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`search answered ${res.status}`);
      const found = (await res.json()).map((it) => { const [name, ...rest] = it.display_name.split(", "); return { lat: +it.lat, lon: +it.lon, name, sub: rest.slice(0, 3).join(", "), src: "online" }; });
      const local = localSuggestions(q).slice(0, 3);
      suggestions = [...found, ...local.filter((l) => !found.some((f) => haversine(f.lat, f.lon, l.lat, l.lon) < 150))];
      activeField = field;
      if (!suggestions.length) { sug.innerHTML = `<li class="map-note">No place called “${escapeHtml(q)}” found in Chennai.</li>`; return; }
      sug.innerHTML = suggestions.map((it, i) => `<li><button type="button" data-i="${i}"><strong>${escapeHtml(it.name)}</strong><span>${escapeHtml(it.sub || "")}</span>${it.src === "offline" ? "<em>on this device</em>" : ""}</button></li>`).join("")
        + `<li class="map-note">Search by <a href="https://nominatim.openstreetmap.org/" target="_blank" rel="noopener">Nominatim</a>, © OpenStreetMap contributors</li>`;
      sug.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); choose(Number(b.dataset.i)); }));
    } catch (e) {
      const local = localSuggestions(q);
      sug.innerHTML = `<li class="map-note">Online search isn't available right now (${escapeHtml(e.message)}).${local.length ? " Showing offline results." : ""}</li>`;
      if (local.length) { suggestions = local; sug.innerHTML += local.map((it, i) => `<li><button type="button" data-i="${i}"><strong>${escapeHtml(it.name)}</strong><span>${escapeHtml(it.sub)}</span><em>on this device</em></button></li>`).join(""); sug.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("mousedown", (ev) => { ev.preventDefault(); choose(Number(b.dataset.i)); })); }
    }
  }
  for (const field of ["from", "to"]) {
    const input = $(field === "from" ? "#fromInput" : "#toInput");
    input.addEventListener("focus", () => { input.select(); showSuggestions(field, input.value.startsWith("My location") ? "" : input.value); });
    input.addEventListener("input", () => showSuggestions(field, input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); onlineSearch(field, input.value); }
      if (e.key === "Escape") { sug.hidden = true; input.blur(); }
      if (e.key === "ArrowDown") { e.preventDefault(); sug.querySelector("button")?.focus(); }
    });
    input.addEventListener("blur", () => setTimeout(() => { if (!root.contains(document.activeElement) || !sug.contains(document.activeElement)) { sug.hidden = true; if (pts[field]) input.value = pts[field].name; } }, 150));
  }
  sug.addEventListener("keydown", (e) => {
    const b = document.activeElement; if (!sug.contains(b)) return;
    if (e.key === "ArrowDown") { e.preventDefault(); b.closest("li")?.nextElementSibling?.querySelector("button")?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); b.closest("li")?.previousElementSibling?.querySelector("button")?.focus(); }
    if (e.key === "Enter") { e.preventDefault(); choose(Number(b.dataset.i)); }
  });
  sug.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b && e.detail === 0) choose(Number(b.dataset.i)); });

  /* ---------------- choose on map ---------------- */
  function startPick(which) {
    pickTarget = which;
    root.classList.add("picking");
    toast(`Tap the map to set your ${which === "from" ? "start" : "destination"}.`);
  }
  $("#pickFrom").addEventListener("click", () => startPick("from"));
  $("#pickTo").addEventListener("click", () => startPick("to"));
  map.on("click", async (e) => {
    sug.hidden = true;
    const { lat, lng } = e.latlng;
    if (pickTarget) {
      const which = pickTarget; pickTarget = null; root.classList.remove("picking");
      if (!inChennai(lat, lng)) { toast("That's outside Chennai. Pick a spot within Chennai."); return; }
      setPoint(which, { lat, lon: lng, name: "Dropped pin" }, { fly: false });
      const name = await describePoint(lat, lng);
      if (pts[which] && pts[which].lat === lat) { pts[which].name = name; $(which === "from" ? "#fromInput" : "#toInput").value = name; }
      return;
    }
    if (!inChennai(lat, lng)) return;
    const pop = L.popup({ className: "pick-pop" }).setLatLng(e.latlng)
      .setContent(`<div class="pop-actions"><button type="button" data-set="from">Start here</button><button type="button" data-set="to">Go here</button><button type="button" data-set="save">Save this spot</button></div>`).openOn(map);
    pop.getElement().querySelectorAll("[data-set]").forEach((b) => b.addEventListener("click", async () => {
      map.closePopup();
      if (b.dataset.set === "save") { savedPlace = { lat, lng, at: Date.now() }; save(SAVED_KEY, savedPlace); toast("Spot saved. Pick “Saved place” as your start or destination anytime."); return; }
      const which = b.dataset.set;
      setPoint(which, { lat, lon: lng, name: "Dropped pin" }, { fly: false });
      const name = await describePoint(lat, lng);
      if (pts[which] && pts[which].lat === lat) { pts[which].name = name; $(which === "from" ? "#fromInput" : "#toInput").value = name; }
    }));
  });

  /* ---------------- routes ---------------- */
  const routeLayer = L.layerGroup().addTo(map);
  let routes = [], chosen = 0, planSeq = 0;
  function syncSeg() {
    root.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === prefs.mode)));
    root.querySelectorAll("[data-metric]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.metric === prefs.metric)));
  }
  root.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { if (prefs.mode === b.dataset.mode) return; prefs.mode = b.dataset.mode; save(PREFS_KEY, prefs); syncSeg(); planRoutes(); }));
  root.querySelectorAll("[data-metric]").forEach((b) => b.addEventListener("click", () => { if (prefs.metric === b.dataset.metric) return; prefs.metric = b.dataset.metric; save(PREFS_KEY, prefs); syncSeg(); planRoutes(); }));
  syncSeg();

  async function onlineRoutes(from, to, mode, metric) {
    const url = `${OSRM[mode]}${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson&alternatives=3&steps=false`;
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`route service answered ${res.status}`);
      const j = await res.json();
      if (j.code !== "Ok" || !j.routes?.length) throw new Error(j.message || "no route found");
      let list = j.routes.map((r) => ({ coords: r.geometry.coordinates.map(([lo, la]) => [la, lo]), distance: r.distance, duration: r.duration, mode, metric, offline: false }));
      // OSRM ranks by time. For "shortest", order its alternatives by distance (it doesn't search for shortest itself).
      list.sort((a, b) => (metric === "shortest" ? a.distance - b.distance : a.duration - b.duration));
      return list.slice(0, 3);
    } finally { clearTimeout(t); }
  }

  async function planRoutes({ keepNav = false } = {}) {
    const seq = ++planSeq;
    routeLayer.clearLayers(); routes = []; chosen = 0;
    const area = $("#routeArea");
    if (!pts.from || !pts.to) { area.innerHTML = `<p class="sheet-hint">${pts.to ? "Now choose a start: tap the location button, search, or pick on the map." : "Choose a start and a destination to see routes."}</p>`; return; }
    const { mode, metric } = prefs;
    area.innerHTML = `<p class="sheet-hint">Finding ${mode === "walk" ? "walking" : "driving"} routes…</p>`;
    let note = "", list = null, err = null;
    if (navigator.onLine) {
      try { list = await onlineRoutes(pts.from, pts.to, mode, metric); }
      catch (e) { err = e; note = `Online routing didn't answer (${e.message}).`; }
    }
    if (!list) {
      if (graph) {
        try {
          const t0 = performance.now();
          list = planOffline(graph, [pts.from.lat, pts.from.lon], [pts.to.lat, pts.to.lon], { mode, metric });
          list.forEach((r) => (r.ms = performance.now() - t0));
          if (note) note += " Used the offline map on this device instead.";
        } catch (e) { err = e; }
      } else if (!navigator.onLine) err = new Error("You're offline and offline Chennai isn't saved on this device yet. Download it once while you have internet (below).");
    }
    if (seq !== planSeq) return;
    if (!list) { area.innerHTML = `<p class="route-error">${escapeHtml(err?.message || "No route found.")}</p>`; if (err?.code === "outside") $("#packBox").open = true; return; }
    routes = list;
    drawRoutes();
    renderRouteCards(note);
    // Fit after the route cards are in, so on phones the route isn't hidden under the bottom sheet.
    if (!keepNav) requestAnimationFrame(() => map.flyToBounds(L.latLngBounds(routes[0].coords), { paddingTopLeft: fitPad().tl, paddingBottomRight: fitPad().br, duration: 0.8, maxZoom: 17 }));
  }
  function fitPad() {
    const wide = !matchMedia("(max-width: 760px)").matches;
    return wide ? { tl: [root.querySelector(".map-panel").offsetWidth + 40, 40], br: [70, 40] } : { tl: [20, root.querySelector(".map-panel").offsetHeight + 30], br: [20, root.querySelector(".map-sheet").offsetHeight + 20] };
  }
  function drawRoutes() {
    routeLayer.clearLayers();
    routes.forEach((r, i) => {
      if (i === chosen) return;
      L.polyline(r.coords, { color: "#7d8aa6", weight: 6, opacity: 0.75 }).addTo(routeLayer).on("click", () => { chosen = i; drawRoutes(); renderRouteCards(); });
    });
    const r = routes[chosen];
    L.polyline(r.coords, { color: "#ffffff", weight: 10, opacity: 0.9, interactive: false }).addTo(routeLayer);
    L.polyline(r.coords, { color: r.offline ? "#0b8f68" : "#3563e0", weight: 6, opacity: 1, dashArray: prefs.mode === "walk" ? "1 10" : null, lineCap: "round", interactive: false }).addTo(routeLayer);
  }
  function renderRouteCards(note = "") {
    const area = $("#routeArea");
    const r0 = routes[0];
    const label = r0.offline
      ? `Offline route, worked out on this device${r0.ms != null ? ` in ${Math.max(1, Math.round(r0.ms))} ms` : ""}. Times are estimates from road types, with no traffic data.`
      : "Online route from OSRM (OpenStreetMap). Times assume normal speeds; there is no live traffic data.";
    area.innerHTML = `
      <div class="route-cards" role="radiogroup" aria-label="Routes">
        ${routes.map((r, i) => `<button type="button" class="route-card" role="radio" aria-checked="${i === chosen}" data-r="${i}">
          <strong>${fmtTime(r.duration)}</strong><span>${fmtDist(r.distance)}</span><em>${i === 0 ? (prefs.metric === "shortest" ? "Shortest" : "Fastest") : `Option ${i + 1}`}</em></button>`).join("")}
      </div>
      <p class="sheet-hint"><span class="src-tag ${r0.offline ? "off" : "on"}">${r0.offline ? "Offline" : "Online"}</span> ${escapeHtml(label)}${note ? ` ${escapeHtml(note)}` : ""}</p>
      <div class="sheet-actions"><button class="primary" type="button" id="navStart">Start ${prefs.mode === "walk" ? "walking" : "driving"}</button><button class="link-btn" type="button" id="clearRoute">Clear</button></div>`;
    area.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => { chosen = Number(b.dataset.r); drawRoutes(); renderRouteCards(note); }));
    $("#navStart").addEventListener("click", startNav);
    $("#clearRoute").addEventListener("click", () => { stopNav(); setPoint("to", null, { quiet: true }); setPoint("from", null); });
  }

  /* ---------------- navigation (live location only while it runs) ---------------- */
  let watchId = null, nav = null;
  function startNav() {
    if (!routes.length) return;
    if (!navigator.geolocation) { toast("This browser can't share your location, so live navigation isn't possible."); return; }
    const r = routes[chosen];
    const cum = [0];
    for (let i = 1; i < r.coords.length; i++) cum.push(cum[i - 1] + haversine(r.coords[i - 1][0], r.coords[i - 1][1], r.coords[i][0], r.coords[i][1]));
    nav = { r, cum, total: cum[cum.length - 1], last: 0, off: 0, lastRecalc: 0 };
    $("#routeArea").hidden = true; $("#navPanel").hidden = false; root.classList.add("navigating");
    $("#navLeft").textContent = fmtDist(r.distance); $("#navEta").textContent = `${fmtTime(r.duration)} · arrive about ${clock(r.duration)}`;
    $("#navMsg").textContent = "Waiting for your location…";
    watchId = navigator.geolocation.watchPosition(onFix, (e) => {
      $("#navMsg").textContent = e.code === 1 ? "Location permission was not given, so navigation can't follow you. Tap Stop and allow location to try again." : "Location signal lost. Keep going; it will update when GPS comes back.";
    }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
  }
  function stopNav() {
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    watchId = null; nav = null;
    $("#navPanel").hidden = true; $("#routeArea").hidden = false; root.classList.remove("navigating");
  }
  $("#stopBtn").addEventListener("click", () => { stopNav(); toast("Navigation stopped. Your location is no longer being followed."); });
  $("#recalcBtn").addEventListener("click", () => recalc(true));

  function recalc(manual) {
    if (!nav?.here) { toast("Waiting for your location before recalculating."); return; }
    nav.lastRecalc = Date.now();
    setPoint("from", { lat: nav.here.lat, lon: nav.here.lon, name: "My location", mine: true }, { quiet: true, fly: false });
    planRoutes({ keepNav: true }).then(() => {
      if (!routes.length || !nav) return;
      chosen = 0; drawRoutes();
      const r = routes[0], cum = [0];
      for (let i = 1; i < r.coords.length; i++) cum.push(cum[i - 1] + haversine(r.coords[i - 1][0], r.coords[i - 1][1], r.coords[i][0], r.coords[i][1]));
      Object.assign(nav, { r, cum, total: cum[cum.length - 1], last: 0, off: 0 });
      $("#routeArea").hidden = true;
      $("#navMsg").textContent = manual ? "Route recalculated from where you are." : "You left the route, so it was recalculated.";
    });
  }
  // Nearest point on the route: returns distance along the route and distance off it.
  function project(here) {
    const { r, cum } = nav, k = Math.cos(here.lat * Math.PI / 180) * 111320, m = 110540;
    let best = { off: Infinity, along: 0, i: 0 };
    const from = Math.max(0, nav.last - 30), to = Math.min(r.coords.length - 1, nav.last + 400);
    const scan = (a, b) => {
      for (let i = a; i < b; i++) {
        const [la1, lo1] = r.coords[i], [la2, lo2] = r.coords[i + 1];
        const ax = (lo1 - here.lon) * k, ay = (la1 - here.lat) * m, bx = (lo2 - here.lon) * k, by = (la2 - here.lat) * m;
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
        const d = Math.hypot(ax + t * dx, ay + t * dy);
        if (d < best.off) best = { off: d, along: cum[i] + t * (cum[i + 1] - cum[i]), i };
      }
    };
    scan(from, to);
    if (best.off > 60) scan(0, r.coords.length - 1);
    return best;
  }
  function onFix(p) {
    if (!nav) return;
    const here = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
    nav.here = here;
    showMe(here.lat, here.lon, here.acc);
    if (!map.getBounds().pad(-0.25).contains([here.lat, here.lon])) map.panTo([here.lat, here.lon]);
    const pr = project(here); nav.last = pr.i;
    const left = Math.max(0, nav.total - pr.along);
    const toEnd = haversine(here.lat, here.lon, pts.to.lat, pts.to.lon);
    if (toEnd < 30 || left < 25) {
      $("#navLeft").textContent = "You've arrived"; $("#navEta").textContent = pts.to.name;
      $("#navMsg").textContent = "Navigation stopped automatically. Your location is no longer being followed.";
      if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
      return;
    }
    const secs = nav.r.duration * (left / nav.total);
    $("#navLeft").textContent = fmtDist(left);
    $("#navEta").textContent = `${fmtTime(secs)} · arrive about ${clock(secs)}`;
    const limit = Math.max(40, Math.min(here.acc || 0, 80));
    nav.off = pr.off > limit ? nav.off + 1 : 0;
    if (nav.off >= 3 && Date.now() - nav.lastRecalc > 20000) { $("#navMsg").textContent = "You've left the route. Recalculating…"; recalc(false); }
    else if (nav.off) $("#navMsg").textContent = `About ${Math.round(pr.off)} m from the route.`;
    else $("#navMsg").textContent = `On route${here.acc ? ` · GPS accuracy about ${Math.round(here.acc)} m` : ""}.`;
  }

  /* ---------------- online / offline status ---------------- */
  async function savedTiles() { try { return (await (await caches.open(TILE_CACHE)).keys()).length; } catch { return null; } }
  async function updateStatus() {
    const chip = $("#mapNet");
    syncRoadsLayer();
    if (!navigator.onLine) {
      chip.dataset.state = "offline";
      chip.textContent = graph ? "OFFLINE MODE · routes and search on this device" : "OFFLINE MODE · offline Chennai not saved";
    } else if (failures.count > 3) {
      chip.dataset.state = "warn"; chip.textContent = "Online · some map tiles didn't load";
    } else {
      chip.dataset.state = "online";
      chip.textContent = graph ? "Online · offline Chennai saved" : "Online";
    }
    const n = await savedTiles();
    chip.title = n ? `${n.toLocaleString()} map tiles you viewed are saved for offline use.` : "Map tiles you view are saved for offline use.";
  }
  addEventListener("online", () => { updateStatus(); if (pts.from && pts.to && !nav) planRoutes(); });
  addEventListener("offline", () => { updateStatus(); if (pts.from && pts.to && !nav) planRoutes(); });
  map.on("moveend", () => setTimeout(updateStatus, 1500));

  // Keep the screen from showing the destination popup under the panel.
  document.addEventListener("click", (e) => { if (!root.contains(e.target)) sug.hidden = true; });

  // On phones the sheet covers the bottom of the map; keep the OpenStreetMap credit just above it.
  try { new ResizeObserver(() => root.style.setProperty("--sheet-h", `${$("#sheet").offsetHeight}px`)).observe($("#sheet")); } catch {}

  checkPack();
  updateStatus();

  return {
    refresh() { setTimeout(() => { map.invalidateSize(); updateStatus(); }, 60); },
    // Used by the dashboard's old "Find my way back" shortcut: destination = saved place.
    goSaved() {
      savedPlace = load(SAVED_KEY, null);
      if (savedPlace) setPoint("to", { lat: savedPlace.lat, lon: savedPlace.lng, name: "Saved place" });
      else toast("No saved place yet. Tap the map where home is, then “Save this spot”.");
    },
    _debug: { get graph() { return graph; }, pts, setPoint, planRoutes, get routes() { return routes; }, onFix: (lat, lon, acc = 10) => onFix({ coords: { latitude: lat, longitude: lon, accuracy: acc } }), startNav, stopNav, get nav() { return nav; } },
  };
}
