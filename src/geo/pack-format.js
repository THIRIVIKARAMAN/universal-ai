// The offline Chennai pack: one binary file holding a routing graph, road shapes and a place list.
// Layout (little-endian):
//   "UAMP" | u32 version | u32 J (junctions) | u32 E (edges) | u32 G (shape points) | u32 placesBytes | u32 metaBytes
//   Int32 jLat[J], jLon[J]          (degrees x 1e6)
//   Uint32 from[E], to[E], gStart[E]
//   Float32 len[E]                  (metres)
//   Uint16 gLen[E]
//   Uint8 cls[E], flags[E]          (flags: 1 car forward, 2 car backward, 4 walking allowed)
//   Int32 gLat[G], gLon[G]
//   UTF-8 JSON places [[name, lat, lon, kind], ...]
//   UTF-8 JSON meta {coverage, built, osmTimestamp, licence}

export const PACK_VERSION = 1;

// Coverage box of the offline pack: Chennai city and its inner suburbs
// (roughly Ennore-Manali to Tambaram-Sholinganallur, Poonamallee to the coast).
export const COVERAGE = { south: 12.9, west: 80.1, north: 13.15, east: 80.31 };

// Road classes in the pack. Speeds are assumptions for an estimate; there is no live traffic.
export const CLASS_CODES = {
  motorway: 0, trunk: 1, primary: 2, secondary: 3, tertiary: 4, unclassified: 5, residential: 6,
  living_street: 7, motorway_link: 8, trunk_link: 9, primary_link: 10, secondary_link: 11,
  tertiary_link: 12, pedestrian: 13, road: 14,
};
// km/h for driving, by class code
export const DRIVE_KMH = [60, 45, 35, 30, 25, 20, 18, 10, 40, 35, 30, 25, 20, 5, 18];
export const WALK_KMH = 4.8;

export function encodePack({ jLat, jLon, edges, gLat, gLon, places, osmTimestamp = "" }) {
  const J = jLat.length, E = edges.from.length, G = gLat.length;
  const enc = new TextEncoder();
  const placesBytes = enc.encode(JSON.stringify(places));
  const metaBytes = enc.encode(JSON.stringify({
    coverage: COVERAGE, built: new Date().toISOString(), osmTimestamp,
    licence: "Map data © OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)",
  }));
  const header = 4 + 6 * 4;
  const size = header + J * 8 + E * (4 * 3 + 4 + 2 + 2) + G * 8 + placesBytes.length + metaBytes.length + 8;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  [85, 65, 77, 80].forEach((c, i) => dv.setUint8(i, c)); // "UAMP"
  [PACK_VERSION, J, E, G, placesBytes.length, metaBytes.length].forEach((v, i) => dv.setUint32(4 + i * 4, v, true));
  let o = header;
  const put = (Type, arr, map = (x) => x) => {
    const a = new Type(buf, o, arr.length);
    for (let i = 0; i < arr.length; i++) a[i] = map(arr[i]);
    o += arr.length * Type.BYTES_PER_ELEMENT;
  };
  const e6 = (x) => Math.round(x * 1e6);
  put(Int32Array, jLat, e6); put(Int32Array, jLon, e6);
  put(Uint32Array, edges.from); put(Uint32Array, edges.to); put(Uint32Array, edges.gStart);
  put(Float32Array, edges.len);
  put(Uint16Array, edges.gLen);
  put(Uint8Array, edges.cls); put(Uint8Array, edges.flags);
  o = align4(o);
  put(Int32Array, gLat, e6); put(Int32Array, gLon, e6);
  new Uint8Array(buf, o, placesBytes.length).set(placesBytes); o += placesBytes.length;
  new Uint8Array(buf, o, metaBytes.length).set(metaBytes); o += metaBytes.length;
  return buf.slice(0, o);
}

const align4 = (o) => (o + 3) & ~3;

export function decodePack(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== "UAMP") throw new Error("This isn't an offline map pack.");
  const [version, J, E, G, pb, mb] = [0, 1, 2, 3, 4, 5].map((i) => dv.getUint32(4 + i * 4, true));
  if (version !== PACK_VERSION) throw new Error("The offline map pack is from an older version. Download it again.");
  let o = 28;
  const take = (Type, n) => { const a = new Type(buf, o, n); o += n * Type.BYTES_PER_ELEMENT; return a; };
  const jLat = take(Int32Array, J), jLon = take(Int32Array, J);
  const from = take(Uint32Array, E), to = take(Uint32Array, E), gStart = take(Uint32Array, E);
  const len = take(Float32Array, E);
  const gLen = take(Uint16Array, E);
  const cls = take(Uint8Array, E), flags = take(Uint8Array, E);
  o = align4(o);
  const gLat = take(Int32Array, G), gLon = take(Int32Array, G);
  const dec = new TextDecoder();
  const places = JSON.parse(dec.decode(new Uint8Array(buf, o, pb))); o += pb;
  const meta = JSON.parse(dec.decode(new Uint8Array(buf, o, mb)));
  return { J, E, G, jLat, jLon, from, to, gStart, len, gLen, cls, flags, gLat, gLon, places, meta, bytes: buf.byteLength };
}
