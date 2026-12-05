import { Skeleton } from "@ewatrade/ui"

export function LogoStudioSkeleton() {
  return (
    <div className="grid gap-7" aria-busy="true" aria-label="Loading logo">
      <Skeleton className="h-8 w-24" />
      <Skeleton className="h-[100px] w-full rounded-[10px]" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Skeleton className="h-[420px] rounded-[10px]" />
        <Skeleton className="h-[320px] rounded-[10px]" />
      </div>
    </div>
  )
}
