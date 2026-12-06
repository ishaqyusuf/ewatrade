import { useBottomDockScroll } from "@/hooks/use-bottom-dock-scroll"
import { useCallback } from "react"

const keepVisible = () => {}

/**
 * Wires a list to the floating bottom chrome. Owner direction (6 Dec 2026):
 * the bottom search FAB and anything floating beside it no longer slide away
 * on scroll; they dim while the list moves and return once it rests (see
 * `noteFloatingScroll`). Pass `onScroll` to the list. `hidden` stays false and
 * is kept so existing screens compile unchanged.
 */
export function useBottomSearchScroll() {
  const onScroll = useBottomDockScroll(useCallback(keepVisible, []))
  return { hidden: false, onScroll }
}
