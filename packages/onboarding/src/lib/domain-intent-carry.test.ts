import { describe, expect, test } from "bun:test"
import {
  DOMAIN_INTENT_STORAGE_KEY,
  domainIntentFromSearch,
  readDomainIntentCarry,
  resolveDomainIntentCarry,
  storeLinkFromDomain,
  writeDomainIntentCarry,
} from "./domain-intent-carry"

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"

function memory() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  }
}

describe("domain intent carry-through", () => {
  test("reads a valid domain and token from the signup URL", () => {
    expect(
      domainIntentFromSearch(
        `?domain=MamaPutKitchen.com.ng&intent=${TOKEN}`,
        1,
      ),
    ).toEqual({ domain: "mamaputkitchen.com.ng", token: TOKEN, savedAt: 1 })
  })

  test("ignores a missing, malformed or foreign value", () => {
    expect(domainIntentFromSearch("?domain=shop.com.ng")).toBeNull()
    expect(domainIntentFromSearch(`?intent=${TOKEN}`)).toBeNull()
    expect(
      domainIntentFromSearch("?domain=shop.com.ng&intent=short"),
    ).toBeNull()
    expect(
      domainIntentFromSearch(`?domain=shop.org&intent=${TOKEN}`),
    ).toBeNull()
    expect(
      domainIntentFromSearch(`?domain=sh<op>.com&intent=${TOKEN}`),
    ).toBeNull()
  })

  test("survives the code step and reloads through browser storage", () => {
    const store = memory()
    const first = resolveDomainIntentCarry(
      `?domain=mamaputkitchen.com.ng&intent=${TOKEN}`,
      store,
      1_000,
    )
    expect(first?.domain).toBe("mamaputkitchen.com.ng")
    // Reload without the query (e.g. after "Change" on the code step).
    expect(resolveDomainIntentCarry("", store, 2_000)).toEqual({
      domain: "mamaputkitchen.com.ng",
      token: TOKEN,
      savedAt: 1_000,
    })
  })

  test("a new link replaces an older saved one", () => {
    const store = memory()
    resolveDomainIntentCarry(`?domain=old.com&intent=${TOKEN}`, store, 1)
    const next = `${TOKEN.slice(0, -1)}Z`
    expect(
      resolveDomainIntentCarry(`?domain=new.com.ng&intent=${next}`, store, 2),
    ).toEqual({ domain: "new.com.ng", token: next, savedAt: 2 })
  })

  test("drops expired or corrupted saved values quietly", () => {
    const store = memory()
    writeDomainIntentCarry(
      { domain: "shop.com", token: TOKEN, savedAt: 0 },
      store,
    )
    expect(readDomainIntentCarry(store, 31 * 86_400_000)).toBeNull()
    expect(store.map.has(DOMAIN_INTENT_STORAGE_KEY)).toBe(false)
    store.setItem(DOMAIN_INTENT_STORAGE_KEY, "{not json")
    expect(readDomainIntentCarry(store, 1)).toBeNull()
    store.setItem(
      DOMAIN_INTENT_STORAGE_KEY,
      JSON.stringify({ domain: "x.org", token: TOKEN, savedAt: 1 }),
    )
    expect(readDomainIntentCarry(store, 2)).toBeNull()
  })

  test("keeps the claimed mark", () => {
    const store = memory()
    writeDomainIntentCarry(
      { domain: "shop.com", token: TOKEN, savedAt: 5, claimed: true },
      store,
    )
    expect(readDomainIntentCarry(store, 6)?.claimed).toBe(true)
  })

  test("storage failures never throw", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked")
      },
      setItem: () => {
        throw new Error("blocked")
      },
      removeItem: () => {
        throw new Error("blocked")
      },
    }
    expect(readDomainIntentCarry(broken)).toBeNull()
    expect(
      resolveDomainIntentCarry(`?domain=shop.com&intent=${TOKEN}`, broken)
        ?.domain,
    ).toBe("shop.com")
  })

  test("prefills the store link from the domain name", () => {
    expect(storeLinkFromDomain("mamaputkitchen.com.ng")).toBe("mamaputkitchen")
    expect(storeLinkFromDomain("Ade-Fabrics.com")).toBe("ade-fabrics")
    expect(storeLinkFromDomain("not a domain")).toBe("")
  })
})
