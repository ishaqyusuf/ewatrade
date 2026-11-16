"use client"

import { useQueryStates } from "nuqs"
import { parseAsString, parseAsStringLiteral } from "nuqs/server"
import { useCallback } from "react"
import { financeBankFilterParams } from "./finance-bank-filter-params"
import { financeExpenseFilterParams } from "./finance-expense-filter-params"
import { financeSupplierFilterParams } from "./finance-supplier-filter-params"

export const financeSheetModes = [
  "bank-import",
  "bank-statement",
  "bank-source",
  "setup",
  "period",
  "expense",
  "bill",
  "pay-bill",
  "money",
  "money-reversal",
  "account",
  "account-payments",
  "bank-details",
  "category",
  "cash-count",
  "cash-count-detail",
  "supplier",
  "supplier-statement",
  "supplier-opening",
  "supplier-advance",
  "pay-supplier",
  "connect-bank",
] as const
export type FinanceSheetMode = (typeof financeSheetModes)[number]

export function useFinanceParams() {
  const [params, setParams] = useQueryStates({
    financeSheet: parseAsStringLiteral(financeSheetModes),
    statementId: parseAsString,
    bankSourceEntryId: parseAsString,
    bankSourceAccountId: parseAsString,
    billId: parseAsString,
    moneyEntryId: parseAsString,
    countId: parseAsString,
    supplierId: parseAsString,
    moneyFromId: parseAsString,
    financeAccountId: parseAsString,
    paymentAccountId: parseAsString,
    reportAccountId: parseAsString,
    reportFrom: parseAsString,
    reportThrough: parseAsString,
    reportSnapshot: parseAsString,
    // Connected banking sheet navigation holds identifiers only.
    bankProvider: parseAsStringLiteral(["kuda", "monnify"] as const),
    bankView: parseAsStringLiteral([
      "choose",
      "setup",
      "connect",
      "detail",
      "replace",
      "payouts",
      "assistant-payout",
    ] as const),
    bankConnectionId: parseAsString,
    bankPayoutId: parseAsString,
    bankDraftId: parseAsString,
    bankDraftMoneyKind: parseAsStringLiteral([
      "TRANSFER",
      "OWNER_WITHDRAWAL",
    ] as const),
    ...financeBankFilterParams,
    ...financeExpenseFilterParams,
    ...financeSupplierFilterParams,
  })
  const close = useCallback(
    () =>
      setParams({
        financeSheet: null,
        statementId: null,
        bankSourceEntryId: null,
        bankSourceAccountId: null,
        billId: null,
        countId: null,
        moneyEntryId: null,
        moneyFromId: null,
        supplierId: null,
        paymentAccountId: null,
        bankProvider: null,
        bankView: null,
        bankConnectionId: null,
        bankPayoutId: null,
        bankDraftId: null,
        bankDraftMoneyKind: null,
      }),
    [setParams],
  )
  return {
    ...params,
    setParams,
    close,
  }
}
