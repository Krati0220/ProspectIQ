import { build } from "esbuild";
import { mkdir, copyFile, rm } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist/web", { recursive: true });
await Promise.all([
  build({
    entryPoints: ["src/web/app.tsx"],
    bundle: true,
    minify: true,
    target: "es2022",
    outfile: "dist/web/app.js",
    define: { "process.env.NODE_ENV": '"production"' },
  }),
  build({
    entryPoints: ["src/server/main.ts"],
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    target: "node22",
    outfile: "dist/server.mjs",
  }),
  copyFile("src/web/index.html", "dist/web/index.html"),
  copyFile("src/server/schema.sql", "dist/schema.sql"),
]);
