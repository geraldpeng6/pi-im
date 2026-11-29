import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: { alias: { "@app": path.resolve(__dirname, "src"), "@": path.resolve(__dirname, ".") } },
  server: { port: 5173, proxy: { "/v1": "http://127.0.0.1:8791" } },
  build: { outDir: "dist", sourcemap: false },
});
