import { ActionButton } from "@/components/mobile/action-button"
import { MobileScreen } from "@/components/mobile/screen"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { canEditMobileCatalog, normalizeMobileRole } from "@/lib/mobile-roles"
import {
  type SharedDocument,
  sharedDocumentNative,
} from "@/lib/shared-document"
import {
  sharedCatalogAvailability,
  sharedTransactionAvailability,
} from "@/lib/shared-document-policy"
import { BottomSheetScrollView } from "@gorhom/bottom-sheet"
import {
  type NavigationAction,
  useNavigation,
  usePreventRemove,
} from "@react-navigation/native"
import { Image } from "expo-image"
import { useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native"
import { SharedCatalogDestination } from "./shared-catalog-destination"
import {
  PreviewControl,
  SharedDocumentBar,
  SharedFileLabel,
} from "./shared-document-ui"
import { SharedOrderDestination } from "./shared-order-destination"
import { SharedTransactionDestination } from "./shared-transaction-destination"

type Destination = "catalog" | "order" | "finance"

const actions = [
  {
    id: "catalog",
    title: "Catalog image",
    detail: "Add to an item’s images",
    icon: "Image",
    tint: "bg-accent",
    ink: "text-primary",
  },
  {
    id: "order",
    title: "Order payment receipt",
    detail: "Attach to an order payment",
    icon: "Receipt",
    tint: "bg-tint-mint",
    ink: "text-tint-mint-foreground",
  },
  {
    id: "finance",
    title: "Record transaction",
    detail: "Use as evidence in Finance",
    icon: "ArrowLeftRight",
    tint: "bg-tint-sky",
    ink: "text-tint-sky-foreground",
  },
] as const satisfies ReadonlyArray<{
  id: Destination
  title: string
  detail: string
  icon: IconKeys
  tint: string
  ink: string
}>

export function SharedDocumentScreen({
  document,
  discard,
  storeId,
}: { document: SharedDocument; discard(): void; storeId: string }) {
  const { profile } = useAuthContext()
  const [destination, setDestination] = useState<Destination | null>(null)
  const [showSheet, setShowSheet] = useState(true)
  const [leaving, setLeaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState(0)
  const [zoom, setZoom] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [pdf, setPdf] = useState<{
    page: number
    attempt: number
    uri: string | null
  }>()
  const [imageFailed, setImageFailed] = useState(false)
  const next = useRef<Destination | null>(null)
  const leaveAction = useRef<NavigationAction | null>(null)
  const navigation = useNavigation()
  const sheet = useModal()
  const { width, height } = useWindowDimensions()
  const isPdf = document.contentType === "application/pdf"
  const isFinanceManager = ["OWNER", "ADMIN"].includes(
    normalizeMobileRole(profile?.role),
  )
  const dismissing = useRef(false)
  const finished = useRef(false)

  useEffect(() => {
    if (destination || !showSheet) return
    const timer = setTimeout(sheet.present, 220)
    return () => clearTimeout(timer)
  }, [destination, sheet.present, showSheet])

  useEffect(() => {
    if (!isPdf || !sharedDocumentNative) return
    let current = true
    void sharedDocumentNative.renderPage(document.id, page).then(
      (uri) => {
        if (current) setPdf({ page, attempt: loadAttempt, uri })
      },
      () => {
        if (current) setPdf({ page, attempt: loadAttempt, uri: null })
      },
    )
    return () => {
      current = false
    }
  }, [document.id, isPdf, loadAttempt, page])

  function leave(action?: NavigationAction) {
    leaveAction.current = action ?? null
    setLeaving(true)
  }

  useEffect(() => {
    if (!leaving || finished.current) return
    finished.current = true
    if (leaveAction.current) navigation.dispatch(leaveAction.current)
    else if (navigation.canGoBack()) navigation.goBack()
    discard()
  }, [discard, leaving, navigation])

  function backToOptions() {
    setDestination(null)
    setShowSheet(true)
  }

  function confirmClose(action?: NavigationAction) {
    if (busy || dismissing.current) return
    dismissing.current = true
    Alert.alert(
      "Discard shared document?",
      "The copy in EwaTrade will be removed.",
      [
        {
          text: "Keep document",
          style: "cancel",
          onPress: () => {
            dismissing.current = false
          },
        },
        { text: "Discard", style: "destructive", onPress: () => leave(action) },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          dismissing.current = false
        },
      },
    )
  }

  usePreventRemove(!leaving, ({ data }) => {
    if (busy) return
    if (destination) backToOptions()
    else if (showSheet) sheet.dismiss()
    else confirmClose(data.action)
  })

  function choose(id: Destination) {
    next.current = id
    sheet.dismiss()
  }

  const preview = isPdf
    ? pdf?.page === page && pdf.attempt === loadAttempt
      ? pdf.uri
      : undefined
    : document.uri
  const unavailable = preview === null || imageFailed

  if (destination) {
    const props = {
      document,
      storeId,
      onBack: backToOptions,
      setBusy,
      onComplete: () => leave(),
    }
    if (destination === "catalog")
      return <SharedCatalogDestination {...props} />
    if (destination === "order") return <SharedOrderDestination {...props} />
    return <SharedTransactionDestination {...props} />
  }

  return (
    <MobileScreen
      contentClassName="gap-3 px-[18px] pb-0 pt-1"
      scroll={false}
      testID="shared-document"
    >
      <SharedDocumentBar
        title="Shared document"
        close
        onBack={() => confirmClose()}
      />
      <SharedFileLabel document={document} />
      <View
        style={{
          flex: 1,
          marginBottom: showSheet ? Math.min(225, height * 0.28) : 0,
          minHeight: 0,
        }}
      >
        <View className="min-h-0 flex-1 overflow-hidden rounded-[18px] border border-border bg-muted">
          {unavailable ? (
            <View className="justify-center gap-3 p-3">
              <StatusBanner
                tone="destructive"
                title="Preview unavailable"
                message="The document could not be rendered."
              />
              <ActionButton
                variant="outline"
                onPress={() => {
                  setPdf(undefined)
                  setImageFailed(false)
                  setLoadAttempt((value) => value + 1)
                }}
              >
                Try again
              </ActionButton>
            </View>
          ) : !preview ? (
            <View className="flex-1 justify-center">
              <ActivityIndicator accessibilityLabel="Preparing preview" />
            </View>
          ) : zoom ? (
            <ScrollView className="flex-1" horizontal>
              <ScrollView
                style={{ width: width * 1.7 }}
                contentContainerStyle={{ flexGrow: 1 }}
              >
                <Image
                  accessibilityLabel="Enlarged shared file"
                  cachePolicy="none"
                  contentFit="contain"
                  source={preview}
                  style={{ width: "100%", height: width * 2.1 }}
                />
              </ScrollView>
            </ScrollView>
          ) : (
            <Image
              key={`${preview}:${loadAttempt}`}
              accessibilityLabel="Shared file preview"
              cachePolicy="none"
              contentFit="contain"
              source={preview}
              style={{ flex: 1, margin: 12 }}
              onError={() => setImageFailed(true)}
            />
          )}
        </View>
      </View>
      {!showSheet ? (
        <>
          <View className="min-h-11 flex-row items-center justify-center gap-2">
            {isPdf ? (
              <>
                <PreviewControl
                  title="Previous page"
                  icon="ChevronLeft"
                  disabled={page === 0}
                  onPress={() => {
                    setImageFailed(false)
                    setPage(page - 1)
                  }}
                />
                <Text
                  className="text-sm text-muted-foreground"
                  accessibilityLiveRegion="polite"
                >
                  Page {page + 1} of {document.pageCount}
                </Text>
                <PreviewControl
                  title="Next page"
                  icon="ChevronRight"
                  disabled={page + 1 >= document.pageCount}
                  onPress={() => {
                    setImageFailed(false)
                    setPage(page + 1)
                  }}
                />
              </>
            ) : null}
            <PreviewControl
              title={zoom ? "Fit to screen" : "Enlarge preview"}
              icon={zoom ? "Minus" : "Plus"}
              disabled={!preview || unavailable}
              onPress={() => setZoom(!zoom)}
            />
          </View>
          <ActionButton
            onPress={() => {
              setZoom(false)
              setShowSheet(true)
            }}
          >
            Use as
          </ActionButton>
        </>
      ) : null}
      <Modal
        ref={sheet.ref}
        title="Use as"
        enableDynamicSizing
        enablePanDownToClose
        onDismiss={() => {
          setShowSheet(false)
          if (next.current) {
            setDestination(next.current)
            next.current = null
          }
        }}
      >
        <BottomSheetScrollView>
          <View className="gap-1 px-4 pb-4">
            {actions.map((action) => {
              const reason =
                action.id === "catalog"
                  ? sharedCatalogAvailability(
                      document.contentType,
                      canEditMobileCatalog(profile),
                    )
                  : action.id === "finance"
                    ? sharedTransactionAvailability(
                        document.size,
                        isFinanceManager,
                      )
                    : null
              const disabled = Boolean(reason)
              return (
                <Pressable
                  key={action.id}
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                  className="min-h-[62px] flex-row items-center gap-3 border-b border-border py-2.5 last:border-b-0"
                  disabled={disabled}
                  onPress={() => choose(action.id)}
                >
                  <View
                    className={`size-10 items-center justify-center rounded-xl ${disabled ? "bg-muted" : action.tint}`}
                  >
                    <Icon
                      name={action.icon}
                      className={`size-[20px] ${disabled ? "text-muted-foreground" : action.ink}`}
                    />
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text
                      className={`text-sm font-extrabold ${disabled ? "text-muted-foreground" : "text-foreground"}`}
                    >
                      {action.title}
                    </Text>
                    <Text className="text-xs text-muted-foreground">
                      {reason ?? action.detail}
                    </Text>
                  </View>
                  {disabled ? null : (
                    <Icon
                      name="ChevronRight"
                      className="size-[16px] text-muted-foreground"
                    />
                  )}
                </Pressable>
              )
            })}
          </View>
        </BottomSheetScrollView>
      </Modal>
    </MobileScreen>
  )
}
