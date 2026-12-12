"use client"

import {
  AssistantDraftJobHandoffProvider,
  useAssistantDraftJobHandoff,
} from "@/hooks/use-assistant-draft-job-handoff"
import { useAssistantReceipt } from "@/hooks/use-assistant-receipt"
import { useQuickChatParam } from "@/hooks/use-quick-chat-param"
import { useTRPC } from "@/trpc/client"
import { readPollInterval } from "@/trpc/query-read-errors"
import {
  generalTokenBudgetLine as generalBudgetLine,
  generalTokenBudgetUsed as generalBudgetUsed,
} from "@ewatrade/assistant/general/allowance"
import { simpleTransferStep } from "@ewatrade/assistant/general/contracts"
import { simpleExpenseStep } from "@ewatrade/assistant/general/contracts"
import { simpleMoneyInStep } from "@ewatrade/assistant/general/contracts"
import { moneyAccountCreateStep } from "@ewatrade/assistant/general/contracts"
import { paymentOutStep } from "@ewatrade/assistant/general/contracts"
import {
  type GeneralProposal,
  simpleSaleStep,
} from "@ewatrade/assistant/general/contracts"
import {
  generalAnswers,
  generalPlainText,
} from "@ewatrade/assistant/general/snapshot"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  cn,
} from "@ewatrade/ui"
import {
  ArrowDown01Icon,
  ArrowUpRight01Icon,
  Copy01Icon,
  PlusSignIcon,
  SparklesIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react"
import { Streamdown } from "streamdown"
import { StickToBottom } from "use-stick-to-bottom"
import { assistantAllowanceNotice } from "./assistant-allowance"
import { AssistantComposer } from "./assistant-composer"
import { AssistantReadActivityProvider } from "./assistant-read-activity"
import { GeneralAnswerCard } from "./general-answer-card"
import { GeneralAttachComposer } from "./general-attachment-tray"
import { GeneralSentFile } from "./general-chat-photo"
import {
  GeneralOutcomeList,
  GeneralProposalCard,
  isGeneralOutcome,
} from "./general-proposal-card"
import { GeneralProposalEditor } from "./general-proposal-editor"
import { GeneralUnavailableProposals } from "./general-unavailable-proposals"
import { placeProposals } from "./proposal-placement"
import { useGeneralAssistant } from "./use-general-assistant"
import { useQuickChatUrl } from "./use-quick-chat-url"

export type GeneralAssistantVM = ReturnType<typeof useGeneralAssistant>

/** Standard dialog frame for the assistant: padded, rounded, normal text. */
export const GENERAL_DIALOG =
  "flex max-h-[85svh] max-w-lg flex-col gap-4 rounded-lg p-6 text-foreground shadow-lg"

const suggestions = [
  "How much did we sell today?",
  "Find a product",
  "Record a sale",
  "What can you do?",
]
// Text size comes from the reply column: smaller in the widget than the page.
const markdownComponents = {
  p: ({ children }: { children?: React.ReactNode }) => <p>{children}</p>,
  ul: ({ children }: { children?: React.ReactNode }) => (
    <ul className="list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children }: { children?: React.ReactNode }) => (
    <ol className="list-decimal space-y-1 pl-5">{children}</ol>
  ),
  strong: ({ children }: { children?: React.ReactNode }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  // Record names are untrusted data; never render them as links or images.
  a: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
  img: () => null,
}

/** Shared state flags for the page and widget layouts. */
export function generalChatFlags(vm: GeneralAssistantVM) {
  const enabled = vm.availability.data?.enabled === true
  const navigationDisabled =
    !enabled ||
    vm.conversations.isPending ||
    vm.pending ||
    vm.busy ||
    !!vm.runId
  return {
    enabled,
    navigationDisabled,
    disabled: navigationDisabled || vm.state.isError,
    exhausted: !!vm.data && generalBudgetUsed(vm.data.allowance),
    currencyCode: vm.data?.currencyCode ?? "",
  }
}

export function generalChatTitle(vm: GeneralAssistantVM) {
  if (!vm.conversationId) return "New chat"
  return (
    vm.data?.conversation.title ??
    vm.conversations.data?.find((row) => row.id === vm.conversationId)?.title ??
    "New chat"
  )
}

export type GeneralPendingReview = {
  id: string
  conversationId: string
  conversationTitle: string | null
  title: string
  summary: string
  expiresAt: string
}

/**
 * Drafts waiting for review across every saved chat. Refreshed whenever the
 * open chat's drafts change (new draft, confirm, cancel or edit).
 */
export function useGeneralPendingReviews(
  vm: GeneralAssistantVM,
  active = true,
) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const enabled = active && vm.availability.data?.enabled === true
  const query = useQuery(
    trpc.assistant.pendingProposals.queryOptions(undefined, {
      enabled,
      retry: false,
      refetchInterval: (query) => readPollInterval(query.state.error, 60_000),
    }),
  )
  const signature = vm.data?.proposals
    .map((proposal) => `${proposal.id}:${proposal.status}:${proposal.revision}`)
    .join("|")
  useEffect(() => {
    if (signature === undefined) return
    void queryClient.invalidateQueries({
      queryKey: trpc.assistant.pendingProposals.queryKey(),
    })
  }, [signature, queryClient, trpc])
  return (query.data ?? []) as GeneralPendingReview[]
}

/** Opens the chat holding a draft and scrolls the draft into view. */
export function useReviewFocus(vm: GeneralAssistantVM) {
  const [focusId, setFocusId] = useState<string | null>(null)
  return {
    focusId,
    clear: () => setFocusId(null),
    review: (pending: GeneralPendingReview) => {
      if (pending.conversationId !== vm.conversationId)
        vm.choose(pending.conversationId)
      setFocusId(pending.id)
    },
  }
}

/** Messages, drafts and notices of the open chat. */
export function GeneralThread({
  vm,
  compact = false,
  focusId = null,
  onFocused,
  contentClassName,
}: {
  vm: GeneralAssistantVM
  compact?: boolean
  focusId?: string | null
  onFocused?: () => void
  /** Width of the message column, e.g. a centred reading width on the page. */
  contentClassName?: string
}) {
  const openReceipt = useAssistantReceipt()
  const [editing, setEditing] = useState<GeneralProposal | null>(null)
  const jobHandoff = useAssistantDraftJobHandoff(
    editing?.payload.action === "staff_access"
      ? JSON.stringify([vm.conversationId, editing.id, editing.revision])
      : null,
  )
  const [highlight, setHighlight] = useState<string | null>(null)
  const responseFocused = useRef<string | null>(null)
  const responseId = vm.data?.responseMessage?.id
  const visibleMessages =
    vm.responseMessageId && responseId !== vm.responseMessageId
      ? []
      : vm.chat.messages
  useEffect(() => {
    if (
      !responseId ||
      !visibleMessages.some((message) => message.id === responseId) ||
      responseFocused.current === responseId
    )
      return
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(`general-message-${responseId}`)
      if (element) {
        element.scrollIntoView({ block: "start", behavior: "instant" })
        element.focus({ preventScroll: true })
        responseFocused.current = responseId
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [responseId, visibleMessages])
  const { enabled, disabled, exhausted, currencyCode } = generalChatFlags(vm)
  const last = vm.chat.messages.at(-1)
  // Cards show under the reply that drafted them; see placeProposals.
  const times = new Map(
    (vm.data?.messages ?? []).flatMap((message) =>
      message.createdAt
        ? [[message.id, new Date(message.createdAt).getTime()] as const]
        : [],
    ),
  )
  const placed = placeProposals(
    vm.chat.messages,
    times,
    (vm.data?.proposals ?? []).filter(
      (p) =>
        (p.payload.action !== "sale_record" &&
          p.payload.action !== "money_in_record" &&
          p.payload.action !== "money_account_create" &&
          p.payload.action !== "money_payment_out" &&
          p.payload.action !== "expense_record_simple" &&
          p.payload.action !== "money_transfer_simple") ||
        p.status !== "PENDING",
    ),
  )
  // A sale gathers details across turns; its latest choices/review belong at the end.
  placed.rest.push(
    ...(vm.data?.proposals ?? []).filter(
      (p) =>
        (p.payload.action === "sale_record" ||
          p.payload.action === "money_in_record" ||
          p.payload.action === "money_account_create" ||
          p.payload.action === "money_payment_out" ||
          p.payload.action === "expense_record_simple" ||
          p.payload.action === "money_transfer_simple") &&
        p.status === "PENDING",
    ),
  )
  const proposalGroup = (
    proposals: GeneralProposal[] | undefined,
    heading = false,
  ) => {
    if (!proposals?.length) return null
    const outcomes = proposals.filter(isGeneralOutcome)
    const drafts = proposals.filter((proposal) => !isGeneralOutcome(proposal))
    return (
      <div className={cn("flex flex-col gap-4", !compact && "ml-[35px]")}>
        {outcomes.length ? (
          <GeneralOutcomeList
            heading={heading}
            proposals={outcomes}
            currencyCode={currencyCode}
            businessName={vm.data?.businessName}
            onOpenReceipt={(proposal) =>
              proposal.receipt && openReceipt(proposal.receipt)
            }
          />
        ) : null}
        {drafts.map((proposal) => (
          <div
            key={proposal.id}
            id={`general-proposal-${proposal.id}`}
            className={cn(
              "rounded-lg transition-shadow duration-700",
              highlight === proposal.id && "ring-4 ring-primary/30",
            )}
          >
            {proposal.status === "PENDING" &&
            ((proposal.payload.action === "sale_record" &&
              simpleSaleStep(proposal.payload) !== "review") ||
              (proposal.payload.action === "money_in_record" &&
                simpleMoneyInStep(proposal.payload) !== "review") ||
              (proposal.payload.action === "money_account_create" &&
                moneyAccountCreateStep(proposal.payload) !== "review") ||
              (proposal.payload.action === "money_payment_out" &&
                paymentOutStep(proposal.payload) !== "review") ||
              (proposal.payload.action === "expense_record_simple" &&
                simpleExpenseStep(proposal.payload) !== "review") ||
              (proposal.payload.action === "money_transfer_simple" &&
                simpleTransferStep(proposal.payload) !== "review")) ? (
              <div className="flex flex-wrap gap-2">
                {proposal.choices?.map((choice) => (
                  <Button
                    key={choice.text}
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    onClick={() =>
                      void vm.send(choice.label, {
                        proposalId: proposal.id,
                        revision: proposal.revision,
                        text: choice.text,
                      })
                    }
                  >
                    {choice.label}
                  </Button>
                ))}
              </div>
            ) : (
              <GeneralProposalCard
                proposal={proposal}
                currencyCode={currencyCode}
                disabled={disabled}
                onConfirm={() => void vm.confirm(proposal)}
                onCancel={() => void vm.cancel(proposal)}
                onEdit={() => setEditing(proposal)}
                onReply={(text, choice) => void vm.send(text, choice)}
              />
            )}
          </div>
        ))}
      </div>
    )
  }
  const focused = vm.data?.proposals.some((p) => p.id === focusId)
  useEffect(() => {
    if (!focusId || !focused) return
    document
      .getElementById(`general-proposal-${focusId}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" })
    setHighlight(focusId)
    onFocused?.()
  }, [focusId, focused, onFocused])
  useEffect(() => {
    if (!highlight) return
    const timer = setTimeout(() => setHighlight(null), 1800)
    return () => clearTimeout(timer)
  }, [highlight])

  return (
    <>
      <StickToBottom
        className="relative min-h-0 min-w-0 flex-1 overflow-y-auto"
        initial={vm.responseMessageId ? false : "instant"}
        resize="smooth"
        role="log"
      >
        <StickToBottom.Content
          className={cn(
            "flex flex-col gap-5 py-6",
            compact ? "px-4" : "px-1 text-[17px] leading-normal",
            contentClassName,
          )}
        >
          {compact && !enabled ? (
            <div className="space-y-3 text-sm">
              <output className="block">
                {vm.availability.isPending
                  ? "Connecting to your assistant…"
                  : vm.availability.isError
                    ? "Couldn't connect to your assistant."
                    : "Chat is unavailable for this workspace right now."}
              </output>
              {!vm.availability.isPending ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void vm.availability.refetch()}
                >
                  Retry connection
                </Button>
              ) : null}
            </div>
          ) : null}
          {enabled && !vm.conversationId && vm.conversations.isPending ? (
            <output className="text-sm">Loading saved chats…</output>
          ) : enabled && !vm.conversationId && vm.conversations.isError ? (
            <div role="alert" className="flex items-center gap-3 text-sm">
              <p>We couldn't load your saved chats.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void vm.conversations.refetch()}
              >
                Retry loading chats
              </Button>
            </div>
          ) : enabled && !vm.conversationId ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-muted-foreground">
                Ask about sales, orders, products and stock, or draft a
                customer, product, sale or payment. Nothing changes until you
                confirm.
              </p>
              {compact ? (
                vm.notice ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => void vm.newThread({ preserveDraft: true })}
                  >
                    Retry connection
                  </Button>
                ) : (
                  <output className="text-xs text-muted-foreground">
                    Preparing your chat…
                  </output>
                )
              ) : (
                <Button disabled={disabled} onClick={() => void vm.newThread()}>
                  Start a chat
                </Button>
              )}
            </div>
          ) : enabled && vm.state.isPending ? (
            <output className="text-sm">Loading this chat…</output>
          ) : null}
          {vm.state.isError ? (
            <div role="alert" className="flex items-center gap-3 text-sm">
              <p>
                This chat could not load. Try again or open another saved chat.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void vm.refresh().catch(() => {})}
              >
                Try again
              </Button>
            </div>
          ) : null}
          {vm.conversationId &&
          vm.data &&
          !vm.chat.messages.length &&
          !vm.busy ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-muted-foreground">
                Ask about sales, orders, products and stock, or draft a
                customer, sale or payment. Nothing changes until you confirm.
              </p>
              <GeneralSuggestions vm={vm} />
            </div>
          ) : null}
          {visibleMessages.map((message) => {
            const text = generalPlainText(message.parts)
            const divider =
              message.id === vm.data?.responseMessage?.latestStartId ? (
                <p className="border-t pt-4 text-xs text-muted-foreground">
                  Recent messages
                </p>
              ) : null
            if (message.role === "user") {
              const files = message.parts.flatMap((part) =>
                part.type === "data-setup-attachment" ? [part.data] : [],
              )
              return (
                <Fragment key={message.id}>
                  {divider}
                  <div className="flex flex-col items-end gap-1.5">
                    {files.map((file) => (
                      <GeneralSentFile key={file.attachmentId} file={file} />
                    ))}
                    {text ? (
                      <p
                        className={cn(
                          "min-w-0 max-w-[88%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[19px] rounded-br bg-primary/10 text-foreground",
                          compact ? "px-4 py-2.5 text-sm" : "px-5 py-[13px]",
                        )}
                      >
                        {text}
                      </p>
                    ) : null}
                  </div>
                  {proposalGroup(placed.after.get(message.id))}
                </Fragment>
              )
            }
            const answers = generalAnswers(message.parts)
            const streaming = vm.busy && message.id === last?.id
            return (
              <Fragment key={message.id}>
                {divider}
                <div
                  id={`general-message-${message.id}`}
                  tabIndex={-1}
                  className={cn(
                    "relative flex min-w-0 scroll-mt-6 flex-col gap-2 text-foreground focus:outline-none [overflow-wrap:anywhere]",
                    !compact && "pl-9",
                  )}
                >
                  {!compact ? (
                    <HugeiconsIcon
                      aria-hidden="true"
                      icon={SparklesIcon}
                      className="absolute top-0 left-0 size-[23px] fill-current text-primary"
                    />
                  ) : null}
                  {message.id === responseId ? (
                    <p className="text-xs text-muted-foreground">
                      Saved response from WhatsApp
                    </p>
                  ) : null}
                  {text ? (
                    <Streamdown
                      className={cn(
                        "space-y-3",
                        compact
                          ? "text-sm leading-relaxed"
                          : "text-[17px] leading-normal",
                      )}
                      components={markdownComponents}
                      isAnimating={streaming}
                    >
                      {text}
                    </Streamdown>
                  ) : null}
                  {answers.map((answer) => (
                    <GeneralAnswerCard
                      key={answer.id}
                      answer={answer}
                      messageId={message.id}
                    />
                  ))}
                  {text && !streaming ? <ReplyFooter text={text} /> : null}
                </div>
                {proposalGroup(placed.after.get(message.id))}
              </Fragment>
            )
          })}
          {vm.chat.status === "submitted" ? (
            <p className="animate-pulse text-xs text-muted-foreground">
              Thinking…
            </p>
          ) : null}
          {vm.state.data?.unavailableProposals?.length ? (
            <GeneralUnavailableProposals
              rows={vm.state.data.unavailableProposals}
            />
          ) : null}
          {proposalGroup(placed.rest, true)}
          {vm.notice || vm.chat.error ? (
            <p role="alert" className="text-sm text-destructive">
              {vm.notice ??
                "Reply interrupted. Check reply status before sending again."}
            </p>
          ) : null}
          {vm.runId && !vm.busy && (vm.notice || vm.chat.error) ? (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              disabled={vm.pending}
              onClick={() => void vm.recover()}
            >
              Check reply status
            </Button>
          ) : null}
          {exhausted && vm.data ? (
            <output className="block text-sm text-amber-700 dark:text-amber-400">
              This month’s reply budget is used up. Replies resume on{" "}
              {generalBudgetResets(vm.data.allowance)}. You can still confirm,
              edit or cancel drafts.
            </output>
          ) : null}
        </StickToBottom.Content>
      </StickToBottom>
      <AssistantDraftJobHandoffProvider value={jobHandoff.api}>
        <Dialog
          open={Boolean(editing) && !jobHandoff.covering}
          disablePointerDismissal={jobHandoff.covering}
          onOpenChange={(open) => {
            if (!open && !vm.pending && !jobHandoff.covering) setEditing(null)
          }}
        >
          {editing ? (
            <DialogContent
              className={GENERAL_DIALOG}
              keepMounted={editing.payload.action === "staff_access"}
              finalFocus={jobHandoff.covering ? false : undefined}
            >
              <DialogHeader className="pr-8">
                <DialogTitle className="text-lg leading-none font-semibold">
                  Edit draft
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Save changes, then review the updated card before confirming.
                </DialogDescription>
              </DialogHeader>
              <GeneralProposalEditor
                key={`${editing.id}:${editing.revision}`}
                proposal={editing}
                currencyCode={currencyCode}
                disabled={disabled}
                onCancel={() => setEditing(null)}
                onSave={async (payload) => {
                  if (await vm.save(editing, payload)) setEditing(null)
                }}
              />
            </DialogContent>
          ) : null}
        </Dialog>
      </AssistantDraftJobHandoffProvider>
    </>
  )
}

/** The chat box bound to the open chat. */
export function GeneralComposer({
  vm,
  footer,
  active = true,
}: {
  vm: GeneralAssistantVM
  active?: boolean
  footer?: ReactNode
}) {
  const { enabled, disabled, exhausted } = generalChatFlags(vm)
  const off =
    !enabled ||
    (!vm.conversationId && !vm.blank) ||
    exhausted ||
    vm.state.isError
  const availability = vm.availability.data
  // An older API only says mediaEnabled.
  const media = availability?.media ?? {
    photos: true,
    files: availability?.mediaEnabled === true,
  }
  const props = {
    active,
    hasAttachments: vm.readyAttachments.length > 0,
    value: vm.draft,
    onChange: vm.setDraft,
    onSend: () => void vm.send(),
    onStop: () => void vm.chat.stop(),
    busy: vm.busy,
    blocked: disabled,
    disabled: off,
    placeholder:
      exhausted && vm.data
        ? `Replies resume on ${generalBudgetResets(vm.data.allowance)}`
        : "Ask about your business…",
    label: "Ask a question or say what to record",
    voiceConversationId: enabled ? vm.conversationId : null,
    footer,
  }
  // + shows only when a sent file can be stored and read.
  return vm.conversationId && enabled && media?.files ? (
    <GeneralAttachComposer
      key={`${vm.conversationId}:${vm.attachmentTrayKey}`}
      conversationId={vm.conversationId}
      photos={media.photos}
      onReadyChange={vm.setReadyAttachments}
      initialFiles={vm.initialFiles}
      onInitialFilesConsumed={vm.consumeInitialFiles}
      {...props}
    />
  ) : (
    <AssistantComposer
      {...props}
      attach={
        vm.blank && enabled && media?.files
          ? {
              accept: media.photos
                ? "image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
                : "application/pdf",
              disabled,
              onFiles: (files) => void vm.beginWithFiles(files),
              chips: null,
            }
          : undefined
      }
    />
  )
}

/** Who wrote the reply, and a copy button, under each finished reply. */
function ReplyFooter({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <div className="-mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
      <span>EwaTrade AI</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={copied ? "Copied" : "Copy reply"}
        title={copied ? "Copied" : "Copy reply"}
        onClick={() =>
          void navigator.clipboard
            ?.writeText(text)
            .then(() => setCopied(true))
            .catch(() => {})
        }
      >
        <HugeiconsIcon
          icon={copied ? Tick02Icon : Copy01Icon}
          className="size-3.5"
        />
      </Button>
    </div>
  )
}

/** Starter questions that fill the composer. */
export function GeneralSuggestions({
  vm,
  className,
}: {
  vm: GeneralAssistantVM
  className?: string
}) {
  const { disabled } = generalChatFlags(vm)
  return (
    <div className={cn("flex flex-wrap gap-[5px] sm:gap-[9px]", className)}>
      {suggestions.map((suggestion) => (
        <Button
          key={suggestion}
          size="sm"
          variant="outline"
          className="h-auto min-h-10 max-w-full rounded-full px-2.5 text-sm font-semibold whitespace-normal shadow-none sm:min-h-[42px] sm:px-3.5"
          disabled={disabled}
          onClick={() => vm.setDraft(suggestion)}
        >
          {suggestion}
          <HugeiconsIcon
            aria-hidden="true"
            icon={ArrowUpRight01Icon}
            className="size-4 text-primary"
          />
        </Button>
      ))}
    </div>
  )
}

type GeneralBudget = {
  remainingRequests: number
  remainingTokens: number
  resetsAt: string
  requestLimit?: number | null
}
export { generalBudgetUsed, generalBudgetLine }

export function generalBudgetResets(budget: { resetsAt: string }) {
  return new Date(budget.resetsAt).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  })
}

/** Shown only when the allowance is almost or fully used. */
export function allowanceLine(vm: GeneralAssistantVM) {
  return vm.data
    ? (assistantAllowanceNotice(vm.data.allowance)?.text ?? null)
    : null
}

type SavedChat = NonNullable<
  GeneralAssistantVM["conversations"]["data"]
>[number]

/** Chats with a first question, plus the open one even while it is empty. */
function savedChats(vm: GeneralAssistantVM): SavedChat[] {
  return (vm.conversations.data ?? []).filter(
    (chat) => chat.title || chat.id === vm.conversationId,
  )
}

function groupChats(chats: SavedChat[], now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const week = new Date(day)
  week.setDate(day.getDate() - 6)
  const groups: [string, SavedChat[]][] = [
    ["Today", []],
    ["This week", []],
    ["Earlier", []],
  ]
  for (const chat of chats) {
    const at = new Date(chat.updatedAt)
    groups[at >= day ? 0 : at >= week ? 1 : 2]?.[1].push(chat)
  }
  return groups.filter(([, rows]) => rows.length)
}

/** Vertical saved-chat list for the assistant page. */
export function GeneralChatList({
  vm,
  pendingChats,
  onChosen,
  query = "",
}: {
  vm: GeneralAssistantVM
  pendingChats: Set<string>
  /** Called after a chat is opened, e.g. to close the history dialog. */
  onChosen?: () => void
  /** Only chats whose title contains this text. */
  query?: string
}) {
  const { navigationDisabled } = generalChatFlags(vm)
  const needle = query.trim().toLowerCase()
  const groups = groupChats(
    savedChats(vm).filter(
      (chat) =>
        !needle || (chat.title ?? "New chat").toLowerCase().includes(needle),
    ),
  )
  if (needle && !groups.length)
    return (
      <p className="px-2 py-1.5 text-sm text-muted-foreground">
        No chats match “{query.trim()}”.
      </p>
    )
  return (
    <div className="flex flex-col gap-0.5">
      {groups.map(([group, chats]) => (
        <section key={group} aria-label={group}>
          <h3 className="mt-4 mb-1 px-2 text-xs text-muted-foreground first:mt-1">
            {group}
          </h3>
          <ul className="flex flex-col gap-0.5">
            {chats.map((conversation) => (
              <li key={conversation.id}>
                <button
                  type="button"
                  disabled={navigationDisabled}
                  aria-current={conversation.id === vm.conversationId}
                  onClick={() => {
                    vm.choose(conversation.id)
                    onChosen?.()
                  }}
                  className={cn(
                    "w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted disabled:opacity-60",
                    conversation.id === vm.conversationId &&
                      "bg-primary/10 text-primary hover:bg-primary/10",
                  )}
                >
                  <span className="block truncate">
                    {conversation.title ?? "New chat"}
                  </span>
                  {pendingChats.has(conversation.id) ? (
                    <span className="flex items-center gap-1.5 text-xs font-normal text-amber-700 dark:text-amber-400">
                      <span className="size-1.5 rounded-full bg-current" />
                      Needs review
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Chat title that opens the saved-chat list (widget and small screens). */
export function GeneralChatSwitcher({
  vm,
  pendingChats,
  pageLink = false,
}: {
  vm: GeneralAssistantVM
  pendingChats: Set<string>
  pageLink?: boolean
}) {
  const { navigationDisabled } = generalChatFlags(vm)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 max-w-full justify-start gap-1 px-2 font-semibold"
            aria-label="Saved chats"
          />
        }
      >
        <span className="truncate">{generalChatTitle(vm)}</span>
        <HugeiconsIcon icon={ArrowDown01Icon} className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Saved chats</DropdownMenuLabel>
          {savedChats(vm).map((conversation) => (
            <DropdownMenuItem
              key={conversation.id}
              disabled={navigationDisabled}
              onClick={() => vm.choose(conversation.id)}
              className={cn(
                "flex flex-col items-start gap-0",
                conversation.id === vm.conversationId && "font-medium",
              )}
            >
              <span className="w-full truncate">
                {conversation.title ?? "New chat"}
              </span>
              <span
                className={cn(
                  "text-xs",
                  pendingChats.has(conversation.id)
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-muted-foreground",
                )}
              >
                {pendingChats.has(conversation.id)
                  ? "Needs review"
                  : new Date(conversation.updatedAt).toLocaleDateString()}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {pageLink ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              render={
                <Link
                  href={
                    vm.conversationId
                      ? `/assistant/c/${encodeURIComponent(vm.conversationId)}`
                      : "/assistant"
                  }
                />
              }
            >
              <HugeiconsIcon icon={ArrowUpRight01Icon} className="size-4" />
              Open the assistant page
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Amber bar for drafts waiting in any chat (widget and small screens). */
export function GeneralReviewStrip({
  pending,
  label = "Review",
  className,
  onReview,
}: {
  pending: GeneralPendingReview[]
  label?: string
  className?: string
  onReview: () => void
}) {
  if (!pending.length) return null
  return (
    <button
      type="button"
      onClick={onReview}
      className={cn(
        "flex w-full shrink-0 items-center justify-between gap-3 border-b bg-amber-50 px-4 py-2 text-left text-xs text-amber-800 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60",
        className,
      )}
    >
      <span>
        {pending.length} draft{pending.length > 1 ? "s" : ""} need
        {pending.length > 1 ? "" : "s"} review
      </span>
      <span className="font-semibold">{label}</span>
    </button>
  )
}

/** Quick chat in the bottom-right widget: the same chats as the assistant page. */
export function GeneralChat({
  actions,
  active = true,
}: { actions?: ReactNode; active?: boolean }) {
  const [chatId] = useQuickChatParam()
  const vm = useGeneralAssistant({
    active,
    autoStart: true,
    initialConversationId: chatId,
  })
  useQuickChatUrl(vm, active)
  const { navigationDisabled } = generalChatFlags(vm)
  const pending = useGeneralPendingReviews(vm, active)
  const pendingChats = new Set(pending.map((row) => row.conversationId))
  const focus = useReviewFocus(vm)
  return (
    <AssistantReadActivityProvider active={active}>
      <section
        aria-label="Assistant"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <header className="flex shrink-0 items-center gap-1 border-b py-1.5 pr-2 pl-3">
          <HugeiconsIcon
            icon={SparklesIcon}
            className="size-4 shrink-0 text-primary"
          />
          <div className="min-w-0 flex-1">
            <GeneralChatSwitcher vm={vm} pendingChats={pendingChats} pageLink />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="New chat"
            title="New chat"
            disabled={navigationDisabled}
            onClick={() => void vm.newThread()}
          >
            <HugeiconsIcon icon={PlusSignIcon} className="size-4" />
          </Button>
          {actions}
        </header>
        <GeneralReviewStrip
          pending={pending}
          onReview={() => pending[0] && focus.review(pending[0])}
        />
        <GeneralThread
          vm={vm}
          compact
          focusId={focus.focusId}
          onFocused={focus.clear}
        />
        <div className="shrink-0 px-3 pt-2 pb-3">
          <GeneralComposer
            vm={vm}
            active={active}
            footer={
              allowanceLine(vm) ? (
                <p
                  className={cn(
                    "text-center text-sm",
                    vm.data &&
                      generalBudgetUsed(vm.data.allowance) &&
                      "text-amber-700 dark:text-amber-400",
                  )}
                >
                  {allowanceLine(vm)}
                </p>
              ) : null
            }
          />
        </div>
      </section>
    </AssistantReadActivityProvider>
  )
}
