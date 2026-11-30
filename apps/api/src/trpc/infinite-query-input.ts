/**
 * tRPC's TanStack infinite queries add `direction: "forward" | "backward"` to
 * every page request. Most paged inputs are strict objects, so an unknown
 * `direction` fails with `unrecognized_keys`. "forward" is the default page
 * order everywhere, so it is dropped before validation; "backward" is kept so
 * procedures that support it still receive it and others reject it loudly.
 */
export function stripForwardPageDirection(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw
  if (!("direction" in raw) || raw.direction !== "forward") return raw
  const { direction: _direction, ...rest } = raw as Record<string, unknown>
  return rest
}
