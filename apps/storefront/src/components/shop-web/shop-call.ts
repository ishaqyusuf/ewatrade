"use client"

/** One same-origin call to `/api/shop` (the storefront proxies to `shop.*`). */
export class ShopCallError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
  /** No connection (or the server couldn't be reached): retry later. */
  get offline() {
    return this.code === "OFFLINE" || this.status === 0
  }
}

export async function shopCall<T = unknown>(
  op: string,
  input: Record<string, unknown> = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch("/api/shop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op, input }),
      credentials: "same-origin",
    })
  } catch {
    throw new ShopCallError(
      "OFFLINE",
      "You're offline. Try again when you're connected.",
      0,
    )
  }
  const body = (await response.json().catch(() => null)) as {
    data?: T
    error?: { code: string; message: string }
  } | null
  if (!response.ok || !body || body.error)
    throw new ShopCallError(
      body?.error?.code ?? "UNAVAILABLE",
      body?.error?.message ?? "Something went wrong. Try again.",
      response.status,
    )
  return body.data as T
}

export function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again."
}
