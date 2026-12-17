import { BrandLogo } from "@/components/brand-logo"
import "@ewatrade/onboarding/styles/signup.css"
import { getServerSession } from "@/lib/session"
import { redirect } from "next/navigation"

export const metadata = {
  title: "Set up your store — ewatrade Dashboard",
}

export default async function SetupLayout({
  children,
}: { children: React.ReactNode }) {
  const session = await getServerSession()

  if (!session) {
    redirect("/login")
  }

  return (
    <div className="signup-shell">
      <header className="signup-header">
        <a href="/" aria-label="EwaTrade home">
          <BrandLogo width={145} />
        </a>
      </header>
      {children}
    </div>
  )
}
