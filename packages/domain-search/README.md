# @ewatrade/domain-search

A small HTTP service that answers "is this `.com.ng` / `.com` name free, and
what does the registrar charge?". It also ships the signed client the API uses
to call it. It runs on the owner's Mac for now; the API reaches it through a
tunnel. Moving it to dedicated hosting later only changes one URL.

```
visitor ─▶ marketing site ─▶ ewatrade-api ──(signed HTTPS, 2.5 s)──▶ tunnel ─▶ Mac :4610
                                   │                                              │
                       offline? say so, let the visitor                GO54 (.com.ng)
                       continue; re-check before payment               Openprovider (.com)
```

`.com.ng` availability does not come from GO54: its API refuses
`/domains/lookup` outside WHMCS ("Action is not allowed"). For those names the
service asks, in order, DNS (nameservers → taken; via 1.1.1.1/8.8.8.8), NiRA's
RDAP (`rdap.nic.net.ng`, 200 taken / 404 free; skipped for 60 s after a
failure) and Dynadot's API3 `search` (`DYNADOT_API_KEY`). DNS and RDAP run
together, so the worst case stays inside the 2 s provider limit. Prices come
from GO54's `GET /tlds/pricing` (NGN rows), loaded at start-up and refreshed
hourly in the background. If no source answers, the name is reported as a
`provider_error`, never guessed. See `@ewatrade/domains` `availability.ts`.

Plan and contract: `.brain/plans/2026-12-05-feature-domain-first-signup.md`.

## What's in the package

| Export | Use |
| --- | --- |
| `@ewatrade/domain-search` | Shared types, paths, `signDomainSearchRequest`, `verifyDomainSearchSignature`. Node/Vercel-safe. |
| `@ewatrade/domain-search/client` | `createDomainSearchClient({ baseUrl, secret, timeoutMs = 2500, fetch? })`. Node/Vercel-safe. |
| `@ewatrade/domain-search/handler` | `createDomainSearchHandler(options)`: the runtime-neutral `Request → Response` handler. |
| `src/server.ts` | `Bun.serve` entry (`bun run dev` / `start`). |

### HTTP

Every request carries `x-ewatrade-timestamp` (unix ms) and
`x-ewatrade-signature` = hex HMAC-SHA256(secret,
`${timestamp}.${METHOD}.${path}.${rawBody}`), where `path` is the route
(`/v1/health`, `/v1/check`) even when the service sits under a path prefix.
Skew over 60 s or a bad signature → `401`.

- `GET /v1/health` → `{ ok: true, version, providers: { GO54, OPENPROVIDER } }`,
  each `"ready" | "unconfigured" | "failing"`. It does not call registrars:
  `unconfigured` means credentials are missing; `failing` means the last call to
  that registrar failed in the past 5 minutes.
- `POST /v1/check` `{ requestId, domains }` (1–6 `.com` / `.com.ng` names; they
  are normalized and de-duplicated) → `{ requestId, checkedAt, results }`. Each
  result is a `DomainAvailability` (provider cost, not retail) or
  `{ domain, error: { code, message } }` with code `provider_error`,
  `provider_timeout` or `provider_unconfigured`. Invalid input → `400`.

Behaviour: successful answers are cached 60 s per name (errors are not cached),
concurrent checks of the same name share one registrar call, each registrar gets
at most 2 calls at a time, and each call is cut off after 2 s so the API's 2.5 s
client timeout still gets an answer for the other ending. The service logs
status lines only, never names or credentials.

### Client

```ts
import { createDomainSearchClient } from "@ewatrade/domain-search/client"

// One per process, so the offline memory works.
const domainSearch = createDomainSearchClient({
  baseUrl: process.env.DOMAIN_SEARCH_SERVICE_URL,
  secret: process.env.DOMAIN_SEARCH_SERVICE_SECRET,
})

const outcome = await domainSearch.check(["shop.com.ng", "shop.com"])
if (outcome.status === "offline") {
  // reason: unconfigured | timeout | unreachable | unauthorized | bad_response
}
```

An offline answer (`timeout`, `unreachable`, `unauthorized`, a 5xx or a garbled
body) is remembered for 30 s, so later searches answer at once instead of
waiting for another timeout. A `400` is reported as `bad_response` but not
remembered, because it is the caller's input, not an outage. A missing URL or
secret returns `unconfigured` without any network call.

## Environment

