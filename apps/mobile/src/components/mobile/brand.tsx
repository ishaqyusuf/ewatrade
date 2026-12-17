import { Image } from "react-native"
import Svg, { Circle, Path } from "react-native-svg"

export function BrandMark({
  color,
  size = 28,
}: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" accessible={false}>
      <Path
        fill={color}
        d="M3 12C4 5 9 3 15 3H21L18 9H14Q8 9 3 12ZM2 21Q2 12 14 12H21Q27 12 30 10Q29 18 19 18H12Q6 18 2 21ZM3 24Q6 21 12 21H27Q24 28 16 28H11Q6 28 3 24Z"
      />
      <Circle fill={color} cx="26" cy="6" r="3.6" />
    </Svg>
  )
}

export function BrandLogo({
  reverse = false,
  width = 180,
}: { reverse?: boolean; width?: number }) {
  return (
    <Image
      accessibilityLabel="ẸwáTrade"
      accessibilityIgnoresInvertColors
      resizeMode="contain"
      source={
        reverse
          ? require("../../../assets/brand/lagoon-logo-reverse.png")
          : require("../../../assets/brand/lagoon-logo.png")
      }
      style={{ width, height: (width * 120) / 548 }}
    />
  )
}

export function BrandWordmark({
  reverse = false,
  width = 145,
}: { reverse?: boolean; width?: number }) {
  return (
    <Image
      accessibilityLabel="ẸwáTrade"
      accessibilityIgnoresInvertColors
      resizeMode="contain"
      source={
        reverse
          ? require("../../../assets/brand/lagoon-wordmark-reverse.png")
          : require("../../../assets/brand/lagoon-wordmark.png")
      }
      style={{ width, height: (width * 98.723) / 409.905 }}
    />
  )
}
