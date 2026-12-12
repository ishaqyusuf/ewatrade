import { ActionButton } from "@/components/mobile/action-button"
import { StatusPill } from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { View } from "@/components/ui/view"
import { LAGOON } from "@/lib/brand-theme"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Directory, File, Paths } from "expo-file-system"
import { useRouter } from "expo-router"
import * as Sharing from "expo-sharing"
import { useEffect, useMemo, useRef, useState } from "react"
import { ActivityIndicator } from "react-native"
import Svg, { Path } from "react-native-svg"
import {
  FlatAvatar,
  FlatBanner,
  FlatEmpty,
  FlatIconButton,
  FlatLead,
  FlatRow,
  FlatRows,
  FlatScreen,
  FlatSection,
  useFlatColors,
} from "./flat"
import {
  POSTER_HEIGHT,
  POSTER_WIDTH,
  ShoppingCodePoster,
} from "./shopping-code-poster"
import {
  businessInitials,
  shoppingPosterFileName,
  shoppingQrPath,
} from "./shopping-code-qr"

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
  const colors = useFlatColors()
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

  const share = async (target: Format) => {
    if (!poster.current || sharing) return
    setSharing(true)
    setError(null)
    try {
      await sharePoster(poster.current, businessName, target)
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
      <FlatIconButton
        icon="more"
        label="Switch off this code"
        onPress={() => setRevoking(true)}
      />
    ) : undefined

  const shareRow = (value: Format) => (
    <FlatRow
      key={value}
      accessibilityHint={
        value === "print"
          ? "Opens printing for an A6 card"
          : "Opens the share sheet with the code image"
      }
      chevron={!(sharing && format === value)}
      disabled={sharing}
      end={
        sharing && format === value ? (
          <ActivityIndicator color={colors.mutedForeground} />
        ) : undefined
      }
      lead={<FlatLead icon={value === "print" ? "Printer" : "Share"} />}
      onPress={() => {
        setFormat(value)
        void share(value)
      }}
      sub={value === "print" ? "A6, ready to stick up" : "WhatsApp or any app"}
      title={value === "print" ? "Print card" : "Share image"}
    />
  )

  return (
    <FlatScreen
      closeLabel="Close Shopping access"
      kind="close"
      onClose={() => router.back()}
      title="Shopping access"
      trailing={more}
    >
      {error ? (
        <FlatBanner icon="TriangleAlert" tone="danger">
          {error}
        </FlatBanner>
      ) : null}
      {access.isPending ? (
        <View className="px-[18px]">
          <ListSkeleton count={3} label="Loading Shopping access" />
        </View>
      ) : !enabled ? (
        <FlatEmpty
          actionLabel={access.data?.canManage ? "Turn on Shopping" : undefined}
          icon="ShoppingBag"
          message={`Turn it on to give a runner a code to record shopping trips for ${businessName}. No sales, stock or money.`}
          onAction={
            turnOn.isPending
              ? undefined
              : () => turnOn.mutate({ enabled: true })
          }
          title="Shopping is off"
        />
      ) : code.isPending ? (
        <View className="px-[18px]">
          <ListSkeleton count={2} label="Loading the code" />
        </View>
      ) : code.data ? (
        <>
          <AccessHero
            businessName={businessName}
            tokenHint={code.data.tokenHint}
            url={code.data.url}
          />
          {/* The poster is only drawn for Share and Print: kept mounted
              off-screen so it can be exported as a PNG. */}
          <View
            accessibilityElementsHidden
            collapsable={false}
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={{ left: -10000, position: "absolute", top: 0 }}
          >
            <ShoppingCodePoster
              ref={poster}
              businessName={businessName}
              codeHint={`CODE · ${code.data.tokenHint}`}
              url={code.data.url}
              width={POSTER_WIDTH / 2}
            />
          </View>
          <FlatRows>{(["image", "print"] as Format[]).map(shareRow)}</FlatRows>

          <FlatSection title={`People (${current.length})`} />
          {people.isPending ? (
            <View className="px-[18px]">
              <ListSkeleton count={2} label="Loading people" variant="person" />
            </View>
          ) : current.length === 0 ? (
            <FlatRow
              lead={<FlatAvatar icon="User" />}
              sub="Share the code with your runner."
              title="No one yet"
            />
          ) : (
            <FlatRows>
              {current.map((person) => {
                const guest = person.status === "GUEST"
                return (
                  <FlatRow
                    key={person.id}
                    accessibilityHint="Opens remove"
                    chevron={false}
                    end={
                      <StatusPill
                        label={guest ? "Not secured" : "Secured"}
                        tone={guest ? "warn" : "ok"}
                      />
                    }
                    lead={
                      guest ? (
                        <FlatAvatar icon="Smartphone" />
                      ) : (
                        <FlatAvatar
                          initials={businessInitials(personName(person))}
                        />
                      )
                    }
                    onPress={() => setRemoving(person)}
                    sub={`Joined ${joinedLabel(person.joinedAt)}`}
                    title={personName(person)}
                  />
                )
              })}
            </FlatRows>
          )}
        </>
      ) : code.isError ? (
        <FlatBanner icon="TriangleAlert" tone="danger">
          {code.error.message}
        </FlatBanner>
      ) : null}

      <ConfirmSheet
        open={revoking}
        onClose={() => setRevoking(false)}
        title={`Switch off ${code.data?.tokenHint ?? "this code"}?`}
        body="It stops working now and you get a new code to share."
        confirmLabel="Switch off and issue new"
        onConfirm={() => reissue.mutate(undefined)}
      >
        {onCode.length ? (
          <View
            style={{
              borderBottomColor: colors.line,
              borderBottomWidth: 1,
              borderTopColor: colors.line,
              borderTopWidth: 1,
            }}
          >
            <FlatRows>
              {onCode.map((person) => {
                const guest = person.status === "GUEST"
                return (
                  <FlatRow
                    key={person.id}
                    gutter={0}
                    lead={
                      <FlatLead
                        icon={guest ? "X" : "Check"}
                        tone={guest ? "rose" : "mint"}
                      />
                    }
                    minHeight={48}
                    sub={guest ? "Not secured" : undefined}
                    title={
                      guest
                        ? `${personName(person)} loses access`
                        : `${personName(person)} keeps access`
                    }
                  />
                )
              })}
            </FlatRows>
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
    </FlatScreen>
  )
}

/**
 * The flat QR hero (Workshop scan-to-join 02 v2 owner): business, the code,
 * its short hint and a private note, closed by a hairline. No card.
 */
function AccessHero({
  businessName,
  tokenHint,
  url,
}: {
  businessName: string
  tokenHint: string
  url: string
}) {
  const colors = useFlatColors()
  const qr = useMemo(() => shoppingQrPath(url), [url])
  const quiet = 2
  return (
    <View
      style={{
        alignItems: "center",
        borderBottomColor: colors.line,
        borderBottomWidth: 1,
        gap: 8,
        paddingBottom: 20,
        paddingHorizontal: 24,
        paddingTop: 14,
      }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.muted,
            borderRadius: 8,
            height: 26,
            justifyContent: "center",
            width: 26,
          }}
        >
          <Text className="text-[10px] font-extrabold text-foreground">
            {businessInitials(businessName)}
          </Text>
        </View>
        <Text
          className="text-[16px] font-extrabold text-foreground"
          numberOfLines={1}
        >
          {businessName}
        </Text>
      </View>
      <View
        accessibilityLabel={`QR code for ${businessName}`}
        accessible
        style={{
          backgroundColor: LAGOON.light.paper,
          borderColor: LAGOON.light.paper,
          borderRadius: colors.scheme === "dark" ? 12 : 6,
          borderWidth: colors.scheme === "dark" ? 10 : 0,
          height: 216 + (colors.scheme === "dark" ? 20 : 0),
          marginTop: 6,
          width: 216 + (colors.scheme === "dark" ? 20 : 0),
        }}
      >
        <Svg
          height="100%"
          viewBox={`${-quiet} ${-quiet} ${qr.size + quiet * 2} ${qr.size + quiet * 2}`}
          width="100%"
        >
          <Path d={qr.path} fill={LAGOON.light.ink} />
        </Svg>
      </View>
      <Text className="mt-1 text-[28px] font-extrabold tracking-[0.6px] tabular-nums [-rn-line-height:34] text-foreground">
        {tokenHint}
      </Text>
      <Text className="text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
        Scan to shop for us. Open ẸwáTrade and tap Scan code.
      </Text>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
        <Icon
          className="size-[15px]"
          color={colors.mutedForeground}
          name="Lock"
        />
        <Text className="text-[14px] [-rn-line-height:20] text-muted-foreground">
          Private · gives shopping access
        </Text>
      </View>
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
