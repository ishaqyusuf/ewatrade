import type { ReactNode } from "react"
import { View } from "react-native"
import { FlatScreen, FlatWaiting } from "../flat"

/**
 * Shopping screen chrome, flat (Workshop shopper-app 01 Plain rows): plain
 * back/close icon, centred title, one surface, and actions docked under a
 * hairline. `flush` gives the body to full-width rows; otherwise the body is
 * padded for forms and banners. `keyboard` makes the body ride the keyboard.
 */
export function ShoppingScreen({
  title,
  sub,
  kind = "back",
  closeLabel,
  onClose,
  trailing,
  header,
  footer,
  keyboard = false,
  scroll = true,
  flush = false,
  children,
  testID,
}: {
  title: string
  sub?: ReactNode
  kind?: "back" | "close"
  closeLabel: string
  onClose: () => void
  trailing?: ReactNode
  /** In place of the top bar (the trips home header). */
  header?: ReactNode
  footer?: ReactNode
  keyboard?: boolean
  scroll?: boolean
  /** Full-width body: rows bring their own 18pt gutter. */
  flush?: boolean
  children: ReactNode
  testID?: string
}) {
  return (
    <FlatScreen
      closeLabel={closeLabel}
      footer={footer}
      header={header}
      keyboard={keyboard}
      kind={kind}
      onClose={onClose}
      scroll={scroll}
      sub={sub}
      testID={testID}
      title={title}
      trailing={trailing}
    >
      {flush || !scroll ? (
        children
      ) : (
        <View
          style={{ flexGrow: 1, gap: 14, paddingHorizontal: 18, paddingTop: 6 }}
        >
          {children}
        </View>
      )}
    </FlatScreen>
  )
}

/** Blank Shopping surface while this phone's saved trips load. */
export function ShoppingWaiting() {
  return <FlatWaiting />
}
