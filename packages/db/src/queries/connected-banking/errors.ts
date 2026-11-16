export const connectedBankingErrorCodes = [
  "FORBIDDEN",
  "NOT_FOUND",
  "BAD_REQUEST",
  "CONNECTION_EXISTS",
  "SOURCE_ALREADY_CONNECTED",
  "SOURCE_MISMATCH",
  "ENVIRONMENT_MISMATCH",
  "STALE_CONNECTION",
  "NOT_CONNECTED",
  "VAULT_UNAVAILABLE",
] as const
export type ConnectedBankingErrorCode =
  (typeof connectedBankingErrorCodes)[number]

/** Safe domain refusal: the message is customer-safe and holds no provider payload. */
export class ConnectedBankingDomainError extends Error {
  constructor(
    readonly code: ConnectedBankingErrorCode,
    message: string,
  ) {
    super(message)
    this.name = "ConnectedBankingDomainError"
  }
}

export const connectedBankingRefusal = {
  ownerOnly: () =>
    new ConnectedBankingDomainError(
      "FORBIDDEN",
      "Only the business owner can change bank connections.",
    ),
  financeOnly: () =>
    new ConnectedBankingDomainError(
      "FORBIDDEN",
      "Only owners and admins can use connected bank accounts.",
    ),
  notFound: () =>
    new ConnectedBankingDomainError(
      "NOT_FOUND",
      "This bank connection is unavailable.",
    ),
  exists: () =>
    new ConnectedBankingDomainError(
      "CONNECTION_EXISTS",
      "This business already has a connection for this provider and environment. Replace its credentials instead.",
    ),
  stale: () =>
    new ConnectedBankingDomainError(
      "STALE_CONNECTION",
      "This bank connection changed. Refresh and try again.",
    ),
  notConnected: () =>
    new ConnectedBankingDomainError(
      "NOT_CONNECTED",
      "This bank connection is not active.",
    ),
}
