import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import type { PrismaClient } from "../../../generated/prisma/client"
import { getOrCreateShoppingAccessCode, resolveShoppingCode } from "./codes"
import {
  SHOP_HANDOFF_MATCH_WINDOW_MS,
  SHOP_HANDOFF_TTL_MS,
  type ShopHandoffSignals,
  claimShopHandoffByClipboard,
  claimShopHandoffByReferrer,
  confirmShopInstallHandoff,
  createShopInstallHandoff,
  matchShopInstallHandoffs,
  shopHandoffClipboardText,
} from "./handoffs"
import {
  getOrActivateShopCode,
  getShoppingSettings,
  reissueShopCode,
  resolveShopCode,
  setShopExperiences,
} from "./shop"

setDefaultTimeout(180_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). Throwaway businesses and users are
 * deleted afterwards (Shopping rows cascade with the business).
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

const cleanup = { tenants: [] as string[], users: [] as string[] }
afterAll(async () => {
  if (process.env.RUN_DATABASE_INTEGRATION_TESTS !== "1") return
  const { prisma } = await import("../../client")
  await prisma.tenant.deleteMany({ where: { id: { in: cleanup.tenants } } })
  await prisma.user.deleteMany({ where: { id: { in: cleanup.users } } })
})

async function shop(
  db: PrismaClient,
  options: { inStore?: boolean; errand?: boolean } = {},
) {
  const run = randomUUID().slice(0, 8)
  const owner = await db.user.create({
    data: {
      email: `shop-owner-${run}@example.invalid`,
      name: "Owner",
      ageBand: "ADULT",
    },
    select: { id: true },
  })
  cleanup.users.push(owner.id)
  const tenant = await db.tenant.create({
    data: {
      slug: `shop-code-${run}`,
      name: `Shop ${run}`,
      type: "MERCHANT",
      dataClassification: "QA",
      users: { create: { userId: owner.id, role: "OWNER" } },
      shoppingSetting: {
        create: {
          enabled: options.errand ?? false,
          inStore: options.inStore ?? true,
        },
      },
    },
    select: { id: true, slug: true },
  })
  cleanup.tenants.push(tenant.id)
  const code = await getOrActivateShopCode(db, {
    tenantId: tenant.id,
    actorUserId: owner.id,
  })
  return { tenantId: tenant.id, slug: tenant.slug, ownerId: owner.id, code }
}

const phone: ShopHandoffSignals = {
  platform: "ios",
  osVersion: "17.4",
  language: "en-NG",
  timeZone: "Africa/Lagos",
  screen: { width: 390, height: 844 },
}

check(
  "switches gate shop codes, independent of the errand switch",
  async () => {
    const { prisma: db } = await import("../../client")
    const off = await shop(db, { inStore: false })
    await expect(resolveShopCode(db, off.code.token)).rejects.toMatchObject({
      code: "SHOP_NOT_AVAILABLE",
    })
    await expect(resolveShoppingCode(db, off.code.token)).rejects.toMatchObject(
      {
        code: "SHOP_NOT_AVAILABLE",
      },
    )
    await setShopExperiences(db, {
      tenantId: off.tenantId,
      slug: off.slug,
      actorUserId: off.ownerId,
      inStore: true,
    })
    const resolved = await resolveShopCode(db, off.code.token)
    expect(resolved.business.id).toBe(off.tenantId)
    expect(resolved.experiences).toEqual({ inStore: true, online: null })
    expect(resolved.token).toBe(off.code.token)

    // Online needs a live storefront; this business has none.
    await expect(
      setShopExperiences(db, {
        tenantId: off.tenantId,
        slug: off.slug,
        actorUserId: off.ownerId,
        online: true,
      }),
    ).rejects.toMatchObject({ code: "STOREFRONT_NOT_LIVE" })
    const settings = await getShoppingSettings(db, {
      tenantId: off.tenantId,
      slug: off.slug,
    })
    expect(settings).toMatchObject({
      errand: false,
      inStore: true,
      online: false,
      storefrontLive: false,
    })

    // The shop code is stable; access codes still need the errand switch.
    const again = await getOrActivateShopCode(db, {
      tenantId: off.tenantId,
      actorUserId: off.ownerId,
    })
    expect(again.token).toBe(off.code.token)
    const access = await getOrCreateShoppingAccessCode(db, {
      tenantId: off.tenantId,
      actorUserId: off.ownerId,
    })
    await expect(resolveShoppingCode(db, access.token)).rejects.toMatchObject({
      code: "SHOPPING_NOT_ENABLED",
    })
    await expect(resolveShopCode(db, access.token)).rejects.toMatchObject({
      code: "SHOPPING_NOT_ENABLED",
    })

    // Reissue: the old printed code stops working, the new one resolves.
    const fresh = await reissueShopCode(db, {
      tenantId: off.tenantId,
      actorUserId: off.ownerId,
    })
    await expect(resolveShopCode(db, off.code.token)).rejects.toMatchObject({
      code: "CODE_REVOKED",
    })
    expect((await resolveShopCode(db, fresh.token)).business.id).toBe(
      off.tenantId,
    )
  },
)

