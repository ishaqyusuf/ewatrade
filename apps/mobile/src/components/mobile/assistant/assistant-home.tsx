import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import type { GreenTillTint } from "@/lib/green-till-theme"
import { cn } from "@/lib/utils"
import Svg, { Path } from "react-native-svg"
import { ActionButton } from "../action-button"
import { ListCard, RecordRow, SectionHeader } from "../green-till/kit"
import { StatusBanner } from "../status-banner"

export type AssistantSuggestion = {
  icon: IconKeys
  tint: GreenTillTint | "gold"
  title: string
  sub: string
  prompt: string
  /** Questions send at once; record requests open the composer to finish. */
  send: boolean
}

/** Starters per role (design 25, Assistant home). */
export function assistantSuggestions(role?: string): AssistantSuggestion[] {
  const r = role?.trim().toUpperCase()
  if (r === "OWNER" || r === "ADMIN")
    return [
      {
        icon: "Receipt",
        tint: "gold",
        title: "New order",
        sub: "Who, what and how they paid",
        prompt: "New order: ",
        send: false,
      },
      {
        icon: "Wallet",
        tint: "amber",
        title: "Who owes me money?",
        sub: "Customers with a balance",
        prompt: "Who owes me money?",
        send: true,
      },
      {
        icon: "BarChart3",
        tint: "mint",
        title: "What sold most this week?",
        sub: "By item",
        prompt: "What sold most this week?",
        send: true,
      },
      {
        icon: "Package",
        tint: "sky",
        title: "Add an item",
        sub: "Price, unit and stock",
        prompt: "Add an item to my goods: ",
        send: false,
      },
    ]
  if (r === "MANAGER")
    return [
      {
        icon: "Receipt",
        tint: "gold",
        title: "New order",
        sub: "Who, what and how they paid",
        prompt: "New order: ",
        send: false,
      },
      {
        icon: "ReceiptText",
        tint: "amber",
        title: "Which orders are unpaid?",
        sub: "This store",
        prompt: "Which orders are unpaid?",
        send: true,
      },
      {
        icon: "BarChart3",
        tint: "mint",
        title: "What sold most this week?",
        sub: "By item",
        prompt: "What sold most this week?",
        send: true,
      },
      {
        icon: "TriangleAlert",
        tint: "rose",
        title: "Is anything running low?",
        sub: "Stock in this store",
        prompt: "Is anything running low?",
        send: true,
      },
    ]
  return [
    {
      icon: "Receipt",
      tint: "gold",
      title: "New sale",
      sub: "Who, what and how they paid",
      prompt: "New sale: ",
      send: false,
    },
    {
      icon: "BarChart3",
      tint: "mint",
      title: "What did I sell this week?",
      sub: "Only your sales",
      prompt: "What did I sell this week?",
      send: true,
    },
    {
      icon: "Package",
      tint: "sky",
      title: "What’s in stock?",
      sub: "Stock in this store",
      prompt: "What’s in stock?",
      send: true,
    },
    {
      icon: "Users",
      tint: "lilac",
      title: "Find a customer",
      sub: "Phone and balance",
      prompt: "Find customer: ",
      send: false,
    },
  ]
}

