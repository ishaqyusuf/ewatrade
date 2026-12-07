import { Icon } from "@/components/ui/icon"
import { useColors } from "@/hooks/use-color"
import { getBaseUrl } from "@/lib/base-url"
import { getSession } from "@/lib/session-store"
import { Image } from "expo-image"
import { useState } from "react"
import { View } from "react-native"
import type { LocalProduct } from "./cart-model"

/**
 * A product's photo: the copy taken on this phone while it uploads, then the
 * server thumbnail. A loose box icon when there is no photo.
 */
export function ProductThumb({
  product,
  localUri,
  size = 52,
}: {
  product: Pick<LocalProduct, "photoId" | "name">
  /** File on this phone for a photo taken here. */
  localUri?: string | null
  size?: number
}) {
  const colors = useColors()
  const [failed, setFailed] = useState(false)
  const session = getSession()
  const remote =
    product.photoId && session?.token && session.profile.businessSlug
      ? {
          uri: `${getBaseUrl()}/api/shopping/photos/${encodeURIComponent(product.photoId)}/content?variant=thumbnail`,
          headers: {
            "x-app-authorization": `Bearer ${session.token}`,
            "x-tenant-slug": session.profile.businessSlug,
          },
          cacheKey: `shopping-photo-${product.photoId}-thumbnail`,
        }
      : null
  const source = localUri ? { uri: localUri } : !failed ? remote : null
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.muted,
        borderRadius: Math.round(size * 0.27),
        height: size,
        justifyContent: "center",
        overflow: "hidden",
        width: size,
      }}
    >
      {source ? (
        <Image
          accessibilityLabel={product.name ?? "Item photo"}
          cachePolicy="memory-disk"
          contentFit="cover"
          onError={() => setFailed(true)}
          recyclingKey={source.uri}
          source={source}
          style={{ height: "100%", width: "100%" }}
          transition={120}
        />
      ) : (
        <Icon
          className="size-[22px]"
          color={colors.mutedForeground}
          name="Package"
        />
      )}
    </View>
  )
}
