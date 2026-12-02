import { createHash } from "node:crypto"
import { generalMoney } from "@ewatrade/assistant/general/contracts"
import {
  type ServiceWorkLifecycleAction,
  serviceWorkLifecycleAction,
  serviceWorkLifecycleReceipt,
} from "@ewatrade/assistant/general/service-work"
import { CatalogError } from "@ewatrade/db/queries"
import { ServiceIntakeReviewError } from "@ewatrade/db/service-intake-review"
import {
  type ServiceWorkReviewInput,
  prepareReviewedServiceWorkInTransaction,
} from "@ewatrade/db/service-work-review"
import { TRPCError } from "@trpc/server"
import type { GeneralTransactionContext } from "./general-actions"
import { requireGeneralScope } from "./general-context"

async function operation<T>(run: () => Promise<T>) {
  try {
    return await run()
  } catch (error) {
    if (error instanceof ServiceIntakeReviewError)
      throw new TRPCError({
        code: error.code,
        message: error.message,
        cause: error,
      })
    if (error instanceof CatalogError)
      throw new TRPCError({
        code: "CONFLICT",
        message: error.message,
        cause: error,
      })
    throw error
  }
}
/**
 * One review for several lines of a job ("all ready"): each line is prepared and
 * recorded as its own line event, in order, inside the same transaction. The
 * target binds every line's revision; replay reuses each line's command key.
 */
