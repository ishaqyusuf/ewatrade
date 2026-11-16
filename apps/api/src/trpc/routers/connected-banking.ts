import {
  ConnectedBankingDomainError,
  annotateBankStatementEntry,
  getAssistantPayoutDraft,
  hasConnectedBankFinanceLink,
  listConnectedBankFinanceAccounts,
  listConnectedBankFinanceSources,
  listConnectedPayoutFinanceReview,
  listConnectedStatementMatchCandidates,
  matchConnectedStatementDebit,
  pauseConnection,
  setConnectedBankFinanceLink,
} from "@ewatrade/db/connected-banking"
import {
  readConnectedPayoutControl,
  setConnectedPayoutControl,
} from "@ewatrade/db/connected-bank-payouts"
import {
  connectedBankingRuntimeEnvironment,
  isConnectedBankingCapabilityEnabled,
  isConnectedBankingEnabledForTenant,
} from "@ewatrade/db/connected-banking-launch-gate"
import { FinanceError, RetailOpsSubscriptionError } from "@ewatrade/db/queries"
import { ruleRejectedError } from "@ewatrade/errors"
import { isTriggerConfigured } from "@ewatrade/jobs"
import { enqueueConnectedPayout } from "@ewatrade/jobs/connected-bank-payouts"
import { enqueueConnectedPaymentRecovery } from "@ewatrade/jobs/connected-order-payments"
import { createConnectedBankingProvider } from "@ewatrade/payments/connected-banking"
import { TRPCError } from "@trpc/server"
import { requireBrowserIdentity } from "../../assistant/channel-principal"
import { createConnectedBankingActivitySync } from "../../banking/connected-banking-activity-sync"
import { requireRecentBankingSignIn } from "../../banking/connected-banking-session"
import { createConnectedOrderPaymentService } from "../../banking/connected-order-payment-service"
import {
  canUseRuntimeConnectedPayout,
  createRuntimeConnectedPayoutService,
} from "../../banking/connected-payout-runtime"
import {
  type ConnectedBankingService,
  createConnectedBankingService,
} from "../../banking/connected-banking-service"
import {
  assistantPayoutDraftLocatorSchema,
  connectedBankingConnectSchema,
  connectedBankingConnectionIdSchema,
  connectedBankingConnectionsSchema,
  connectedBankingFinanceLinkSchema,
  connectedBankingFinanceSourcesSchema,
  connectedBankingMarkNotEligibleSchema,
  connectedBankingProviderInputSchema,
  connectedBankingReplaceSchema,
  connectedBankingSaveSetupStepSchema,
  connectedBankingStatementAnnotationSchema,
  connectedBankingStatementCandidatesSchema,
  connectedBankingStatementMatchSchema,
  connectedBankingTransactionsSchema,
  connectedBankingVersionSchema,
  connectedFinanceReviewSchema,
  connectedOrderPaymentIdSchema,
  connectedOrderPaymentStartSchema,
  connectedOrderPaymentStatusSchema,
  connectedPayoutApproveSchema,
  connectedPayoutControlSchema,
  connectedPayoutIdSchema,
  connectedPayoutPrepareSchema,
  connectedPayoutProviderAuthorizationSchema,
} from "../../schemas/connected-banking"
import { assertFinanceAccess, financeProcedure } from "../finance-procedure"
import { type TRPCContext, createTRPCRouter, protectedProcedure } from "../init"

/**
 * Connected business banking (Kuda Business, Monnify). Preview-only: every
 * procedure except `availability` answers NOT_FOUND unless the launch gate
 * enables this business. Credential inputs are never echoed or logged; these
 * paths are excluded from dashboard analytics and assistant event capture.
 */
const errorCode: Record<
  ConnectedBankingDomainError["code"],
  TRPCError["code"]
> = {
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  BAD_REQUEST: "BAD_REQUEST",
  CONNECTION_EXISTS: "CONFLICT",
  SOURCE_ALREADY_CONNECTED: "CONFLICT",
  SOURCE_MISMATCH: "CONFLICT",
  ENVIRONMENT_MISMATCH: "BAD_REQUEST",
  STALE_CONNECTION: "CONFLICT",
  NOT_CONNECTED: "CONFLICT",
  VAULT_UNAVAILABLE: "PRECONDITION_FAILED",
}

export function connectedBankingTrpcError(error: ConnectedBankingDomainError) {
  return new TRPCError({
    code: errorCode[error.code],
    message: error.message,
    cause: ruleRejectedError(
      new Error(error.message),
      `connectedBanking.${error.code}`,
    ),
  })
}

