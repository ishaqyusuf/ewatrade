import { applicationId } from "expo-application"
import { Platform } from "react-native"

// Play sandbox builds use Preview services but the registered store package.
export function isNonStorePreview() {
  return Platform.OS === "android" && applicationId === "com.ewatrade.preview"
}
