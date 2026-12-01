import { resolve } from "node:path";
import { defineConfig, type Connect, type Plugin } from "vite";

/** Old travel URLs and folder URLs without a trailing slash, mapped to their pages. */
const TRAVEL_REDIRECTS: Record<string, string> = {
  "/travel": "/travel/",
  "/travel/a": "/travel/a/",
  "/travel/b": "/travel/b/",
  "/travel/c": "/travel/c/",
  "/travel/v2": "/travel/b/",
  "/travel/v2/": "/travel/b/",
  "/travel/v3": "/travel/c/",
  "/travel/v3/": "/travel/c/",
};

/**
 * Without this, the dev/preview servers answer "/travel" (no slash) with the main site's
 * index.html, whose hash router then jumps to #home. Vercel gets the same map in vercel.json.
 */
function travelRedirects(): Plugin {
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    const [path, query] = (req.url ?? "").split("?");
    const to = TRAVEL_REDIRECTS[path];
    if (!to) return next();
    res.statusCode = 308;
    res.setHeader("Location", query ? `${to}?${query}` : to);
    res.end();
  };
  return {
    name: "travel-redirects",
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  };
}

export default defineConfig({
  base: "/",
  plugins: [travelRedirects()],
  build: {
    outDir: "dist",
    assetsDir: "assets",
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        travelHub: resolve(__dirname, "travel/index.html"),
        travelA: resolve(__dirname, "travel/a/index.html"),
        travelB: resolve(__dirname, "travel/b/index.html"),
        travelC: resolve(__dirname, "travel/c/index.html"),
      },
    },
  },
});
