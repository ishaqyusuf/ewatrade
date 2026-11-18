import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { publicLegalUrl } from "@/lib/public-legal-url"
import Constants from "expo-constants"
import { Image } from "expo-image"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Linking } from "react-native"
import { MobileScreen } from "../screen"
import { StatusBanner } from "../status-banner"
import { QuietGroup, QuietHeader, QuietRow } from "./quiet-settings"
import { useOpenPolicy } from "./use-open-policy"

const SUPPORT_EMAIL = "support@ewatrade.com"
const APP_ICON = require("../../../../assets/icons/precision-rise-ios-light.png")

/** The public site origin, derived from the same configured legal origin. */
function siteUrl() {
  const terms = publicLegalUrl("terms")
  return terms ? new URL(terms).origin : null
}

function versionLabel() {
  const version =
    Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? null
  const build = Constants.nativeBuildVersion
  if (!version) return "Not set"
  return build ? `${version} (${build})` : version
}

/** About ẸwáTrade (Workshop account-privacy 04 v5): app info, with Terms and
 * Privacy as small links at the bottom. Legal documents are agreed at sign-up. */
export function AboutScreen() {
  const router = useRouter()
  const { hasLegalPages, linkError, openPolicy } = useOpenPolicy()
  const [openError, setOpenError] = useState<string | null>(null)
  const site = siteUrl()
  const open = async (url: string) => {
    try {
      await Linking.openURL(url)
      setOpenError(null)
    } catch {
      setOpenError("That link could not open on this device.")
    }
  }
  const error = linkError ?? openError
  return (
    <MobileScreen contentClassName="gap-6 px-[18px] py-2">
      <QuietHeader backLabel="More" onBack={() => router.back()} />
      <View className="items-center gap-1 px-3">
        <Image
          accessibilityIgnoresInvertColors
          contentFit="cover"
          source={APP_ICON}
          style={{ width: 76, height: 76, borderRadius: 18 }}
        />
        <Text
          accessibilityRole="header"
          className="mt-3 text-2xl font-extrabold tracking-tight text-foreground"
        >
          ẸwáTrade
        </Text>
        <Text className="text-sm text-muted-foreground">
          Come. Trade. Together.
        </Text>
        <Text className="mt-2 text-center text-sm [-rn-line-height:21] text-foreground">
          One connected place for the products you sell, the orders you take,
          and the work that follows.
        </Text>
      </View>
      <QuietGroup>
        {site ? (
          <QuietRow
            icon="Globe"
            title="Website"
            value={new URL(site).hostname.replace(/^www\./, "")}
            onPress={() => void open(site)}
          />
        ) : null}
        <QuietRow
          icon="Mail"
          title="Support"
          value={SUPPORT_EMAIL}
          onPress={() => void open(`mailto:${SUPPORT_EMAIL}`)}
        />
      </QuietGroup>
      <QuietGroup>
        <QuietRow icon="Info" title="Version" value={versionLabel()} />
      </QuietGroup>
      {error ? <StatusBanner message={error} tone="destructive" /> : null}
      {hasLegalPages ? (
        <View className="items-center pt-2">
          <View className="flex-row items-center">
            <Pressable
              accessibilityRole="link"
              className="min-h-11 justify-center px-2"
              hitSlop={4}
              onPress={() => void openPolicy("terms")}
            >
              <Text className="text-[13px] text-muted-foreground underline">
                Terms of Service
              </Text>
            </Pressable>
            <Text className="text-[13px] text-muted-foreground">·</Text>
            <Pressable
              accessibilityRole="link"
              className="min-h-11 justify-center px-2"
              hitSlop={4}
              onPress={() => void openPolicy("privacy")}
            >
              <Text className="text-[13px] text-muted-foreground underline">
                Privacy Notice
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <Text className="-mt-4 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} ẸwáTrade
      </Text>
    </MobileScreen>
  )
}
