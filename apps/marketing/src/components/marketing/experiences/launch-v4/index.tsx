"use client"
import { DomainSearchSection } from "@/components/domains/domain-search-section"
import {
  captureMarketingClick,
  captureMarketingInteraction,
} from "@/lib/marketing-interactions"
import { useEvents } from "@ewatrade/events/client"
import { useRef, useState } from "react"
import { preload } from "react-dom"
import type { MarketingExperienceProps } from "../../marketing-experience-contract"
import { AssistantFab } from "./assistant-fab"
import { BusinessTypesV15 } from "./business-types-v15"
import { ChannelAnnouncement, HeaderV15 } from "./header-v15"
import { HeroV15 } from "./hero-v15"
import { NativePreview } from "./native-preview"
import {
  ClosingV15,
  FaqV15,
  FeatureSuite,
  FooterV15,
  WorkspaceSection,
} from "./page-sections"
import { PricingV15 } from "./pricing-v15"
import { UseCasesV15 } from "./use-cases-v15"
import { useMarketingTheme } from "./use-marketing-theme"
import { Walkthrough } from "./walkthrough"
import "./styles/base.css"
import "./styles/product-ui.css"
import "./styles/whatsapp-launch.css"
import "./styles/sections.css"
import "./styles/integration.css"
import "./styles/refinements.css"
import "./styles/telegram.css"
import "./styles/usecases.css"
export function LaunchV4Landing({
  signupEnabled,
  domainSearchEnabled = false,
}: MarketingExperienceProps) {
  const { track } = useEvents()
  const engagedInputs = useRef(new WeakSet<Element>())
  const { dark, toggleTheme } = useMarketingTheme()
  const [walkRequest, setWalkRequest] = useState<{ index: number } | null>(null)
  preload("/shop-v3/inter-latin.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  })
  preload("/marketing-fonts/hedvig-letters-serif.ttf", {
    as: "font",
    type: "font/ttf",
    crossOrigin: "anonymous",
  })
  return (
    <div
      className="launch-v4 ewm"
      data-theme={dark ? "dark" : "light"}
      id="top"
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
      onClickCapture={(event) => {
        captureMarketingClick(track, event.target)
        if (event.target instanceof Element) {
          const value =
            event.target.closest<HTMLElement>("[data-jump-step]")?.dataset
              .jumpStep
          if (value !== undefined) {
            const index = Number(value)
            if (Number.isInteger(index) && index >= 0 && index < 5)
              setWalkRequest({ index })
          }
        }
      }}
    >
      <HeaderV15
        signupEnabled={signupEnabled}
        dark={dark}
        onToggleTheme={toggleTheme}
      />
      <main id="main">
        <ChannelAnnouncement />
        <HeroV15 signupEnabled={signupEnabled} />
        <DomainSearchSection enabled={domainSearchEnabled} />
        <UseCasesV15 />
        <Walkthrough request={walkRequest} />
        <FeatureSuite />
        <WorkspaceSection />
        <NativePreview />
        <BusinessTypesV15 />
        <PricingV15 signupEnabled={signupEnabled} />
        <FaqV15 />
        <ClosingV15 signupEnabled={signupEnabled} />
      </main>
      <FooterV15 dark={dark} onToggleTheme={toggleTheme} />
      <AssistantFab signupEnabled={signupEnabled} dark={dark} />
    </div>
  )
}
