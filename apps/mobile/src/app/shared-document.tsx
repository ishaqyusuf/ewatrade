import { useSharedDocument } from "@/components/mobile/shared-document/shared-document-provider"
import { SharedDocumentScreen } from "@/components/mobile/shared-document/shared-document-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { useLocalSearchParams } from "expo-router"

export default function SharedDocumentRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  const { current, discard } = useSharedDocument()
  const { profile } = useAuthContext()
  if (!current || current.id !== id || !profile?.storeId || !profile.businessId)
    return null
  return (
    <SharedDocumentScreen
      document={current}
      discard={() => discard(current.id)}
      key={`${current.id}:${profile.businessId}:${profile.storeId}`}
      storeId={profile.storeId}
    />
  )
}