async function mapped<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof ConnectedBankingDomainError)
      throw connectedBankingTrpcError(error)
    if (error instanceof FinanceError)
      throw new TRPCError({
        code:
          error.code === "NOT_FOUND" || error.code === "FORBIDDEN"
            ? error.code
            : error.code === "CONFLICT" || error.code === "CLOSED_PERIOD"
              ? "CONFLICT"
              : "BAD_REQUEST",
        message: error.message,
        cause: error,
      })
    throw error
  }
}

type TenantCtx = {
  tenantContext: NonNullable<TRPCContext["tenantContext"]>
  session: { user: { id: string } }
}
const actor = (ctx: TenantCtx) => ({
  tenantId: ctx.tenantContext.tenant.id,
  actorUserId: ctx.session.user.id,
  role: String(ctx.tenantContext.membership.role),
})

export const CONNECTED_BANKING_PROVIDERS = ["KUDA", "MONNIFY"] as const

function assertStore(ctx: TenantCtx, storeId: string) {
  if (!ctx.tenantContext.stores.some((store) => store.id === storeId))
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Store not found for this business.",
    })
}

// Banking-only businesses can read statements without access to Finance.
function canReadStatementFinanceMatches(ctx: TenantCtx) {
  try {
    assertFinanceAccess(ctx.tenantContext)
    return true
  } catch (error) {
    if (
      (error instanceof TRPCError && error.code === "FORBIDDEN") ||
      (error instanceof RetailOpsSubscriptionError &&
        error.code === "PLAN_FEATURE_UNAVAILABLE")
    )
      return false
    throw error
  }
}

function personalPayoutSession(
  ctx: Pick<TRPCContext, "session" | "isInternalRequest" | "qaSessionScope">,
) {
  const { session } = requireBrowserIdentity(ctx.session)
  if (
    ctx.isInternalRequest ||
    ctx.qaSessionScope ||
    session.token.startsWith("qas_")
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Use your own signed-in account to authorize a payout.",
    })
  return { id: session.id, token: session.token }
}

function personalPayoutDraftScope(
  ctx: TenantCtx &
    Pick<TRPCContext, "session" | "isInternalRequest" | "qaSessionScope">,
) {
  personalPayoutSession(ctx)
  const storeId = ctx.tenantContext.activeStore?.id
  if (!storeId)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Choose the Store where you drafted this payout.",
    })
  return { ...actor(ctx), storeId }
}

