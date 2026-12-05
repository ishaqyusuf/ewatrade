import { canManageTenant, normalizeRole } from "@ewatrade/auth/roles"
import {
  activateBusinessLogo,
  readBusinessLogoState,
  removeActiveBusinessLogo,
} from "@ewatrade/db/business-logos"
import {
  BUSINESS_LOGO_IDEAS_PER_RUN,
  BUSINESS_LOGO_MONTHLY_RUNS,
  BUSINESS_LOGO_STYLES,
  businessLogoGroupFor,
  publicBusinessLogo,
  recommendedLogoPalettes,
} from "@ewatrade/utils/business-logo"
import { readBusinessOnboardingFactsFromStoreMetadata } from "@ewatrade/utils/business-profiles"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { businessLogoTRPCError } from "../../business-logo/errors"
import {
  type BusinessLogoScope,
  businessLogoView,
  cleanUpLogo,
  generateLogoIdeas,
  isBusinessLogoAiOffered,
} from "../../business-logo/service"
import { createTRPCRouter, protectedProcedure } from "../init"

/** Logo changes show on the public website, so only Owners and Admins. */
const logoProcedure = protectedProcedure.use(({ ctx, next }) => {
  const role = normalizeRole(ctx.tenantContext.membership.role)
  if (!role || !canManageTenant(role))
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only Owners and Admins can change the business logo.",
    })
  return next()
})

async function mapped<T>(operation: () => Promise<T>) {
  try {
    return await operation()
  } catch (error) {
    businessLogoTRPCError(error)
  }
}

type LogoContext = {
  session: { user: { id: string } }
  tenantContext: {
    tenant: { id: string; name: string; dataClassification: "LIVE" | "QA" }
  }
}

function scopeOf(ctx: LogoContext): BusinessLogoScope {
  return {
    tenantId: ctx.tenantContext.tenant.id,
    userId: ctx.session.user.id,
    businessName: ctx.tenantContext.tenant.name,
    dataClassification: ctx.tenantContext.tenant.dataClassification,
  }
}

const logoIdInput = z.object({ logoId: z.string().regex(/^[a-z0-9]{8,40}$/) })

export const businessLogoRouter = createTRPCRouter({
  state: logoProcedure.query(({ ctx }) =>
    mapped(async () => {
      const state = await readBusinessLogoState(ctx.db, {
        tenantId: ctx.tenantContext.tenant.id,
      })
      const facts = readBusinessOnboardingFactsFromStoreMetadata(
        state.storeMetadata,
      )
      const group = businessLogoGroupFor(facts?.businessTypeKeys ?? null)
      return {
        businessName: state.businessName,
        active: state.active
          ? {
              ...businessLogoView(state.active),
              public: publicBusinessLogo(state.active),
            }
          : null,
        candidates: state.candidates.map(businessLogoView),
        ai: {
          offered: isBusinessLogoAiOffered(ctx.tenantContext.tenant),
          ideasPerRequest: BUSINESS_LOGO_IDEAS_PER_RUN,
          monthlyRequests: BUSINESS_LOGO_MONTHLY_RUNS,
          requestsLeft: Math.max(
            0,
            BUSINESS_LOGO_MONTHLY_RUNS - state.runsUsed,
          ),
        },
        businessGroup: group,
        palettes: recommendedLogoPalettes(group?.key ?? null),
      }
    }),
  ),

  generate: logoProcedure
    .input(
      z.object({
        description: z.string().max(300).default(""),
        style: z.enum(
          BUSINESS_LOGO_STYLES.map((style) => style.key) as [
            "symbol",
            "initials",
            "badge",
            "text",
          ],
        ),
        colors: z
          .array(z.string().regex(/^#?[0-9a-fA-F]{6}$/))
          .min(1)
          .max(3)
          .nullable(),
      }),
    )
    .mutation(({ ctx, input }) =>
      mapped(async () => {
        const state = await readBusinessLogoState(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
        })
        const facts = readBusinessOnboardingFactsFromStoreMetadata(
          state.storeMetadata,
        )
        const group = businessLogoGroupFor(facts?.businessTypeKeys ?? null)
        const ideas = await generateLogoIdeas(ctx.db, scopeOf(ctx), {
          description: input.description,
          style: input.style,
          colors: input.colors,
          businessTypeLabel: facts?.otherBusinessType ?? group?.label ?? null,
        })
        return { ideas }
      }),
    ),

  cleanUp: logoProcedure.input(logoIdInput).mutation(({ ctx, input }) =>
    mapped(async () => ({
      logo: await cleanUpLogo(ctx.db, scopeOf(ctx), input.logoId),
    })),
  ),

  activate: logoProcedure.input(logoIdInput).mutation(({ ctx, input }) =>
    mapped(async () => {
      const logo = await activateBusinessLogo(ctx.db, {
        tenantId: ctx.tenantContext.tenant.id,
        logoId: input.logoId,
      })
      return {
        logo: { ...businessLogoView(logo), public: publicBusinessLogo(logo) },
      }
    }),
  ),

  remove: logoProcedure.mutation(({ ctx }) =>
    mapped(() =>
      removeActiveBusinessLogo(ctx.db, {
        tenantId: ctx.tenantContext.tenant.id,
      }),
    ),
  ),
})
