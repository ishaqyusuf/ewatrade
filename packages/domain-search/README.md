# @ewatrade/domain-search

EwaTrade's hosted API and domain recheck jobs use
`createDomainLookup` from `@ewatrade/domain-search/lookup`. The HTTP client
and handler remain available for the legacy Mac service during rollout.

Direct lookups need `GO54_API_USERNAME`, `GO54_API_KEY`,
`OPENPROVIDER_API_USERNAME` and `OPENPROVIDER_API_PASSWORD` in the API and
job environments. GO54 supplies .com.ng prices and registration. Lookups use
DNS and NiRA first, then Openprovider and optionally Dynadot. Openprovider
supplies .com availability, pricing and registration. A lookup with no
verdict returns an error. Successful results are cached for one minute, and
concurrent checks for the same domain share a provider call.

## Legacy signed HTTP service

The optional launcher still binds to `127.0.0.1:4610` by default. It uses the
same registrar settings and requires `DOMAIN_SEARCH_SERVICE_SECRET`.

```bash
bun run domain-search:start
```

Its signed endpoints are `GET /v1/health` and `POST /v1/check`. Requests
must include `x-ewatrade-timestamp` as Unix milliseconds and
`x-ewatrade-signature` as the hex HMAC-SHA256 of
`${timestamp}.${METHOD}.${path}.${rawBody}`. The HTTP client is available as
`@ewatrade/domain-search/client`.

The hosted API and jobs do not require a URL or secret for this service.
Retire its LaunchAgent after hosted acceptance checks pass.
