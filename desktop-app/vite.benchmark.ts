import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import path from "path";

export default defineConfig({
  plugins: [solid()],
  root: path.resolve(__dirname, "benchmark"),
  resolve: {
    alias: {
      "@tauri-apps/plugin-opener": path.resolve(__dirname, "benchmark/opener-mock.ts"),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
  },
});
