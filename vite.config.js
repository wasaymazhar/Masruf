import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    // The Firestore chunk is deferred until sign-in; it is 169 KB compressed.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/firebase/firestore/")
            || id.includes("/node_modules/@firebase/firestore/")) return "firebase-firestore";
          if (id.includes("/node_modules/firebase/auth/")
            || id.includes("/node_modules/@firebase/auth/")) return "firebase-auth";
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "kharcha-service-worker-version",
      async writeBundle(options, bundle) {
        const outputDir = options.dir || resolve("dist");
        const serviceWorkerPath = resolve(outputDir, "sw.js");
        const source = await readFile(serviceWorkerPath, "utf8");
        const publicAssetContents = await Promise.all(
          ["manifest.json", "icon-192.png", "icon-512.png"]
            .map((file) => readFile(resolve(outputDir, file))),
        );
        const buildFiles = Object.keys(bundle).sort();
        const buildVersion = createHash("sha256")
          .update(buildFiles.join("\n"))
          .update(source)
          .update(Buffer.concat(publicAssetContents))
          .digest("hex")
          .slice(0, 12);
        const precache = JSON.stringify(buildFiles
          .filter((file) => /\.(?:css|js)$/.test(file))
          .map((file) => `./${file}`));
        const versionedWorker = source
          .replace("/* __BUILD_ASSETS__ */", `...${precache}`)
          .replaceAll("__BUILD_VERSION__", buildVersion);
        await writeFile(serviceWorkerPath, versionedWorker);
      },
    },
  ],
});
