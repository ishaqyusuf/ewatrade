"use client"
import { Button } from "@ewatrade/ui"
import {
  Download01Icon,
  Globe02Icon,
  Key01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode, RefObject } from "react"
import {
  KUDA_APP_URL,
  KUDA_WEB_URL,
  MONNIFY_WEB_URL,
  type SetupStep,
} from "./connected-banking-model"
import { ExternalLink } from "./connected-banking-parts"
import { AllowlistAddress, CopyMessage } from "./copy-message"
import { SetupArt } from "./setup-art"

/** A confirmed step, collapsed to one checked line with a quiet Undo. */
export function DoneStepRow({
  step,
  onUndo,
  disabled,
}: {
  step: SetupStep
  onUndo: () => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-border bg-muted px-3 py-2 text-[13.5px]">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
        <HugeiconsIcon
          icon={Tick02Icon}
          className="size-3"
          aria-hidden="true"
        />
      </span>
      <span className="min-w-0 flex-1 text-muted-foreground">{step.title}</span>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="text-muted-foreground"
        aria-label={`Undo: ${step.title}`}
        disabled={disabled}
        onClick={onUndo}
      >
        Undo
      </Button>
    </div>
  )
}

/** The one step shown in full: what to do, a small illustration, then confirm. */
export function CurrentStepCard({
  step,
  index,
  headingRef,
  message,
  hideArt,
  notEligibleOpen,
  onConfirm,
  onNotEligible,
  children,
}: {
  step: SetupStep
  index: number
  headingRef: RefObject<HTMLHeadingElement | null>
  message: string
  hideArt: boolean
  notEligibleOpen: boolean
  onConfirm: () => void
  onNotEligible: () => void
  /** The not-eligible panel, when open. */
  children?: ReactNode
}) {
  return (
    <section
      aria-labelledby={`setup-step-${step.key}`}
      className="flex gap-3 rounded-lg border border-primary/40 bg-background p-4"
    >
      <span className="grid size-[26px] shrink-0 place-items-center rounded-full border-[1.5px] border-primary text-[13px] font-bold text-primary">
        {index + 1}
      </span>
      <div className="grid min-w-0 flex-1 gap-3">
        <div className="grid gap-1">
          <h3
            ref={headingRef}
            id={`setup-step-${step.key}`}
            tabIndex={-1}
            className="text-base font-semibold outline-none"
          >
            {step.title}
          </h3>
          <p className="text-sm text-muted-foreground">{step.body}</p>
        </div>
        {step.art && !hideArt ? <SetupArt art={step.art} /> : null}
        {step.extra ? <StepExtra extra={step.extra} message={message} /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={onConfirm}>
            <HugeiconsIcon
              icon={step.final ? Key01Icon : Tick02Icon}
              data-icon="inline-start"
              aria-hidden="true"
            />
            {step.confirm}
          </Button>
          {step.notEligible && !notEligibleOpen ? (
            <Button type="button" variant="ghost" onClick={onNotEligible}>
              I am not eligible
            </Button>
          ) : null}
        </div>
        {children}
      </div>
    </section>
  )
}

function StepExtra({
  extra,
  message,
}: {
  extra: NonNullable<SetupStep["extra"]>
  message: string
}) {
  if (extra === "message") return <CopyMessage message={message} />
  if (extra === "allowlist") return <AllowlistAddress />
  if (extra === "kuda-web-link")
    return (
      <ExternalLink href={KUDA_WEB_URL} icon={Globe02Icon}>
        business.kuda.com
      </ExternalLink>
    )
  if (extra === "monnify-web-link")
    return (
      <ExternalLink href={MONNIFY_WEB_URL} icon={Globe02Icon}>
        app.monnify.com
      </ExternalLink>
    )
  return (
    <div className="flex flex-wrap gap-2">
      {[
        ["Download on", "App Store"],
        ["Get it on", "Google Play"],
      ].map(([small, store]) => (
        <a
          key={store}
          href={KUDA_APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-foreground px-3 py-1.5 text-[13px] leading-tight font-semibold text-background hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <HugeiconsIcon
            icon={Download01Icon}
            className="size-3.5"
            aria-hidden="true"
          />
          <span className="flex flex-col">
            <small className="text-[9.5px] font-medium opacity-80">
              {small}
            </small>
            {store}
          </span>
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ))}
    </div>
  )
}
