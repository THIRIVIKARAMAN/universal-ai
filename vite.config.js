import { defineConfig } from "vite";

// EXTRA_PHOTO_AI (see src/config.js): neural photo models that run outside Firebase AI Logic.
// Off for the hackathon build, so they are left out of the app entirely.
import { EXTRA_PHOTO_AI } from "./src/config.js";

export default defineConfig({
  define: { __EXTRA_PHOTO_AI__: JSON.stringify(EXTRA_PHOTO_AI) },
  build: {
    rollupOptions: {
      input: { main: "index.html", offlineTest: "offline-test.html" },
    },
  },
});
