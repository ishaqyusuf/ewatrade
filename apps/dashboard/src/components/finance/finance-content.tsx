"use client"
import type { AssistantFinancePayoutDraft } from "@/hooks/use-assistant-payout-draft"
import type { FinanceSheetMode } from "@/hooks/use-finance-params"
import { FinanceAccountForm } from "./account-form"
import { FinanceAccountPaymentSettingsForm } from "./account-payment-settings-form"
import { FinanceBankDetailsForm } from "./bank-details-form"
import { FinanceBankImportForm } from "./bank-import-form"
import { FinanceBankSourceDetail } from "./bank-source-detail"
import { FinanceBankStatementDetail } from "./bank-statement-detail"
import { FinanceBillDetail } from "./bill-detail"
import { FinanceBillPaymentForm } from "./bill-payment-form"
import { FinanceCashCountDetail } from "./cash-count-detail"
import { FinanceCashCountForm } from "./cash-count-form"
import { FinanceExpenseForm } from "./expense-form"
import { FinanceMoneyForm } from "./money-form"
import { FinanceMoneyReversalForm } from "./money-reversal-form"
import { FinancePeriodForm } from "./period-form"
import { FinanceSetupForm } from "./setup-form"
import { FinanceSupplierEntryForm } from "./supplier-entry-form"
import { FinanceSupplierForm } from "./supplier-form"
import { FinanceSupplierPaymentForm } from "./supplier-payment-form"
import { FinanceSupplierStatement } from "./supplier-statement"
import type { FinanceBook } from "./types"
export function FinanceContent({
  mode,
  book,
  statementId,
  bankSourceEntryId,
  bankSourceAccountId,
  billId,
  countId,
  moneyEntryId,
  supplierId,
  paymentAccountId,
  storeId,
  assistantDraft,
}: {
  mode: FinanceSheetMode
  book: FinanceBook | null
  statementId: string | null
  bankSourceEntryId: string | null
  bankSourceAccountId: string | null
  billId: string | null
  countId: string | null
  moneyEntryId: string | null
  supplierId: string | null
  paymentAccountId: string | null
  storeId: string
  assistantDraft?: AssistantFinancePayoutDraft
}) {
  if (!book)
    return mode === "setup" ? (
      <FinanceSetupForm />
    ) : (
      <p>Set up finance before recording activity.</p>
    )
  if (mode === "bank-import") return <FinanceBankImportForm book={book} />
  if (mode === "bank-statement" && statementId)
    return <FinanceBankStatementDetail book={book} statementId={statementId} />
  if (mode === "bank-source" && bankSourceEntryId && bankSourceAccountId)
    return (
      <FinanceBankSourceDetail
        book={book}
        entryId={bankSourceEntryId}
        accountId={bankSourceAccountId}
        statementId={statementId}
      />
    )
  if (mode === "bank-source")
    return <p>Choose an original posted bank transaction.</p>
  if (mode === "period") return <FinancePeriodForm book={book} />
  if (mode === "supplier") return <FinanceSupplierForm book={book} />
  if (mode === "supplier-statement" && supplierId)
    return <FinanceSupplierStatement book={book} supplierId={supplierId} />
  if (
    (mode === "supplier-opening" || mode === "supplier-advance") &&
    supplierId
  )
    return (
      <FinanceSupplierEntryForm
        book={book}
        supplierId={supplierId}
        mode={mode === "supplier-opening" ? "opening" : "advance"}
        assistantDraft={
          mode === "supplier-advance" ? assistantDraft : undefined
        }
      />
    )
  if (mode === "pay-supplier" && supplierId)
    return (
      <FinanceSupplierPaymentForm
        book={book}
        supplierId={supplierId}
        billId={billId}
        assistantDraft={assistantDraft}
      />
    )
  if (
    [
      "supplier-statement",
      "supplier-opening",
      "supplier-advance",
      "pay-supplier",
    ].includes(mode)
  )
    return <p>Choose a supplier from the supplier directory.</p>
  if (mode === "expense")
    return (
      <FinanceExpenseForm
        book={book}
        storeId={storeId}
        assistantDraft={assistantDraft}
      />
    )
  if (mode === "money")
    return <FinanceMoneyForm book={book} assistantDraft={assistantDraft} />
  if (mode === "money-reversal" && moneyEntryId)
    return (
      <FinanceMoneyReversalForm
        book={book}
        entryId={moneyEntryId}
        key={moneyEntryId}
      />
    )
  if (mode === "cash-count") return <FinanceCashCountForm book={book} />
  if (mode === "cash-count-detail" && countId)
    return <FinanceCashCountDetail book={book} countId={countId} />
  if (mode === "account-payments" && paymentAccountId)
    return (
      <FinanceAccountPaymentSettingsForm
        book={book}
        accountId={paymentAccountId}
      />
    )
  if (mode === "bank-details")
    return <FinanceBankDetailsForm book={book} accountId={paymentAccountId} />
  if (mode === "account" || mode === "category")
    return (
      <FinanceAccountForm bookId={book.id} category={mode === "category"} />
    )
  if (mode === "bill" && billId)
    return <FinanceBillDetail book={book} billId={billId} />
  if (mode === "pay-bill" && billId)
    return (
      <FinanceBillPaymentForm
        book={book}
        billId={billId}
        assistantDraft={assistantDraft}
      />
    )
  return <p>Finance is ready. Choose an action from the workspace.</p>
}
