import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative paths, so the build runs at an origin's root or in a folder of it
  // (spec/platform.md, "Hosting and keys", "Any path works").
  base: "./",
  plugins: [react()],
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
