import { useColors } from "@/hooks/use-color"
import { LAGOON_FONTS } from "@/lib/design-foundation"
import { cn } from "@/lib/utils"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
} from "react-hook-form"
import { TextInput, type TextInputProps, View } from "react-native"
import { Pressable } from "./pressable"
import { Text } from "./text"

interface InputProps<T extends FieldValues> extends TextInputProps {
  label?: string
  className?: string
  control: Control<T>
  name: Path<T>
  icon?: keyof typeof Ionicons.glyphMap
  secureTextEntry?: boolean
}

export function Input<T extends FieldValues>({
  label,
  className,
  control,
  name,
  icon,
  secureTextEntry = true,
  ...rest
}: InputProps<T>) {
  const [isPasswordVisible, setIsPasswordVisible] = useState(true)
  const [focused, setFocused] = useState(false)
  const colors = useColors()

  const togglePasswordVisibility = () => {
    setIsPasswordVisible(!isPasswordVisible)
  }

  return (
    <View>
      <Controller
        control={control}
        name={name}
        render={({
          field: { value, onBlur, onChange },
          fieldState: { error },
        }) => (
          <>
            <View className="flex-row justify-between">
              <Text className="mb-1 text-sm font-medium text-muted-foreground">
                {label}
              </Text>
              {error && (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  className="shrink text-sm text-destructive"
                >
                  {error?.message}
                </Text>
              )}
            </View>
            <View
              className={cn(
                "min-h-[52px] flex-row items-center gap-2 border-b",
                focused && "border-b-2",
                error
                  ? "border-destructive"
                  : focused
                    ? "border-primary"
                    : "border-border",
              )}
            >
              {icon ? (
                <Ionicons name={icon} size={20} color={colors.primary} />
              ) : null}
              <View className={cn("flex-1", className)}>
                <TextInput
                  value={value}
                  accessibilityLabel={label}
                  onChangeText={onChange}
                  secureTextEntry={
                    name === "password" ||
                    name === "confirmPassword" ||
                    name === "oldPassword" ||
                    name === "newPassword" ||
                    name === "confirmNewPassword"
                      ? isPasswordVisible
                      : false
                  }
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholderTextColor={colors.mutedForeground}
                  style={{
                    minHeight: 48,
                    color: colors.foreground,
                    fontFamily: LAGOON_FONTS.row,
                    fontSize: 18,
                    textAlignVertical: "center",
                    paddingVertical: 0,
                    includeFontPadding: false,
                  }}
                  {...rest}
                  onFocus={(event) => {
                    setFocused(true)
                    rest.onFocus?.(event)
                  }}
                  onBlur={(event) => {
                    setFocused(false)
                    onBlur()
                    rest.onBlur?.(event)
                  }}
                />
              </View>
              {(name === "password" ||
                name === "confirmPassword" ||
                name === "oldPassword" ||
                name === "newPassword" ||
                name === "confirmNewPassword") &&
                String(value ?? "").length > 0 && (
                  <Pressable
                    className="size-12 items-center justify-center"
                    accessibilityRole="button"
                    accessibilityLabel={
                      isPasswordVisible ? "Show password" : "Hide password"
                    }
                    onPress={togglePasswordVisibility}
                  >
                    <Ionicons
                      name={
                        isPasswordVisible ? "eye-off-outline" : "eye-outline"
                      }
                      size={20}
                      color={colors.primary}
                    />
                  </Pressable>
                )}
            </View>
          </>
        )}
      />
    </View>
  )
}
