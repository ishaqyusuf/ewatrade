"use client"
import { Button, Textarea } from "@ewatrade/ui"
import { InformationCircleIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useId } from "react"
import {
  type BankProvider,
  PROVIDERS,
  REASON_CHIPS,
  SETUP_STEPS,
  notEligibleGuide,
} from "./connected-banking-model"
import { type RevealTransition, revealMotion } from "./reveal"

const REASON_MAX = 500

/**
 * "I am not eligible": the owner says why, in their own words, and gets
 * guidance matched to that reason. The reason is saved for the owner only.
 */
export function NotEligiblePanel({
  provider,
  reason,
  currentIndex,
  transition,
  textareaRef,
  onReason,
  onCommit,
  onCancel,
  onFixed,
  onBackTo,
  onAlternative,
  onManual,
}: {
  provider: BankProvider
  reason: string
  currentIndex: number
  transition: RevealTransition
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  onReason: (reason: string) => void
  /** Persists the reason (owner only); called on blur and chip picks. */
  onCommit: (reason: string) => void
  onCancel: () => void
  onFixed: () => void
  onBackTo: (index: number) => void
  onAlternative: () => void
  onManual?: () => void
}) {
  const id = useId()
  const guide = notEligibleGuide(provider, reason)
  const steps = SETUP_STEPS[provider]
  const other = PROVIDERS[PROVIDERS[provider].other]
  return (
    <div className="mt-1 grid gap-3 border-t border-border pt-3">
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">
          What reason did {PROVIDERS[provider].short} give?
        </label>
        <Textarea
          ref={textareaRef}
          id={id}
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          placeholder="Paste or describe their reply"
          onChange={(event) => onReason(event.target.value)}
          onBlur={() => onCommit(reason)}
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {REASON_CHIPS[provider].map((chip) => (
          <Button
            key={chip}
            type="button"
            variant="outline"
            size="xs"
            className="rounded-full"
            aria-pressed={reason === chip}
            onClick={() => {
              onReason(chip)
              onCommit(chip)
            }}
          >
            {chip}
          </Button>
        ))}
      </div>
      <AnimatePresence initial={false}>
        {guide ? (
          <motion.div
            key="guide"
            {...revealMotion}
            transition={transition}
            className="overflow-hidden"
          >
            <div className="grid gap-2 rounded-lg border border-border bg-muted/50 px-3 py-3 text-sm">
              <output className="grid gap-2">
                <b className="flex items-center gap-1.5 font-semibold">
                  <HugeiconsIcon
                    icon={InformationCircleIcon}
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  {guide.title}
                </b>
                <ol className="ml-5 grid list-decimal gap-1 text-muted-foreground">
                  {guide.list.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              </output>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {guide.alternative ? (
                  <>
                    <Button type="button" size="sm" onClick={onAlternative}>
                      Set up {other.name} instead
                    </Button>
                    {onManual ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={onManual}
                      >
                        Add bank details manually
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <Button type="button" size="sm" onClick={onFixed}>
                      I've fixed this — continue
                    </Button>
                    {guide.back !== undefined && guide.back < currentIndex ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="link"
                        className="h-auto px-0 whitespace-normal text-left"
                        onClick={() => onBackTo(guide.back as number)}
                      >
                        Back to step {guide.back + 1} ·{" "}
                        {steps[guide.back]?.title}
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-fit text-muted-foreground"
        onClick={onCancel}
      >
        Cancel
      </Button>
    </div>
  )
}