export function createConnectedBankingRouter(
  service: (ctx: Pick<TRPCContext, "db">) => ConnectedBankingService,
  isEnabled: (tenantId: string) => boolean = isConnectedBankingEnabledForTenant,
) {
  function requireBanking(tenantId: string) {
    if (!isEnabled(tenantId))
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Connected bank accounts aren’t available yet.",
      })
  }
  const gated = protectedProcedure.use(({ ctx, next }) => {
    requireBanking(ctx.tenantContext.tenant.id)
    return next()
  })
  const financeGated = financeProcedure.use(({ ctx, next }) => {
    requireBanking(ctx.tenantContext.tenant.id)
    return next()
  })
  const activitySync = ({ db }: Pick<TRPCContext, "db">) =>
    createConnectedBankingActivitySync({
      db,
      createProvider: createConnectedBankingProvider,
      isEnabled,
    })
  const payments = ({ db }: Pick<TRPCContext, "db">) =>
    createConnectedOrderPaymentService({ db })
  const payouts = ({ db }: Pick<TRPCContext, "db">) =>
    createRuntimeConnectedPayoutService(db)

  return createTRPCRouter({
    finance: createTRPCRouter({
      accounts: financeGated
        .input(connectedBankingVersionSchema)
        .query(({ ctx, input }) =>
          mapped(() =>
            listConnectedBankFinanceAccounts(ctx.db, actor(ctx), input),
          ),
        ),
      setLink: financeGated
        .input(connectedBankingFinanceLinkSchema)
        .mutation(({ ctx, input }) =>
          mapped(() => setConnectedBankFinanceLink(ctx.db, actor(ctx), input)),
        ),
      statementMatchCandidates: financeGated
        .input(connectedBankingStatementCandidatesSchema)
        .query(({ ctx, input }) =>
          mapped(() =>
            listConnectedStatementMatchCandidates(ctx.db, actor(ctx), input),
          ),
        ),
      matchStatementDebit: financeGated
        .input(connectedBankingStatementMatchSchema)
        .mutation(({ ctx, input }) =>
          mapped(() => matchConnectedStatementDebit(ctx.db, actor(ctx), input)),
        ),
      sources: financeProcedure
        .input(connectedBankingFinanceSourcesSchema)
        .query(({ ctx, input }) =>
          mapped(async () => {
            const currentActor = actor(ctx)
            const { tenantId } = currentActor
            const links = await listConnectedBankFinanceSources(
              ctx.db,
              currentActor,
              input.bookId,
            )
            return links.map(({ available, environment, ...link }) => {
              const scope = { ...link, tenantId, environment }
              return {
                ...link,
                canSend:
                  available &&
                  isEnabled(tenantId) &&
                  isConnectedBankingCapabilityEnabled({
                    ...scope,
                    capability: "payouts",
                  }) &&
                  canUseRuntimeConnectedPayout(scope),
              }
            })
          }),
        ),
    }),
    /** Lets the apps hide connected banking before calling anything else. */
    availability: protectedProcedure.query(({ ctx }) => ({
      enabled: isEnabled(ctx.tenantContext.tenant.id),
      environment: connectedBankingRuntimeEnvironment(),
      providers: [...CONNECTED_BANKING_PROVIDERS],
    })),
    connections: gated
      .input(connectedBankingConnectionsSchema)
      .query(({ ctx, input }) =>
        mapped(() => service(ctx).listConnections(actor(ctx), input)),
      ),
    setupProgress: gated.query(({ ctx }) =>
      mapped(() => service(ctx).setupProgress(actor(ctx))),
    ),
    saveSetupStep: gated
      .input(connectedBankingSaveSetupStepSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).saveSetupStep(actor(ctx), input)),
      ),
    markNotEligible: gated
      .input(connectedBankingMarkNotEligibleSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).markNotEligible(actor(ctx), input)),
      ),
    clearNotEligible: gated
      .input(connectedBankingProviderInputSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).clearNotEligible(actor(ctx), input)),
      ),
    connect: gated
      .input(connectedBankingConnectSchema)
      .mutation(async ({ ctx, input }) => {
        await requireRecentBankingSignIn(ctx)
        return mapped(() => service(ctx).connect(actor(ctx), input))
      }),
    replaceCredentials: gated
      .input(connectedBankingReplaceSchema)
      .mutation(async ({ ctx, input }) => {
        await requireRecentBankingSignIn(ctx)
        return mapped(() => service(ctx).replaceCredentials(actor(ctx), input))
      }),
    disconnect: gated
      .input(connectedBankingConnectionIdSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).disconnect(actor(ctx), input)),
      ),
    pause: gated
      .input(connectedBankingVersionSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => pauseConnection(ctx.db, { ...actor(ctx), ...input })),
      ),
    refreshBalance: gated
      .input(connectedBankingConnectionIdSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).refreshBalance(actor(ctx), input)),
      ),
    // User-triggered provider read: POST keeps private continuation out of URLs.
    listTransactions: gated
      .input(connectedBankingTransactionsSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => service(ctx).listTransactions(actor(ctx), input)),
      ),
    syncStatementPage: gated
      .input(connectedBankingVersionSchema)
      .mutation(({ ctx, input }) =>
        mapped(() => activitySync(ctx).syncStatementPage(actor(ctx), input)),
      ),
    statementEntries: gated
      .input(connectedBankingTransactionsSchema)
      .query(({ ctx, input }) =>
        mapped(() =>
          activitySync(ctx).listStatementEntries(
            actor(ctx),
            input,
            canReadStatementFinanceMatches(ctx),
          ),
        ),
      ),
    annotateStatementEntry: gated
      .input(connectedBankingStatementAnnotationSchema)
      .mutation(({ ctx, input }) =>
        mapped(() =>
          annotateBankStatementEntry(ctx.db, { ...actor(ctx), ...input }),
        ),
      ),
    payment: createTRPCRouter({
      start: gated
        .input(connectedOrderPaymentStartSchema)
        .mutation(async ({ ctx, input }) => {
          assertStore(ctx, input.storeId)
          const scope = actor(ctx)
          const attempt = await mapped(() => payments(ctx).start(scope, input))
          if (
            attempt.status === "CHECKING" &&
            (attempt.provider === "KUDA" || attempt.checkoutUrl)
          )
            await enqueueConnectedPaymentRecovery({
              tenantId: scope.tenantId,
              attemptId: attempt.id,
            }).catch(() => false)
          return attempt
        }),
      status: gated
        .input(connectedOrderPaymentStatusSchema)
        .query(({ ctx, input }) => {
          assertStore(ctx, input.storeId)
          return mapped(() => payments(ctx).status(actor(ctx), input))
        }),
      check: gated
        .input(connectedOrderPaymentIdSchema)
        .mutation(({ ctx, input }) => {
          assertStore(ctx, input.storeId)
          return mapped(() => payments(ctx).check(actor(ctx), input))
        }),
    }),
    payout: createTRPCRouter({
      assistantDraft: gated
        .input(assistantPayoutDraftLocatorSchema)
        .mutation(({ ctx, input }) =>
          mapped(() =>
            getAssistantPayoutDraft(
              ctx.db,
              personalPayoutDraftScope(ctx),
              input.draftId,
            ),
          ),
        ),
      hasFinanceLink: gated
        .input(connectedBankingVersionSchema)
        .query(({ ctx, input }) =>
          mapped(() => hasConnectedBankFinanceLink(ctx.db, actor(ctx), input)),
        ),
      financeReview: gated
        .input(connectedFinanceReviewSchema)
        .query(({ ctx, input }) =>
          mapped(() =>
            listConnectedPayoutFinanceReview(ctx.db, actor(ctx), input),
          ),
        ),
      control: gated.query(({ ctx }) =>
        mapped(() => readConnectedPayoutControl(ctx.db, actor(ctx))),
      ),
      setStopped: gated
        .input(connectedPayoutControlSchema)
        .mutation(async ({ ctx, input }) => {
          if (!input.stopped) await requireRecentBankingSignIn(ctx)
          return mapped(() =>
            setConnectedPayoutControl(ctx.db, { ...actor(ctx), ...input }),
          )
        }),
      banks: gated
        .input(connectedBankingVersionSchema)
        .mutation(({ ctx, input }) =>
          mapped(() => payouts(ctx).listBanks(actor(ctx), input)),
        ),
      prepare: gated
        .input(connectedPayoutPrepareSchema)
        .mutation(({ ctx, input }) => {
          if (input.finance) assertFinanceAccess(ctx.tenantContext)
          const { assistantDraftId, ...details } = input
          const assistantDraft = assistantDraftId
            ? {
                draftId: assistantDraftId,
                storeId: personalPayoutDraftScope(ctx).storeId,
              }
            : undefined
          return mapped(() =>
            payouts(ctx).prepare(actor(ctx), details, assistantDraft),
          )
        }),
      get: gated
        .input(connectedPayoutIdSchema)
        .query(({ ctx, input }) =>
          mapped(() => payouts(ctx).get(actor(ctx), input)),
        ),
      list: gated
        .input(connectedBankingConnectionIdSchema)
        .query(({ ctx, input }) =>
          mapped(() => payouts(ctx).list(actor(ctx), input)),
        ),
      approve: gated
        .input(connectedPayoutApproveSchema)
        .mutation(async ({ ctx, input }) => {
          const session = personalPayoutSession(ctx)
          if (!isTriggerConfigured())
            throw new TRPCError({
              code: "SERVICE_UNAVAILABLE",
              message: "Payout submission is unavailable.",
            })
          const scope = actor(ctx)
          const payout = await mapped(() =>
            payouts(ctx).approve(scope, input, session),
          )
          if (payout.status === "APPROVED") {
            try {
              if (
                !(await enqueueConnectedPayout({
                  tenantId: scope.tenantId,
                  payoutId: payout.id,
                }))
              )
                throw new Error("Payout queue unavailable.")
            } catch {
              throw new TRPCError({
                code: "SERVICE_UNAVAILABLE",
                message:
                  "Approval is saved. Open this payout and retry submission.",
              })
            }
          }
          return payout
        }),
      reconcile: gated
        .input(connectedPayoutIdSchema)
        .mutation(({ ctx, input }) =>
          mapped(() => payouts(ctx).reconcile(actor(ctx), input)),
        ),
      authorizeProvider: gated
        .input(connectedPayoutProviderAuthorizationSchema)
        .mutation(({ ctx, input }) => {
          const session = personalPayoutSession(ctx)
          return mapped(() =>
            payouts(ctx).authorizeProvider(actor(ctx), input, session),
          )
        }),
    }),
  })
}

let defaultService: ConnectedBankingService | null = null
export const connectedBankingRouter = createConnectedBankingRouter((ctx) => {
  defaultService ??= createConnectedBankingService({
    db: ctx.db,
    createProvider: createConnectedBankingProvider,
  })
  return defaultService
})
