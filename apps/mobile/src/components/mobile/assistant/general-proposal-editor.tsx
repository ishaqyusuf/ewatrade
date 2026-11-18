import { BottomSheetInputProvider } from "@/components/ui/bottom-sheet-input-context"
import { BottomSheetKeyboardAwareScrollView } from "@/components/ui/bottom-sheet-keyboard-aware-scroll-view"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import {
  type GeneralAction,
  type GeneralProposal,
  generalActionSchema,
} from "@ewatrade/assistant/general/contracts"
import {
  CATALOG_FREE_LINE_LABELS,
  catalogFreeLineDescriptionError,
} from "@ewatrade/utils/catalog-free-lines"
import {
  getCountry,
  toInternationalPhone,
  toLocalPhone,
} from "@ewatrade/utils/countries"
import { majorToMinor, minorToMajorInput } from "@ewatrade/utils/currency"
import { useRef, useState } from "react"
import { ActionButton } from "../action-button"
import { CountrySelect } from "../country-select"
import { FormField } from "../form-field"
import { phoneCountryOf } from "../phone-field"
import { QaQuickFillButton } from "../qa-quick-fill-button"
import { SearchFooterSpacer } from "../search-footer-scope"
import { GeneralCashCountEditor } from "./general-cash-count-editor"
import { GeneralChangeEditor } from "./general-change-editor"
import { GeneralMoneyAccountEditor } from "./general-money-account-editor"
import { GeneralMoneyOperationEditor } from "./general-money-operation-editor"
import { GeneralOrderOperationEditor } from "./general-order-operation-editor"
import { GeneralPaymentLinksEditor } from "./general-payment-links-editor"
import { GeneralPaymentOutEditor } from "./general-payment-out-editor"
import {
  GeneralProductPictureField,
  useProductPicture,
} from "./general-product-picture"
import {
  GeneralProductVariantHeader,
  GeneralProductVariantList,
  GeneralProductVariantPage,
} from "./general-product-variants"
import {
  type VariantsState,
  variantIssue,
  variantLabel,
  variantsFromDraft,
  variantsIssue,
  variantsPayload,
} from "./general-product-variants-model"
import { GeneralQuoteDecisionEditor } from "./general-quote-decision-editor"
import { GeneralServiceIntakeEditor } from "./general-service-intake-editor"
import { GeneralServiceMessageEditor } from "./general-service-message-editor"
import { GeneralServiceWorkEditor } from "./general-service-work-editor"
import { GeneralSimpleSaleEditor } from "./general-simple-sale-editor"
import { GeneralStaffAccessEditor } from "./general-staff-access-editor"
import { GeneralStaffInvitationEditor } from "./general-staff-invitation-editor"
import { GeneralStaffStatusEditor } from "./general-staff-status-editor"
import { GeneralStockEditor } from "./general-stock-editor"
import { isNativeChange } from "./native-change-values"
import { isNativeMoneyAction } from "./native-money-values"
import { isNativeOrderAction } from "./native-order-values"
import { nativeEditorActions } from "./native-parity"
import { isNativeStockAction } from "./native-stock-values"
export function GeneralProposalEditor(props: {
  proposal: GeneralProposal
  currencyCode: string
  disabled: boolean
  onSave: (payload: GeneralAction) => void
}) {
  const initial = props.proposal.payload
  if (initial.action === "payment_links_create")
    return (
      <GeneralPaymentLinksEditor
        key={`${props.proposal.id}:${props.proposal.revision}`}
        initial={initial}
        review={props.proposal.review}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "service_message_share")
    return (
      <GeneralServiceMessageEditor
        key={`${props.proposal.id}:${props.proposal.revision}`}
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "cash_count_record")
    return (
      <GeneralCashCountEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "service_intake")
    return (
      <GeneralServiceIntakeEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (
    initial.action === "commerce_quote_approve" ||
    initial.action === "commerce_quote_reject"
  )
    return (
      <GeneralQuoteDecisionEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (
    initial.action === "service_job_assign" ||
    initial.action === "service_job_reschedule" ||
    initial.action === "service_job_line_transition" ||
    initial.action === "service_work_note" ||
    initial.action === "service_work_exception" ||
    initial.action === "service_work_rework" ||
    initial.action === "service_work_handoff"
  )
    return (
      <GeneralServiceWorkEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "staff_status")
    return (
      <GeneralStaffStatusEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "staff_invitation")
    return (
      <GeneralStaffInvitationEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "staff_access")
    return (
      <GeneralStaffAccessEditor
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "money_payment_out")
    return (
      <GeneralPaymentOutEditor
        initial={initial}
        currencyCode={props.currencyCode}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "money_account_create")
    return (
      <GeneralMoneyAccountEditor
        initial={initial}
        currencyCode={props.currencyCode}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (isNativeMoneyAction(initial))
    return (
      <GeneralMoneyOperationEditor
        initial={initial}
        currencyCode={props.currencyCode}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (isNativeOrderAction(initial))
    return (
      <GeneralOrderOperationEditor
        initial={initial}
        review={props.proposal.review}
        currencyCode={props.currencyCode}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (initial.action === "sale_record")
    return (
      <GeneralSimpleSaleEditor
        key={`${props.proposal.id}:${props.proposal.revision}`}
        initial={initial}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  if (isNativeStockAction(initial))
    return (
      <GeneralStockEditor
        key={`${props.proposal.id}:${props.proposal.revision}`}
        initial={initial}
        currencyCode={props.currencyCode}
        disabled={props.disabled}
        onSave={props.onSave}
      />
    )
  return isNativeChange(initial) ? (
    <GeneralChangeEditor
      initial={initial}
      review={props.proposal.review}
      currencyCode={props.currencyCode}
      disabled={props.disabled}
      onSave={props.onSave}
    />
  ) : (
    <GeneralRecordEditor {...props} />
  )
}
let draftLineKeySequence = 0
/**
 * React keys for an order draft's lines. Lines carry no id in the action
 * contract, so each row gets one key when it first appears and keeps it for
 * this editor; keys are never regenerated on render.
 */
function useDraftLineKeys(count: number) {
  const keys = useRef<string[]>([])
  while (keys.current.length < count)
    keys.current.push(`draft-line-${++draftLineKeySequence}`)
  return keys.current
}

function GeneralRecordEditor({
  proposal,
  currencyCode,
  disabled,
  onSave,
}: {
  proposal: GeneralProposal
  currencyCode: string
  disabled: boolean
  onSave: (payload: GeneralAction) => void
}) {
  const initial = proposal.payload
  const [payload, setPayload] = useState(initial)
  // Options and variants (Workshop MQW 25 v2, 02 Variant page in the sheet).
  const [variants, setVariantsState] = useState<VariantsState>(() =>
    initial.action === "product_create"
      ? variantsFromDraft(initial)
      : { groups: [], rows: [] },
  )
  const [variantsTouched, setVariantsTouched] = useState(false)
  const [variantPage, setVariantPage] = useState<string | null>(null)
  const [variantPageError, setVariantPageError] = useState<string | null>(null)
  const setVariants = (next: VariantsState) => {
    setVariantsState(next)
    setVariantsTouched(true)
    setVariantPageError(null)
  }
  // One price and one stock count until there are packs or options.
  const simpleProduct =
    payload.action === "product_create" &&
    !payload.sellingUnits?.length &&
    !variants.rows.length
  const [price, setPrice] = useState(
    initial.action === "product_create" && "priceMinor" in initial
      ? minorToMajorInput(initial.priceMinor)
      : initial.action === "payment_record"
        ? minorToMajorInput(initial.amountMinor)
        : "",
  )
  // A saved number starts the field at its own country (+254 → Kenya), not
  // at Nigeria with the whole international number in the phone box.
  const [country, setCountry] = useState(() =>
    initial.action === "customer_create"
      ? getCountry(phoneCountryOf(initial.phone)).code
      : "NG",
  )
  const [phone, setPhone] = useState(
    initial.action === "customer_create"
      ? toLocalPhone(getCountry(country).dialCode, initial.phone)
      : "",
  )
  const [undo, setUndo] = useState<{
    payload: GeneralAction
    price: string
    phone: string
    country: string
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Per custom line: a Quick sale must say what was sold; Additional cost
  // descriptions stay optional. Older drafts still open for repair.
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({})
  const lineKeys = useDraftLineKeys(
    payload.action === "order_create" ? payload.lines.length : 0,
  )
  const patch = (value: Record<string, unknown>) =>
    setPayload((current) => ({ ...current, ...value }) as GeneralAction)
  const picture = useProductPicture(initial, disabled)
  const native = nativeEditorActions.has(initial.action)
  const save = async () => {
    if (disabled || picture.uploading || !native) return
    const amount = majorToMinor(price)
    if (
      ((simpleProduct && price.trim() !== "") ||
        payload.action === "payment_record") &&
      amount === null
    ) {
      setError("Enter a valid amount.")
      return
    }
    if (payload.action === "product_create" && !simpleProduct) {
      const issue = variantsIssue(variants, payload, currencyCode)
      if (issue) {
        setError(issue.message)
        if (issue.rowId) {
          setVariantPage(issue.rowId)
          setVariantPageError(issue.message)
        }
        return
      }
    }
    if (payload.action === "order_create") {
      const problems: Record<number, string> = {}
      payload.lines.forEach((line, index) => {
        if (!("custom" in line)) return
        const problem = catalogFreeLineDescriptionError({
          kind: line.custom,
          description: line.description?.trim() ?? "",
        })
        if (problem) problems[index] = problem
      })
      setLineErrors(problems)
      if (Object.keys(problems).length) {
        setError(null)
        return
      }
    }
    // A new product photo uploads first; a failed upload shows its message.
    const media =
      payload.action === "product_create" ? await picture.resolve() : {}
    if (!media) return
    const candidate = {
      ...payload,
      ...media,
      ...(payload.action === "product_create"
        ? simpleProduct
          ? {
              priceMinor: amount ?? undefined,
              options: undefined,
              variants: undefined,
              variantMode: undefined,
            }
          : variantsPayload(variants, payload)
        : payload.action === "payment_record"
          ? { amountMinor: amount }
          : payload.action === "customer_create"
            ? {
                phone: phone.trim()
                  ? toInternationalPhone(getCountry(country).dialCode, phone)
                  : undefined,
              }
            : payload.action === "order_create"
              ? {
                  lines: payload.lines.map((line) =>
                    "custom" in line
                      ? {
                          ...line,
                          description: line.description?.trim() || undefined,
                        }
                      : line,
                  ),
                }
              : {}),
    }
    const parsed = generalActionSchema.safeParse(candidate)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the draft fields.")
      return
    }
    setError(null)
    onSave(parsed.data)
  }
  const openVariant =
    payload.action === "product_create" && variantPage
      ? variants.rows.find((row) => row.id === variantPage)
      : undefined
  const closeVariant = () => {
    setVariantPage(null)
    setVariantPageError(null)
  }
  return (
    <BottomSheetInputProvider>
      {openVariant && payload.action === "product_create" ? (
        <GeneralProductVariantHeader
          title={variantLabel(openVariant, payload.name)}
          disabled={disabled}
          onBack={closeVariant}
          onDone={() => {
            const issue = variantIssue(
              openVariant,
              payload,
              currencyCode,
              variants.rows,
            )
            if (issue) setVariantPageError(issue)
            else {
              closeVariant()
              setError(null)
            }
          }}
        />
      ) : null}
      <BottomSheetKeyboardAwareScrollView
        // Opening or leaving a variant page starts that page at its top.
        key={openVariant ? openVariant.id : "draft"}
        contentContainerStyle={{
          gap: 16,
          paddingHorizontal: 18,
          paddingTop: openVariant ? 16 : 0,
          paddingBottom: 32,
        }}
      >
        {openVariant && payload.action === "product_create" ? (
          <>
            <GeneralProductVariantPage
              draft={payload}
              state={variants}
              rowId={openVariant.id}
              currencyCode={currencyCode}
              disabled={disabled}
              error={variantPageError}
              onChange={setVariants}
              onRemoved={closeVariant}
            />
            <SearchFooterSpacer />
          </>
        ) : (
          <>
            {native ? null : (
              <Text className="text-sm text-foreground">
                Edit this draft on the dashboard. Nothing changes until it is
                reviewed and confirmed there.
              </Text>
            )}
            <Text className="text-sm text-muted-foreground">
              Save changes, then review the updated card before confirming.
            </Text>
            <QaQuickFillButton
              formId="general-assistant-proposal"
              isDirty={
                JSON.stringify(payload) !== JSON.stringify(initial) ||
                variantsTouched ||
                phone !== ("phone" in initial ? initial.phone : "")
              }
              canUndo={!!undo}
              onFill={(_context, sequence) => {
                if (disabled) return
                setUndo({ payload, price, phone, country })
                if (payload.action === "customer_create") {
                  patch({ name: `QA customer ${sequence}`, email: undefined })
                  setPhone(`0801234${String(sequence).padStart(4, "0")}`)
                } else if (payload.action === "product_create") {
                  patch({
                    name: `QA product ${sequence}`,
                    canonicalUnitName: "Piece",
                  })
                  setPrice("1500")
                } else if (payload.action === "payment_record") setPrice("100")
                else patch({ notes: `QA order note ${sequence}` })
              }}
              onUndo={() => {
                if (disabled || !undo) return
                setPayload(undo.payload)
                setPrice(undo.price)
                setPhone(undo.phone)
                setCountry(undo.country)
                setUndo(null)
              }}
            />
            {"name" in payload ? (
              <FormField
                label="Name"
                value={payload.name}
                editable={!disabled}
                onChangeText={(name) => patch({ name })}
              />
            ) : null}
            {payload.action === "customer_create" ? (
              <>
                <CountrySelect
                  value={country}
                  disabled={disabled}
                  onChange={setCountry}
                />
                <FormField
                  label="Phone"
                  value={phone}
                  editable={!disabled}
                  keyboardType="phone-pad"
                  onChangeText={setPhone}
                />
                <FormField
                  label="Email"
                  value={payload.email ?? ""}
                  editable={!disabled}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  onChangeText={(email) =>
                    patch({ email: email.trim() || undefined })
                  }
                />
              </>
            ) : null}
            {payload.action === "customer_update" ? (
              <>
                <Text className="text-sm text-muted-foreground">
                  Leave a field as it is to keep it. Clear phone or email to
                  remove it.
                </Text>
                <FormField
                  label="Phone"
                  value={payload.phone ?? ""}
                  editable={!disabled}
                  keyboardType="phone-pad"
                  onChangeText={(phone) =>
                    patch({ phone: phone.trim() || null })
                  }
                />
                <FormField
                  label="Email"
                  value={payload.email ?? ""}
                  editable={!disabled}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  onChangeText={(email) =>
                    patch({ email: email.trim() || null })
                  }
                />
              </>
            ) : null}
            {payload.action === "product_create"
              ? payload.sellingUnits?.map((unit, index) => (
                  <FormField
                    key={unit.name}
                    label={`${unit.referenceUnitName || payload.canonicalUnitName} per ${unit.name}`}
                    value={unit.referenceQuantity ?? unit.containsQuantity}
                    editable={!disabled}
                    keyboardType="decimal-pad"
                    onChangeText={(value) =>
                      patch({
                        sellingUnits: payload.sellingUnits?.map((entry, at) =>
                          index !== at
                            ? entry
                            : {
                                ...entry,
                                quantityDefault: undefined,
                                ...(entry.referenceUnitName
                                  ? { referenceQuantity: value }
                                  : { containsQuantity: value }),
                              },
                        ),
                      })
                    }
                  />
                ))
              : null}
            {payload.action === "product_create" ? (
              <GeneralProductVariantList
                draft={payload}
                state={variants}
                currencyCode={currencyCode}
                disabled={disabled}
                onChange={setVariants}
                onOpen={(rowId) => {
                  setVariantPage(rowId)
                  setVariantPageError(null)
                }}
                seed={{ price, stock: payload.openingStock }}
              />
            ) : null}
            {simpleProduct ? (
              <FormField
                label="Unit"
                value={payload.canonicalUnitName}
                editable={!disabled}
                onChangeText={(canonicalUnitName) =>
                  patch({ canonicalUnitName })
                }
              />
            ) : null}
            {simpleProduct || payload.action === "payment_record" ? (
              <FormField
                label={
                  payload.action === "product_create"
                    ? "Unit price"
                    : "Payment amount"
                }
                value={price}
                editable={!disabled}
                keyboardType="decimal-pad"
                onChangeText={setPrice}
              />
            ) : null}
            {payload.action === "product_create" ? (
              <GeneralProductPictureField
                picture={picture}
                disabled={disabled}
              />
            ) : null}
            {payload.action === "payment_record" ? (
              <>
                <Text className="text-sm font-bold text-foreground">
                  Payment method
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {(
                    ["cash", "bank_transfer", "card", "pos", "other"] as const
                  ).map((method) => (
                    <ActionButton
                      key={method}
                      disabled={disabled}
                      variant={
                        payload.method === method ? "default" : "outline"
                      }
                      onPress={() => patch({ method })}
                    >
                      {method.replaceAll("_", " ")}
                    </ActionButton>
                  ))}
                </View>
                <FormField
                  label="Note"
                  value={payload.note ?? ""}
                  editable={!disabled}
                  onChangeText={(note) =>
                    patch({ note: note.trim() || undefined })
                  }
                />
              </>
            ) : null}
            {payload.action === "returnable_movement_record" ? (
              <>
                <FormField
                  label={payload.itemName ?? "Quantity"}
                  value={payload.quantity ? String(payload.quantity) : ""}
                  editable={!disabled}
                  keyboardType="number-pad"
                  onChangeText={(value) =>
                    patch({ quantity: Number(value.replace(/\D/g, "")) || 0 })
                  }
                />
                <View className="flex-row flex-wrap gap-2">
                  {(
                    [
                      ["RETURNED", "Returned"],
                      ["WRITTEN_OFF", "Lost"],
                    ] as const
                  ).map(([kind, label]) => (
                    <ActionButton
                      key={kind}
                      disabled={disabled}
                      variant={payload.kind === kind ? "default" : "outline"}
                      onPress={() => patch({ kind })}
                    >
                      {label}
                    </ActionButton>
                  ))}
                </View>
                <FormField
                  label="Note"
                  value={payload.note ?? ""}
                  editable={!disabled}
                  onChangeText={(note) =>
                    patch({ note: note.trim() || undefined })
                  }
                />
              </>
            ) : null}
            {payload.action === "order_create" ? (
              <>
                <Text className="text-sm text-muted-foreground">
                  Use the sale form to change items or the customer. Here you
                  can adjust quantities, notes and what each typed-price line
                  was for.
                </Text>
                {payload.lines.map((line, index) =>
                  "custom" in line ? (
                    <FormField
                      key={lineKeys[index]}
                      label={
                        line.custom === "quick_sale"
                          ? `What was sold? · line ${index + 1}`
                          : `${CATALOG_FREE_LINE_LABELS[line.custom]} description · line ${index + 1}`
                      }
                      helper={`${line.custom === "quick_sale" ? "Required" : "Optional"} · ${CATALOG_FREE_LINE_LABELS[line.custom]} ${minorToMajorInput(line.amountMinor)}`}
                      error={lineErrors[index]}
                      value={line.description ?? ""}
                      editable={!disabled}
                      maxLength={240}
                      onChangeText={(description) => {
                        patch({
                          lines: payload.lines.map((current, i) =>
                            i === index
                              ? {
                                  ...current,
                                  description: description || undefined,
                                }
                              : current,
                          ),
                        })
                        if (lineErrors[index])
                          setLineErrors((current) => {
                            const next = { ...current }
                            const problem = catalogFreeLineDescriptionError({
                              kind: line.custom,
                              description: description.trim(),
                            })
                            if (problem) next[index] = problem
                            else delete next[index]
                            return next
                          })
                      }}
                    />
                  ) : (
                    <FormField
                      key={`${line.offeringId}:${index}`}
                      label={`Quantity · line ${index + 1}`}
                      value={line.quantity}
                      editable={!disabled}
                      keyboardType="decimal-pad"
                      onChangeText={(quantity) =>
                        patch({
                          lines: payload.lines.map((current, i) =>
                            i === index ? { ...current, quantity } : current,
                          ),
                        })
                      }
                    />
                  ),
                )}
                <FormField
                  label="Notes"
                  value={payload.notes ?? ""}
                  editable={!disabled}
                  multiline
                  onChangeText={(notes) =>
                    patch({ notes: notes.trim() || undefined })
                  }
                />
              </>
            ) : null}
            {error ? (
              <Text
                accessibilityLiveRegion="polite"
                className="text-sm text-destructive"
              >
                {error}
              </Text>
            ) : null}
            <ActionButton
              disabled={disabled || picture.uploading || !native}
              onPress={() => void save()}
            >
              Save draft
            </ActionButton>
            <SearchFooterSpacer />
          </>
        )}
      </BottomSheetKeyboardAwareScrollView>
    </BottomSheetInputProvider>
  )
}
