"use client"
import {
  type MarketingCategory,
  marketingAttrs,
} from "@/lib/marketing-interactions"
import { useEffect, useRef, useState } from "react"
import { TELEGRAM_START_URL, WHATSAPP_START_URL } from "./cta"
import { TelegramMark, WhatsAppMark } from "./icons"
import { WhatsAppUseCasePhone, chatStateAt, planUseCase } from "./use-case-chat"
import { USE_CASES, type UseCaseGroup } from "./use-case-scenes"
import {
  useMarketingMotion,
  useMarketingSequence,
} from "./use-marketing-motion"

/** How long a finished chat stays up before the next use case plays. */
const HOLD = 2600
const plans = USE_CASES.map(planUseCase)
const durations = plans.map((steps) => [...steps.map((s) => s.wait), HOLD])
const totals = durations.map((list) => list.reduce((sum, ms) => sum + ms, 0))
const categories = {
  setup: "setup",
  sell: "sales",
  paid: "money",
  out: "money",
  ask: "reports",
} as const satisfies Record<UseCaseGroup, MarketingCategory>
const tabId = (index: number) => `uc4-tab-${index}`

/**
 * The assistant band: a numbered list of use cases beside one live WhatsApp
 * phone that plays each chat and moves on. Phones get a row of pills.
 */
export function UseCasesV15() {
  const motion = useMarketingMotion(0.35)
  const [current, setCurrent] = useState(0)
  const [paused, setPaused] = useState(false)
  const [started, setStarted] = useState(false)
  const running = motion.active && !paused
  const live = running && started
  const steps = plans[current] ?? []
  const sequence = useMarketingSequence(durations[current] ?? [], live)
  const { restart } = sequence
  const list = useRef<HTMLDivElement>(null)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])

  // Each time the phone comes into view (or Play is pressed), the current chat replays from the start.
  useEffect(() => {
    if (running) restart()
    setStarted(running)
  }, [running, restart])

  const finished = sequence.index >= steps.length && !sequence.playing
  useEffect(() => {
    if (!live || !finished) return
    setCurrent((index) => (index + 1) % USE_CASES.length)
    restart()
  }, [live, finished, restart])

  // On phones the list is a sideways row of pills: keep the chosen one in view.
  useEffect(() => {
    const row = list.current
    const tab = tabs.current[current]
    if (!row || !tab || getComputedStyle(row).overflowX !== "auto") return
    const left =
      row.scrollLeft +
      tab.getBoundingClientRect().left -
      row.getBoundingClientRect().left -
      Number.parseFloat(getComputedStyle(row).paddingLeft)
    row.scrollTo({ left, behavior: motion.reduced ? "auto" : "smooth" })
  }, [current, motion.reduced])

  function select(index: number, focus = false) {
    const next = (index + USE_CASES.length) % USE_CASES.length
    setCurrent(next)
    restart()
    if (focus) tabs.current[next]?.focus()
  }

  const scene = USE_CASES[current] ?? USE_CASES[0]
  if (!scene) return null
  const state = chatStateAt(scene, steps, live ? sequence.index : steps.length)
  return (
    <section
      className={`uc4${paused ? " is-paused" : ""}`}
      id="assistant"
      aria-labelledby="uc4-title"
    >
      <span id="telegram" className="uc-anchor" />
      <div className="wrap uc4-layout">
        <div className="uc4-head">
          <h2 id="uc4-title">
            Your business. <br />
            On <span className="uc4-wa">WhatsApp</span> and{" "}
            <span className="uc4-tg">Telegram</span>.
          </h2>
          <div className="uc4-cta">
            <p>
              Set up the business, take orders, get paid and pay out by chatting
              with EwaTrade.
            </p>
            <div className="uc4-actions">
              <a
                className="button launch-primary"
                href={WHATSAPP_START_URL}
                target="_blank"
                rel="noopener noreferrer"
                {...marketingAttrs("whatsapp", "assistant", "whatsapp")}
              >
                <WhatsAppMark className="whatsapp-mark" />
                Start on WhatsApp
                <span className="ew-sr"> (opens in a new tab)</span>
              </a>
              <a
                className="button tg-primary"
                href={TELEGRAM_START_URL}
                target="_blank"
                rel="noopener noreferrer"
                {...marketingAttrs("telegram", "assistant", "telegram")}
              >
                <TelegramMark />
                Start on Telegram
                <span className="ew-sr"> (opens in a new tab)</span>
              </a>
            </div>
          </div>
        </div>
        <div className="uc4-stage">
          <div className="uc4-listwrap">
            <div
              className="uc4-list"
              ref={list}
              role="tablist"
              aria-orientation="vertical"
              aria-label="What you can do in the chat"
            >
              {USE_CASES.map((item, index) => {
                const selected = index === current
                return (
                  <button
                    key={item.id}
                    ref={(node) => {
                      tabs.current[index] = node
                    }}
                    className="uc4-item"
                    type="button"
                    role="tab"
                    id={tabId(index)}
                    aria-controls="uc4-panel"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => select(index)}
                    onKeyDown={(event) => {
                      const step = {
                        ArrowDown: 1,
                        ArrowRight: 1,
                        ArrowUp: -1,
                        ArrowLeft: -1,
                      }[event.key]
                      if (step) select(current + step, true)
                      else if (event.key === "Home") select(0, true)
                      else if (event.key === "End")
                        select(USE_CASES.length - 1, true)
                      else return
                      event.preventDefault()
                    }}
                    {...marketingAttrs(
                      "conversation",
                      "assistant",
                      categories[item.group],
                    )}
                  >
                    <span className="uc4-n">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="uc4-t">{item.title}</span>
                    <span className="uc4-d">{item.line}</span>
                    <span className="uc4-bar" aria-hidden="true">
                      <i
                        key={`${current}-${sequence.generation}`}
                        className={selected && live ? "is-running" : undefined}
                        style={
                          selected && live
                            ? { animationDuration: `${totals[index]}ms` }
                            : undefined
                        }
                      />
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="uc4-now">{scene.line}</p>
            <div className="uc4-foot">
              <p>Nothing is saved until you approve.</p>
              <button
                type="button"
                className="uc4-motion"
                hidden={motion.reduced}
                aria-pressed={paused}
                aria-label={paused ? "Play use cases" : "Pause use cases"}
                onClick={() => {
                  if (paused) select(current + 1)
                  setPaused(!paused)
                }}
                {...marketingAttrs(
                  paused ? "play" : "pause",
                  "assistant",
                  "whatsapp",
                )}
              >
                {paused ? (
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M7 5v14l12-7z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                )}
                <span>{paused ? "Play" : "Pause"}</span>
              </button>
            </div>
          </div>
          <figure
            className="uc4-proof"
            id="uc4-panel"
            ref={motion.ref}
            role="tabpanel"
            aria-labelledby={tabId(current)}
          >
            <WhatsAppUseCasePhone
              key={`${scene.id}-${live ? sequence.generation : "still"}`}
              scene={scene}
              state={state}
              live={live}
              labelledBy={tabId(current)}
            />
          </figure>
        </div>
      </div>
    </section>
  )
}
