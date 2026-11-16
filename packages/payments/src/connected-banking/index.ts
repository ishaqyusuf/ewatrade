/**
 * Server-only entry for connected business banking adapters. Import from
 * "@ewatrade/payments/connected-banking"; the package root does not re-export
 * this module so it never reaches client bundles.
 */
import { KudaBusinessProvider } from "./kuda"
import { MonnifyProvider } from "./monnify"
import type {
  ConnectedBankingCredentials,
  ConnectedBankingProvider,
  ConnectedBankingProviderOptions,
} from "./types"

export * from "./types"
export { KUDA_BANK_CODE, KUDA_BASE_URLS, KudaBusinessProvider } from "./kuda"
export { MONNIFY_BASE_URLS, MonnifyProvider } from "./monnify"
export {
  verifyKudaWebhookCredentials,
  verifyMonnifyWebhookSignature,
} from "./webhooks"

export function createConnectedBankingProvider(
  credentials: ConnectedBankingCredentials,
  options: ConnectedBankingProviderOptions,
): ConnectedBankingProvider {
  switch (credentials.provider) {
    case "KUDA":
      return new KudaBusinessProvider(credentials, options)
    case "MONNIFY":
      return new MonnifyProvider(credentials, options)
    default: {
      const unsupported: never = credentials
      throw new Error(`Unsupported provider ${String(unsupported)}`)
    }
  }
}
