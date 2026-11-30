import { describe, expect, it } from "bun:test"
import { assistantAllowanceNotice } from "./assistant-allowance"

const resetsAt = "2026-12-01T00:00:00.000Z"

describe("assistantAllowanceNotice", () => {
  it("says nothing while plenty is left", () => {
    expect(
      assistantAllowanceNotice({
        remainingTokens: 18_021_877,
        tokenLimit: 20_000_000,
        resetsAt,
      }),
    ).toBeNull()
    // Old snapshots have no ceiling: never guess "almost used".
    expect(
      assistantAllowanceNotice({ remainingTokens: 5, resetsAt }),
    ).toBeNull()
  })

  it("warns when almost used and when used up, without token counts", () => {
    expect(
      assistantAllowanceNotice({
        remainingTokens: 1_000_000,
        tokenLimit: 20_000_000,
        resetsAt,
      }),
    ).toEqual({
      text: "This month’s Assistant allowance is almost used. It resets on 1 Dec.",
      tone: "muted",
    })
    expect(
      assistantAllowanceNotice({
        remainingTokens: 0,
        tokenLimit: 20,
        resetsAt,
      }),
    ).toEqual({
      text: "You’ve used this month’s Assistant allowance. It resets on 1 Dec.",
      tone: "warn",
    })
  })
})
