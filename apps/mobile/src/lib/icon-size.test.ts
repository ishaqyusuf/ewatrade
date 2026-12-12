import { expect, test } from "bun:test"
import { iconSize } from "./icon-size"

test("native icon sizing distinguishes spacing from pixels and named sizes", () => {
  expect(iconSize("size-6 text-primary")).toBe(24)
  expect(iconSize("text-primary size-3.5")).toBe(14)
  expect(iconSize("size-[6px]")).toBe(6)
  expect(iconSize("size-[19px]")).toBe(19)
  expect(iconSize("size-sm")).toBe(17)
  expect(iconSize("text-muted-foreground")).toBeUndefined()
})
