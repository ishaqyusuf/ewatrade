import { DashboardEventsProvider } from "@/components/analytics/events-provider"
import { getQaPolicyEnvironment } from "@ewatrade/utils/qa-policy-server"
import type { Metadata } from "next"
import "@ewatrade/ui/globals.css"
import "@/styles/dashboard.css"
import { isQaAcceleratorClientMode } from "@ewatrade/utils/qa-accelerator"
import localFont from "next/font/local"
import { Providers } from "./providers"

const dmSans = localFont({
  src: "../styles/dm.woff2",
  display: "swap",
  variable: "--font-dm-sans",
  weight: "100 1000",
})

export const metadata: Metadata = {
  title: "ewatrade Dashboard",
  description:
    "Tenant dashboard for operations, catalog, orders, and logistics management.",
  icons: {
    icon: [
      { url: "/favicon.ico?v=precision-rise-1", sizes: "16x16 32x32 48x48" },
      {
        url: "/brand/ewatrade-mark-precision-rise-v1.svg?v=2",
        type: "image/svg+xml",
        sizes: "any",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/brand/ewatrade-mark-precision-rise-v1-reverse.svg?v=2",
        type: "image/svg+xml",
        sizes: "any",
        media: "(prefers-color-scheme: dark)",
      },
    ],
    apple: "/brand/ewatrade-mark-precision-rise-v1.png",
  },
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const qaAcceleratorEnabled = isQaAcceleratorClientMode(
    process.env.APP_ENV ?? process.env.NODE_ENV,
  )
    ? getQaPolicyEnvironment()
        .then((env) => env.QA_ACCELERATOR_ENABLED === "true")
        .catch(() => false)
    : false

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`ewatrade-dashboard ${dmSans.variable}`}
    >
      <body className="bg-background font-sans antialiased">
        <DashboardEventsProvider>
          <Providers qaAcceleratorEnabled={qaAcceleratorEnabled}>
            {children}
          </Providers>
        </DashboardEventsProvider>
      </body>
    </html>
  )
}
