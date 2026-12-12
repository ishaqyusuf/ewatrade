import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import type { ReactNode } from "react"
import type { HeroPill, HeroStat } from "./green-till/hero-card"
import { StatusPill } from "./green-till/kit"

const statusTones = {
  synced: "ok",
  busy: "info",
  draft: "warn",
  offline: "warn",
} as const

/** Inline summary. Routes retain their scroll, sheet and navigation. */
export function SettingsScreen({
  title,
  sub,
  label,
  pill,
  stats,
  loading,
  children,
}: {
  title: string
  sub?: string
  label?: string
  pill?: HeroPill
  stats?: HeroStat[]
  loading?: boolean
  children?: ReactNode
}) {
  return (
    <View className="gap-4">
      {loading ? (
        <View className="gap-2">
          <Skeleton className="h-9 w-2/3 rounded-lg" />
          <Skeleton className="h-5 w-full rounded-lg" />
        </View>
      ) : (
        <View className="gap-2">
          {label || pill ? (
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              {label ? (
                <Text className="text-sm text-muted-foreground">{label}</Text>
              ) : null}
              {pill ? (
                <StatusPill
                  label={pill.label}
                  tone={pill.tone ? statusTones[pill.tone] : "muted"}
                />
              ) : null}
            </View>
          ) : null}
          {title ? (
            <Text
              accessibilityRole="header"
              className="text-[30px] font-bold tracking-[-1.5px] [-rn-line-height:36] text-foreground"
            >
              {title}
            </Text>
          ) : null}
          {sub ? (
            <Text className="text-base [-rn-line-height:22] text-muted-foreground">
              {sub}
            </Text>
          ) : null}
          {stats?.length ? (
            <View className="mt-2 border-t border-border">
              {stats.map((stat) => (
                <View
                  key={stat.label}
                  className="min-h-[52px] flex-row flex-wrap items-center justify-between gap-2 border-b border-border py-2"
                >
                  <Text className="text-sm text-muted-foreground">
                    {stat.label}
                  </Text>
                  <Text
                    className={
                      stat.accent
                        ? "text-base font-semibold text-tint-amber-foreground"
                        : "text-base font-semibold text-foreground"
                    }
                  >
                    {stat.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      )}
      {children}
    </View>
  )
}
