import { useColorScheme } from "@/hooks/use-color"
import { LAGOON } from "@/lib/brand-theme"
import { Image } from "expo-image"
import { StyleSheet, View, useWindowDimensions } from "react-native"

export function useHomeGutter() {
  const { width } = useWindowDimensions()
  return width < 375 ? 16 : width >= 768 ? 56 : 22
}

// The shell owns the switcher, the role-specific Home owns the figures.
// Clip the same plate at their common edge. Extra lines push the shore down.
export const SALES_HEIGHT = 230
export function LagoonHomeArt({ header = false }: { header?: boolean }) {
  const { colorScheme } = useColorScheme()
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { overflow: "hidden", backgroundColor: LAGOON[colorScheme].sky },
      ]}
    >
      <Image
        accessible={false}
        contentFit="fill"
        source={
          colorScheme === "dark"
            ? require("../../../../../assets/images/lagoon-night.png")
            : require("../../../../../assets/images/lagoon-day.png")
        }
        style={{
          position: "absolute",
          bottom: header ? -SALES_HEIGHT : 0,
          width: "100%",
          height: 330,
        }}
      />
    </View>
  )
}
