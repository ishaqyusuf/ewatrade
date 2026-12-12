import {
  calendarWindow,
  calendarZone,
  dateKeyFormatter,
} from "@/lib/business-calendar"
import { useEffect, useMemo, useReducer } from "react"
import { AppState } from "react-native"

/** One local wakeup at business midnight. Recheck after OS suspension. */
export function useBusinessDay(zone?: string | null) {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0)
  const timeZone = useMemo(() => calendarZone(zone), [zone])
  const dayKey = useMemo(() => dateKeyFormatter(timeZone), [timeZone])
  const day = dayKey(new Date())
  const window = useMemo(() => calendarWindow(day, timeZone), [day, timeZone])
  // Re-arm on resume even on the same date if the phone clock changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision resets the timer after a clock change.
  useEffect(() => {
    const timer = setTimeout(
      refresh,
      Math.max(100, window.createdBefore.getTime() - Date.now()),
    )
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh()
    })
    return () => {
      clearTimeout(timer)
      sub.remove()
    }
  }, [window, revision])
  return { day, dayKey, timeZone, window }
}
