import { init, pool } from "./db";
import { app } from "./api";
import { startWorkers } from "./worker";
await init();
const server = app.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () =>
  console.log("ProspectIQ ready on port " + (process.env.PORT || 3000)),
);
const stop = startWorkers();
process.on("SIGTERM", () => {
  stop();
  server.close(() => {
    void pool.end().then(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 10000).unref();
});
