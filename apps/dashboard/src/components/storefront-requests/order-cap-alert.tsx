import type { AppRouter } from "@ewatrade/api/trpc/routers/_app"
import {
  Alert,
  AlertDescription,
  AlertTitle,
  buttonVariants,
  cn,
} from "@ewatrade/ui"
import type { inferRouterOutputs } from "@trpc/server"
import Link from "next/link"

export type OrderCap = NonNullable<
  inferRouterOutputs<AppRouter>["storefrontRequests"]["orderAllowance"]
>

/** Shown while a capped plan has used this month's orders. */
export function OrderCapAlert({ cap }: { cap: OrderCap }) {
  return (
    <Alert>
      <AlertTitle>Website orders paused this month</AlertTitle>
      <AlertDescription>
        {cap.planName} includes {cap.limit} orders a month, and this month's are
        used. Customers can't send new order requests until{" "}
        {new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "long",
          timeZone: "UTC",
        }).format(new Date(cap.resetsAt))}
        .
      </AlertDescription>
      {/* Outside the description, whose link styles would underline it; cn
       * lets the outline border replace the base transparent one. */}
      <Link
        href="/settings/billing"
        className={cn(
          buttonVariants({ size: "sm", variant: "outline" }),
          "mt-2 justify-self-start",
        )}
      >
        See plans
      </Link>
    </Alert>
  )
}
