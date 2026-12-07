import * as Crypto from "expo-crypto"
import * as SecureStore from "expo-secure-store"

const KEY = "ewatrade_shopping_installation"

/**
 * Stable per-install id so scanning the same code again on this phone reuses
 * the same guest instead of creating another one.
 */
export function getShoppingInstallationId() {
  const existing = SecureStore.getItem(KEY)
  if (existing && /^[A-Za-z0-9_-]{8,128}$/.test(existing)) return existing
  const created = Crypto.randomUUID()
  SecureStore.setItem(KEY, created)
  return created
}
