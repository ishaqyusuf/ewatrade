"use client"

import { Button, buttonVariants } from "@ewatrade/ui/button"
import { bagTotals, formatMoney } from "../commerce/model"
import { CommerceLink } from "../commerce/navigation"
import { useStorefrontCommerce } from "../commerce/provider"

/** One behavior owner; the template chooses where these controls sit. */
export function StorefrontFeatureActions({
  runningBag = false,
}: { runningBag?: boolean } = {}) {
  const { accounts, customer, ordering, bag, setBagOpen, href, preview } =
    useStorefrontCommerce()
  const totals = runningBag && bag.lines.length ? bagTotals(bag.lines) : null
  return (
    <div className="sf-feature-actions">
      {accounts || customer?.signedIn ? (
        <CommerceLink
          className={buttonVariants({ variant: "outline", size: "sm" })}
          href={href("/account")}
          onClick={(event) => {
            if (preview) event.preventDefault()
          }}
        >
          {customer?.signedIn ? "Your account" : "Login"}
        </CommerceLink>
      ) : null}
      {ordering ? (
        <Button
          className={totals ? "cv-running-bag" : undefined}
          variant="outline"
          size="sm"
          onClick={() => setBagOpen(true)}
        >
          {totals && bag.lines[0]
            ? `View bag · ${totals.complete ? formatMoney(totals.subtotal, bag.lines[0].currencyCode) : "To confirm"}`
            : `Bag (${bag.lines.length})`}
        </Button>
      ) : null}
    </div>
  )
}
