"use client"
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs"
export const customerLedgerModes = [
  "opening",
  "receipt",
  "apply",
  "entry",
  "release",
  "refund",
  "reverse",
  "remind",
  "summary",
  "link",
] as const
export type CustomerLedgerMode = (typeof customerLedgerModes)[number]
export function useCustomerLedgerParams() {
  const [params, setParams] = useQueryStates(
    {
      ledgerAccount: parseAsString,
      ledgerSnapshot: parseAsString,
      ledgerAfter: parseAsString,
      ledgerAction: parseAsStringLiteral(customerLedgerModes),
      ledgerEntry: parseAsString,
      ledgerAllocation: parseAsString,
      ledgerAllocationAfter: parseAsString,
    },
    { history: "push" },
  )
  return {
    ...params,
    setParams,
    /** Leave an undo view for the entry it belongs to. */
    backToEntry: () =>
      setParams({
        ledgerAction: "entry",
        ledgerAllocation: null,
        ledgerAllocationAfter: null,
      }),
    close: () =>
      setParams({
        ledgerAction: null,
        ledgerEntry: null,
        ledgerAllocation: null,
        ledgerAllocationAfter: null,
      }),
    /**
     * Leave a command that saved. The statement is pinned to the sequence it
     * was opened at, so drop the pin too: it reads the latest and pins again,
     * and the balance shows what was just recorded.
     */
    closeAfterSave: (backTo: "statement" | "entry") =>
      setParams({
        ledgerSnapshot: null,
        ledgerAfter: null,
        ledgerAllocation: null,
        ledgerAllocationAfter: null,
        ...(backTo === "entry"
          ? { ledgerAction: "entry" as const }
          : { ledgerAction: null, ledgerEntry: null }),
      }),
  }
}
