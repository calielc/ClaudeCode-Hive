import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";

const alias = { "@shared": resolve("src/shared") };

/**
 * The dev server needs inline scripts and a web socket for hot reload, so `index.html` allows them. The built app has
 * neither, so the build makes the policy strict. The build stops when the text of the policy changed and no longer
 * matches, so the policy never stays loose by mistake.
 */
const strictPolicy: Plugin = {
  name: "hive-strict-csp",
  apply: "build",
  transformIndexHtml(html) {
    const loose = [
      "script-src 'self' 'unsafe-inline'",
      "connect-src 'self' ws:",
    ];
    if (!loose.every((part) => html.includes(part))) {
      throw new Error(
        "index.html no longer has the policy that the build tightens.",
      );
    }
    return html
      .replace(loose[0] as string, "script-src 'self'")
      .replace(loose[1] as string, "connect-src 'self'");
  },
};

export default defineConfig({
  main: {
    resolve: { alias },
    build: { rollupOptions: { input: resolve("src/main/index.ts") } },
  },
  preload: {
    resolve: { alias },
    build: { rollupOptions: { input: resolve("src/preload/index.ts") } },
  },
  renderer: {
    root: resolve("src/renderer"),
    resolve: { alias },
    plugins: [react(), strictPolicy],
    build: { rollupOptions: { input: resolve("src/renderer/index.html") } },
  },
});
