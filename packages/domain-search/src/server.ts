// Domain search service entry point: `bun run dev` / `bun run start`.
import packageJson from "../package.json"
import { DOMAIN_SEARCH_DEFAULT_PORT } from "./contract"
import { createDomainSearchHandler } from "./handler"

const env = process.env
const secret = env.DOMAIN_SEARCH_SERVICE_SECRET?.trim()

if (!secret) {
  console.error(
    "[domain-search] DOMAIN_SEARCH_SERVICE_SECRET is not set. Add it to the root .env (same value as the API).",
  )
  process.exit(1)
}

function positiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

const handler = createDomainSearchHandler({
  env,
  log: (line) => console.log(`[domain-search] ${line}`),
  providerTimeoutMs: positiveInt(env.DOMAIN_SEARCH_PROVIDER_TIMEOUT_MS, 2000),
  secret,
  version: packageJson.version,
  warmUp: true,
})

const server = Bun.serve({
  fetch: handler,
  hostname: env.DOMAIN_SEARCH_HOST?.trim() || "127.0.0.1",
  port: positiveInt(env.DOMAIN_SEARCH_PORT, DOMAIN_SEARCH_DEFAULT_PORT),
})

console.log(
  `[domain-search] v${packageJson.version} listening on http://${server.hostname}:${server.port}`,
)
