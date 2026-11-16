"use client"
import { Button, cn } from "@ewatrade/ui"
import {
  ArrowDataTransferHorizontalIcon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  Key01Icon,
  PencilEdit02Icon,
  SparklesIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useState } from "react"
import {
  type BankConnection,
  type BankProvider,
  type BankSetupProgress,
  PROVIDERS,
  SETUP_STEPS,
  currentStepIndex,
} from "./connected-banking-model"
import { KindBadge, ProviderTile, StatusBadge } from "./connected-banking-parts"
import { revealMotion, useRevealTransition } from "./reveal"

/**
 * Choose Kuda Business or Monnify. One card opens at a time with its facts
 * and two actions; manual bank details stay a separate, quieter choice.
 */
export function ProviderChooser({
  initial,
  progress,
  connections,
  onConnect,
  onSetup,
  onView,
  onManual,
}: {
  initial: BankProvider | null
  progress: BankSetupProgress[]
  connections: BankConnection[]
  onConnect: (provider: BankProvider) => void
  onSetup: (provider: BankProvider) => void
  onView: (connectionId: string) => void
  onManual?: () => void
}) {
  const [open, setOpen] = useState<BankProvider | null>(initial)
  const transition = useRevealTransition()
  return (
    <div className="grid gap-3">
      {(["KUDA", "MONNIFY"] as const).map((provider) => {
        const p = PROVIDERS[provider]
        const expanded = open === provider
        const completed =
          progress.find((row) => row.provider === provider)?.completedSteps ??
          []
        const at = currentStepIndex(provider, completed)
        const total = SETUP_STEPS[provider].length
        const inProgress = at > 0 && at < total
        const connected = connections.find(
          (row) =>
            row.provider === provider &&
            ["CONNECTED", "PAUSED", "PENDING_VERIFICATION"].includes(
              row.status,
            ),
        )
        const panelId = `provider-${provider.toLowerCase()}-panel`
        return (
          <div
            key={provider}
            className={cn(
              "rounded-xl border border-border transition-colors motion-reduce:transition-none",
              expanded && "border-primary/45 bg-primary/[0.03]",
            )}
          >
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={() => setOpen(expanded ? null : provider)}
              className="flex w-full items-start gap-3 rounded-xl p-3.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ProviderTile provider={provider} />
              <span className="grid min-w-0 flex-1 gap-1">
                <b className="font-semibold">{p.name}</b>
                <small className="text-sm text-muted-foreground">
                  {p.what}
                </small>
                <span className="flex flex-wrap gap-1.5">
                  <KindBadge provider={provider} />
                  {connected ? (
                    <StatusBadge label="Connected" tone="ok" />
                  ) : null}
                </span>
              </span>
              <HugeiconsIcon
                icon={expanded ? ArrowDown01Icon : ArrowRight01Icon}
                className="mt-1 size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </button>
            <AnimatePresence initial={false}>
              {expanded ? (
                <motion.div
                  key="panel"
                  id={panelId}
                  {...revealMotion}
                  transition={transition}
                  className="overflow-hidden"
                >
                  <div className="grid gap-3 px-3.5 pb-3.5">
                    <ul className="grid gap-1.5 text-sm text-muted-foreground">
                      {p.facts.map((fact) => (
                        <li key={fact} className="flex gap-2">
                          <HugeiconsIcon
                            icon={Tick02Icon}
                            className="mt-0.5 size-3.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                          {fact}
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap gap-2">
                      {connected ? (
                        <Button
                          type="button"
                          onClick={() => onView(connected.id)}
                        >
                          View account
                        </Button>
                      ) : (
                        <>
                          <Button
                            type="button"
                            onClick={() => onConnect(provider)}
                          >
                            <HugeiconsIcon
                              icon={Key01Icon}
                              data-icon="inline-start"
                              aria-hidden="true"
                            />
                            Connect existing account
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => onSetup(provider)}
                          >
                            <HugeiconsIcon
                              icon={
                                inProgress
                                  ? ArrowDataTransferHorizontalIcon
                                  : SparklesIcon
                              }
                              data-icon="inline-start"
                              aria-hidden="true"
                            />
                            {inProgress
                              ? `Continue setup · ${at} of ${total}`
                              : "Get set up"}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        )
      })}
      {onManual ? (
        <>
          <div
            className="flex items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
            aria-hidden="true"
          >
            or
          </div>
          <button
            type="button"
            onClick={onManual}
            className="flex w-full items-center gap-3 rounded-xl border border-border p-3.5 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
              <HugeiconsIcon
                icon={PencilEdit02Icon}
                className="size-4"
                aria-hidden="true"
              />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <b className="font-semibold">Add bank details manually</b>
              <small className="text-sm text-muted-foreground">
                Customers transfer to you and you confirm each payment yourself.
                Nothing connects.
              </small>
            </span>
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        </>
      ) : null}
    </div>
  )
}
