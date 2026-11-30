import { ActionButton } from "@/components/mobile/action-button"
import { SectionHeader } from "@/components/mobile/green-till/kit"
import { InfoNote } from "@/components/mobile/payment-links/payment-link-parts"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { cn } from "@/lib/utils"
import { useTRPC } from "@/trpc/client"
import type { StorefrontCustomerEmailKind } from "@ewatrade/storefront-contracts/lifecycle"
import { useMutation } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { Linking } from "react-native"
import { useRefreshWebsiteRequests } from "./use-website-requests"
import { type EmailSend, latestEmail } from "./website-requests-model"

/** Customer contact and hand-over facts at the top of a request. */
export function CustomerCard({
  name,
  phone,
  email,
  lines,
}: {
  name: string
  phone: string | null
  email: string | null
  /** Hand-over facts: pickup/delivery, address, preferred date. */
  lines: string[]
}) {
  return (
    <View className="gap-1 rounded-[20px] bg-card p-4 shadow-sm">
      <Text
        accessibilityRole="header"
        className="text-lg font-extrabold [-rn-line-height:26] text-foreground"
      >
        {name}
      </Text>
      {phone ? (
        <Text
          selectable
          className="text-sm [-rn-line-height:20] text-foreground"
        >
          WhatsApp {phone}
        </Text>
      ) : (
        <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
          No WhatsApp number
        </Text>
      )}
      {email ? (
        <Text
          selectable
          className="text-sm [-rn-line-height:20] text-foreground"
        >
          {email}
        </Text>
      ) : null}
      {lines.map((line) => (
        <Text
          key={line}
          className="text-sm [-rn-line-height:20] text-muted-foreground"
        >
          {line}
        </Text>
      ))}
    </View>
  )
}

export function NoteCard({ label, text }: { label: string; text: string }) {
  return (
    <View className="gap-1 rounded-[20px] bg-card p-4 shadow-sm">
      <Text className="text-xs font-bold [-rn-line-height:18] text-muted-foreground">
        {label}
      </Text>
      <Text className="text-sm [-rn-line-height:20] text-foreground">
        {text}
      </Text>
    </View>
  )
}

export type ThreadMessage = {
  id: string
  fromBusiness: boolean
  body: string
}

/** Messages between the business and the customer on this request. */
export function MessageThread({
  customerName,
  messages,
}: {
  customerName: string
  messages: ThreadMessage[]
}) {
  if (!messages.length) return null
  return (
    <View>
      <SectionHeader title="Messages" />
      <View className="gap-2">
        {messages.map((message) => (
          <View
            key={message.id}
            className={cn(
              "max-w-[88%] gap-0.5 rounded-2xl px-3.5 py-2.5",
              message.fromBusiness
                ? "self-end bg-primary/10"
                : "self-start bg-card shadow-sm",
            )}
          >
            <Text className="text-xs font-bold [-rn-line-height:18] text-muted-foreground">
              {message.fromBusiness ? "You" : customerName}
            </Text>
            <Text className="text-sm [-rn-line-height:20] text-foreground">
              {message.body}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}

/**
 * The prepared message for this status, from the server's share view.
 * WhatsApp opens at the customer's saved number with the text; the business
 * presses Send there. Email goes through the server and every attempt is
 * recorded, so the button shows "Sent" or "Failed, retry".
 */
export function MessageCustomerCard({
  customerName,
  kind,
  requestId,
  share,
  email,
}: {
  customerName: string
  kind: "order" | "service"
  requestId: string
  share: { whatsappUrl: string | null; copyText: string } | null
  email: {
    canEmail: boolean
    customerEmail: string | null
    suggestedEmailKind: StorefrontCustomerEmailKind | null
    emails: EmailSend[]
  } | null
}) {
  const trpc = useTRPC()
  const refresh = useRefreshWebsiteRequests()
  const [status, setStatus] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const notify = useMutation(
    trpc.storefrontRequests.notifyByEmail.mutationOptions({
      onSuccess: (result) => {
        if (result.status === "sent") {
          setProblem(null)
          setStatus(`Email sent to ${email?.customerEmail ?? "the customer"}.`)
        } else
          setProblem(result.error ?? "The email couldn’t be sent. Try again.")
        void refresh()
      },
      onError: (cause) =>
        setProblem(errorText(cause, "The email couldn’t be sent. Try again.")),
    }),
  )
  if (!share) return null
  const url = share.whatsappUrl
  const kindToSend = email?.suggestedEmailKind ?? null
  const last = email ? latestEmail(email.emails, kindToSend) : null
  const sent = last?.status === "sent"
  const failed = last?.status === "failed"
  return (
    <View>
      <SectionHeader title={`Message ${customerName.split(/\s+/)[0]}`} />
      <View className="gap-3">
        <View className="rounded-[20px] bg-card p-4 shadow-sm">
          <Text
            selectable
            className="text-sm [-rn-line-height:20] text-foreground"
            testID="website-request-draft"
          >
            {share.copyText}
          </Text>
        </View>
        {url ? (
          <ActionButton
            icon="WhatsApp"
            testID="website-request-whatsapp"
            onPress={() => {
              setProblem(null)
              void Linking.openURL(url).then(
                () => setStatus("WhatsApp opened. Press Send there."),
                () =>
                  setProblem(
                    "WhatsApp couldn't be opened on this phone. Copy the message instead.",
                  ),
              )
            }}
          >
            Open WhatsApp
          </ActionButton>
        ) : (
          <StatusBanner
            icon="Info"
            message="This request has no WhatsApp number. Copy the message instead."
            tone="muted"
          />
        )}
        <View className="flex-row gap-3">
          <View className="flex-1">
            <ActionButton
              icon="Copy"
              testID="website-request-copy"
              variant="outline"
              onPress={() => {
                setProblem(null)
                void Clipboard.setStringAsync(share.copyText).then(
                  () => setStatus("Message copied."),
                  () =>
                    setProblem("Copy didn't work. Select the text instead."),
                )
              }}
            >
              Copy message
            </ActionButton>
          </View>
          {email?.canEmail && kindToSend ? (
            <View className="flex-1">
              <ActionButton
                disabled={sent || notify.isPending}
                icon={sent ? "Check" : "Mail"}
                isLoading={notify.isPending}
                loadingLabel="Sending…"
                testID="website-request-email"
                variant="outline"
                onPress={() => {
                  setProblem(null)
                  notify.mutate({ kind, requestId, emailKind: kindToSend })
                }}
              >
                {sent ? "Sent" : failed ? "Failed, retry" : "Notify by email"}
              </ActionButton>
            </View>
          ) : null}
        </View>
        {problem ? (
          <Text accessibilityRole="alert" className="text-sm text-destructive">
            {problem}
          </Text>
        ) : status ? (
          <Text
            accessibilityLiveRegion="polite"
            className="text-sm text-muted-foreground"
          >
            {status}
          </Text>
        ) : null}
        {url ? (
          <InfoNote>Nothing is sent until you press Send in WhatsApp.</InfoNote>
        ) : null}
      </View>
    </View>
  )
}

export function errorText(
  cause: unknown,
  fallback = "Something went wrong. Try again.",
) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}
