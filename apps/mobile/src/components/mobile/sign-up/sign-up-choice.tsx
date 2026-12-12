import { AuthChip } from "@/components/mobile/green-till/auth-list"
import { WhatsAppMark } from "@/components/mobile/whatsapp-mark"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { cn } from "@/lib/utils"

export function SignUpChoice({
  label,
  onPress,
  selected,
  multiple = false,
}: {
  label: string
  onPress: () => void
  selected: boolean
  multiple?: boolean
}) {
  const largeText = useLargeTextLayout()
  if (!largeText)
    return (
      <AuthChip
        accessibilityRole={multiple ? "checkbox" : "radio"}
        label={label}
        onPress={onPress}
        selected={selected}
        showCheck={multiple}
      />
    )
  return (
    <SetupChoice
      label={label}
      onPress={onPress}
      selected={selected}
      multiple={multiple}
    />
  )
}

export function SetupChoice({
  label,
  selected,
  multiple,
  whatsapp,
  disabled,
  onPress,
}: {
  label: string
  selected: boolean
  multiple?: boolean
  whatsapp?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, selected, disabled }}
      className={cn(
        "min-h-12 flex-row items-center justify-center gap-2 rounded-full border-[1.5px] px-4 py-2 active:opacity-80",
        selected ? "border-primary bg-accent" : "border-transparent bg-muted",
      )}
      disabled={disabled}
      haptic
      onPress={onPress}
    >
      {whatsapp ? <WhatsAppMark size={16} /> : null}
      <Text
        className={cn(
          "shrink text-center text-sm font-semibold [-rn-line-height:22]",
          selected ? "text-primary" : "text-foreground",
        )}
      >
        {label}
      </Text>
    </Pressable>
  )
}
