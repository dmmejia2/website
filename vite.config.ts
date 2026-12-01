import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/",
  build: {
    outDir: "dist",
    assetsDir: "assets",
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        travel: resolve(__dirname, "travel/index.html"),
        travelJournal: resolve(__dirname, "travel/v2/index.html"),
        travelFusion: resolve(__dirname, "travel/v3/index.html"),
      },
    },
  },
});
