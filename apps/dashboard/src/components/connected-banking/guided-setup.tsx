"use client"
import { errorCode } from "@/components/business-banking/business-banking-model"
import { useTRPC } from "@/trpc/client"
import { Button, toast } from "@ewatrade/ui"
import { Clock01Icon, Key01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import {
  type BankProvider,
  type BankSetupProgress,
  SETUP_STEPS,
  accessMessage,
  currentStepIndex,
} from "./connected-banking-model"
import { NotEligiblePanel } from "./not-eligible"
import { revealMotion, useRevealTransition } from "./reveal"
import { CurrentStepCard, DoneStepRow } from "./setup-step"

/** Slim progress for the sheet header: bar plus "N of 5 done". */
export function SetupProgressBar({
  provider,
  completed,
}: {
  provider: BankProvider
  completed: readonly string[]
}) {
  const total = SETUP_STEPS[provider].length
  const at = currentStepIndex(provider, completed)
  return (
    <div className="flex items-center gap-2.5 pt-1">
      <progress
        className="sr-only"
        aria-label="Setup progress"
        value={at}
        max={total}
      />
      <span
        aria-hidden="true"
        className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <i
          className="block h-full rounded-full bg-primary transition-[width] duration-300 ease-out motion-reduce:transition-none"
          style={{ width: `${Math.round((at / total) * 100)}%` }}
        />
      </span>
      <small className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
        {at >= total ? "Ready to connect" : `${at} of ${total} done`}
      </small>
    </div>
  )
}

/**
 * Guided setup (cb-01 checklist): only the current step is open. Confirming
 * collapses it into a checked row with a quiet Undo and reveals the next.
 * Progress is saved per business; the reason for "not eligible" is saved for
 * the owner only and never leaves EwaTrade.
 */
export function GuidedSetup({
  provider,
  progress,
  businessName,
  isOwner,
  onConnect,
  onSetUpOther,
  onManual,
}: {
  provider: BankProvider
  progress: BankSetupProgress
  businessName: string
  isOwner: boolean
  onConnect: () => void
  onSetUpOther: (provider: BankProvider) => void
  onManual?: () => void
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const transition = useRevealTransition()
  const steps = SETUP_STEPS[provider]
  const completed = progress.completedSteps
  const at = currentStepIndex(provider, completed)
  const current = steps[at]
  const [returning, setReturning] = useState(() => at > 0 && at < steps.length)
  const savedReason = progress.notEligibleReason
  const [notEligibleOpen, setNotEligibleOpen] = useState(
    () => Boolean(savedReason) && Boolean(current?.notEligible),
  )
  const [reason, setReason] = useState(savedReason ?? "")
  const headingRef = useRef<HTMLHeadingElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const focusHeading = useRef(false)

  const progressKey = trpc.connectedBanking.setupProgress.queryKey()
  const writeProgress = (next: BankSetupProgress) =>
    queryClient.setQueryData(progressKey, (rows) =>
      rows?.map((row) => (row.provider === next.provider ? next : row)),
    )
  const saveStep = useMutation(
    trpc.connectedBanking.saveSetupStep.mutationOptions(),
  )
  const markNotEligible = useMutation(
    trpc.connectedBanking.markNotEligible.mutationOptions({
      onSuccess: writeProgress,
    }),
  )
  const clearNotEligible = useMutation(
    trpc.connectedBanking.clearNotEligible.mutationOptions({
      onSuccess: writeProgress,
    }),
  )

  // After a confirm or undo, move focus to the newly revealed step.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the current step changes.
  useEffect(() => {
    if (!focusHeading.current) return
    focusHeading.current = false
    const heading = headingRef.current
    if (!heading) return
    heading.focus({ preventScroll: true })
    heading.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [at])

  /** Optimistic: the list moves at once; a refusal puts it back. */
  async function setSteps(keys: string[], done: boolean) {
    const previous = queryClient.getQueryData(progressKey)
    const nextSet = new Set(completed)
    for (const key of keys) {
      if (done) nextSet.add(key)
      else nextSet.delete(key)
    }
    writeProgress({
      ...progress,
      completedSteps: progress.steps.filter((key) => nextSet.has(key)),
    })
    focusHeading.current = true
    try {
      let latest: BankSetupProgress | null = null
      for (const step of keys)
        latest = await saveStep.mutateAsync({ provider, step, completed: done })
      if (latest) writeProgress(latest)
    } catch (error) {
      queryClient.setQueryData(progressKey, previous)
      toast.error(
        errorCode(error) === "FORBIDDEN"
          ? "Only owners and admins can change this setup."
          : "Your progress couldn't be saved. Try again.",
      )
    }
  }

  // A reason saved on blur may still be in flight; clearing waits for it.
  const pendingMark = useRef<Promise<unknown> | null>(null)
  function clearReason() {
    setNotEligibleOpen(false)
    setReason("")
    const inFlight = pendingMark.current
    if (!isOwner || (!savedReason && !inFlight)) return
    void Promise.resolve(inFlight).then(() =>
      clearNotEligible.mutate({ provider }),
    )
  }

  function confirm() {
    if (!current) return
    setReturning(false)
    clearReason()
    void setSteps([current.key], true)
    if (current.final) onConnect()
  }

  function undoFrom(index: number) {
    setReturning(false)
    clearReason()
    void setSteps(
      steps
        .slice(index)
        .map((step) => step.key)
        .filter((key) => completed.includes(key)),
      false,
    )
  }

  function commitReason(value: string) {
    const trimmed = value.replace(/\s+/g, " ").trim()
    if (!isOwner || !trimmed || trimmed === savedReason) return
    const saving = markNotEligible
      .mutateAsync({ provider, reason: trimmed })
      .catch(() =>
        toast.error(
          "Your reason couldn't be saved. The guidance still applies.",
        ),
      )
      .finally(() => {
        if (pendingMark.current === saving) pendingMark.current = null
      })
    pendingMark.current = saving
  }

  return (
    <div className="grid gap-2">
      {returning ? (
        <output className="flex items-center gap-2 rounded-lg bg-sky-500/10 px-3 py-2 text-sm text-sky-900 dark:text-sky-200">
          <HugeiconsIcon
            icon={Clock01Icon}
            className="size-4"
            aria-hidden="true"
          />
          Welcome back. Your progress is saved — pick up at step {at + 1}.
        </output>
      ) : null}
      <AnimatePresence initial={false}>
        {steps.slice(0, at).map((step, index) => (
          <motion.div
            key={step.key}
            {...revealMotion}
            transition={transition}
            className="overflow-hidden"
          >
            <DoneStepRow
              step={step}
              disabled={saveStep.isPending}
              onUndo={() => undoFrom(index)}
            />
          </motion.div>
        ))}
        {current ? (
          <motion.div
            key={`current-${current.key}`}
            {...revealMotion}
            transition={transition}
            className="overflow-hidden"
          >
            <CurrentStepCard
              step={current}
              index={at}
              headingRef={headingRef}
              message={accessMessage(provider, businessName)}
              hideArt={notEligibleOpen}
              notEligibleOpen={notEligibleOpen}
              onConfirm={confirm}
              onNotEligible={() => {
                setReturning(false)
                setNotEligibleOpen(true)
                requestAnimationFrame(() => textareaRef.current?.focus())
              }}
            >
              <AnimatePresence initial={false}>
                {notEligibleOpen ? (
                  <motion.div
                    key="not-eligible"
                    {...revealMotion}
                    transition={transition}
                    className="overflow-hidden"
                  >
                    <NotEligiblePanel
                      provider={provider}
                      reason={reason}
                      currentIndex={at}
                      transition={transition}
                      textareaRef={textareaRef}
                      onReason={setReason}
                      onCommit={commitReason}
                      onCancel={clearReason}
                      onFixed={() => {
                        clearReason()
                        headingRef.current?.focus()
                      }}
                      onBackTo={undoFrom}
                      onAlternative={() =>
                        onSetUpOther(provider === "KUDA" ? "MONNIFY" : "KUDA")
                      }
                      onManual={onManual}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </CurrentStepCard>
          </motion.div>
        ) : (
          <motion.div
            key="ready"
            {...revealMotion}
            transition={transition}
            className="overflow-hidden"
          >
            <section className="grid gap-3 rounded-lg border border-primary/40 p-4">
              <h3 className="text-base font-semibold">Ready to connect</h3>
              <p className="text-sm text-muted-foreground">
                Every step is done. Connect your account with the keys you
                copied.
              </p>
              <Button type="button" className="w-fit" onClick={onConnect}>
                <HugeiconsIcon
                  icon={Key01Icon}
                  data-icon="inline-start"
                  aria-hidden="true"
                />
                Connect your account
              </Button>
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
