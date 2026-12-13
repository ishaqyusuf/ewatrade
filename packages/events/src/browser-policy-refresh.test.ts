import { expect, test } from "bun:test"
import { watchBrowserPolicy } from "./browser-policy-refresh"

function browser(hidden = false) {
  const page = Object.assign(new EventTarget(), { hidden })
  const timers = new Map<number, { callback: () => void; ms: number }>()
  let id = 0
  const host = Object.assign(new EventTarget(), {
    setTimeout(callback: () => void, ms: number) {
      timers.set(++id, { callback, ms })
      return id
    },
    clearTimeout(key?: number) {
      if (key !== undefined) timers.delete(key)
    },
  })
  function advance(ms: number) {
    for (const [key, timer] of [...timers]) {
      if (timer.ms > ms) continue
      timers.delete(key)
      timer.callback()
    }
  }
  const state = { requests: 0, allowed: false }
  const policy = watchBrowserPolicy(
    () => {
      state.requests++
      state.allowed = true
    },
    () => {
      state.allowed = false
    },
    page,
    host,
  )
  return { page, host, state, policy, advance, timers }
}

test("idle expiry stops collection without requests until foreground activity", () => {
  const { state, page, policy, advance, timers } = browser()
  policy.request()
  advance(0)
  page.dispatchEvent(new Event("keydown"))
  advance(0)
  expect(state).toEqual({ requests: 1, allowed: true })
  advance(60_000)
  expect(state).toEqual({ requests: 1, allowed: false })
  expect(timers.size).toBe(0)
  page.dispatchEvent(new Event("pointerdown"))
  page.dispatchEvent(new Event("keydown"))
  advance(0)
  expect(state).toEqual({ requests: 2, allowed: true })
  policy.destroy()
})

test("hidden tabs invalidate immediately, resume once, and never refresh after teardown", () => {
  const { page, host, state, policy, advance, timers } = browser(true)
  const focus = () => host.dispatchEvent(new Event("focus"))
  const visibility = () => page.dispatchEvent(new Event("visibilitychange"))
  focus()
  advance(0)
  expect(state.requests).toBe(0)
  page.hidden = false
  visibility()
  focus()
  advance(0)
  expect(state).toEqual({ requests: 1, allowed: true })
  page.hidden = true
  visibility()
  expect(state.allowed).toBe(false)
  page.hidden = false
  visibility()
  policy.destroy()
  focus()
  visibility()
  advance(0)
  expect(state.requests).toBe(1)
  expect(timers.size).toBe(0)
})
