"use client"

import {
  captureMarketingClick,
  captureMarketingInteraction,
} from "@/lib/marketing-interactions"
import { useEvents } from "@ewatrade/events/client"
import { type ReactNode, createContext, useContext, useRef } from "react"
import { useMarketingTheme } from "./use-marketing-theme"
import "./lagoon.css"
import "./commerce.css"

const Theme = createContext({ dark: false, toggle: () => {} })
export const useLagoonTheme = () => useContext(Theme)

export function LagoonShell({ children }: { children: ReactNode }) {
  const { dark, toggleTheme } = useMarketingTheme()
  const { track } = useEvents()
  const engagedInputs = useRef(new WeakSet<Element>())
  return (
    <Theme.Provider value={{ dark, toggle: toggleTheme }}>
      <link
        rel="icon"
        type="image/svg+xml"
        sizes="any"
        href={dark ? "/lagoon/favicon-dark.svg" : "/lagoon/favicon-light.svg"}
      />
      <div
        className={dark ? "lagoon dark" : "lagoon"}
        onClickCapture={(event) => captureMarketingClick(track, event.target)}
        onChangeCapture={(event) => {
          const input = event.target
          if (
            !(input instanceof HTMLInputElement) ||
            engagedInputs.current.has(input)
          )
            return
          engagedInputs.current.add(input)
          captureMarketingInteraction(track, {
            action: input.dataset.marketingAction,
            channel: input.dataset.marketingChannel,
            category: input.dataset.marketingCategory,
          })
        }}
      >
        {children}
      </div>
    </Theme.Provider>
  )
}
