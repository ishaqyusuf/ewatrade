/**
 * Refresh what a saved customer-ledger write can change, without making the
 * form wait for it.
 *
 * Invalidating these namespaces refetches every mounted customer, order,
 * finance and service read. On a busy phone that took up to a minute, and
 * while the form waited it kept spinning and taps on Done or "Apply payment
 * to a charge" did nothing, although the payment was already saved. The
 * write is confirmed before this runs, so the saved state shows at once and
 * the screens catch up in the background.
 */
export function refreshAfterCustomerLedgerWrite(
  invalidate: (queryKey: readonly unknown[]) => Promise<unknown>,
  queryKeys: readonly (readonly unknown[])[],
  onFailure: () => void,
): void {
  let refreshes: Promise<unknown>[]
  try {
    refreshes = queryKeys.map((queryKey) => invalidate(queryKey))
  } catch {
    onFailure()
    return
  }
  void Promise.all(refreshes).catch(onFailure)
}
