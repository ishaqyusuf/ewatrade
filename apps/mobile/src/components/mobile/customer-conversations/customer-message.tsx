import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { CustomerAccountInvitationContent } from "./customer-account-invitation-content"
import { CustomerAccountInvitationMessage } from "./customer-account-invitation-message"
import { CustomerAttachment } from "./customer-attachment"
import { resolveCustomerMessageMeta } from "./customer-conversation-detail-presentation"
import { CustomerQuoteMessage } from "./customer-quote-message"

type Message =
  RouterOutputs["serviceCommerce"]["mobileStoreConversationTimeline"]["messages"][number]

export function CustomerMessage({
  accountAccess,
  accountInvitationActionsDisabled = false,
  accountInvitationInteractive = true,
  conversationId,
  message,
  onContactStore,
  onRecoverAttachment,
  onRefresh,
  publicToken,
  quoteInteractive = true,
  storeName,
}: {
  accountAccess: boolean
  accountInvitationActionsDisabled?: boolean
  accountInvitationInteractive?: boolean
  conversationId: string
  message: Message
  onContactStore: () => void
  onRecoverAttachment?: (
    message: Message,
    recovery: "contact_store" | "remove_and_retry" | "retry",
  ) => void
  onRefresh: () => Promise<unknown>
  publicToken: string
  quoteInteractive?: boolean
  storeName: string
}) {
  const largeTextLayout = useLargeTextLayout()
  if (message.accountInvitation) {
    if (!accountInvitationInteractive) {
      return (
        <CustomerAccountInvitationContent
          accountSession={false}
          actionsDisabled={accountInvitationActionsDisabled}
          dismissing={false}
          invitation={message.accountInvitation}
          invitationError={null}
          onCreateAccount={() => {}}
          onDismiss={() => {}}
          onSignIn={() => {}}
        />
      )
    }
    return (
      <CustomerAccountInvitationMessage
        conversationId={conversationId}
        invitation={message.accountInvitation}
        messageId={message.id}
        onRefresh={onRefresh}
        publicToken={publicToken}
      />
    )
  }

  if (message.actionMessage) {
    return (
      <CustomerQuoteMessage
        accountAccess={accountAccess}
        actionMessage={message.actionMessage}
        conversationId={conversationId}
        interactive={quoteInteractive}
        messageId={message.id}
        onContactStore={onContactStore}
        onRefresh={onRefresh}
        publicToken={publicToken}
      />
    )
  }

  const isCustomer = message.author.kind === "customer"
  const messageMeta = resolveCustomerMessageMeta({
    authorKind: message.author.kind,
    channel: message.channel,
    occurredAt: message.occurredAt,
    storeName,
    whatsAppObservationStatus: message.whatsAppObservation?.status,
  })
  return (
    <View className={isCustomer ? "items-end" : "items-start"}>
      <View
        className={
          largeTextLayout
            ? isCustomer
              ? "max-w-full rounded-[22px] rounded-br-[4px] bg-primary px-4 py-3"
              : "max-w-full rounded-[22px] rounded-bl-[4px] bg-muted px-4 py-3"
            : isCustomer
              ? "max-w-[90%] rounded-[22px] rounded-br-[4px] bg-primary px-4 py-3"
              : "max-w-[90%] rounded-[22px] rounded-bl-[4px] bg-muted px-4 py-3"
        }
      >
        {message.attachments.map((attachment) => {
          const recovery = attachment.recovery
          return (
            <CustomerAttachment
              attachment={attachment}
              conversationId={conversationId}
              customer={isCustomer}
              key={attachment.id}
              onRecover={
                recovery && onRecoverAttachment
                  ? () => onRecoverAttachment(message, recovery)
                  : undefined
              }
              publicToken={publicToken}
            />
          )
        })}
        {message.text?.trim() ? (
          <>
            <Text
              className={
                isCustomer
                  ? "leading-6 text-primary-foreground"
                  : "leading-6 text-foreground"
              }
            >
              {message.text}
            </Text>
          </>
        ) : null}
      </View>
      <Text className="mt-1 px-1 text-xs text-muted-foreground">
        {messageMeta}
      </Text>
    </View>
  )
}
