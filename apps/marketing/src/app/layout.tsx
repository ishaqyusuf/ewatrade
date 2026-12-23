import { EventsProvider } from "@ewatrade/events/client"
import {
  getQaPolicyEnvironment,
  qaPolicyTarget,
} from "@ewatrade/utils/qa-policy-server"
import type { Metadata } from "next"
import "@ewatrade/ui/globals.css"
import { cn } from "@/utils"
import { isQaAcceleratorClientMode } from "@ewatrade/utils/qa-accelerator"
import { Fraunces, Geist } from "next/font/google"
import { connection } from "next/server"
import { Providers } from "./providers"

const geist = Geist({
  preload: false,
  subsets: ["latin"],
  variable: "--font-sans",
})

const fraunces = Fraunces({
  preload: false,
  subsets: ["latin"],
  variable: "--font-display",
  axes: ["SOFT", "WONK"],
})

const title = "EwaTrade — From first sale to closing time."
const description =
  "Open an online store, track sales and stock, and try sample business chats for WhatsApp and Telegram."
const shareImage = {
  url: "/lagoon/social-preview-sunrise-v1.jpg",
  width: 1200,
  height: 630,
  alt: "ẸwáTrade — From first sale to closing time. Sunrise over the lagoon.",
}

export const metadata: Metadata = {
  title,
  description,
  // Canonical host: the apex 308-redirects here, and WhatsApp drops
  // og:image URLs that redirect.
  metadataBase: new URL("https://www.ewatrade.com"),
  openGraph: {
    title,
    description,
    images: [shareImage],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [shareImage],
  },
  icons: {
    apple: "/lagoon/apple-touch-icon.png",
  },
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  let qaAcceleratorEnabled = false
  if (
    qaPolicyTarget() &&
    isQaAcceleratorClientMode(process.env.APP_ENV ?? process.env.NODE_ENV)
  ) {
    // QA policy may change while a preview is running. Resolve it only for a
    // real request so the build never freezes QA state into the public shell.
    await connection()
    qaAcceleratorEnabled =
      (await getQaPolicyEnvironment()).QA_ACCELERATOR_ENABLED === "true"
  }

  return (
    <html
      lang="en"
      className={cn("font-sans", geist.variable, fraunces.variable)}
    >
      <body>
        <Providers qaAcceleratorEnabled={qaAcceleratorEnabled}>
          <EventsProvider surface="marketing">{children}</EventsProvider>
        </Providers>
      </body>
    </html>
  )
}
