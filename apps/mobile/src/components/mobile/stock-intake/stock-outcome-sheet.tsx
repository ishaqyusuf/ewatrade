import { ActionButton } from "@/components/mobile/action-button"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { useColorScheme } from "@/hooks/use-color"
import { LAGOON } from "@/lib/brand-theme"
import { Text as NativeText, ScrollView, StyleSheet, View } from "react-native"
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  SlideInDown,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

export type StockOutcomeAction = {
  label: string
  icon: IconKeys
  onPress: () => void
  loading?: boolean
  loadingLabel?: string
  disabled?: boolean
}

export function StockOutcomeSheet({
  tone,
  kicker,
  title,
  amount,
  amountUnit,
  rows,
  warning,
  primary,
  secondary,
  onHome,
}: {
  tone: "recorded" | "not_recorded" | "unknown"
  kicker: string
  title: string
  amount: string
  amountUnit?: string
  /** Optional third item: { selectable } lets a value (e.g. a reference) be copied. */
  rows: Array<[string, string] | [string, string, { selectable?: boolean }]>
  warning?: string | null
  primary: StockOutcomeAction
  secondary?: StockOutcomeAction
  onHome?: () => void
}) {
  const insets = useSafeAreaInsets()
  const { colorScheme } = useColorScheme()
  const palette = LAGOON[colorScheme]
  const fg = palette.ink
  const muted = palette.muted
  const circle =
    tone === "recorded"
      ? { fg: palette.ok, icon: "Check" as const }
      : tone === "not_recorded"
        ? { fg: palette.due, icon: "X" as const }
        : { fg: palette.partial, icon: "HelpCircle" as const }

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: LAGOON.fixed.scrim },
        ]}
      />
      <Animated.View
        accessibilityViewIsModal
        accessibilityLabel={title}
        entering={SlideInDown.duration(320)
          .easing(Easing.out(Easing.cubic))
          .reduceMotion(ReduceMotion.System)}
        style={[
          styles.sheet,
          {
            backgroundColor: palette.paper,
            paddingBottom: Math.max(insets.bottom, 16) + 10,
          },
        ]}
        testID="stock-outcome-sheet"
      >
        <View style={[styles.grab, { backgroundColor: palette.line }]} />
        <ScrollView bounces={false}>
          <View style={styles.head}>
            <View style={[styles.circle, { backgroundColor: palette.wash }]}>
              <Icon
                className="size-[28px]"
                color={circle.fg}
                name={circle.icon}
                strokeWidth={2.6}
              />
            </View>
            <View style={styles.headText}>
              <NativeText style={[styles.kicker, { color: muted }]}>
                {kicker}
              </NativeText>
              <NativeText
                accessibilityRole="header"
                style={[styles.title, { color: fg }]}
              >
                {title}
              </NativeText>
            </View>
          </View>
          <NativeText
            maxFontSizeMultiplier={1.4}
            style={[styles.amount, { color: fg }]}
          >
            {amount}
            {amountUnit ? (
              <NativeText style={[styles.amountUnit, { color: muted }]}>
                {` ${amountUnit}`}
              </NativeText>
            ) : null}
          </NativeText>
          <View style={[styles.rows, { borderColor: palette.line }]}>
            {rows.map(([label, value, options]) => (
              <View
                key={label}
                style={[styles.row, { borderColor: palette.line }]}
              >
                <NativeText style={[styles.rowLabel, { color: muted }]}>
                  {label}
                </NativeText>
                <NativeText
                  selectable={options?.selectable}
                  style={[styles.rowValue, { color: fg }]}
                >
                  {value}
                </NativeText>
              </View>
            ))}
          </View>
          {warning ? (
            <View
              accessibilityRole="alert"
              style={[styles.warning, { backgroundColor: palette.wash }]}
            >
              <Icon
                className="size-[16px]"
                color={palette.partial}
                name="TriangleAlert"
              />
              <NativeText style={[styles.warningText, { color: fg }]}>
                {warning}
              </NativeText>
            </View>
          ) : null}
          <View style={styles.primary}>
            <ActionButton
              icon={primary.icon}
              disabled={primary.disabled}
              isLoading={primary.loading}
              loadingLabel={primary.loadingLabel}
              onPress={primary.onPress}
            >
              {primary.label}
            </ActionButton>
          </View>
          {secondary ? (
            <Pressable
              accessibilityLabel={secondary.label}
              accessibilityRole="button"
              accessibilityState={{ disabled: secondary.disabled }}
              disabled={secondary.disabled}
              haptic
              onPress={secondary.onPress}
              style={[
                styles.ghost,
                {
                  backgroundColor: palette.wash,
                  opacity: secondary.disabled ? 0.5 : 1,
                },
              ]}
            >
              <Icon className="size-[17px]" color={fg} name={secondary.icon} />
              <NativeText style={[styles.ghostLabel, { color: fg }]}>
                {secondary.label}
              </NativeText>
            </Pressable>
          ) : null}
          {onHome ? (
            <Pressable
              accessibilityLabel="Go to home"
              accessibilityRole="button"
              haptic
              onPress={onHome}
              style={styles.home}
            >
              <NativeText style={[styles.homeLabel, { color: muted }]}>
                Go to home
              </NativeText>
            </Pressable>
          ) : null}
        </ScrollView>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  amount: {
    fontSize: 34,
    fontVariant: ["tabular-nums"],
    fontWeight: "700",
    letterSpacing: -1.2,
    marginTop: 12,
  },
  amountUnit: { fontSize: 16, fontWeight: "700", letterSpacing: 0 },
  circle: {
    alignItems: "center",
    borderRadius: 999,
    height: 56,
    justifyContent: "center",
    width: 56,
  },
  ghost: {
    alignItems: "center",
    borderRadius: 14,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    marginTop: 10,
    minHeight: 46,
  },
  ghostLabel: { fontSize: 16, fontWeight: "700" },
  grab: {
    alignSelf: "center",
    borderRadius: 5,
    height: 5,
    marginBottom: 12,
    width: 40,
  },
  head: { alignItems: "center", flexDirection: "row", gap: 14 },
  headText: { flex: 1, minWidth: 0 },
  home: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  homeLabel: { fontSize: 16, fontWeight: "700" },
  kicker: { fontSize: 16, fontWeight: "700" },
  primary: { marginTop: 14 },
  row: {
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    paddingVertical: 9,
  },
  rowLabel: { fontSize: 16 },
  rowValue: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "right",
  },
  rows: { borderTopWidth: 1, marginTop: 10 },
  sheet: {
    maxHeight: "92%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    bottom: 0,
    left: 0,
    paddingHorizontal: 22,
    paddingTop: 10,
    position: "absolute",
    right: 0,
  },
  title: { fontSize: 22, fontWeight: "700", letterSpacing: -0.6 },
  warning: {
    borderRadius: 14,
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    padding: 12,
  },
  warningText: { flex: 1, fontSize: 16, lineHeight: 22 },
})
