import { ActionButton } from "@/components/mobile/action-button"
import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { RowDivider } from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Directory, File, Paths } from "expo-file-system"
import { useRouter } from "expo-router"
import * as Sharing from "expo-sharing"
import { useEffect, useRef, useState } from "react"
import { ScrollView, useWindowDimensions } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import type Svg from "react-native-svg"
import {
  POSTER_HEIGHT,
  POSTER_WIDTH,
  ShoppingCodePoster,
} from "./shopping-code-poster"
import { businessInitials, shoppingPosterFileName } from "./shopping-code-qr"

type Person = RouterOutputs["shopping"]["people"]["list"][number]
type Format = "image" | "print"

const EXPORT_SIZE: Record<Format, number> = { image: 1080, print: 1240 }

function joinedLabel(date: Date | string) {
  return new Date(date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  })
}

function personName(person: Person) {
  return person.displayName?.trim() || "Guest phone"
}

/** Renders the poster to a PNG in the cache and opens the share sheet. */
async function sharePoster(poster: Svg, businessName: string, format: Format) {
  const width = EXPORT_SIZE[format]
  const height = Math.round((width * POSTER_HEIGHT) / POSTER_WIDTH)
  const base64 = await new Promise<string>((resolve) =>
    poster.toDataURL(resolve, { width, height }),
  )
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  const directory = new Directory(Paths.cache, "shopping-code")
  if (!directory.exists) directory.create()
  const file = new File(directory, shoppingPosterFileName(businessName, format))
  if (file.exists) file.delete()
  file.create()
  file.write(bytes)
  if (!(await Sharing.isAvailableAsync()))
    throw new Error("Sharing isn’t available on this phone.")
  await Sharing.shareAsync(file.uri, {
    dialogTitle:
      format === "print"
        ? "Print the shopping card"
        : "Share the shopping code",
    mimeType: "image/png",
    UTI: "public.png",
  })
}

/**
 * Owner's Shopping access (Workshop scan-to-join 02): the private access code
 * as a poster to share or print, who joined with it, switching it off and
 * issuing a new one, and removing a person.
 */
