import { ActionButton } from "@/components/mobile/action-button"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { MobileScreen } from "@/components/mobile/screen"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { noteFloatingScroll } from "@/lib/floating-scroll-fade"
import { getSession, getSessionGeneration } from "@/lib/session-store"
import type { SharedDocument } from "@/lib/shared-document"
import {
  getOperationalModeGeneration,
  useOperationalModeStore,
} from "@/store/operationalModeStore"
import { onlineManager } from "@tanstack/react-query"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { ActivityIndicator, Keyboard, ScrollView, View } from "react-native"
import { SharedDocumentBar, SharedFileLabel } from "./shared-document-ui"

export type SharedDestinationProps = {
  document: SharedDocument
  storeId: string
  onBack(): void
  onComplete(): void
  setBusy(busy: boolean): void
}

export function SharedDestinationLayout({
  title,
  document,
  onBack,
  children,
  busy,
}: {
  title: string
  document: SharedDocument
  onBack(): void
  children: ReactNode
  busy?: boolean
}) {
  return (
    <MobileScreen contentClassName="gap-4 px-[18px] pt-1" scroll={false}>
      <SharedDocumentBar title={title} onBack={onBack} disabled={busy} />
      <SharedFileLabel document={document} />
      <ScrollView
        onScroll={noteFloatingScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
      >
        {children}
      </ScrollView>
    </MobileScreen>
  )
}

export function SharedTargetPicker({
  title,
  document,
  onBack,
  value,
  setValue,
  items,
  onSelect,
  empty,
  loading,
  error,
  retry,
  next,
  footer,
}: {
  title: string
  document: SharedDocument
  onBack(): void
  value: string
  setValue(value: string): void
  items: Array<{ id: string; title: string; detail?: string }>
  onSelect(id: string): void
  empty: string
  loading: boolean
  error?: string | null
  retry(): void
  next?: () => void
  footer?: ReactNode
}) {
  const [footerHeight, setFooterHeight] = useState(76)
  return (
    <MobileScreen contentClassName="gap-4 px-[18px] pb-0 pt-1" scroll={false}>
      <SharedDocumentBar title={title} onBack={onBack} />
      <SharedFileLabel document={document} />
      <ScrollView
        onScroll={noteFloatingScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8, paddingBottom: footerHeight }}
      >
        {footer}
        {error ? (
          <StatusBanner
            title="Couldn’t load results"
            message={error}
            actionLabel="Try again"
            onActionPress={retry}
          />
        ) : null}
        {loading ? (
          <ActivityIndicator accessibilityLabel="Loading results" />
        ) : null}
        {!loading && !error && !items.length ? (
          <StatusBanner message={empty} />
        ) : null}
        {items.map((item) => (
          <SharedTargetRow
            key={item.id}
            title={item.title}
            detail={item.detail}
            onPress={() => {
              Keyboard.dismiss()
              onSelect(item.id)
            }}
          />
        ))}
        {next ? (
          <ActionButton variant="outline" onPress={next}>
            Show more
          </ActionButton>
        ) : null}
      </ScrollView>
      <BottomSearchFooter
        accessibilityLabel={title.replace("Choose", "Search for")}
        alwaysShowSearch
        value={value}
        onChangeText={setValue}
        placeholder={
          title === "Choose an order" ? "Find an order" : "Find a catalog item"
        }
        maxLength={160}
        totalCount={items.length}
        onHeightChange={setFooterHeight}
      />
    </MobileScreen>
  )
}

export function SharedTargetRow({
  title,
  detail,
  onPress,
  disabled,
}: { title: string; detail?: string; onPress(): void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="min-h-[54px] flex-row items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-3.5 py-2.5 disabled:opacity-60"
      onPress={onPress}
      disabled={disabled}
    >
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold text-foreground">{title}</Text>
        {detail ? (
          <Text className="text-xs text-muted-foreground">{detail}</Text>
        ) : null}
      </View>
      <Icon name="ChevronRight" className="size-[16px] text-muted-foreground" />
    </Pressable>
  )
}

/** A shared file never follows an async command into another session or Store. */
export function useSharedWrite(
  storeId: string,
  onBusy: (busy: boolean) => void,
) {
  const alive = useRef(true)
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  async function run(work: (assertCurrent: () => void) => Promise<void>) {
    if (running.current) return
    running.current = true
    onBusy(true)
    setBusy(true)
    setError(null)
    const origin = getSession()
    const generation = getSessionGeneration()
    const operationalGeneration = getOperationalModeGeneration()
    function assertCurrent() {
      if (
        !alive.current ||
        !origin?.token ||
        !origin.profile.businessId ||
        origin.profile.storeId !== storeId ||
        getSessionGeneration() !== generation ||
        getOperationalModeGeneration() !== operationalGeneration ||
        useOperationalModeStore.getState().isOfflineMode ||
        !onlineManager.isOnline()
      )
        throw new Error(
          "Your session, connection or store changed. Reopen the shared document and try again.",
        )
    }
    try {
      assertCurrent()
      await work(assertCurrent)
    } catch (failure) {
      if (alive.current)
        setError(
          failure instanceof Error
            ? failure.message
            : "This file couldn’t be saved. Try again.",
        )
    } finally {
      running.current = false
      if (alive.current) {
        setBusy(false)
        onBusy(false)
      }
    }
  }
  return { run, busy, error }
}
