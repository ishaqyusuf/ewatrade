import { additionalFiles } from "@trigger.dev/build/extensions/core"
import { defineConfig } from "@trigger.dev/sdk/v3"
import { triggerProjectForConfigEnv } from "../../scripts/trigger-deploy-profile.mjs"
import { captureTerminalJobError } from "./src/observability/sentry"
import { jobEnvironmentSync } from "./trigger-sync"

export default defineConfig({
  project: triggerProjectForConfigEnv(process.env),
  runtime: "node-22",
  logLevel: "log",
  maxDuration: 60,
  onFailure: async ({ error, task }) => {
    await captureTerminalJobError(error, task)
  },
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
  build: {
    external: ["sharp", "libheif-js", "pdfjs-dist", "@napi-rs/canvas"],
    extensions: [
      additionalFiles({
        files: [
          "../catalog/src/photo-heic-worker.mjs",
          "./src/handlers/manual-receipt-pdf-worker.mjs",
        ],
      }),
      jobEnvironmentSync(process.env),
    ],
  },
  dirs: ["./src/tasks"],
})
