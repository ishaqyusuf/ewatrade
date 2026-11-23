import {
  type NativeModule,
  requireOptionalNativeModule,
} from "expo-modules-core"
import { Platform } from "react-native"

export const SHARED_DOCUMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const
type ContentType = (typeof SHARED_DOCUMENT_TYPES)[number]

export type SharedDocument = {
  id: string
  uri: string
  fileName: string
  contentType: ContentType
  size: number
  pageCount: number
}

declare class SharedDocumentModule extends NativeModule<{
  onSharedDocument: () => void
}> {
  claimNext(): Promise<SharedDocument | null>
  renderPage(id: string, page: number): Promise<string>
  discard(id: string): Promise<void>
}

export const sharedDocumentNative =
  Platform.OS === "web"
    ? null
    : requireOptionalNativeModule<SharedDocumentModule>("SharedDocument")
