import { expect, test } from "bun:test"
import { refreshAfterCustomerLedgerWrite } from "./refresh-after-write"

const keys = [["customerLedger"], ["finance"], ["orders"]] as const

test("returns before the refetches finish, so the saved state shows at once", () => {
  const asked: unknown[] = []
  let failed = false
  const result = refreshAfterCustomerLedgerWrite(
    (queryKey) => {
      asked.push(queryKey)
      // A refetch storm that never settles must not hold the form.
      return new Promise(() => {})
    },
    keys,
    () => {
      failed = true
    },
  )
  expect(result).toBeUndefined()
  expect(asked).toEqual([...keys])
  expect(failed).toBe(false)
})

test("a failed refresh only reports, it never throws into the saved write", async () => {
  let failures = 0
  refreshAfterCustomerLedgerWrite(
    async () => {
      throw Error("network down")
    },
    keys,
    () => {
      failures++
    },
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(failures).toBe(1)

  expect(() =>
    refreshAfterCustomerLedgerWrite(
      () => {
        throw Error("cache gone")
      },
      keys,
      () => {
        failures++
      },
    ),
  ).not.toThrow()
  expect(failures).toBe(2)
})
