import { build } from "esbuild";
import { mkdir, rm, copyFile, mkdtemp } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
await mkdir("dist", { recursive: true });
const dir = await mkdtemp("dist/test-");
try {
  await build({
    entryPoints: ["tests/pipeline.ts"],
    outfile: join(dir, "pipeline.mjs"),
    platform: "node",
    target: "node22",
    format: "esm",
    bundle: true,
    packages: "external",
    plugins: [
      {
        name: "embedded-postgres",
        setup(b) {
          b.onResolve({ filter: /^pg$/ }, () => ({
            path: resolve("tests/embedded-db.ts"),
          }));
        },
      },
    ],
  });
  await copyFile("src/server/schema.sql", join(dir, "schema.sql"));
  const child = spawnSync(process.execPath, [join(dir, "pipeline.mjs")], {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: "test-only",
      LLM_BASE_URL: "https://test.invalid/v1",
      LLM_API_KEY: "fixture-only",
    },
  });
  process.exitCode = child.status ?? 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
