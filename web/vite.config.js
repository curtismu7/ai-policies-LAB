import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev: the API runs on PORT (default 7500, npm start) and Vite on VITE_PORT (default 7501). /api is proxied, so the browser only ever
// talks to one origin (same-origin writes). Ports stay inside 7500-7549.
const api = { target: `http://127.0.0.1:${Number(process.env.PORT) || 7500}` };

export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1", port: Number(process.env.VITE_PORT) || 7501, strictPort: true, proxy: { "/api": api } },
  resolve: process.env.AIP_RECORDING_PROBE === "1" ? { alias: { "/src/main.jsx": "/src/testRecording.jsx" } } : {},
  // Goldens always test the lab's made-up run; a reviewed recording is exercised by its own explicit fixture suite.
  test: { environment: "jsdom", globals: true, setupFiles: "./src/testSetup.js", testTimeout: 30000, fileParallelism: false, exclude: ["**/*.test.mjs"], env: { MOCK_RECORDINGS: "off" } },
});
