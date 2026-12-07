import { ActionButton } from "@/components/mobile/action-button"
import { SimpleCatalogItemScreen } from "@/components/mobile/catalog-setup/catalog-setup-screen"
import type { CatalogImageDraft } from "@/components/mobile/catalog-setup/use-catalog-image-draft"
import { MobileScreen } from "@/components/mobile/screen"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { useDebounce } from "@/hooks/use-debounce"
import { uploadMobileCatalogPhoto } from "@/lib/catalog-photo-upload"
import { canEditMobileCatalog } from "@/lib/mobile-roles"
import { sharedCatalogAvailability } from "@/lib/shared-document-policy"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import type { RouterInputs } from "@ewatrade/api/trpc/routers/_app"
import { catalogImageUsage } from "@ewatrade/utils/catalog-image-editor"
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { Image } from "expo-image"
import { useCallback, useRef, useState } from "react"
import { View } from "react-native"
import {
  SharedDestinationLayout,
  type SharedDestinationProps,
  SharedTargetPicker,
  useSharedWrite,
} from "./shared-document-destination"
import { SharedDocumentBar } from "./shared-document-ui"

export function SharedCatalogDestination(props: SharedDestinationProps) {
  const { profile } = useAuthContext()
  if (
    sharedCatalogAvailability(
      props.document.contentType,
      canEditMobileCatalog(profile),
    )
  )
    return (
      <SharedDestinationLayout title="Catalog image" {...props}>
        <StatusBanner message="Choose a supported image and a workspace where you can edit the Catalog." />
      </SharedDestinationLayout>
    )
  return <CatalogTarget {...props} />
}

function CatalogTarget(props: SharedDestinationProps) {
  const { document, onBack, onComplete, setBusy } = props
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const [value, setValue] = useState("")
  const [itemId, setItemId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const reportSaving = useCallback(
    (value: boolean) => {
      setSaving(value)
      setBusy(value)
    },
    [setBusy],
  )
  const query = useDebounce(value.trim(), 200)
  const items = useInfiniteQuery(
    trpc.catalog.listItemsPage.infiniteQueryOptions(
      { limit: 20, query, status: "active" },
      {
        enabled: !offline && !itemId && !creating,
        retry: false,
        getNextPageParam: (page) => page.nextCursor,
      },
    ),
  )
  if (itemId)
    return (
      <CatalogReview
        {...props}
        itemId={itemId}
        onBack={() => setItemId(null)}
      />
    )
  if (creating) {
    const image: CatalogImageDraft = {
      id: document.id,
      uri: document.uri,
      mimeType: document.contentType,
      fileName: document.fileName,
      sizeBytes: document.size,
      source: "shared",
    }
    return (
      <MobileScreen scroll={false} contentClassName="gap-2 px-[18px] pt-1">
        <SharedDocumentBar
          title="Add catalog item"
          disabled={saving}
          onBack={() => setCreating(false)}
        />
        <View className="flex-1">
          <SimpleCatalogItemScreen
            initialImage={image}
            onComplete={onComplete}
            onSaveBusyChange={reportSaving}
          />
        </View>
      </MobileScreen>
    )
  }
  const results = offline
    ? []
    : (items.data?.pages.flatMap((page) => page.items) ?? [])
  return (
    <SharedTargetPicker
      title="Choose a catalog item"
      document={document}
      onBack={onBack}
      value={value}
      setValue={setValue}
      items={results.map((item) => ({
        id: item.id,
        title: item.name,
        detail: item.kind === "product" ? "Goods" : "Service",
      }))}
      onSelect={setItemId}
      empty={
        offline
          ? "Reconnect to choose a catalog item."
          : "No matching catalog items."
      }
      loading={!offline && items.isPending}
      error={items.error?.message}
      retry={() => void items.refetch()}
      next={
        items.hasNextPage && !items.isFetchingNextPage && !offline
          ? () => void items.fetchNextPage()
          : undefined
      }
      footer={
        <ActionButton
          variant="outline"
          disabled={offline}
          onPress={() => setCreating(true)}
        >
          Add catalog item
        </ActionButton>
      }
    />
  )
}

function CatalogReview({
  itemId,
  document,
  storeId,
  onBack,
  setBusy,
  onComplete,
}: SharedDestinationProps & { itemId: string }) {
  const write = useSharedWrite(storeId, setBusy)
  const trpc = useTRPC()
  const client = useQueryClient()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const detail = useQuery(
    trpc.catalog.getItem.queryOptions(
      { itemId },
      { retry: false, enabled: !offline, refetchOnMount: "always" },
    ),
  )
  const createIntent = useMutation(
    trpc.catalog.photos.createIntent.mutationOptions(),
  )
  const replace = useMutation(trpc.catalog.photos.replace.mutationOptions())
  const attempted = useRef<RouterInputs["catalog"]["photos"]["replace"] | null>(
    null,
  )
  const item = detail.data
  const previousPhotos =
    item?.photos.filter((photo) => photo.storeId === storeId) ?? []
  const illustration =
    item?.illustrations.find((entry) => entry.storeId === storeId)
      ?.illustrationId ?? null

  function attach() {
    if (!item || document.contentType === "application/pdf") return
    void write.run(async (guard) => {
      if (!attempted.current) {
        if (previousPhotos.length >= 8)
          throw new Error("This item already has eight photos in this store.")
        const assetId = await uploadMobileCatalogPhoto({
          image: { uri: document.uri, mimeType: document.contentType },
          prepare: true,
          storeId,
          clientOperationId: `share-photo-${document.id}-${itemId}`,
          assertCurrent: guard,
          createIntent: createIntent.mutateAsync,
        })
        const currentIds = previousPhotos.map((photo) => photo.assetId)
        if (currentIds.includes(assetId)) {
          onComplete()
          return
        }
        const usages = previousPhotos.map(catalogImageUsage)
        attempted.current = {
          catalogItemId: itemId,
          storeId,
          clientOperationId: `share-attach-${document.id}-${itemId}`,
          assetIds: [...currentIds, assetId],
          photoUsages: [...usages, [null]],
          expectedAssetIds: currentIds,
          expectedPhotoUsages: usages,
          expectedIllustrationId: illustration,
          illustrationId: null,
        }
      }
      guard()
      await replace.mutateAsync(attempted.current)
      guard()
      void client.invalidateQueries({ queryKey: trpc.catalog.pathKey() })
      onComplete()
    })
  }

  return (
    <SharedDestinationLayout
      title="Images"
      document={document}
      onBack={onBack}
      busy={write.busy}
    >
      <Image
        accessibilityLabel="Image to add to Catalog"
        cachePolicy="none"
        contentFit="contain"
        source={document.uri}
        style={{ width: "100%", height: 220 }}
      />
      {item ? (
        <Text className="text-lg font-extrabold">{item.name}</Text>
      ) : null}
      {illustration ? (
        <StatusBanner message="Adding this photo will replace the item’s current illustration for this store." />
      ) : null}
      {write.error || detail.error ? (
        <StatusBanner
          tone="destructive"
          message={write.error ?? detail.error?.message ?? ""}
        />
      ) : null}
      {previousPhotos.length >= 8 && !attempted.current ? (
        <StatusBanner message="This item already has eight photos in this store." />
      ) : null}
      <ActionButton
        disabled={
          offline ||
          !detail.isFetchedAfterMount ||
          detail.isError ||
          !item ||
          (previousPhotos.length >= 8 && !attempted.current)
        }
        isLoading={write.busy}
        onPress={attach}
      >
        Add image
      </ActionButton>
    </SharedDestinationLayout>
  )
}
