import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // GitHub Pages sirve la web en /memecoin-tracker/
  base: process.env.GITHUB_PAGES ? "/memecoin-tracker/" : "/",
  test: { include: ["tests/**/*.test.ts"] },
} as never);
