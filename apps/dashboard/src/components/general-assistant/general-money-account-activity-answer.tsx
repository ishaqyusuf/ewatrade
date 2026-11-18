"use client"
import {
  type GeneralAnswer,
  type GeneralMoneyAccountActivity,
  MONEY_ACCOUNT_ACTIVITY_APP_PREVIEW,
  activityAmount,
  moneyAccountActivitySubline,
} from "@ewatrade/assistant/general/contracts"
import { Button, cn } from "@ewatrade/ui"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import Link from "next/link"

/** The account page with its full statement. */
export function moneyAccountPagePath(accountId: string) {
  return `/finance/accounts?financeAccountId=${encodeURIComponent(accountId)}`
}

/**
 * One account's latest transactions (Workshop MA13): balance now, the first
 * three rows and a link to the account page for the rest.
 */
export function GeneralMoneyAccountActivityAnswer({
  answer,
  activity,
  asOf,
}: {
  answer: GeneralAnswer
  activity: GeneralMoneyAccountActivity
  /** Locale time once hydrated; ISO before, so markup matches the server. */
  asOf: string
}) {
  const href = moneyAccountPagePath(activity.accountId)
  const rows = activity.rows.slice(0, MONEY_ACCOUNT_ACTIVITY_APP_PREVIEW)
  const more = activity.more || activity.rows.length > rows.length
  return (
    <section
      aria-label={answer.title}
      className="min-w-0 rounded-lg border px-4 py-3 [overflow-wrap:anywhere]"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{answer.title}</h3>
        <Button
          size="sm"
          variant="ghost"
          className="-mr-2"
          render={<Link href={href} />}
        >
          Open account
          <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
        </Button>
      </div>
      <p
        className={cn(
          "text-xl leading-tight font-semibold tabular-nums",
          activity.balanceMinor.startsWith("-") && "text-destructive",
        )}
      >
        {answer.value}
      </p>
      <p className="text-xs text-muted-foreground">Balance now</p>
      {rows.length ? (
        <>
          <p className="mt-3 text-xs font-medium text-muted-foreground">
            Latest
          </p>
          <ul className="divide-y">
            {rows.map((row, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: rows can repeat
                key={index}
                className="flex min-h-11 items-center gap-3 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{row.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {moneyAccountActivitySubline(row, activity.timeZone)}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-sm font-medium tabular-nums",
                    BigInt(row.amountMinor) > 0n &&
                      "text-[color:var(--success-foreground)]",
                  )}
                >
                  {activityAmount(row.amountMinor, activity.currencyCode)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          No transactions yet.
        </p>
      )}
      {more ? (
        <Link
          href={href}
          prefetch={false}
          className="mt-1 inline-block text-sm font-medium underline-offset-4 hover:underline"
        >
          View all transactions
        </Link>
      ) : null}
      <details className="group mt-2 text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer list-none rounded-md py-0.5 hover:text-foreground [&::-webkit-details-marker]:hidden">
          Details
        </summary>
        <div className="mt-1 space-y-0.5">
          <p>
            {answer.scope} · as of <time dateTime={answer.asOf}>{asOf}</time>
          </p>
          <p>
            Recorded in your books, not checked against the bank or a cash
            count.
          </p>
        </div>
      </details>
    </section>
  )
}
