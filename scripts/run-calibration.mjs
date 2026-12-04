import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
await mkdir("dist", { recursive: true });
await build({
  entryPoints: ["scripts/calibrate.ts"],
  outfile: "dist/calibrate.mjs",
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node22",
});
try {
  const result = spawnSync(
    process.execPath,
    ["--env-file-if-exists=.env", "--env-file-if-exists=.env.local", "dist/calibrate.mjs"],
    { stdio: "inherit" },
  );
  process.exitCode = result.status ?? 1;
} finally {
  await rm("dist/calibrate.mjs", { force: true });
}
