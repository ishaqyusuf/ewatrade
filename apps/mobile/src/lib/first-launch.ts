import AsyncStorage from "@react-native-async-storage/async-storage"
import type { ShopHandoffWithShop } from "./first-launch-core"

/**
 * Welcome steps "seen" flag. AsyncStorage (not SecureStore) so it lives and
 * dies with the install: iOS keeps Keychain items across a reinstall.
 */
const WELCOME_SEEN_KEY = "ewatrade_welcome_steps_seen"

export async function readWelcomeStepsSeen() {
  return (await AsyncStorage.getItem(WELCOME_SEEN_KEY)) === "1"
}

export async function markWelcomeStepsSeen() {
  await AsyncStorage.setItem(WELCOME_SEEN_KEY, "1")
}

/** Dev/QA only: show the steps again on the next cold start. */
export async function resetWelcomeStepsSeen() {
  await AsyncStorage.removeItem(WELCOME_SEEN_KEY)
}

/**
 * The shop handoff found during the splash, for `/shop/continue` ("Continue
 * at <Shop>?"). In memory only: the helper already claimed nothing (a
 * candidate is claimed by `confirmShopHandoff`), and the screen reads it once.
 */
let firstLaunchShopHandoff: ShopHandoffWithShop | null = null

export function setFirstLaunchShopHandoff(handoff: ShopHandoffWithShop | null) {
  firstLaunchShopHandoff = handoff
}

/** `/shop/continue`: the referrer shop or the 1–3 fingerprint candidates. */
export function peekFirstLaunchShopHandoff() {
  return firstLaunchShopHandoff
}

export function clearFirstLaunchShopHandoff() {
  firstLaunchShopHandoff = null
}
