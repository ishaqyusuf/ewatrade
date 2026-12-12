"use client"

import { Button } from "@ewatrade/ui"

import { useEffect, useState } from "react"
import type { SectionInstance } from "../../../storefront-contracts/src/manifest"
import { type CanvasEditing, Copy } from "./copy"
import { ShopfrontIcon } from "./shopfront-icons"

export const phraseKeys = [
  "phrase-one",
  "phrase-two",
  "phrase-three",
  "phrase-four",
  "phrase-five",
  "phrase-six",
] as const
export function Rotation({
  section,
  editing,
  thumbnail,
  phrasesOverride,
  iconPause = false,
}: {
  section: SectionInstance
  editing?: CanvasEditing
  thumbnail?: boolean
  /** Live pages swap untouched template filler for the shop's own categories. */
  phrasesOverride?: string[]
  /** Catalog shopfront: a round icon button named by what it does next. */
  iconPause?: boolean
}) {
  const phrases =
    phrasesOverride ??
    phraseKeys.map((key) => String(section.settings[key] ?? "")).filter(Boolean)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reduced, setReduced] = useState(false)
  const duration =
    section.settings["rotation-speed"] === "fast"
      ? 1500
      : section.settings["rotation-speed"] === "slow"
        ? 5000
        : 3000
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    setReduced(media.matches)
    const update = () => setReduced(media.matches)
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  useEffect(() => {
    if (thumbnail || paused || reduced || phrases.length < 2) return
    const timer = setInterval(
      () => setIndex((current) => (current + 1) % phrases.length),
      duration,
    )
    return () => clearInterval(timer)
  }, [duration, paused, reduced, thumbnail, phrases.length])
  return (
    <>
      <h1>
        <Copy section={section} field="prefix" editing={editing} />{" "}
        <Button
          variant="ghost"
          type="button"
          className="cv-rotation"
          aria-label={
            editing ? `Edit rotating phrases: ${phrases.join(", ")}` : undefined
          }
          onClick={(event) =>
            editing
              ? editing.onPhrases(section.id, event.currentTarget)
              : setPaused(!paused)
          }
          title={
            editing ? "Edit rotating phrases" : "Pause or play rotating text"
          }
        >
          {phrases[index % Math.max(phrases.length, 1)] ?? "Your phrase"}
        </Button>
      </h1>
      {!thumbnail && iconPause ? (
        <Button
          variant="ghost"
          size="icon"
          className="cv-pause cv-pause-icon"
          type="button"
          aria-label={
            paused || reduced
              ? "Play rotating headline"
              : "Pause rotating headline"
          }
          onClick={() => setPaused(!paused)}
        >
          <ShopfrontIcon name={paused || reduced ? "play" : "pause"} />
        </Button>
      ) : !thumbnail ? (
        <Button
          variant="ghost"
          className="cv-pause"
          type="button"
          aria-pressed={paused}
          onClick={() => setPaused(!paused)}
        >
          {paused ? "Play" : "Pause"}
        </Button>
      ) : null}
    </>
  )
}
