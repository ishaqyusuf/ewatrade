"use client"
import { captureMarketingInteraction } from "@/lib/marketing-interactions"
import { useEvents } from "@ewatrade/events/client"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ewatrade/ui"
import { Suspense, lazy, useCallback, useState } from "react"
import { useLagoonTheme } from "../theme"
import "./assistant-fab.css"

const loadPanel = () => import("./assistant-panel")
const AssistantPanel = lazy(loadPanel)
function preloadPanel() {
  void loadPanel().catch(() => {})
}

function AssistantMark() {
  return (
    <span className="w-guide-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H8l-4 3v-6a7.5 7.5 0 0 1 1-10.5A9 9 0 0 1 20 11.5Z" />
        <path d="M8 10h8M8 14h5" />
      </svg>
    </span>
  )
}

export function AssistantFab({ signupEnabled }: { signupEnabled: boolean }) {
  const { dark } = useLagoonTheme()
  const { track } = useEvents()
  const [open, setOpen] = useState(false)
  const [openedOnce, setOpenedOnce] = useState(false)
  const changeOpen = useCallback(
    (value: boolean) => {
      if (value) setOpenedOnce(true)
      setOpen(value)
      captureMarketingInteraction(track, {
        action: value ? "chat_open" : "chat_close",
        channel: "assistant_fab",
      })
    },
    [track],
  )
  const close = useCallback(() => changeOpen(false), [changeOpen])

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        className="w-guide-fab"
        aria-label="Open EwaTrade assistant"
        data-marketing-control="chat_visibility"
        onMouseEnter={preloadPanel}
        onFocus={preloadPanel}
      >
        <AssistantMark />
        <span className="w-guide-fab-label">Ask EwaTrade</span>
      </PopoverTrigger>
      {openedOnce && (
        <PopoverContent
          keepMounted
          side="top"
          align="end"
          sideOffset={12}
          className="w-guide-panel"
          data-theme={dark ? "dark" : "light"}
        >
          <Suspense
            fallback={<PopoverTitle>Loading EwaTrade Assistant…</PopoverTitle>}
          >
            <AssistantPanel
              signupEnabled={signupEnabled}
              open={open}
              onClose={close}
              mark={<AssistantMark />}
            />
          </Suspense>
        </PopoverContent>
      )}
    </Popover>
  )
}
