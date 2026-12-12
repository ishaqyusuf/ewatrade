"use client"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  cn,
} from "@ewatrade/ui"
import {
  Clock01Icon,
  PlusSignIcon,
  Search01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { AssistantLinks } from "./assistant-links"
import {
  GENERAL_DIALOG,
  GeneralChatList,
  GeneralComposer,
  type GeneralPendingReview,
  GeneralSuggestions,
  GeneralThread,
  generalChatFlags,
  generalChatTitle,
  useGeneralPendingReviews,
  useReviewFocus,
} from "./general-chat"
import { useGeneralAssistant } from "./use-general-assistant"

/** Reading width shared by the welcome, the thread and the composer. */
const COLUMN = "mx-auto w-full max-w-[820px]"

export function AssistantWorkbench() {
  const routeId = useParams<{ id?: string }>().id ?? null
  // `?chatId=` (the widget's chat) or the older `?chat=` handover link.
  const search = useSearchParams()
  const legacy = search.get("chatId") ?? search.get("chat")
  const routeTarget = routeId ?? legacy
  const vm = useGeneralAssistant({
    initialConversationId: routeTarget,
    blankStart: true,
    responseMessageId: search.get("messageId"),
  })
  const router = useRouter()
  const { enabled, navigationDisabled } = generalChatFlags(vm)
  const pending = useGeneralPendingReviews(vm)
  const pendingChats = new Set(pending.map((row) => row.conversationId))
  const focus = useReviewFocus(vm)
  const proposalId = search.get("proposalId")
  const requestedReview =
    routeId === vm.conversationId &&
    vm.data?.proposals.some((proposal) => proposal.id === proposalId)
      ? proposalId
      : null
  const [historyOpen, setHistoryOpen] = useState(false)
  const [chatQuery, setChatQuery] = useState("")
  const review = (row: GeneralPendingReview) => focus.review(row)
  // A new chat is /assistant; its first message creates the conversation.
  const newChat = () => {
    if (navigationDisabled) return
    setHistoryOpen(false)
    router.push("/assistant", { scroll: false })
  }

  // The URL names the open chat: /assistant is a blank new chat and
  // /assistant/c/<id> a saved one. Opening a chat moves the URL; Back/Forward
  // or a pasted link opens the chat it names.
  const shown = useRef<string | null>(routeId)
  useEffect(() => {
    const id = vm.conversationId
    if (id && id === vm.uploadStartedConversation) return
    if (id === shown.current) return
    shown.current = id
    if (!id || id === routeId) return
    const href = `/assistant/c/${encodeURIComponent(id)}`
    // A blank chat's first message (or a ?chat= link) takes over its URL.
    if (!routeId && (id === vm.startedConversationId || legacy))
      router.replace(href, { scroll: false })
    else router.push(href, { scroll: false })
  }, [
    vm.conversationId,
    vm.startedConversationId,
    vm.uploadStartedConversation,
    routeId,
    legacy,
    router,
  ])
  const routeSeen = useRef<string | null | undefined>(undefined)
  const routeWanted = useRef<{ id: string | null } | null>(null)
  useEffect(() => {
    if (routeTarget !== routeSeen.current) {
      routeSeen.current = routeTarget
      routeWanted.current = { id: routeTarget }
    }
    const wanted = routeWanted.current
    if (!wanted) return
    if (wanted.id === vm.conversationId) {
      routeWanted.current = null
      return
    }
    // A reply in progress keeps its chat; the URL's chat opens after it.
    if (navigationDisabled) return
    routeWanted.current = null
    shown.current = wanted.id
    if (wanted.id) vm.choose(wanted.id)
    else vm.clearThread()
  }, [
    routeTarget,
    vm.conversationId,
    vm.choose,
    vm.clearThread,
    navigationDisabled,
  ])

  // A loaded chat with nothing in it yet opens on the welcome, composer first.
  const fresh =
    enabled &&
    (vm.blank ||
      !!vm.uploadStartedConversation ||
      (!!vm.conversationId && !!vm.data)) &&
    !vm.chat.messages.length &&
    !vm.busy
  const links = <AssistantLinks pending={pending} onReview={review} />

  return (
    <div className="-mb-4 flex h-[calc(100dvh-var(--header-height))] min-h-[28rem] flex-col px-1 md:px-0">
      <section
        aria-label="Assistant"
        className={cn(COLUMN, "flex min-h-0 flex-1 flex-col")}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 pt-6 pb-3 sm:pt-9">
          <Button
            variant="outline"
            className="h-[42px] rounded-xl px-4 font-semibold"
            aria-label="Chat history"
            aria-haspopup="dialog"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen(true)}
          >
            <HugeiconsIcon icon={Clock01Icon} className="size-[18px]" />
            History
          </Button>
          <h2 className="sr-only">
            {[generalChatTitle(vm), vm.data?.businessName, vm.data?.storeName]
              .filter(Boolean)
              .join(" · ")}
          </h2>
          <Button
            className="h-[42px] rounded-xl px-4 font-bold"
            disabled={navigationDisabled}
            onClick={newChat}
          >
            <HugeiconsIcon icon={PlusSignIcon} className="size-[18px]" />
            New chat
          </Button>
        </header>
        {vm.availability.isPending ? (
          <output className="p-6 text-sm">Loading your assistant…</output>
        ) : vm.availability.isError ? (
          <div className="flex items-center gap-3 p-6 text-sm">
            <p>We couldn't check the assistant.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void vm.availability.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : !enabled ? (
          <div className="flex flex-col gap-4 p-6">
            <p className="text-sm text-muted-foreground">
              Chat isn't available for your role or this Store.
            </p>
            {links}
          </div>
        ) : (
          <>
            {fresh ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                <div className="my-auto py-8 text-center">
                  <HugeiconsIcon
                    aria-hidden="true"
                    icon={SparklesIcon}
                    className="mx-auto size-[46px] fill-current text-primary"
                  />
                  <h2 className="mt-[18px] text-[25px] font-bold tracking-[-0.055em] sm:text-[34px]">
                    What can I help with?
                  </h2>
                  <p className="mt-2 text-[17px] text-muted-foreground [overflow-wrap:anywhere]">
                    Ask about {vm.data?.businessName || "your business"} or
                    start a task.
                  </p>
                </div>
                <GeneralSuggestions
                  vm={vm}
                  className="mb-1 shrink-0 justify-start sm:justify-center"
                />
              </div>
            ) : (
              <GeneralThread
                vm={vm}
                focusId={focus.focusId ?? requestedReview}
                onFocused={focus.focusId ? focus.clear : undefined}
              />
            )}
            <div className="max-h-[55%] shrink-0 overflow-y-auto px-0.5 pt-[18px] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              <GeneralComposer
                vm={vm}
                footer={
                  <p className="mt-3 text-center text-[13px]">
                    Review every change before confirming.
                  </p>
                }
              />
              {links}
            </div>
          </>
        )}
      </section>
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className={GENERAL_DIALOG}>
          <DialogHeader className="pr-8">
            <DialogTitle className="text-lg leading-none font-semibold">
              Chat history
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Your saved chats in this Store, newest first.
            </DialogDescription>
          </DialogHeader>
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            disabled={navigationDisabled}
            onClick={newChat}
          >
            <HugeiconsIcon icon={PlusSignIcon} className="size-4" />
            New chat
          </Button>
          <ChatSearch value={chatQuery} onChange={setChatQuery} />
          <div className="-mx-2 min-h-0 overflow-x-hidden overflow-y-auto">
            <GeneralChatList
              vm={vm}
              pendingChats={pendingChats}
              query={chatQuery}
              onChosen={() => setHistoryOpen(false)}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Filters saved chats by title. */
function ChatSearch({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm text-muted-foreground focus-within:border-primary hover:bg-muted/60">
      <HugeiconsIcon icon={Search01Icon} className="size-4 shrink-0" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search"
        aria-label="Search saved chats"
        className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
    </label>
  )
}
