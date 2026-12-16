/** Additive QA display metadata; older servers may omit it. Services are a subset. */
export type QaProfileCounts = {
  catalogItems: number | null
  services: number | null
  orders: number | null
}

export type QaProfile = {
  business: { id: string; name: string; slug?: string; type?: string }
  identity: { id: string; email: string; name: string }
  membership: { role: string }
  store: { id: string; name: string }
  profileReference: string
  counts?: QaProfileCounts
}

export function qaProfileKey(profile: QaProfile) {
  return JSON.stringify([
    profile.business.id,
    profile.identity.id,
    profile.store.id,
    profile.membership.role,
  ])
}

export function qaProfileLabel(profile: QaProfile) {
  return [
    profile.identity.email,
    profile.business.name,
    ...(profile.store.name !== profile.business.name
      ? [profile.store.name]
      : []),
    profile.membership.role,
  ].join(" · ")
}

/** Avoid showing an email when an older profile uses it as the name fallback. */
export function qaProfileDisplayName(profile: QaProfile) {
  const name = profile.identity.name.trim()
  return name && !name.includes("@")
    ? name
    : `Tester ${profile.identity.id.slice(-6)}`
}

export function filterQaProfiles<T extends QaProfile>(
  profiles: T[],
  search: string,
): T[] {
  const query = search.trim().toLowerCase()
  if (!query) return profiles
  return profiles.filter((profile) =>
    [
      profile.business.name,
      profile.business.slug ?? "",
      profile.store.name,
      profile.identity.email,
      profile.identity.name,
      profile.membership.role,
    ].some((value) => value.toLowerCase().includes(query)),
  )
}

/** Group by identity, never name; retain each exact Store/user/role selection. */
export function groupQaProfiles<T extends QaProfile>(profiles: T[]) {
  const groups = new Map<string, { business: T["business"]; profiles: T[] }>()
  for (const profile of profiles) {
    let group = groups.get(profile.business.id)
    if (!group) {
      group = { business: profile.business, profiles: [] }
      groups.set(profile.business.id, group)
    }
    group.profiles.push(profile)
  }
  return [...groups.values()]
}

/** Label distinct businesses with the same display name, even during search. */
export function qaBusinessNameIdentifiers(
  businesses: readonly QaProfile["business"][],
) {
  const byName = new Map<string, Set<string>>()
  for (const { id, name } of businesses) {
    const key = name.trim().toLowerCase()
    const ids = byName.get(key) ?? new Set<string>()
    ids.add(id)
    byName.set(key, ids)
  }

  const identifiers = new Map<string, string>()
  for (const ids of byName.values()) {
    if (ids.size < 2) continue
    const businessIds = [...ids]
    const maxLength = Math.max(...businessIds.map((id) => id.length))
    let width = 4
    let labels = businessIds.map((id) => id.slice(-width).toUpperCase())
    while (new Set(labels).size < ids.size && width < maxLength) {
      width += 1
      labels = businessIds.map((id) => id.slice(-width).toUpperCase())
    }
    if (new Set(labels).size < ids.size) labels = businessIds
    businessIds.forEach((id, index) => identifiers.set(id, labels[index] ?? id))
  }
  return identifiers
}

export function formatQaCount(value: number | null | undefined) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value.toLocaleString("en-US")
    : "—"
}

/** Catalog totals are tenant-wide. Each listed Store contributes orders once,
 * regardless of how many QA accounts have access to it. */
export function qaBusinessSummary(profiles: readonly QaProfile[]) {
  const stores = new Map<string, number | null>()
  for (const profile of profiles) {
    stores.set(profile.store.id, profile.counts?.orders ?? null)
  }
  let orders: number | null = 0
  for (const value of stores.values()) {
    if (value === null) {
      orders = null
      break
    }
    orders += value
  }
  const first = profiles[0]
  const type = first?.business.type
  return {
    type: type ? type.charAt(0) + type.slice(1).toLowerCase() : null,
    orders: first ? orders : null,
    items: first?.counts?.catalogItems ?? null,
    services: first?.counts?.services ?? null,
  }
}
