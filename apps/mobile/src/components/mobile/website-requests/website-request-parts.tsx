import { ActionButton } from "@/components/mobile/action-button"
import { SectionHeader } from "@/components/mobile/green-till/kit"
import { InfoNote } from "@/components/mobile/payment-links/payment-link-parts"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { cn } from "@/lib/utils"
import * as Clipboard from "expo-clipboard"
import { useState } from "react"
import { Linking } from "react-native"
import { whatsAppDraftUrl } from "./website-requests-model"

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
 * The prepared message for this status. WhatsApp opens at the customer's
 * saved number with the text; the business presses Send there. Email goes
 * through the server and shows "Sent" once accepted.
 */
export function MessageCustomerCard({
  customerName,
  phone,
  text,
  email,
  onNotifyEmail,
}: {
  customerName: string
  phone: string | null
  text: string
  email: string | null
  /** Present once the server can send this status by email. */
  onNotifyEmail?: () => Promise<unknown>
}) {
  const [status, setStatus] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [emailState, setEmailState] = useState<"idle" | "sending" | "sent">(
    "idle",
  )
  const url = whatsAppDraftUrl(phone, text)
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
            {text}
          </Text>
        </View>
        {url ? (
          <ActionButton
            icon="WhatsApp"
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
              variant="outline"
              onPress={() => {
                setProblem(null)
                void Clipboard.setStringAsync(text).then(
                  () => setStatus("Message copied."),
                  () =>
                    setProblem("Copy didn't work. Select the text instead."),
                )
              }}
            >
              Copy message
            </ActionButton>
          </View>
          {email && onNotifyEmail ? (
            <View className="flex-1">
              <ActionButton
                disabled={emailState !== "idle"}
                icon={emailState === "sent" ? "Check" : "Mail"}
                isLoading={emailState === "sending"}
                loadingLabel="Sending…"
                variant="outline"
                onPress={() => {
                  setProblem(null)
                  setEmailState("sending")
                  void onNotifyEmail().then(
                    () => {
                      setEmailState("sent")
                      setStatus(`Email sent to ${email}.`)
                    },
                    (cause: unknown) => {
                      setEmailState("idle")
                      setProblem(
                        cause instanceof Error && cause.message
                          ? cause.message
                          : "The email couldn't be sent. Try again.",
                      )
                    },
                  )
                }}
              >
                {emailState === "sent" ? "Sent" : "Notify by email"}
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
