import { cn } from "@ewatrade/ui"
import { Copy01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode } from "react"
import type { SetupStep } from "./connected-banking-model"

/**
 * Small drawn illustrations for the guided setup. Stylized only: no provider
 * screenshots, logos or artwork. Decorative, so hidden from assistive tech.
 */
export function SetupArt({ art }: { art: NonNullable<SetupStep["art"]> }) {
  if (art === "store") return <StoreListing />
  if (art === "tiers") return <Tiers />
  if (art === "kuda-web")
    return <MiniWindow url="business.kuda.com" menu={KUDA_MENU} />
  if (art === "kuda-help")
    return (
      <MiniWindow url="business.kuda.com" menu={KUDA_MENU} active={2}>
        <span className="absolute top-1.5 right-2 rounded-full border-[1.5px] border-primary px-2 font-bold text-primary">
          Help
        </span>
        <span className="rounded bg-primary px-2 py-0.5 font-bold text-primary-foreground">
          Start Here
        </span>
        <Line className="w-3/5" />
        <Line className="w-2/5" />
      </MiniWindow>
    )
  if (art === "kuda-key")
    return (
      <MiniWindow url="business.kuda.com" menu={KUDA_MENU} active={2}>
        <span className="border-b-2 border-primary pb-px font-bold">
          API Keys
        </span>
        <span className="self-stretch rounded-sm bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
          Live Mode
        </span>
        <span className="rounded bg-primary px-2 py-0.5 font-bold text-primary-foreground">
          Generate API Key
        </span>
        <span className="inline-flex items-center gap-1.5 rounded border border-border px-1.5 py-0.5 tracking-widest">
          ••••••••••••••••
          <HugeiconsIcon icon={Copy01Icon} className="size-3" />
        </span>
      </MiniWindow>
    )
  if (art === "monnify-signup")
    return <MiniWindow url="app.monnify.com" menu={MONNIFY_MENU} active={0} />
  if (art === "monnify-compliance")
    return (
      <MiniWindow url="app.monnify.com" menu={MONNIFY_MENU} active={4}>
        <Check done>Business profile</Check>
        <Check done>Bank account</Check>
        <Check>KYC documents</Check>
      </MiniWindow>
    )
  return (
    <MiniWindow url="app.monnify.com" menu={MONNIFY_MENU} active={3}>
      <KeyField label="API key" value="MK_PROD_••••••" />
      <KeyField label="Secret key" value="••••••••••" />
      <KeyField label="Contract code" value="••••••" />
    </MiniWindow>
  )
}

const KUDA_MENU = ["Home", "Payments", "Business API", "Settings"]
const MONNIFY_MENU = [
  "Overview",
  "Transactions",
  "Wallet",
  "Developer",
  "Settings",
]

function Line({ className }: { className?: string }) {
  return <b className={cn("block h-1.5 rounded-full bg-muted", className)} />
}

function MiniWindow({
  url,
  menu,
  active = -1,
  children,
}: {
  url: string
  menu: string[]
  active?: number
  children?: ReactNode
}) {
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-lg border border-border bg-background text-[11px]"
    >
      <div className="flex items-center gap-1 border-b border-border bg-muted px-2 py-1.5">
        <i className="size-[7px] rounded-full bg-border" />
        <i className="size-[7px] rounded-full bg-border" />
        <i className="size-[7px] rounded-full bg-border" />
        <span className="ml-2 flex-1 rounded bg-background px-2 py-0.5 text-[10.5px] text-muted-foreground">
          {url}
        </span>
      </div>
      <div className="grid min-h-27 grid-cols-[92px_1fr]">
        <ul className="flex flex-col gap-0.5 border-r border-border px-1.5 py-2 text-muted-foreground">
          {menu.map((item, index) => (
            <li
              key={item}
              className={cn(
                "rounded px-1.5 py-0.5",
                index === active && "bg-primary/10 font-bold text-primary",
              )}
            >
              {item}
            </li>
          ))}
        </ul>
        <div className="relative flex flex-col items-start gap-1.5 p-2.5">
          {children ?? (
            <>
              <Line className="w-3/5" />
              <Line className="w-2/5" />
              <Line className="w-4/5" />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Check({
  done = false,
  children,
}: { done?: boolean; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <i
        className={cn(
          "size-2.5 rounded-[3px] border-[1.5px] border-border",
          done && "border-primary bg-primary",
        )}
      />
      {children}
    </span>
  )
}

function KeyField({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex w-full flex-col text-muted-foreground">
      {label}
      <b className="rounded border border-border px-1.5 py-0.5 font-semibold text-foreground">
        {value}
      </b>
    </span>
  )
}

function StoreListing() {
  return (
    <div
      aria-hidden="true"
      className="flex justify-center rounded-xl bg-muted/60 py-4"
    >
      <div className="relative w-[190px] rounded-[22px] border-[5px] border-foreground bg-background px-2.5 pt-[18px] pb-2.5">
        <span className="absolute top-[5px] left-1/2 h-[7px] w-[46px] -translate-x-1/2 rounded-full bg-foreground" />
        <div className="flex items-center gap-2">
          <span className="flex size-11 flex-col items-center justify-center rounded-[11px] bg-violet-700 text-[13px] leading-none font-extrabold tracking-tight text-white dark:bg-violet-300 dark:text-neutral-950">
            k
            <small className="mt-0.5 text-[6.5px] font-semibold tracking-wide opacity-85">
              business
            </small>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <b className="text-[11.5px]">Kuda Business</b>
            <small className="text-[9.5px] text-muted-foreground">
              Business banking
            </small>
            <span className="mt-0.5 self-start rounded-full bg-muted px-2 text-[9.5px] font-bold text-blue-700 dark:text-blue-300">
              Get
            </span>
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-1">
          {[0, 1, 2].map((shot) => (
            <i
              key={shot}
              className="h-[62px] overflow-hidden rounded-md bg-muted"
            >
              <b className="block h-[30%] bg-violet-500/15" />
            </i>
          ))}
        </div>
      </div>
    </div>
  )
}

function Tiers() {
  const tiers = [
    ["Tier 1", "Account opened"],
    ["Tier 2", "Documents sent"],
    ["Tier 3", "Documents approved + address verified"],
  ] as const
  return (
    <div aria-hidden="true" className="grid grid-cols-3 gap-1.5">
      {tiers.map(([name, detail], index) => (
        <div key={name} className="flex flex-col gap-0.5">
          <i
            className={cn(
              "h-1.5 rounded-full bg-primary",
              index === 2 ? "opacity-100" : "opacity-35",
            )}
          />
          <b className={cn("text-[12.5px]", index === 2 && "text-primary")}>
            {name}
          </b>
          <small className="text-[11.5px] leading-snug text-muted-foreground">
            {detail}
          </small>
        </div>
      ))}
    </div>
  )
}