check("referrer and clipboard claims are exact and single-use", async () => {
  const { prisma: db } = await import("../../client")
  const a = await shop(db)
  const network = `10.${Math.floor(Math.random() * 250)}.1.7`
  const created = await createShopInstallHandoff(db, {
    token: a.code.token,
    network,
    signals: { ...phone, platform: "android", osVersion: "14" },
  })
  expect(created.androidReferrer).toMatch(/^ewa_handoff=[A-Za-z0-9_-]{43}$/)
  expect(created.clipboardCode).toMatch(/^EWA-[0-9A-Z]{4}-[0-9A-Z]{4}$/)
  // Only hashes are stored.
  const row = await db.shopInstallHandoff.findUniqueOrThrow({
    where: { id: created.handoffId },
  })
  expect(JSON.stringify(row)).not.toContain(network)
  expect(JSON.stringify(row)).not.toContain(created.clipboardCode)

  // Play gives the referrer string back with utm params appended.
  const claimed = await claimShopHandoffByReferrer(db, {
    referrer: `${created.androidReferrer}&utm_source=google-play&utm_medium=organic`,
  })
  expect(claimed.shop.business.id).toBe(a.tenantId)
  await expect(
    claimShopHandoffByReferrer(db, { referrer: created.androidReferrer }),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })
  // The same handoff can't be claimed again by its clipboard code either.
  await expect(
    claimShopHandoffByClipboard(db, { text: created.clipboardCode }),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })

  const ios = await createShopInstallHandoff(db, {
    token: a.code.token,
    network,
    signals: phone,
  })
  const pasted = shopHandoffClipboardText(
    `https://chat.ewatrade.com/s/${a.code.token}`,
    ios.clipboardCode,
  )
  expect(pasted).toContain(`?h=${ios.clipboardCode}`)
  // Pasted text may lose case or dashes; the code is still found.
  const loose = ios.clipboardCode.toLowerCase().replaceAll("-", "")
  const viaPaste = await claimShopHandoffByClipboard(db, {
    text: pasted.replace(ios.clipboardCode, loose),
  })
  expect(viaPaste.shop.business.id).toBe(a.tenantId)
  await expect(
    claimShopHandoffByClipboard(db, { text: ios.clipboardCode }),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })
  await expect(
    claimShopHandoffByClipboard(db, { text: "no code here" }),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })
})

