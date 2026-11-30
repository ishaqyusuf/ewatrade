"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import {
  SettingsHeader,
  SettingsSavedMark,
  SettingsSection,
} from "@/components/settings/settings-page"
import {
  ALL_STORES,
  SettingsStorePicker,
} from "@/components/settings/settings-store-picker"
import { useSettingsAutosave } from "@/components/settings/use-settings-autosave"
import { useCustomerMessageParams } from "@/hooks/use-customer-message-params"
import { useSettingsStoreParams } from "@/hooks/use-settings-store-params"
import { useTRPC } from "@/trpc/client"
import {
  type CustomerMessageEventKey,
  customerMessageEvents,
} from "@ewatrade/customer-messages/client"
import { Button, Switch, cn } from "@ewatrade/ui"
import {
  ArrowRight01Icon,
  SparklesIcon,
  WhatsappIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import {
  SAVED_MESSAGE_ROW,
  hidesCachedData,
  saveFailureText,
  savedMessageRowLine,
} from "./message-status"
import { savedMessageRowState } from "./template-model"
import {
  type SavedTemplate,
  type TemplateScope,
  expectedFor,
  scopeTemplate,
  templateListInput,
  useTemplateMutations,
} from "./use-template-mutations"

type StoreOption = { id: string; name: string }

/**
 * Settings → WhatsApp messages: one row per customer-facing event, for every
 * store (the business message) or for one store.
 */
export function CustomerMessageTemplateList({
  stores,
}: {
  stores: StoreOption[]
}) {
  const trpc = useTRPC()
  const { setParams } = useCustomerMessageParams()
  const { storeId: requested, setStoreId } = useSettingsStoreParams()
  const store = stores.find((each) => each.id === requested) ?? null
  const storeId = store?.id ?? null
  const scope: TemplateScope = store ? "store" : "business"
  const [problem, setProblem] = useState<string | null>(null)
  const { setEnabled } = useTemplateMutations(storeId)
  const autosave = useSettingsAutosave()
  const list = useQuery(
    trpc.customerMessages.templates.list.queryOptions(
      templateListInput(storeId),
      { retry: false },
    ),
  )
  const data = list.data
  const composeAll = () =>
    void setParams({
      messageSheet: "compose-all",
      messageScope: scope,
      messageStoreId: storeId,
    })
  const missing = data
    ? customerMessageEvents.filter(
        (event) => savedMessageRowState(data, event.key, scope) === "missing",
      ).length
    : 0

  function turn(
    eventKey: CustomerMessageEventKey,
    row: SavedTemplate,
    enabled: boolean,
    undoable = true,
  ) {
    setProblem(null)
    setEnabled.mutate(
      {
        ...templateListInput(storeId),
        eventKey,
        scope,
        enabled,
        ...expectedFor(row),
      },
      {
        onSuccess: (result) => {
          const message = enabled
            ? "Turned on. Staff can send it again."
            : "Turned off. Staff won’t see it on orders."
          const saved = result.removed ? null : result.template
          autosave.confirm(
            eventKey,
            message,
            undoable && saved
              ? () => turn(eventKey, saved, !enabled, false)
              : undefined,
          )
        },
        onError: (failure) => setProblem(saveFailureText(failure)),
      },
    )
  }

  return (
    <>
      <SettingsHeader
        title="WhatsApp messages"
        actions={
          <>
            <SettingsStorePicker
              includeAll
              stores={stores}
              value={storeId ?? ALL_STORES}
              onChange={(value) => {
                setProblem(null)
                void setStoreId(value === ALL_STORES ? null : value)
              }}
            />
            {data && !missing ? (
              <Button variant="outline" onClick={composeAll}>
                <HugeiconsIcon icon={SparklesIcon} className="size-4" />
                Write all
              </Button>
            ) : null}
          </>
        }
      />
      {list.isError && (!data || hidesCachedData(list.error)) ? (
        <div className="grid justify-items-start gap-3">
          <p className="text-sm">Couldn’t load WhatsApp messages.</p>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div
          aria-busy="true"
          aria-label="Loading WhatsApp messages"
          className="h-[40rem] animate-pulse rounded-[10px] border border-border bg-card"
        />
      ) : (
        <>
          {missing ? (
            <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-border bg-card p-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                <HugeiconsIcon
                  icon={SparklesIcon}
                  className="size-5"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="font-medium">
                  {missing} message{missing === 1 ? "" : "s"} not written
                </p>
                <p className="text-sm text-muted-foreground">
                  Staff can only send a message once it’s written.
                </p>
              </div>
              <Button className="max-sm:w-full" onClick={composeAll}>
                Write them for me
              </Button>
            </div>
          ) : null}
          <SettingsSection
            title={store ? `Messages at ${store.name}` : "Every store"}
          >
            {problem ? (
              <div className="px-4 py-3">
                <FormFeedback appearance="dashboard">{problem}</FormFeedback>
              </div>
            ) : null}
            {customerMessageEvents.map((event) => {
              const state = savedMessageRowState(data, event.key, scope)
              const status = SAVED_MESSAGE_ROW[state]
              const on = status.tone === "composed"
              // The switch turns this view's own row on or off.
              const row =
                state === "ready" || state === "off"
                  ? scopeTemplate(data, event.key, "business")
                  : state === "own" || state === "ownoff"
                    ? scopeTemplate(data, event.key, "store")
                    : null
              const open = () =>
                void setParams({
                  messageSheet: "template",
                  messageEvent: event.key,
                  messageScope: scope,
                  messageStoreId: storeId,
                })
              return (
                <div
                  key={event.key}
                  className="relative flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--hover)]"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-full",
                      on
                        ? "bg-[var(--success)] text-[var(--success-foreground)]"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <HugeiconsIcon
                      icon={WhatsappIcon}
                      className="size-[18px]"
                    />
                  </span>
                  <div className="grid min-w-0 flex-1">
                    {/* The name stretches over the row, so the row opens it. */}
                    <button
                      type="button"
                      onClick={open}
                      aria-label={`${state === "missing" ? "Write" : "Edit"} ${event.label}`}
                      className="truncate text-left font-medium outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline"
                    >
                      {event.label}
                    </button>
                    <span className="truncate text-sm text-muted-foreground">
                      {savedMessageRowLine(state, event.description)}
                    </span>
                  </div>
                  <div className="relative z-10 flex shrink-0 items-center gap-2">
                    {autosave.saved(event.key) ? <SettingsSavedMark /> : null}
                    {row ? (
                      <Switch
                        aria-label={`Send ${event.label}`}
                        checked={row.enabled}
                        disabled={setEnabled.isPending}
                        onCheckedChange={(checked) =>
                          turn(event.key, row, checked)
                        }
                      />
                    ) : (
                      <HugeiconsIcon
                        icon={ArrowRight01Icon}
                        className="pointer-events-none size-5 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </div>
              )
            })}
          </SettingsSection>
        </>
      )}
    </>
  )
}
