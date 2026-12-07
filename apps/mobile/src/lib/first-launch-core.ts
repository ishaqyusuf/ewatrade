import type { ShopHandoffCheck } from "./shop-handoff-core"

/**
 * First-launch routing, pure part. Runs only when the start route would send
 * someone to the login screen (no session, no guest chat, no pending signup):
 *
 * - a returning user (signed in before on this install) or someone who already
 *   saw the welcome steps goes straight to login;
 * - otherwise the splash runs the install handoff check: a shop this install
 *   came from (Play Install Referrer, or fingerprint candidates to confirm)
 *   opens "Continue at <Shop>?" and the welcome steps are skipped;
 * - anyone else sees the four welcome steps once, then login.
 *
 * Deep and universal links never reach the start route, so they never see the
 * steps either (`+native-intent` also marks the steps seen for them).
 */
export type FirstLaunchRoute =
  | { kind: "login" }
  | { kind: "welcome" }
  | { kind: "shop"; handoff: ShopHandoffWithShop }

export type ShopHandoffWithShop = Extract<
  ShopHandoffCheck,
  { kind: "shop" } | { kind: "candidates" }
>

export type FirstLaunchDeps = {
  /** Signed in at least once on this install (login marks onboarding done). */
  returningUser: boolean
  /** Welcome steps already shown on this install. */
  welcomeSeen(): Promise<boolean>
  /** The H1 helper (`checkShopHandoffOnFirstLaunch`). Never navigates. */
  checkShopHandoff(): Promise<ShopHandoffCheck>
  /** The splash never waits longer than this for the handoff check. */
  handoffTimeoutMs?: number
}

export const FIRST_LAUNCH_HANDOFF_TIMEOUT_MS = 3500

export function shopHandoffRoute(
  check: ShopHandoffCheck | null,
): ShopHandoffWithShop | null {
  if (!check) return null
  if (check.kind === "shop") return check
  if (check.kind === "candidates" && check.candidates.length > 0) return check
  return null
}

export async function resolveFirstLaunchRoute(
  deps: FirstLaunchDeps,
): Promise<FirstLaunchRoute> {
  if (deps.returningUser) return { kind: "login" }
  let seen: boolean
  try {
    seen = await deps.welcomeSeen()
  } catch {
    // Unreadable storage: never trap anyone in the steps.
    seen = true
  }
  if (seen) return { kind: "login" }

  const check = await withTimeout(
    deps.checkShopHandoff().catch(() => null),
    deps.handoffTimeoutMs ?? FIRST_LAUNCH_HANDOFF_TIMEOUT_MS,
  )
  const handoff = shopHandoffRoute(check)
  return handoff ? { kind: "shop", handoff } : { kind: "welcome" }
}

function withTimeout<T>(promise: Promise<T | null>, ms: number) {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      },
    )
  })
}

/**
 * `+native-intent`: a link that opened the app on its first launch lands
 * somewhere other than the start route ("/"), so the welcome steps are
 * skipped for good on this install.
 */
export function linkBypassesWelcome(initial: boolean, resolvedPath: string) {
  if (!initial) return false
  const path = resolvedPath.split(/[?#]/)[0] ?? ""
  return path !== "" && path !== "/"
}
