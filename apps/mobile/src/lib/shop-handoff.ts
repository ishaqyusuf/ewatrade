import * as Application from "expo-application"
import * as Clipboard from "expo-clipboard"
import * as SecureStore from "expo-secure-store"
import { Dimensions, Platform } from "react-native"
import {
  type HandoffShop,
  type ShopHandoffApi,
  type ShopHandoffCheck,
  type ShopHandoffDevice,
  type ShopHandoffSignals,
  buildShopHandoffSignals,
  checkFirstLaunchShopHandoff,
  claimPastedShopHandoff,
  confirmShopHandoffCandidate,
} from "./shop-handoff-core"

export type {
  HandoffShop,
  PastedShopHandoff,
  ShopHandoffApi,
  ShopHandoffCandidate,
  ShopHandoffCheck,
} from "./shop-handoff-core"

const CHECKED_KEY = "ewatrade_shop_handoff_checked"

/** Signals as the shop-code web page sends them (hashed by the server). */
export function readShopHandoffSignals(): ShopHandoffSignals {
  const options = Intl.DateTimeFormat().resolvedOptions()
  const screen = Dimensions.get("screen")
  const constants = Platform.constants as { Release?: string }
  return buildShopHandoffSignals({
    os: Platform.OS,
    // Android: the release ("14"), as browsers report it; iOS: "17.4".
    osVersion: Platform.OS === "android" ? constants.Release : Platform.Version,
    locale: options.locale,
    timeZone: options.timeZone,
    screen: { width: screen.width, height: screen.height },
  })
}

export const shopHandoffDevice: ShopHandoffDevice = {
  platform:
    Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "other",
  wasChecked: () => SecureStore.getItem(CHECKED_KEY) === "1",
  markChecked: () => SecureStore.setItem(CHECKED_KEY, "1"),
  readInstallReferrer: async () =>
    Platform.OS === "android"
      ? ((await Application.getInstallReferrerAsync()) ?? null)
      : null,
  clipboardHasText: () => Clipboard.hasStringAsync(),
  signals: readShopHandoffSignals,
}

/**
 * Adapts the tRPC client (`useTRPCClient()` / vanilla) to the four calls.
 * Pass `client.shop.handoff`.
 */
export function shopHandoffApi(handoff: {
  claimReferrer: { mutate: ShopHandoffApi["claimReferrer"] }
  claimClipboard: { mutate: ShopHandoffApi["claimClipboard"] }
  match: { mutate: ShopHandoffApi["match"] }
  confirm: { mutate: ShopHandoffApi["confirm"] }
}): ShopHandoffApi {
  return {
    claimReferrer: (input) => handoff.claimReferrer.mutate(input),
    claimClipboard: (input) => handoff.claimClipboard.mutate(input),
    match: (input) => handoff.match.mutate(input),
    confirm: (input) => handoff.confirm.mutate(input),
  }
}

/**
 * Splash, first launch only: the shop this install came from, fingerprint
 * candidates to confirm, or nothing. Never navigates.
 */
export function checkShopHandoffOnFirstLaunch(
  api: ShopHandoffApi,
): Promise<ShopHandoffCheck> {
  return checkFirstLaunchShopHandoff(api, shopHandoffDevice)
}

/** "Continue at <Shop>" on a fingerprint candidate: claims it. */
export function confirmShopHandoff(api: ShopHandoffApi, handoffId: string) {
  return confirmShopHandoffCandidate(api, shopHandoffDevice, handoffId)
}

/**
 * iOS paste path without the "Allow paste?" alert: render
 * `<ClipboardPasteButton acceptedContentTypes={["plain-text"]} onPress={…}>`
 * (only when `isShopHandoffPasteButtonAvailable`) and pass `data.text` here.
 */
export const isShopHandoffPasteButtonAvailable =
  Platform.OS === "ios" && Clipboard.isPasteButtonAvailable

export function claimShopHandoffFromPaste(
  api: Pick<ShopHandoffApi, "claimClipboard">,
  text: string | null | undefined,
) {
  return claimPastedShopHandoff(
    api,
    text,
    process.env.EXPO_PUBLIC_CUSTOMER_CHAT_HOST?.trim().toLowerCase() ||
      undefined,
  )
}
