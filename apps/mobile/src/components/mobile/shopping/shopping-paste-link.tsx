import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import * as Clipboard from "expo-clipboard"
import { useEffect, useState } from "react"
import { BackHandler } from "react-native"
import { shoppingTokenFromText } from "./shopping-errors"
import { ShoppingFormScreen } from "./shopping-form-screen"

/** Paste the link from WhatsApp, a text or an email (camera refused or not handy). */
export function ShoppingPasteLink({
  onBack,
  onSubmit,
}: {
  onBack: () => void
  onSubmit: (token: string) => void
}) {
  const [link, setLink] = useState("")
  const [error, setError] = useState<string | undefined>()
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack()
      return true
    })
    return () => listener.remove()
  }, [onBack])
  const submit = () => {
    const token = shoppingTokenFromText(link)
    if (!token) {
      setError("This isn’t an ẸwáTrade link. Check it and try again.")
      return
    }
    onSubmit(token)
  }
  return (
    <ShoppingFormScreen
      title="Paste a link"
      heading="Paste the link you were sent"
      lede="From WhatsApp, a text or an email."
      onBack={onBack}
      footer={
        <ActionButton disabled={!link.trim()} onPress={submit} tone="gold">
          Continue
        </ActionButton>
      }
    >
      <FormField
        actionLabel="Paste"
        autoCapitalize="none"
        autoCorrect={false}
        error={error}
        label="Link or code"
        leadingIcon="Link"
        onActionPress={() =>
          void Clipboard.getStringAsync().then((text) => {
            // A pasted shop link goes straight on; anything else stays to fix.
            const token = shoppingTokenFromText(text)
            if (token) return onSubmit(token)
            setLink(text.trim())
            setError(
              text.trim()
                ? "This isn’t an ẸwáTrade link. Check it and try again."
                : undefined,
            )
          })
        }
        onChangeText={(text) => {
          setLink(text)
          setError(undefined)
        }}
        onSubmitEditing={submit}
        placeholder="Paste or type it here"
        returnKeyType="go"
        value={link}
        variant="green-gate"
      />
    </ShoppingFormScreen>
  )
}
