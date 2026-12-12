import { formatStockQuantity } from "@/lib/inventory-view"
import { prisma } from "@ewatrade/db"
import { getDashboardLowStock } from "@ewatrade/db/queries"
import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import Link from "next/link"

export async function OverviewLowStock(scope: {
  tenantId: string
  storeId: string
}) {
  const stock = await getDashboardLowStock(prisma, scope).catch(() => {
    console.error("[overview] stock summary unavailable")
    return null
  })
  return (
    <section aria-labelledby="low-stock-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="low-stock-title" className="text-lg font-bold tracking-tight">
          Low stock
        </h2>
        <Link
          href="/inventory?inventoryScope=active"
          prefetch={false}
          className="inline-flex min-h-11 items-center gap-1 text-xs font-bold text-[var(--link)] hover:underline"
        >
          Inventory <HugeiconsIcon icon={ArrowRight01Icon} className="size-4" />
        </Link>
      </div>
      {!stock ? (
        <p className="text-sm text-muted-foreground">
          Stock levels unavailable. Check Inventory.
        </p>
      ) : stock.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No stock alerts for this store.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 text-xs font-medium text-muted-foreground">
            <Link
              className="inline-flex min-h-9 items-center gap-2 hover:underline"
              prefetch={false}
              href="/inventory?inventoryFilter=out&inventoryScope=active"
            >
              <span className="size-2 rounded-full bg-destructive" />
              {stock.outCount} out of stock
            </Link>
            <Link
              className="inline-flex min-h-9 items-center gap-2 hover:underline"
              prefetch={false}
              href="/inventory?inventoryFilter=low&inventoryScope=active"
            >
              <span className="size-2 rounded-full bg-amber-500" />
              {stock.lowCount} running low
            </Link>
          </div>
          <ul className="divide-y divide-border">
            {stock.items.map((item) => (
              <li key={item.id}>
                <Link
                  prefetch={false}
                  href={`/inventory?inventoryQuery=${encodeURIComponent(item.name)}&inventoryFilter=${item.out ? "out" : "low"}&inventoryScope=active`}
                  className="flex min-h-14 items-center justify-between gap-3 py-2 text-sm hover:text-[var(--link)]"
                >
                  <span className="font-semibold">
                    {item.name}
                    {item.variant && (
                      <span className="block text-xs font-medium text-muted-foreground">
                        {item.variant}
                      </span>
                    )}
                  </span>
                  <span className="max-w-1/2 shrink-0 text-right text-xs font-semibold tabular-nums">
                    {formatStockQuantity(item.available, item.unit)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
