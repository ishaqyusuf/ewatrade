import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import { FullScreenModal } from "@/components/mobile/full-screen-form"
import {
  SearchFooterField,
  SearchFooterScope,
  SearchFooterSpacer,
} from "@/components/mobile/search-footer-scope"
import { StatusBanner } from "@/components/mobile/status-banner"
import { useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { noteFloatingScroll } from "@/lib/floating-scroll-fade"
import { useTRPC } from "@/trpc/client"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { FlatList } from "react-native"

export type ConnectedMoneyRecipient = {
  bankCode: string
  accountNumber: string
}

const normalizeBankName = (name: string) =>
  name.trim().toLowerCase().replace(/\s+/g, " ")

export function FinanceConnectedMoneyRecipient({
  connectionId,
  connectionVersion,
  recipient,
  onChange,
  savedBankName,
  savedAccountNumber,
  disabled,
}: {
  connectionId: string
  connectionVersion: number
  recipient: ConnectedMoneyRecipient
  onChange: (recipient: ConnectedMoneyRecipient) => void
  savedBankName?: string
  savedAccountNumber?: string
  disabled: boolean
}) {
  const trpc = useTRPC()
  const modal = useModal()
  const [search, setSearch] = useState("")
  const banks = useMutation(
    trpc.connectedBanking.payout.banks.mutationOptions({
      networkMode: "always",
      retry: false,
    }),
  )
  const candidates = (banks.data ?? []).filter(
    (bank) =>
      !savedBankName ||
      normalizeBankName(bank.name) === normalizeBankName(savedBankName),
  )
  const query = search.trim().toLowerCase()
  const visible = candidates.filter((bank) =>
    bank.name.toLowerCase().includes(query),
  )
  const selected = candidates.find((bank) => bank.code === recipient.bankCode)
  return (
    <>
      {banks.data ? (
        <ActionButton
          variant="outline"
          disabled={disabled || !candidates.length}
          onPress={() => modal.present()}
        >
          {selected?.name ?? "Choose recipient bank"}
        </ActionButton>
      ) : (
        <ActionButton
          variant="outline"
          disabled={disabled || banks.isPending}
          isLoading={banks.isPending}
          onPress={() => banks.mutate({ connectionId, connectionVersion })}
        >
          Load recipient banks
        </ActionButton>
      )}
      {banks.isError ? <StatusBanner message={banks.error.message} /> : null}
      {banks.data && !candidates.length ? (
        <StatusBanner message="The recipient bank is unavailable for this payout." />
      ) : null}
      {savedAccountNumber ? (
        <Text className="text-sm text-muted-foreground">
          Recipient account · •••• {savedAccountNumber.slice(-4)}
        </Text>
      ) : (
        <FormField
          label="Recipient account number"
          keyboardType="number-pad"
          autoComplete="off"
          editable={!disabled}
          value={recipient.accountNumber}
          onChangeText={(accountNumber) =>
            onChange({ ...recipient, accountNumber })
          }
          maxLength={10}
        />
      )}
      <FullScreenModal
        bottomInset={false}
        closeLabel="Close recipient banks"
        onDismiss={() => setSearch("")}
        ref={modal.ref}
        title="Recipient bank"
      >
        <SearchFooterScope>
          <SearchFooterField
            localSearch
            accessibilityLabel="Search recipient banks"
            onChangeText={setSearch}
            placeholder="Search banks"
            value={search}
          />
          <FlatList
            onScroll={noteFloatingScroll}
            scrollEventThrottle={16}
            data={visible}
            keyExtractor={(bank) => bank.code}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={<SearchFooterSpacer />}
            ListEmptyComponent={
              <Text className="p-5 text-muted-foreground">
                No matching banks.
              </Text>
            }
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{
                  checked: item.code === recipient.bankCode,
                }}
                className="mx-3 min-h-12 justify-center rounded-xl px-3 py-2 active:bg-accent"
                onPress={() => {
                  onChange({ ...recipient, bankCode: item.code })
                  modal.dismiss()
                }}
              >
                <Text>{item.name}</Text>
              </Pressable>
            )}
          />
        </SearchFooterScope>
      </FullScreenModal>
    </>
  )
}
