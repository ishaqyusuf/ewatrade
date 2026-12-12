"use client"

import { loadSheetCode } from "@/components/sheets/load-sheet-code"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useSetupAssistantParams } from "@/hooks/use-setup-assistant-params"
import { getDataCacheGeneration, useTRPC } from "@/trpc/client"
import type { SetupAssistantDataParts } from "@ewatrade/assistant/setup/messages"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Sheet,
} from "@ewatrade/ui"
import { SparklesIcon, TaskDone01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { UIMessage } from "ai"
import dynamic from "next/dynamic"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import type { SetupAttachmentName, SetupDraftEntity } from "./setup-format"
import type { SetupPrerequisiteState } from "./setup-prerequisites"

const SetupChat = dynamic(
  () =>
    loadSheetCode(
      () => import("./setup-chat").then((mod) => mod.SetupChat),
      "body",
    ),
  {
    loading: () => (
      <output aria-live="polite" className="p-5 text-sm text-muted-foreground">
        Loading chat…
      </output>
    ),
  },
)

const SetupDraftPanel = dynamic(
  () =>
    loadSheetCode(
      () => import("./setup-draft-panel").then((mod) => mod.SetupDraftPanel),
      "body",
    ),
  {
    loading: () => (
      <output aria-live="polite" className="p-4 text-sm text-muted-foreground">
        Loading setup list…
      </output>
    ),
  },
)

type SetupChatMessage = UIMessage<never, SetupAssistantDataParts>

type SetupAreaState = {
  area: string
  label: string
  status: "DONE" | "SKIPPED" | "STARTED" | "OPEN"
  records: number
}

type SetupFollowUpState = {
  open: number
  needsDetails: number
  readyToConfirm: number
  waitingToAdd: number
  failed: number
  committed: number
  balancesPending: number
}

/**
 * Post-onboarding entry. The API decides availability (flag, role, Store). The
 * Overview shows a banner beside the ordinary launchpad; the chat and setup list
 * open in a modal (`?setup=assistant`, also from search and the banner).
 */
export function SetupAssistant({
  hasCatalogItems,
  offerSetup,
  fallback,
  banner = true,
}: {
  hasCatalogItems: boolean
  /** The assistant page shows setup progress in its rail instead. */
  banner?: boolean
  /**
   * Whether to offer a setup that has not started yet (the launchpad still has
   * steps). Setups already started always show their progress.
   */
  offerSetup: boolean
  fallback: ReactNode
}) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const { setupOpen, setSetupOpen, expectedConversationId } =
    useSetupAssistantParams()
  const hasExpected = expectedConversationId !== null
  const [online, setOnline] = useState(true)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener("online", update)
    window.addEventListener("offline", update)
    return () => {
      window.removeEventListener("online", update)
      window.removeEventListener("offline", update)
    }
  }, [])
  const cacheGeneration = getDataCacheGeneration()
  const handoffOwner = useRef({
    id: expectedConversationId,
    generation: cacheGeneration,
    since: Date.now(),
  })
  if (
    handoffOwner.current.id !== expectedConversationId ||
    handoffOwner.current.generation !== cacheGeneration
  )
    handoffOwner.current = {
      id: expectedConversationId,
      generation: cacheGeneration,
      since: Date.now(),
    }
  // The banner reads the summary; messages, draft and attachments load only
  // while the setup chat is open (or a saved conversation is being resumed).
  const fullState = hasExpected || setupOpen
  const state = useQuery(
    trpc.setupAssistant.state.queryOptions(
      hasExpected ? { expectedConversationId } : undefined,
      {
        enabled: fullState,
        refetchOnMount: hasExpected ? "always" : true,
        ...(hasExpected ? { staleTime: 0, gcTime: 0 } : {}),
      },
    ),
  )
  const summary = useQuery(
    trpc.setupAssistant.summary.queryOptions(undefined, {
      enabled: !hasExpected,
    }),
  )
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.setupAssistant.state.pathKey(),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.setupAssistant.summary.pathKey(),
      }),
    ])
  const start = useMutation(
    trpc.setupAssistant.start.mutationOptions({ onSuccess: refresh }),
  )
  const begin = useMutation(
    trpc.setupAssistant.begin.mutationOptions({ onSuccess: refresh }),
  )
  const skip = useMutation(
    trpc.setupAssistant.skip.mutationOptions({ onSuccess: refresh }),
  )
  const finish = useMutation(
    trpc.setupAssistant.finish.mutationOptions({ onSuccess: refresh }),
  )
  const visit = useMutation(
    trpc.setupAssistant.visit.mutationOptions({
      onSuccess: (result) => {
        if (result.appended) void refresh()
      },
    }),
  )
  const started = useRef(false)
  const reopened = useRef(false)
  const visited = useRef<string | null>(null)
  const full = fullState && state.data?.enabled ? state.data : null
  const data = full ?? (hasExpected ? state.data : summary.data)
  const conversation = data?.enabled ? data.conversation : null
  const exactReady =
    !hasExpected ||
    (online &&
      state.isSuccess &&
      !state.isError &&
      !state.isFetching &&
      !state.isPaused &&
      state.isFetchedAfterMount &&
      state.dataUpdatedAt >= handoffOwner.current.since &&
      handoffOwner.current.generation === getDataCacheGeneration() &&
      conversation?.id === expectedConversationId &&
      conversation.status === "ACTIVE")
  // A business with nothing in its catalog is offered setup once, opened for
  // it; the modal can start a setup any time after that.
  const firstOffer =
    data?.enabled === true &&
    !data.conversation &&
    !hasCatalogItems &&
    offerSetup
  const shouldStart =
    !hasExpected &&
    data?.enabled === true &&
    !data.conversation &&
    (firstOffer || setupOpen)

  useEffect(() => {
    if (!shouldStart || started.current) return
    started.current = true
    start.mutate(undefined, { onSuccess: () => setSetupOpen(true) })
  }, [shouldStart, start, setSetupOpen])

  // Opening a skipped or finished setup (e.g. from search) reopens it.
  const closed =
    !hasExpected &&
    (conversation?.status === "SKIPPED" || conversation?.status === "COMPLETED")
  useEffect(() => {
    if (!setupOpen || !closed) {
      reopened.current = false
      return
    }
    if (reopened.current) return
    reopened.current = true
    begin.mutate(undefined, {
      onError: () => {
        reopened.current = false
        void setSetupOpen(false)
      },
    })
  }, [setupOpen, closed, begin, setSetupOpen])

  // Chat only: a setup still waiting on the old offer step opens straight in,
  // and each new visit (not a reload; the server checks) gets a fresh welcome
  // when the owner opens the modal.
  const conversationId = conversation?.id ?? null
  const conversationStatus = conversation?.status ?? null
  useEffect(() => {
    if (
      !setupOpen ||
      !conversationId ||
      !exactReady ||
      visited.current === conversationId
    )
      return
    if (conversationStatus === "OFFERED") {
      visited.current = conversationId
      begin.mutate()
    } else if (conversationStatus === "ACTIVE") {
      visited.current = conversationId
      visit.mutate({ conversationId })
    }
  }, [setupOpen, conversationId, conversationStatus, exactReady, begin, visit])

  if (hasExpected && !exactReady)
    return (
      <>
        {fallback}
        <Dialog
          open={setupOpen}
          onOpenChange={(open) => {
            if (!open) void setSetupOpen(false)
          }}
        >
          <DialogContent>
            <DialogTitle>Continue saved Setup</DialogTitle>
            <DialogDescription>
              {!online
                ? "Reconnect to load this exact saved Setup conversation. Your saved draft remains in EwaTrade."
                : state.isPending || state.isFetching
                  ? "Loading this exact saved Setup conversation…"
                  : "This saved Setup conversation is unavailable in the selected business and Store. Select its original business and Store, then retry. Another setup has not been opened."}
            </DialogDescription>
            <Button
              variant="outline"
              disabled={!online || state.isFetching || state.isPaused}
              onClick={() => void state.refetch()}
            >
              Retry saved Setup
            </Button>
          </DialogContent>
        </Dialog>
      </>
    )

  // The launchpad shows while availability loads, so a disabled assistant
  // never changes the Overview.
  if (!data?.enabled) return fallback
  // Optional so an older API without the field stays typing-only.
  const mediaEnabled = "mediaEnabled" in data && data.mediaEnabled === true
  // Optional so an older API without the field still shows the banner.
  const followUp: SetupFollowUpState | undefined =
    "followUp" in data ? data.followUp : undefined
  const areas: SetupAreaState[] =
    "areas" in data ? (data.areas as SetupAreaState[]) : []
  const live =
    conversation?.status === "OFFERED" || conversation?.status === "ACTIVE"
      ? conversation
      : null
  const close = () => {
    void setSetupOpen(false)
    // The chat may have added items or marked areas: refresh the banner.
    void queryClient.invalidateQueries({
      queryKey: trpc.setupAssistant.summary.pathKey(),
    })
  }

  return (
    <>
      {/* Overview: the getting-started list leads; the banner offers the assistant. */}
      {fallback}
      {banner ? (
        <ResumeBanner
          mediaEnabled={mediaEnabled}
          offer={offerSetup}
          followUp={conversation ? followUp : undefined}
          areas={conversation ? areas : []}
          pending={start.isPending || begin.isPending}
          onResume={() => setSetupOpen(true)}
        />
      ) : null}
      <Dialog
        open={setupOpen}
        onOpenChange={(open) => {
          if (!open) close()
        }}
      >
        {setupOpen ? (
          <DialogContent className="flex h-[min(760px,calc(100svh-4rem))] max-w-[1120px] flex-col overflow-hidden p-0">
            {live && full ? (
              <SetupWorkspace
                conversationId={live.id}
                status={live.status as "OFFERED" | "ACTIVE"}
                messages={full.messages as unknown as SetupChatMessage[]}
                entities={(full.draft?.entities ?? []) as SetupDraftEntity[]}
                attachments={
                  // Optional so an older API without the field still renders.
                  "attachments" in full
                    ? (full.attachments as SetupAttachmentName[])
                    : []
                }
                currencyCode={full.currencyCode}
                prerequisites={full.prerequisites}
                mediaEnabled={mediaEnabled}
                hasAdded={(followUp?.committed ?? 0) > 0}
                pending={begin.isPending || skip.isPending || finish.isPending}
                onSkip={() => {
                  if (
                    hasExpected &&
                    (!exactReady ||
                      handoffOwner.current.generation !==
                        getDataCacheGeneration())
                  )
                    return
                  skip.mutate(
                    hasExpected ? { conversationId: live.id } : undefined,
                    { onSuccess: close },
                  )
                }}
                onFinish={() => {
                  if (
                    hasExpected &&
                    (!exactReady ||
                      handoffOwner.current.generation !==
                        getDataCacheGeneration())
                  )
                    return
                  finish.mutate(
                    hasExpected ? { conversationId: live.id } : undefined,
                    { onSuccess: close },
                  )
                }}
              />
            ) : (
              <SetupSkeleton />
            )}
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  )
}

function SetupSkeleton() {
  return (
    <>
      <DialogTitle className="sr-only">Set up your business</DialogTitle>
      <output
        aria-label="Loading the setup assistant"
        className="block flex-1 animate-pulse bg-muted/30"
      />
    </>
  )
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

/** What the launchpad says about an unfinished or finished setup. */
function resumeCopy(
  followUp?: SetupFollowUpState,
  areas: SetupAreaState[] = [],
  mediaEnabled = false,
) {
  const openAreas = areas.filter(
    (entry) => entry.status === "OPEN" || entry.status === "STARTED",
  )
  const started = areas.some((entry) => entry.status !== "OPEN")
  if (!followUp || (followUp.committed === 0 && followUp.open === 0))
    return started && openAreas.length
      ? {
          text: `Still to set up: ${openAreas.map((entry) => entry.label).join(", ")}. All optional.`,
          action: "Continue setup",
          pending: true,
        }
      : {
          pending: false,
          text: mediaEnabled
            ? "Describe your business by chat, voice note or a photo of your price list. The assistant adds your items for you."
            : "Describe your business by chat. The assistant adds your items for you.",
          action: "Start with assistant",
        }
  const notes: string[] = []
  if (followUp.needsDetails) notes.push(`${followUp.needsDetails} need details`)
  const ready = followUp.readyToConfirm + followUp.waitingToAdd
  if (ready) notes.push(`${ready} ready to add`)
  if (followUp.failed) notes.push(`${followUp.failed} to fix`)
  if (followUp.balancesPending)
    notes.push(
      `${plural(followUp.balancesPending, "customer balance")} to record`,
    )
  return notes.length
    ? {
        text: `Your setup list: ${notes.join(", ")}.`,
        action: "Continue setup",
        pending: true,
      }
    : {
        pending: false,
        text: "Need more products, services or customers? The assistant can add them.",
        action: "Add with assistant",
      }
}

/**
 * Overview row for the setup list. Shows while a setup has something waiting,
 * or while the business is still on its first steps (`offer`); a finished
 * setup no longer advertises the assistant here.
 */
function ResumeBanner({
  followUp,
  areas,
  mediaEnabled,
  offer,
  pending,
  onResume,
}: {
  followUp?: SetupFollowUpState
  areas?: SetupAreaState[]
  mediaEnabled: boolean
  offer: boolean
  pending: boolean
  onResume: () => void
}) {
  const copy = resumeCopy(followUp, areas, mediaEnabled)
  if (!copy.pending && !offer) return null
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-border pt-5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
        <HugeiconsIcon icon={SparklesIcon} className="size-5" />
      </span>
      <p className="min-w-0 text-[15px] font-semibold leading-snug">
        {copy.text}
      </p>
      <Button
        type="button"
        variant="link"
        className="col-start-2 h-auto justify-self-start px-0 text-primary"
        disabled={pending}
        onClick={onResume}
      >
        {copy.action}
      </Button>
    </div>
  )
}

function SetupWorkspace({
  conversationId,
  status,
  messages,
  entities,
  attachments,
  currencyCode,
  prerequisites,
  mediaEnabled,
  hasAdded,
  pending,
  onSkip,
  onFinish,
}: {
  conversationId: string
  status: "OFFERED" | "ACTIVE"
  messages: SetupChatMessage[]
  entities: SetupDraftEntity[]
  attachments: SetupAttachmentName[]
  currencyCode: string
  prerequisites?: SetupPrerequisiteState
  /** Photos, files and voice notes; when off, the owner only types. */
  mediaEnabled: boolean
  /** Once records are in the business, leaving is "done for now", not a skip. */
  hasAdded: boolean
  pending: boolean
  onSkip: () => void
  onFinish: () => void
}) {
  const [listOpen, setListOpen] = useState(false)
  const count = entities.filter((entity) => entity.state !== "SKIPPED").length
  const attachmentNames = useMemo(
    () => new Map(attachments.map((attachment) => [attachment.id, attachment])),
    [attachments],
  )
  const panel = (
    <SetupDraftPanel
      conversationId={conversationId}
      entities={entities}
      attachments={attachmentNames}
      currencyCode={currencyCode}
      prerequisites={prerequisites}
    />
  )

  return (
    <section
      aria-label="Setup assistant"
      className="flex min-h-0 flex-1 overflow-hidden bg-background"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Room on the right for the modal's close button. */}
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border py-3 pr-14 pl-4 sm:pl-6">
          <div className="min-w-0 flex-1 basis-52">
            <DialogTitle className="text-sm font-semibold text-foreground">
              Set up your business
            </DialogTitle>
            <DialogDescription className="hidden text-xs text-muted-foreground sm:block">
              Describe your business in your own words, in any language.
            </DialogDescription>
          </div>
          <div className="flex items-center gap-2">
            {status === "ACTIVE" ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="lg:hidden"
                  onClick={() => setListOpen(true)}
                >
                  <HugeiconsIcon icon={TaskDone01Icon} className="size-4" />
                  Setup list{count > 0 ? ` (${count})` : ""}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={hasAdded ? onFinish : onSkip}
                >
                  {hasAdded ? "Done for now" : "Skip for now"}
                </Button>
              </>
            ) : null}
          </div>
        </header>
        <SetupChat
          conversationId={conversationId}
          status={status}
          initialMessages={messages}
          mediaEnabled={mediaEnabled}
        />
      </div>
      {status === "ACTIVE" ? (
        <aside
          aria-label="Setup list"
          className="hidden w-[380px] shrink-0 flex-col border-l border-border lg:flex"
        >
          <div className="border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              Setup list
            </h2>
            <p className="text-xs text-muted-foreground">
              Check and confirm each record.
            </p>
          </div>
          {panel}
        </aside>
      ) : null}
      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetFrame
          title="Setup list"
          description="Check and confirm each record."
          contentClassName="flex flex-col overflow-hidden px-0 pb-0"
        >
          {panel}
        </SheetFrame>
      </Sheet>
    </section>
  )
}
