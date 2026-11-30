import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { stripForwardPageDirection } from "./infinite-query-input"

// Importing the router builds a Prisma client but never connects.
process.env.EWATRADE_DATABASE_URL ??= "postgresql://coverage@localhost:1/unused"
const { createCallerFactory, createTRPCRouter, publicProcedure } = await import(
  "./init"
)

const strictPage = z
  .object({ cursor: z.string().optional(), limit: z.number().optional() })
  .strict()

describe("infinite query direction", () => {
  test("drops only a forward direction from object input", () => {
    expect(
      stripForwardPageDirection({ direction: "forward", limit: 5 }),
    ).toEqual({ limit: 5 })
    expect(stripForwardPageDirection({ direction: "backward" })).toEqual({
      direction: "backward",
    })
    expect(stripForwardPageDirection(undefined)).toBeUndefined()
    expect(stripForwardPageDirection(["forward"])).toEqual(["forward"])
  })

  test("a strict paged query accepts the infinite-query direction", async () => {
    const router = createTRPCRouter({
      page: publicProcedure.input(strictPage).query(({ input }) => input),
    })
    const caller = createCallerFactory(router)({} as never)
    await expect(
      caller.page({ direction: "forward", limit: 3 } as never),
    ).resolves.toEqual({ limit: 3 })
  })

  test("every paged app query accepts a forward direction", async () => {
    const { appRouter } = await import("./routers/_app")
    const procedures = appRouter._def.procedures as unknown as Record<
      string,
      { _def: { type: string; inputs: z.ZodType[] } }
    >
    const rejected: string[] = []
    for (const [path, procedure] of Object.entries(procedures)) {
      if (procedure._def.type !== "query") continue
      for (const input of procedure._def.inputs) {
        const shape = (input as { shape?: Record<string, unknown> }).shape
        if (!shape || !("cursor" in shape)) continue
        const result = input.safeParse(
          stripForwardPageDirection({ direction: "forward" }),
        )
        if (
          !result.success &&
          result.error.issues.some(
            (issue) => issue.code === "unrecognized_keys",
          )
        )
          rejected.push(path)
      }
    }
    expect(rejected).toEqual([])
  })
})
