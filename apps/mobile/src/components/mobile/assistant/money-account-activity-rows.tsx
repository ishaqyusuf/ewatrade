import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import {
  type GeneralMoneyAccountActivity,
  MONEY_ACCOUNT_ACTIVITY_APP_PREVIEW,
  activityAmount,
  moneyAccountActivitySubline,
} from "@ewatrade/assistant/general/contracts"
import { ActionButton } from "../action-button"

/**
 * One account's latest transactions under its balance (Workshop MA13): the
 * first three rows, then the account page for the rest. Opens only for the
 * business and Store the read came from.
 */
export function MoneyAccountActivityRows({
  activity,
  scope,
  disabled,
  onOpen,
}: {
  activity: GeneralMoneyAccountActivity
  scope: { tenantId?: string; storeId?: string }
  disabled: boolean
  onOpen: (accountId: string) => void
}) {
  const rows = activity.rows.slice(0, MONEY_ACCOUNT_ACTIVITY_APP_PREVIEW)
  const sameScope =
    activity.origin.tenantId === scope.tenantId &&
    activity.origin.storeId === scope.storeId
  const more = activity.more || activity.rows.length > rows.length
  return (
    <View className="gap-2 pt-1">
      {rows.length ? (
        rows.map((row, index) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: rows can repeat
            key={index}
            className="flex-row items-center gap-3 rounded-xl bg-muted/40 p-3"
          >
            <View className="flex-1 gap-0.5">
              <Text className="font-semibold text-foreground">{row.title}</Text>
              <Text className="text-sm text-muted-foreground">
                {moneyAccountActivitySubline(row, activity.timeZone)}
              </Text>
            </View>
            <Text className="font-semibold text-foreground">
              {activityAmount(row.amountMinor, activity.currencyCode)}
            </Text>
          </View>
        ))
      ) : (
        <Text className="text-sm text-muted-foreground">
          No transactions yet.
        </Text>
      )}
      {sameScope ? (
        <ActionButton
          variant="outline"
          disabled={disabled}
          accessibilityLabel={`Open ${activity.account}`}
          onPress={() => onOpen(activity.accountId)}
        >
          {more ? "View all transactions" : "Open account"}
        </ActionButton>
      ) : null}
    </View>
  )
}
