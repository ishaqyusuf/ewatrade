import AsyncStorage from "@react-native-async-storage/async-storage"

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
