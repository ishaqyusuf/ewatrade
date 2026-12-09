#!/usr/bin/env bash
# Saves the keys the domain search service needs for .com.ng names to a local
# env file (default: the repo's root .env, which the service reads), then
# checks each one with a free, read-only call.
#
#   bash scripts/setup-domain-search-keys.sh            # writes .env
#   bash scripts/setup-domain-search-keys.sh .env.local
#   SETUP_SKIP_CHECK=1 bash scripts/setup-domain-search-keys.sh
#
# - Dynadot: dynadot.com → Tools → API (enable API access, copy the API key).
#   The fallback when NiRA's RDAP is down.
# - GO54: panel.whogohost.com → Domain Reseller → Integrations. Prices come
#   from its price list. You can copy these from another env file instead of
#   pasting them again (e.g. HalalVest's .env.production).
# Keys are read without echo and never printed. Nothing is bought.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${1:-.env}"
case "$ENV_FILE" in /*) ;; *) ENV_FILE="$ROOT/$ENV_FILE" ;; esac
GO54_DEFAULT_URL="https://whogohost.com/host/modules/addons/DomainsReseller/api/index.php"

trim() { printf '%s' "$1" | tr -d '[:space:]'; }
read_env() { # read_env FILE KEY
  [[ -f "$1" ]] || return 0
  grep -E "^$2=" "$1" | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'
}

echo "Domain search keys → $ENV_FILE"
echo

# Dynadot
read -r -s -p "Dynadot API key (hidden, paste and press Enter; blank = keep current): " DYNADOT_KEY
echo
DYNADOT_KEY="$(trim "$DYNADOT_KEY")"

# GO54
GO54_EMAIL="" GO54_KEY="" GO54_URL=""
read -r -p "Copy GO54 values from another env file? Path, or Enter to type them: " GO54_SOURCE
if [[ -n "$GO54_SOURCE" ]]; then
  GO54_SOURCE="${GO54_SOURCE/#\~/$HOME}"
  if [[ ! -f "$GO54_SOURCE" ]]; then
    echo "No file at $GO54_SOURCE. Nothing was saved." >&2
    exit 1
  fi
  GO54_EMAIL="$(trim "$(read_env "$GO54_SOURCE" GO54_API_USERNAME)")"
  GO54_KEY="$(trim "$(read_env "$GO54_SOURCE" GO54_API_KEY)")"
  GO54_URL="$(trim "$(read_env "$GO54_SOURCE" GO54_API_BASE_URL)")"
  if [[ -z "$GO54_EMAIL" || -z "$GO54_KEY" ]]; then
    echo "$GO54_SOURCE has no GO54_API_USERNAME / GO54_API_KEY. Nothing was saved." >&2
    exit 1
  fi
  echo "Found GO54 values for $GO54_EMAIL."
else
  read -r -p "GO54 API email address (blank = keep current): " GO54_EMAIL
  GO54_EMAIL="$(trim "$GO54_EMAIL")"
  if [[ -n "$GO54_EMAIL" ]]; then
    read -r -s -p "GO54 API key (hidden): " GO54_KEY
    echo
    GO54_KEY="$(trim "$GO54_KEY")"
    if [[ -z "$GO54_KEY" ]]; then
      echo "A GO54 email needs its key. Nothing was saved." >&2
      exit 1
    fi
  fi
fi
if [[ -n "$GO54_EMAIL" ]]; then
  GO54_URL="${GO54_URL:-$GO54_DEFAULT_URL}"
fi

if [[ -z "$DYNADOT_KEY" && -z "$GO54_EMAIL" ]]; then
  echo "Nothing entered. Nothing was saved."
  exit 0
fi

# Write: replace only the keys being set, keep everything else.
touch "$ENV_FILE"
chmod 600 "$ENV_FILE"
KEYS=()
[[ -n "$DYNADOT_KEY" ]] && KEYS+=(DYNADOT_API_KEY)
[[ -n "$GO54_EMAIL" ]] && KEYS+=(GO54_API_USERNAME GO54_API_KEY GO54_API_BASE_URL)
PATTERN="^($(IFS='|'; echo "${KEYS[*]}"))="
TMP="$(mktemp)"
grep -v -E "$PATTERN" "$ENV_FILE" >"$TMP" || true
{
  cat "$TMP"
  [[ -s "$TMP" && "$(tail -c1 "$TMP")" != "" ]] && echo
  [[ -n "$DYNADOT_KEY" ]] && echo "DYNADOT_API_KEY=$DYNADOT_KEY"
  if [[ -n "$GO54_EMAIL" ]]; then
    echo "GO54_API_USERNAME=$GO54_EMAIL"
    echo "GO54_API_KEY=$GO54_KEY"
    echo "GO54_API_BASE_URL=$GO54_URL"
  fi
} >"$ENV_FILE"
rm -f "$TMP"
echo "Saved: ${KEYS[*]}"

if [[ -z "$(read_env "$ENV_FILE" DOMAIN_SEARCH_SERVICE_SECRET)" ]]; then
  echo "Note: DOMAIN_SEARCH_SERVICE_SECRET is not in $ENV_FILE. The service won't"
  echo "      start without it; use the same value as DOMAIN_SEARCH_SERVICE_SECRET"
  echo "      in the apps that call it (EwaTrade API, HalalVest)."
fi

if [[ "${SETUP_SKIP_CHECK:-}" == "1" ]]; then
  echo "Skipped the checks."
  exit 0
fi

echo
echo "Checking (free, read-only calls)…"
cd "$ROOT"
bun --env-file="$ENV_FILE" -e '
import {
  createDomainAvailabilityChecker,
  Go54DomainProvider,
} from "./packages/domains/src/index.ts"
const env = process.env
const hide = (text) =>
  [env.DYNADOT_API_KEY, env.GO54_API_KEY]
    .filter(Boolean)
    .reduce((out, key) => out.split(key).join("[key]"), String(text))
let failed = false

if (env.DYNADOT_API_KEY?.trim()) {
  // Force the Dynadot step: no DNS answer, RDAP unreachable.
  const viaDynadot = createDomainAvailabilityChecker({
    dynadotApiKey: env.DYNADOT_API_KEY,
    dynadotBaseUrl: env.DYNADOT_API_BASE_URL,
    dynadotTimeoutMs: 8000,
    fetch: (input, init) =>
      String(input).includes("rdap")
        ? Promise.reject(new Error("skipped"))
        : fetch(input, init),
    resolveNs: () => Promise.reject(new Error("skipped")),
  })
  try {
    const result = await viaDynadot("jumia.com.ng")
    console.log(`✅ Dynadot answered: jumia.com.ng is ${result.available ? "free" : "taken"}.`)
  } catch (error) {
    failed = true
    console.error(`❌ Dynadot check failed: ${hide(error?.message ?? error)}`)
  }
} else {
  console.log("– Dynadot: no key set, skipped.")
}

if (env.GO54_API_USERNAME?.trim() && env.GO54_API_KEY?.trim()) {
  const go54 = new Go54DomainProvider({
    apiKey: env.GO54_API_KEY.trim(),
    baseUrl: env.GO54_API_BASE_URL,
    username: env.GO54_API_USERNAME.trim(),
  })
  try {
    const price = (await go54.getTldPricing()).get("com.ng")
    if (!price) throw new Error("no NGN price for .com.ng")
    const naira = (minor) => `₦${(minor / 100).toLocaleString("en-NG")}`
    console.log(
      `✅ GO54 answered: .com.ng costs ${naira(price.registration.amountMinor)}` +
        (price.renewal ? `, renews at ${naira(price.renewal.amountMinor)}.` : "."),
    )
  } catch (error) {
    failed = true
    console.error(`❌ GO54 check failed: ${hide(error?.message ?? error)}`)
  }
} else {
  console.log("– GO54: no credentials set, skipped.")
}

process.exit(failed ? 1 : 0)
'
echo "Done. Restart the domain search service so it picks up the keys."
