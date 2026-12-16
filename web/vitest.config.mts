import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` exists to throw when a server module is pulled into the browser bundle.
      // Under Vitest there is no bundle and no browser, so it is stubbed out — otherwise no
      // module under src/server could be unit-tested at all.
      "server-only": fileURLToPath(new URL("./src/test/server-only.stub.ts", import.meta.url)),
    },
  },
  test: { include: ["src/**/*.test.ts"] },
});
