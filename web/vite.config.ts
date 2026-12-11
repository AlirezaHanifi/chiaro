/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API runs separately (`chiaro serve --no-open`, port 8765) and Vite proxies
// to it; in production `npm run build` copies dist/ into the Python package, served by FastAPI.
declare const process: { env: Record<string, string | undefined> };
const api = process.env.CHIARO_API ?? "http://127.0.0.1:8765";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": api, "/stills": api },
  },
  // One bundle (~190 kB gzipped) served from localhost: splitting it would gain nothing here.
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 800 },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