async function current(
  ctx: GeneralTransactionContext,
  value: ServiceWorkLifecycleAction,
) {
  const payload = serviceWorkLifecycleAction.parse(value)
  if (
    payload.action !== "service_job_line_transition" ||
    !payload.moreLineIds?.length
  )
    return single(ctx, payload)
  const lineIds = [payload.lineId, ...payload.moreLineIds]
  const prepared: Awaited<ReturnType<typeof single>>[] = []
  for (const lineId of lineIds)
    prepared.push(
      await single(ctx, { ...payload, lineId, moreLineIds: undefined }),
    )
  const [first] = prepared
  if (!first) throw Error("A work update needs at least one line.")
  if (prepared.some((entry) => entry.review.jobId !== first.review.jobId))
    throw new TRPCError({
      code: "CONFLICT",
      message: "Every line in one work update must belong to the same job.",
    })
  return {
    review: first.review,
    reviews: prepared.map((entry) => entry.review),
    target: {
      id: first.target.id,
      revision: createHash("sha256")
        .update(prepared.map((entry) => entry.target.revision).join(":"))
        .digest("hex"),
    },
    async execute(key: string) {
      const results: Awaited<ReturnType<typeof first.execute>>[] = []
      for (const [index, entry] of prepared.entries())
        results.push(await entry.execute(index ? `${key}:${index + 1}` : key))
      const last = results.at(-1)
      if (!last) throw Error("A work update needs at least one line.")
      return { job: last.job, event: results[0]?.event ?? last.event }
    },
  }
}
async function single(
  ctx: GeneralTransactionContext,
  payload: ServiceWorkLifecycleAction,
) {
  const scope = requireGeneralScope(ctx)
  const common = {
    tenantId: scope.tenantId,
    storeId: scope.storeId,
    actorUserId: scope.userId,
    jobId: payload.jobId,
    reason: payload.reason,
  }
  const input: ServiceWorkReviewInput =
    payload.action === "service_job_assign"
      ? {
          ...common,
          operation: "assign",
          assigneeUserId: payload.assigneeUserId,
        }
      : payload.action === "service_job_reschedule"
        ? {
            ...common,
            operation: "reschedule",
            promisedAt: new Date(payload.promisedAt),
            reason: payload.reason,
          }
        : {
            ...common,
            operation: "transition",
            lineId: payload.lineId,
            toStatus: payload.toStatus,
          }
  const prepared = await operation(() =>
    prepareReviewedServiceWorkInTransaction(ctx.db, input),
  )
  return { ...prepared, reviews: [prepared.review] }
}
function receipt(
  prepared: Awaited<ReturnType<typeof current>>,
  result: Awaited<ReturnType<typeof prepared.execute>>,
) {
  const { review, reviews } = prepared
  const names = reviews
    .map((entry) => entry.line?.offeringName)
    .filter((name): name is string => Boolean(name))
  const title =
    review.operation === "assign"
      ? "Work assignment recorded"
      : review.operation === "reschedule"
        ? "Promised time revised"
        : "Work progress recorded"
  return serviceWorkLifecycleReceipt.parse({
    kind: "service_work",
    recordId: result.job.id,
    eventId: result.event.id,
    eventType: result.event.type,
    recordedAt: result.event.createdAt.toISOString(),
    effectiveAt: result.event.effectiveAt.toISOString(),
    title,
    detail: `${review.orderNumber} · ${names.length ? names.join(", ") : "Service Job"}. Saved work history retained.`,
  })
}
type Review = Awaited<ReturnType<typeof current>>["review"]
/** One review's lines; several work lines of one job list each line, then the one next state. */
export function serviceWorkReviewLines(
  review: Review,
  more: readonly Review[] = [],
) {
  const workLines = [review, ...more].flatMap((entry) =>
    entry.line ? [entry.line] : [],
  )
  return [
    `${review.orderNumber} · ${review.customerName ?? "Service customer"}`,
    ...(workLines.length
      ? [
          ...workLines.map(
            (line) =>
              `${line.offeringName} · ${line.variantName} · ${line.quantity}. Current work: ${line.status}. Authorization: ${line.authorizationStatus}.`,
          ),
          `Next work state: ${review.nextStatus}.`,
        ]
      : []),
    ...(review.assignee
      ? [
          `Assign to ${review.assignee.name ?? "selected saved staff member"}. Assignment history is retained.`,
        ]
      : []),
    ...(review.promisedAt
      ? [
          `Current promise: ${review.currentPromise ?? "None"}. New promise: ${review.promisedAt}.`,
          `${review.replacedReminderCount} outstanding due reminder(s) will be replaced or cancelled.`,
          review.reminder
            ? `Customer ${review.reminder.channel} reminder scheduled for ${review.reminder.scheduledFor}; provider delivery is separate.`
            : "No new customer reminder will be created.",
        ]
      : []),
    ...(review.reason ? [`Reason: ${review.reason}`] : []),
    `Order balance: ${generalMoney(review.balanceDueMinor, review.currencyCode)}.`,
    "No payment or handoff is recorded. Work history retains the original event identity.",
  ]
}
/** Root registers these source-only handlers after reviewing capability and receipt contracts. */
export const serviceWorkLifecycle = {
  stale:
    "The saved work, authority, assignment or customer-reminder settings changed. Review again.",
  unavailable: "This Service Job or line is unavailable at the current Store.",
  async validate(
    ctx: GeneralTransactionContext,
    payload: ServiceWorkLifecycleAction,
  ) {
    return (await current(ctx, payload)).target
  },
  async review(
    ctx: GeneralTransactionContext,
    payload: ServiceWorkLifecycleAction,
  ) {
    const { reviews, target } = await current(ctx, payload)
    const [review, ...more] = reviews
    if (!review) throw Error("A work update needs at least one line.")
    return { target, lines: serviceWorkReviewLines(review, more) }
  },
  async prepareExecution(
    ctx: GeneralTransactionContext,
    payload: ServiceWorkLifecycleAction,
  ) {
    const prepared = await current(ctx, payload)
    return {
      target: prepared.target,
      execute: async (key: string) =>
        receipt(prepared, await operation(() => prepared.execute(key))),
    }
  },
  async execute(
    ctx: GeneralTransactionContext,
    payload: ServiceWorkLifecycleAction,
    key: string,
  ) {
    const prepared = await current(ctx, payload)
    return receipt(prepared, await operation(() => prepared.execute(key)))
  },
}