check("fingerprint: single, several shops, expired, claimed", async () => {
  const { prisma: db } = await import("../../client")
  const a = await shop(db)
  const b = await shop(db)
  const c = await shop(db)
  const d = await shop(db)
  const network = `2001:db8:${Math.floor(Math.random() * 9000 + 1000)}:1::5`
  const sameLan = network.replace("::5", "::99")
  const now = new Date()

  // Two taps on the same shop count once.
  const first = await createShopInstallHandoff(
    db,
    { token: a.code.token, network, signals: phone },
    process.env,
    new Date(now.getTime() - 5 * 60_000),
  )
  await createShopInstallHandoff(db, {
    token: a.code.token,
    network,
    signals: phone,
  })
  const single = await matchShopInstallHandoffs(db, {
    network: sameLan, // same IPv6 /64
    signals: { ...phone, language: "en-GB", osVersion: "17.5" },
  })
  expect(single.candidates.map((c) => c.shop.business.id)).toEqual([a.tenantId])
  // A different screen or OS major version is not a match.
  expect(
    (
      await matchShopInstallHandoffs(db, {
        network,
        signals: { ...phone, screen: { width: 430, height: 932 } },
      })
    ).candidates,
  ).toEqual([])
  expect(
    (
      await matchShopInstallHandoffs(db, {
        network,
        signals: { ...phone, osVersion: "18.0" },
      })
    ).candidates,
  ).toEqual([])
  // Matching never claims.
  expect(
    (await matchShopInstallHandoffs(db, { network, signals: phone }))
      .candidates,
  ).toHaveLength(1)

  // Several shops on one network (a mall's Wi-Fi): newest first, at most three.
  for (const other of [b, c, d])
    await createShopInstallHandoff(db, {
      token: other.code.token,
      network,
      signals: phone,
    })
  const several = await matchShopInstallHandoffs(db, {
    network,
    signals: phone,
  })
  expect(several.candidates.map((c) => c.shop.business.id)).toEqual([
    d.tenantId,
    c.tenantId,
    b.tenantId,
  ])

  // Confirm deletes every matching handoff for that shop.
  const aCandidate = await db.shopInstallHandoff.findFirstOrThrow({
    where: { tenantId: a.tenantId },
    orderBy: { createdAt: "desc" },
  })
  const confirmed = await confirmShopInstallHandoff(db, {
    handoffId: aCandidate.id,
    network,
    signals: phone,
  })
  expect(confirmed.shop.business.id).toBe(a.tenantId)
  expect(
    await db.shopInstallHandoff.count({ where: { tenantId: a.tenantId } }),
  ).toBe(0)
  await expect(
    confirmShopInstallHandoff(db, {
      handoffId: first.handoffId,
      network,
      signals: phone,
    }),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })
  // Another network can't confirm someone else's match.
  const bRow = await db.shopInstallHandoff.findFirstOrThrow({
    where: { tenantId: b.tenantId },
  })
  await expect(
    confirmShopInstallHandoff(db, {
      handoffId: bRow.id,
      network: "203.0.113.9",
      signals: phone,
    }),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })

  // Older than the match window: no fingerprint match (exact claims still work).
  const later = new Date(now.getTime() + SHOP_HANDOFF_MATCH_WINDOW_MS + 60_000)
  expect(
    (
      await matchShopInstallHandoffs(
        db,
        { network, signals: phone },
        process.env,
        later,
      )
    ).candidates,
  ).toEqual([])
  const old = await createShopInstallHandoff(db, {
    token: b.code.token,
    network,
    signals: phone,
  })
  expect(
    (
      await claimShopHandoffByClipboard(
        db,
        { text: old.clipboardCode },
        process.env,
        later,
      )
    ).shop.business.id,
  ).toBe(b.tenantId)

  // Expired after 24 h: nothing to claim, and the row is gone.
  const expired = await createShopInstallHandoff(db, {
    token: c.code.token,
    network,
    signals: phone,
  })
  await expect(
    claimShopHandoffByReferrer(
      db,
      { referrer: expired.androidReferrer },
      process.env,
      new Date(now.getTime() + SHOP_HANDOFF_TTL_MS + 60_000),
    ),
  ).rejects.toMatchObject({ code: "HANDOFF_NOT_FOUND" })
  expect(
    await db.shopInstallHandoff.count({ where: { id: expired.handoffId } }),
  ).toBe(0)

  // A shop switched off since the tap is not a candidate.
  await setShopExperiences(db, {
    tenantId: d.tenantId,
    slug: d.slug,
    actorUserId: d.ownerId,
    inStore: false,
  })
  expect(
    (
      await matchShopInstallHandoffs(db, { network, signals: phone })
    ).candidates.map((c) => c.shop.business.id),
  ).not.toContain(d.tenantId)
})
