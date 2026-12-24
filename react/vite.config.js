import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/* Writes the names of the bundled files into the service worker, which is
   copied from public/ as it is and cannot know them. */
function listBundleInWorker() {
  return {
    name: "list-bundle-in-worker",
    apply: "build",
    writeBundle(options, bundle) {
      const worker = join(options.dir, "sw.js");
      const files = Object.keys(bundle).filter((name) => name !== "index.html").map((name) => "./" + name);
      const source = readFileSync(worker, "utf8");
      const filled = source.replace("const BUNDLE = [];", "const BUNDLE = " + JSON.stringify(files) + ";");

      if (filled === source) this.error("sw.js has no empty BUNDLE list to fill in");
      writeFileSync(worker, filled);
    }
  };
}

/* The Windows app has no service worker and no manifest, and its icon is in
   the program itself. */
function dropWebOnlyTags() {
  return {
    name: "drop-web-only-tags",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replace(/^\s*<link rel="(icon|apple-touch-icon|manifest)".*\r?\n/gm, "")
    }
  };
}

/* Cloudflare Pages: build command `npm run build`, output directory `dist`.
   Vite is here to compile JSX and split the views into their own chunks —
   the data still lives in localStorage, there is no backend. */
export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === "windows" ? dropWebOnlyTags() : listBundleInWorker()],
  publicDir: mode === "windows" ? false : "public",
  // style.css and tokens.css live one level up, shared with the plain build
  server: { fs: { allow: [".."] } },
  base: "./",
  build: {
    // `--mode windows` is the copy that goes inside the Windows app
    outDir: mode === "windows" ? "dist-windows" : "dist"
  }
}));