| Variable | Where | Notes |
| --- | --- | --- |
| `DOMAIN_SEARCH_SERVICE_SECRET` | service **and** API | Same value on both. `openssl rand -hex 32`. The service will not start without it. |
| `DOMAIN_SEARCH_SERVICE_URL` | API (Vercel `ewatrade-api`, and local `.env`) | Public base URL of the tunnel, e.g. `https://domain-search.example.com`. Empty → search reports `offline/unconfigured`. |
| `GO54_API_USERNAME`, `GO54_API_KEY`, `GO54_API_BASE_URL` | service | Same names as `@ewatrade/domains`. Missing → `.com.ng` names return `provider_unconfigured`. |
| `OPENPROVIDER_API_USERNAME`, `OPENPROVIDER_API_PASSWORD`, `OPENPROVIDER_API_BASE_URL` | service | Same for `.com`. |
| `DYNADOT_API_KEY`, `DYNADOT_API_BASE_URL` | service | Dynadot API3 key: the `.com.ng` fallback when NiRA's RDAP is down. Missing → those names return `provider_error` while NiRA is down. Dynadot marks API3 as legacy; swap to its REST API once that documents search. |
| `DOMAIN_SEARCH_HOST` | service | Default `127.0.0.1` (only the tunnel connector needs to reach it). |
| `DOMAIN_SEARCH_PORT` | service | Default `4610`. |
| `DOMAIN_SEARCH_PROVIDER_TIMEOUT_MS` | service | Default `2000`. Keep it below the client timeout. |

`bun run dev` / `start` load the root `.env` files through
`scripts/with-workspace-env.mjs`, like the other workspace services, so put the
service-side values in the root `.env`.

Registrar credentials then live only on the Mac (and later the host), not in
Vercel, for search. The API still needs them for registration until that also
moves.

## Run it on the Mac

```bash
bun run domain-search:dev     # watch mode, from the repo root
bun run domain-search:start   # no watch, for the long-running copy
```

It prints `listening on http://127.0.0.1:4610`. Check it with the client (any
`bun` script) or with the tests: `cd packages/domain-search && bun test`.

To keep it running after logout or a reboot, run `start` under `launchd`
(a `~/Library/LaunchAgents/com.ewatrade.domain-search.plist` with
`ProgramArguments` = `bun run domain-search:start`, `WorkingDirectory` = the repo,
`KeepAlive` = true). A sleeping Mac is simply "offline": the API answers
straight away and the visitor can continue; the name is checked again before
payment. If you want fewer offline periods, stop the Mac sleeping on power
(System Settings → Energy) or run `caffeinate -s` alongside.

## Expose it to the API: use a named Cloudflare Tunnel

The API runs on Vercel, so it needs a public HTTPS URL that does not change.

**Recommended: a named Cloudflare Tunnel** on a hostname in a zone you control
(for example `domain-search.<your-domain>`):

- The URL is stable across restarts and network changes, so
  `DOMAIN_SEARCH_SERVICE_URL` is set once in Vercel.
- The connector (`cloudflared`) makes outbound connections only: no port
  forwarding, no router changes, no exposed home IP.
- It is free, runs as a macOS service (`sudo cloudflared service install`), and
  reconnects by itself after sleep or Wi-Fi changes.
- TLS terminates at Cloudflare, close to Vercel, which keeps the round trip
  well inside 2.5 s.
- Later, add a Cloudflare Access service token or WAF rule if you want a second
  lock on top of the HMAC signature (not required).

Setup outline (owner runs these; they need the Cloudflare account):

```bash
brew install cloudflared
cloudflared tunnel login
cloudflared tunnel create ewatrade-domain-search
cloudflared tunnel route dns ewatrade-domain-search domain-search.<your-domain>
```

`~/.cloudflared/config.yml`:

```yaml
tunnel: ewatrade-domain-search
credentials-file: /Users/<you>/.cloudflared/<tunnel-id>.json
ingress:
  - hostname: domain-search.<your-domain>
    service: http://127.0.0.1:4610
  - service: http_status:404
```

Then `sudo cloudflared service install` (or `cloudflared tunnel run
ewatrade-domain-search` to try it), and set in Vercel `ewatrade-api`:
`DOMAIN_SEARCH_SERVICE_URL=https://domain-search.<your-domain>` and the same
`DOMAIN_SEARCH_SERVICE_SECRET` as the Mac.

Alternatives, if Cloudflare is not an option:

- **ngrok with its free static domain** (already installed on this Mac):
  `ngrok http --url=<your-static>.ngrok-free.app 4610`. Stable URL, but the free
  plan has request limits and an interstitial for browsers (the API is not a
  browser, so that one does not matter).
- **Tailscale Funnel**: stable `*.ts.net` URL, also outbound-only.
- Not suitable: Cloudflare quick tunnels (`trycloudflare.com`) and free ngrok
  without a static domain, because the URL changes every run.

## Move to dedicated hosting later

Nothing in the API changes except `DOMAIN_SEARCH_SERVICE_URL`:

1. Run `bun src/server.ts` (or the `start` script) on any host with Bun: a small
   VM, Fly.io, Railway, Render. Set `DOMAIN_SEARCH_HOST=0.0.0.0` there and the
   same env vars.
2. Put it behind HTTPS. A path prefix is fine (`https://host/domain-search`):
   the service matches routes by suffix and signatures use the route path.
3. Change `DOMAIN_SEARCH_SERVICE_URL` in Vercel, redeploy the API, and stop the
   Mac copy and tunnel.

If a registrar ever needs a fixed source IP for its API, dedicated hosting with
a static egress IP is the time to move.

## Tests

```bash
cd packages/domain-search
bun test          # signing, skew, every offline reason, handler with fake registrars, client ↔ Bun.serve
bun run typecheck
```