function chatDay(iso: string) {
  const date = new Date(iso)
  const today = new Date()
  const days = Math.round(
    (new Date(today.toDateString()).getTime() -
      new Date(date.toDateString()).getTime()) /
      86_400_000,
  )
  if (days === 0) return "Today"
  if (days === 1) return "Yesterday"
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

export type AssistantChat = {
  id: string
  title?: string | null
  updatedAt: string | Date
}

export function AssistantChatRow({
  chat,
  onPress,
  disabled,
}: { chat: AssistantChat; onPress: () => void; disabled?: boolean }) {
  return (
    <RecordRow
      title={chat.title || "New chat"}
      meta={chatDay(String(chat.updatedAt))}
      avatar={{ icon: "MessageCircle", tint: "mint" }}
      onPress={disabled ? undefined : onPress}
    />
  )
}

const spokes = Array.from({ length: 12 }, (_, i) => i * 30)

function AssistantMark() {
  const colors = useColors()
  return (
    <Svg accessible={false} width={46} height={46} viewBox="0 0 40 40">
      {spokes.map((angle) => (
        <Path
          key={angle}
          fill={colors.primary}
          transform={`rotate(${angle} 20 20)`}
          d="M18 16L15 2Q18 1 21 1L21 15Z"
        />
      ))}
    </Svg>
  )
}

export function AssistantHome({
  role,
  chats,
  disabled,
  state,
  onSuggestion,
  onChat,
  onAllChats,
  onSearch,
}: {
  name?: string
  role?: string
  chats: AssistantChat[]
  disabled: boolean
  /** Offline dims the prompts; setup replaces them until the assistant is on. */
  state?: "offline" | "setup"
  onSuggestion: (suggestion: AssistantSuggestion) => void
  onChat: (id: string) => void
  onAllChats: () => void
  onSearch?: () => void
}) {
  const prompts = assistantSuggestions(role)
  return (
    <View className="pt-3">
      <View className="gap-3.5 pb-7">
        <AssistantMark />
        <Text
          accessibilityRole="header"
          className="text-[29px] font-bold tracking-tight [-rn-line-height:35] text-foreground"
        >
          Ask about today
        </Text>
      </View>
      {state === "setup" ? (
        <View className="mt-10 items-center gap-1.5 px-3">
          <View className="mb-2 size-[52px] items-center justify-center rounded-full bg-muted">
            <Icon className="size-[24px] text-muted-foreground" name="Clock" />
          </View>
          <Text className="text-center text-lg font-extrabold text-foreground">
            Not ready yet
          </Text>
          <Text className="mb-3 text-center text-base [-rn-line-height:22] text-muted-foreground">
            The assistant is being set up for this business.
          </Text>
          {onSearch ? (
            <ActionButton variant="outline" onPress={onSearch}>
              Open search
            </ActionButton>
          ) : null}
        </View>
      ) : (
        <>
          {state === "offline" ? (
            <View className="mb-3.5">
              <StatusBanner
                title="You’re offline"
                tone="warning"
                message="Reconnect to ask or open a chat."
              />
            </View>
          ) : null}
          <View className={cn(disabled && "opacity-45")}>
            {prompts.map((prompt, index) => (
              <Pressable
                key={prompt.title}
                accessibilityRole="button"
                accessibilityLabel={prompt.title}
                accessibilityHint={`${prompt.sub}. ${prompt.send ? "Sends immediately" : "Opens a draft"}`}
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => onSuggestion(prompt)}
                className={cn(
                  "min-h-16 flex-row items-center gap-4 py-3 active:opacity-60",
                  index < prompts.length - 1 && "border-b border-border",
                )}
              >
                <View
                  style={
                    prompt.send
                      ? { transform: [{ rotate: "-45deg" }] }
                      : undefined
                  }
                >
                  <Icon
                    name={prompt.send ? "ArrowUp" : prompt.icon}
                    className="size-[22px] text-muted-foreground"
                  />
                </View>
                <Text className="min-w-0 flex-1 text-base font-semibold text-foreground">
                  {prompt.title}
                </Text>
                <Icon
                  name="ChevronRight"
                  className="size-4 text-muted-foreground"
                />
              </Pressable>
            ))}
          </View>
          {chats.length ? (
            <>
              <SectionHeader
                title="Recent"
                actionLabel="All chats"
                onAction={onAllChats}
              />
              <ListCard>
                {chats.map((chat) => (
                  <AssistantChatRow
                    key={chat.id}
                    chat={chat}
                    disabled={disabled}
                    onPress={() => onChat(chat.id)}
                  />
                ))}
              </ListCard>
            </>
          ) : null}
        </>
      )}
    </View>
  )
}
