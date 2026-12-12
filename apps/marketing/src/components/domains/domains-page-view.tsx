import { LagoonShell } from "@/components/marketing/theme"
import { DedicatedDomains, type DomainLandingProps } from "./domain-landing"

export function DomainsPageView(props: DomainLandingProps) {
  return (
    <LagoonShell>
      <DedicatedDomains {...props} />
    </LagoonShell>
  )
}