export function ShoppingAccessScreen() {
  const router = useRouter()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const access = useQuery(
    trpc.shopping.access.queryOptions(undefined, { retry: false }),
  )
  const enabled = access.data?.enabled === true && access.data.canManage
  const code = useQuery(
    trpc.shopping.codes.current.queryOptions(undefined, {
      enabled,
      retry: false,
    }),
  )
  const people = useQuery(
    trpc.shopping.people.list.queryOptions(undefined, {
      enabled,
      retry: false,
    }),
  )
  const [format, setFormat] = useState<Format>("image")
  const [sharing, setSharing] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const [removing, setRemoving] = useState<Person | null>(null)
  const [error, setError] = useState<string | null>(null)
  const poster = useRef<Svg>(null)

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.shopping.codes.current.queryFilter()),
      queryClient.invalidateQueries(trpc.shopping.people.list.queryFilter()),
    ])
  const turnOn = useMutation(
    trpc.shopping.settings.setEnabled.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: () =>
        queryClient.invalidateQueries(trpc.shopping.access.queryFilter()),
    }),
  )
  const reissue = useMutation(
    trpc.shopping.codes.reissue.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: async () => {
        await refresh()
        Toast.show("New code issued. Share it with your runner.", {
          position: "top",
          type: "success",
        })
      },
    }),
  )
  const remove = useMutation(
    trpc.shopping.people.remove.mutationOptions({
      onError: (cause) => setError(cause.message),
      onSuccess: () => refresh(),
    }),
  )

  const businessName = access.data?.business.name ?? "Your business"
  const current = (people.data ?? []).filter(
    (person) => person.status !== "REMOVED",
  )
  const onCode = current.filter((person) => person.codeId === code.data?.id)
  const posterWidth = Math.min(width - 40, 420)

  const share = async () => {
    if (!poster.current || sharing) return
    setSharing(true)
    setError(null)
    try {
      await sharePoster(poster.current, businessName, format)
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The code couldn’t be shared.",
      )
    } finally {
      setSharing(false)
    }
  }

  const more =
    enabled && code.data ? (
      <Pressable
        accessibilityLabel="Switch off this code"
        accessibilityRole="button"
        className="size-11 items-center justify-center rounded-full bg-card shadow-sm"
        haptic
        onPress={() => setRevoking(true)}
      >
        <Icon className="size-[20px] text-foreground" name="more" />
      </Pressable>
    ) : undefined

  return (
    <MobileWorkflowChrome
      closeLabel="Close Shopping access"
      hideHeader={false}
      keyboardBottomOffset={0}
      onClose={() => router.back()}
      title="Shopping access"
      trailing={more}
    >
      <ScrollView
        contentContainerStyle={{
          gap: 16,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: 20,
          paddingTop: 4,
        }}
      >
        {error ? (
          <StatusBanner
            icon="TriangleAlert"
            message={error}
            tone="destructive"
          />
        ) : null}
        {access.isPending ? (
          <ListSkeleton count={3} label="Loading Shopping access" />
        ) : !enabled ? (
          <View className="items-start gap-3 rounded-[24px] bg-card p-5">
            <View className="size-12 items-center justify-center rounded-2xl bg-tint-lilac">
              <Icon
                className="size-[22px] text-tint-lilac-foreground"
                name="ShoppingBag"
              />
            </View>
            <Text
              accessibilityRole="header"
              className="text-lg font-extrabold [-rn-line-height:24] text-foreground"
            >
              Shopping is off
            </Text>
            <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
              {`Turn it on to give a runner a code to record shopping trips for ${businessName}. No sales, stock or money.`}
            </Text>
            {access.data?.canManage ? (
              <ActionButton
                className="self-stretch"
                isLoading={turnOn.isPending}
                onPress={() => turnOn.mutate({ enabled: true })}
              >
                Turn on Shopping
              </ActionButton>
            ) : null}
          </View>
        ) : code.isPending ? (
          <ListSkeleton count={2} label="Loading the code" />
        ) : code.data ? (
          <>
            <View className="items-center">
              <View
                className="overflow-hidden rounded-[24px] border border-border"
                collapsable={false}
              >
                <ShoppingCodePoster
                  ref={poster}
                  businessName={businessName}
                  codeHint={`CODE · ${code.data.tokenHint.toUpperCase()}`}
                  url={code.data.url}
                  width={posterWidth}
                />
              </View>
            </View>
            <View
              accessibilityRole="tablist"
              className="flex-row rounded-[14px] border border-border bg-muted p-[3px]"
            >
              {(
                [
                  ["image", "Image", "Image"],
                  ["print", "Print card", "Printer"],
                ] as Array<[Format, string, IconKeys]>
              ).map(([value, label, icon]) => (
                <Pressable
                  key={value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: format === value }}
                  className={
                    format === value
                      ? "min-h-[40px] flex-1 flex-row items-center justify-center gap-1.5 rounded-[11px] bg-card px-2 shadow-sm"
                      : "min-h-[40px] flex-1 flex-row items-center justify-center gap-1.5 rounded-[11px] px-2"
                  }
                  onPress={() => setFormat(value)}
                >
                  <Icon className="size-[16px] text-foreground" name={icon} />
                  <Text className="text-sm font-bold text-foreground">
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <ActionButton
              icon={format === "print" ? "Printer" : "Share"}
              isLoading={sharing}
              loadingLabel="Preparing"
              onPress={share}
            >
              {format === "print" ? "Print card" : "Share image"}
            </ActionButton>

            <Text
              accessibilityRole="header"
              className="mt-2 px-1 text-base font-extrabold text-foreground"
            >
              {`People (${current.length})`}
            </Text>
            <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
              {people.isPending ? (
                <ListSkeleton
                  count={2}
                  label="Loading people"
                  variant="person"
                />
              ) : current.length === 0 ? (
                <View className="min-h-[76px] flex-row items-center gap-3 px-3.5 py-3">
                  <Avatar icon="User" tint="muted" />
                  <View className="min-w-0 flex-1">
                    <Text className="text-[15px] font-bold text-foreground">
                      No one yet
                    </Text>
                    <Text className="text-sm text-muted-foreground">
                      Share the code with your runner.
                    </Text>
                  </View>
                </View>
              ) : (
                current.map((person, index) => (
                  <View key={person.id}>
                    {index > 0 ? <RowDivider position="top" /> : null}
                    <Pressable
                      accessibilityHint="Opens remove"
                      accessibilityRole="button"
                      className="min-h-[64px] flex-row items-center gap-3 px-3.5 py-3"
                      onPress={() => setRemoving(person)}
                    >
                      {person.status === "GUEST" ? (
                        <Avatar icon="Smartphone" tint="muted" />
                      ) : (
                        <Avatar
                          initials={businessInitials(personName(person))}
                        />
                      )}
                      <View className="min-w-0 flex-1">
                        <Text
                          className="text-[15px] font-bold text-foreground"
                          numberOfLines={1}
                        >
                          {personName(person)}
                        </Text>
                        <Text
                          className="text-[13px] text-muted-foreground"
                          numberOfLines={1}
                        >
                          {`Joined ${joinedLabel(person.joinedAt)}`}
                        </Text>
                      </View>
                      <StatusPill guest={person.status === "GUEST"} />
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          </>
        ) : code.isError ? (
          <StatusBanner
            icon="TriangleAlert"
            message={code.error.message}
            tone="destructive"
          />
        ) : null}
      </ScrollView>

      <ConfirmSheet
        open={revoking}
        onClose={() => setRevoking(false)}
        title={`Switch off code ${code.data?.tokenHint.toUpperCase() ?? ""}?`}
        body="It stops working now and you get a new code to share."
        confirmLabel="Switch off and issue new"
        onConfirm={() => reissue.mutate(undefined)}
      >
        {onCode.length ? (
          <View className="gap-2 rounded-2xl bg-muted p-3">
            {onCode.map((person) => (
              <View key={person.id} className="flex-row items-center gap-2.5">
                <Icon
                  className={`size-[16px] ${person.status === "GUEST" ? "text-destructive" : "text-primary"}`}
                  name={person.status === "GUEST" ? "X" : "Check"}
                />
                <Text className="min-w-0 flex-1 text-sm text-foreground">
                  {person.status === "GUEST"
                    ? `${personName(person)} loses access`
                    : `${personName(person)} keeps access`}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </ConfirmSheet>
      <ConfirmSheet
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing ? personName(removing) : ""}?`}
        body={`They stop recording trips for ${businessName}. Trips they already recorded stay.`}
        confirmLabel="Remove"
        onConfirm={() => {
          if (removing) remove.mutate({ joinId: removing.id })
        }}
      />
    </MobileWorkflowChrome>
  )
}

function Avatar({
  icon,
  initials,
  tint = "lilac",
}: {
  icon?: IconKeys
  initials?: string
  tint?: "lilac" | "muted"
}) {
  return (
    <View
      className={`size-10 items-center justify-center rounded-full ${tint === "lilac" ? "bg-tint-lilac" : "bg-muted"}`}
    >
      {icon ? (
        <Icon className="size-[18px] text-muted-foreground" name={icon} />
      ) : (
        <Text className="text-sm font-extrabold text-tint-lilac-foreground">
          {initials}
        </Text>
      )}
    </View>
  )
}

function StatusPill({ guest }: { guest: boolean }) {
  return (
    <View
      className={`flex-row items-center gap-1.5 rounded-full px-2.5 py-1 ${guest ? "bg-tint-amber" : "bg-tint-mint"}`}
    >
      <View
        className={`size-1.5 rounded-full ${guest ? "bg-tint-amber-foreground" : "bg-tint-mint-foreground"}`}
      />
      <Text
        className={`text-xs font-bold ${guest ? "text-tint-amber-foreground" : "text-tint-mint-foreground"}`}
      >
        {guest ? "This phone only" : "Secured"}
      </Text>
    </View>
  )
}

function ConfirmSheet({
  open,
  onClose,
  title,
  body,
  confirmLabel,
  onConfirm,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  body: string
  confirmLabel: string
  onConfirm: () => void
  children?: React.ReactNode
}) {
  const modal = useModal()
  useEffect(() => {
    if (open) modal.present()
    else modal.dismiss()
  }, [open, modal.present, modal.dismiss])
  return (
    <Modal ref={modal.ref} enableDynamicSizing hideHeader onDismiss={onClose}>
      <BottomSheetView
        style={{ gap: 12, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Text
          accessibilityRole="header"
          className="pt-2 text-[19px] font-extrabold tracking-[-0.4px] [-rn-line-height:24] text-foreground"
        >
          {title}
        </Text>
        <Text className="text-sm [-rn-line-height:21] text-muted-foreground">
          {body}
        </Text>
        {children}
        <View className="gap-1.5 pt-1">
          <ActionButton
            variant="destructive"
            onPress={() => {
              onConfirm()
              modal.dismiss()
            }}
          >
            {confirmLabel}
          </ActionButton>
          <ActionButton variant="ghost" onPress={() => modal.dismiss()}>
            Cancel
          </ActionButton>
        </View>
      </BottomSheetView>
    </Modal>
  )
}
