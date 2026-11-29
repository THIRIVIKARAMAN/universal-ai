// After `vite build`: list every file the app may need offline, for the service worker.
import fs from "node:fs";
import path from "node:path";

const dist = path.resolve("dist");
const files = [];
// Neural photo models are off in this build (src/config.js), so their engines aren't cached.
for (const dir of ["assets", "icons"]) {
  const full = path.join(dist, dir);
  if (!fs.existsSync(full)) continue;
  for (const f of fs.readdirSync(full)) if (!/^lab|jsep|LICENSE/.test(f) && !(dir === "assets" && /asyncify/.test(f))) files.push({ url: `/${dir}/${f}`, size: fs.statSync(path.join(full, f)).size });
}
// Small files are cached when the app installs; big ones (engines, models) right after, in the background.
const BIG = 400 * 1024;
const manifest = {
  core: files.filter((f) => f.size < BIG).map((f) => f.url),
  heavy: [
    ...files.filter((f) => f.size >= BIG).map((f) => f.url),
  ],
};
fs.writeFileSync(path.join(dist, "precache.json"), JSON.stringify(manifest, null, 1));
console.log(`precache: ${manifest.core.length} core files, ${manifest.heavy.length} heavy files`);
