import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { getListCreateFabBottom } from "./list-create-fab-model"

type TabSearchBubbleProps = {
  accessibilityLabel: string
  /** The tab bar is hidden; the search FAB drops to the safe-area position. */
  dockHidden: boolean
  maxLength?: number
  onChangeText: (value: string) => void
  /** Reports search focus, e.g. to fold the screen's top card (useSearchFold). */
  onFocusChange?: (focused: boolean) => void
  placeholder: string
  /** @deprecated The search FAB now sits bottom-left, clear of right FABs. */
  rightInset?: number
  testID?: string
  value: string
}

/**
 * Search on tab screens with the floating tab bar (Orders, the Products tab):
 * the shared bottom-left search FAB, raised above the tab bar and riding down
 * with it when the bar hides. It opens into the full field (see
 * FloatingSearchFab) and folds back once the field is empty and loses focus.
 */
export function TabSearchBubble({
  accessibilityLabel,
  dockHidden,
  maxLength = 160,
  onChangeText,
  onFocusChange,
  placeholder,
  testID,
  value,
}: TabSearchBubbleProps) {
  const insets = useSafeAreaInsets()
  const restingBottom = getListCreateFabBottom({ bottomInset: insets.bottom })
  const targetBottom = getListCreateFabBottom({
    bottomInset: insets.bottom,
    dockHidden,
    sitsAboveDock: true,
  })

  return (
    <BottomSearchFooter
      accessibilityLabel={accessibilityLabel}
      alwaysShowSearch
      lift={targetBottom - restingBottom}
      localSearch
      maxLength={maxLength}
      onChangeText={onChangeText}
      onFocusChange={onFocusChange}
      placeholder={placeholder}
      testID={testID}
      totalCount={0}
      value={value}
    />
  )
}
