import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import type { SharedDocument } from "@/lib/shared-document"
import { View } from "react-native"

export function SharedDocumentBar({
  title,
  onBack,
  close = false,
  disabled = false,
}: { title: string; onBack(): void; close?: boolean; disabled?: boolean }) {
  return (
    <View className="min-h-11 flex-row items-center gap-3">
      <PreviewControl
        title={close ? "Close preview" : "Back"}
        icon={close ? "X" : "ArrowLeft"}
        onPress={onBack}
        disabled={disabled}
      />
      <Text
        accessibilityRole="header"
        className="min-w-0 flex-1 text-center text-base font-extrabold text-foreground"
      >
        {title}
      </Text>
      <View className="w-11" />
    </View>
  )
}

export function SharedFileLabel({ document }: { document: SharedDocument }) {
  const isPdf = document.contentType === "application/pdf"
  const size =
    document.size < 1024 * 1024
      ? `${Math.max(1, Math.round(document.size / 1024))} KB`
      : `${(document.size / (1024 * 1024)).toFixed(1)} MB`
  const format = {
    "image/jpeg": "JPG",
    "image/png": "PNG",
    "image/webp": "WebP",
    "application/pdf": "PDF",
  }[document.contentType]
  return (
    <View className="flex-row items-center gap-3">
      <View className="size-10 items-center justify-center rounded-xl bg-accent">
        <Icon
          name={isPdf ? "FileText" : "Image"}
          className="size-[20px] text-primary"
        />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-extrabold text-foreground">
          {document.fileName}
        </Text>
        <Text className="text-xs text-muted-foreground">
          {format} · {size}
          {isPdf
            ? ` · ${document.pageCount} ${document.pageCount === 1 ? "page" : "pages"}`
            : ""}
        </Text>
      </View>
    </View>
  )
}

export function PreviewControl({
  title,
  icon,
  disabled,
  onPress,
}: { title: string; icon: IconKeys; disabled?: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="size-11 items-center justify-center rounded-full border border-border bg-card disabled:opacity-50"
      disabled={disabled}
      onPress={onPress}
    >
      <Icon name={icon} className="size-[20px] text-foreground" />
    </Pressable>
  )
}
