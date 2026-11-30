import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { ScrollView } from "react-native"

/** Full-screen form: the stock level that triggers a Low stock alert. */
export function LowStockLevelScreen({
  initialLevel,
  name,
  productId,
}: {
  initialLevel: string
  name: string
  productId: string
}) {
  const trpc = useTRPC()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [level, setLevel] = useState(initialLevel)
  const [error, setError] = useState<string | null>(null)
  const save = useMutation(
    trpc.inventory.setLowStockLevel.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries(
          trpc.inventory.lowStockLevel.pathFilter(),
        )
        if (router.canGoBack()) router.back()
      },
      onError: (failure) => setError(failure.message),
    }),
  )
  const trimmed = level.trim()
  const valid = trimmed === "" || /^\d+(\.\d+)?$/.test(trimmed)
  return (
    <ScrollView
      className="flex-1"
      contentContainerClassName="gap-4 px-[18px] pb-12"
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-3 rounded-[20px] bg-card p-4 shadow-sm">
        <FormField
          autoFocus
          keyboardType="decimal-pad"
          label={`Alert when ${name} drops to`}
          maxLength={20}
          onChangeText={(value) => {
            setError(null)
            setLevel(value)
          }}
          placeholder="For example 5"
          testID="low-stock-level-input"
          value={level}
          variant="green-gate"
        />
        <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
          Counted in the item's main unit. Leave it empty to only hear when it
          runs out.
        </Text>
        {error || !valid ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-xs text-destructive"
          >
            {error ?? "Enter a number, like 5 or 2.5."}
          </Text>
        ) : null}
      </View>
      <ActionButton
        disabled={!valid}
        isLoading={save.isPending}
        loadingLabel="Saving…"
        onPress={() =>
          save.mutate({ productId, lowStockLevel: trimmed || null })
        }
        testID="low-stock-level-save"
      >
        Save
      </ActionButton>
    </ScrollView>
  )
}
