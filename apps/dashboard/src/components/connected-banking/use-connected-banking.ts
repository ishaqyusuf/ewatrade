"use client"
import { useFinanceParams } from "@/hooks/use-finance-params"
import { useTRPC } from "@/trpc/client"
import { normalizeRole } from "@ewatrade/auth/roles"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback } from "react"
import {
  type BankEnvironment,
  type BankProvider,
  providerParam,
} from "./connected-banking-model"

function runtimeEnvironment(value: string | undefined): BankEnvironment {
  return value === "LIVE" ? "LIVE" : "TEST"
}

/**
 * The one gate for connected banking. Nothing else in this feature calls
 * connectedBanking.* until this reports enabled (preview-only; production off).
 */
export function useConnectedBankingAvailability() {
  const trpc = useTRPC()
  const availability = useQuery(
    trpc.connectedBanking.availability.queryOptions(undefined, {
      retry: false,
      staleTime: 10 * 60_000,
    }),
  )
  return {
    enabled: availability.data?.enabled === true,
    environment: runtimeEnvironment(availability.data?.environment),
    pending: availability.isPending,
  }
}

/** Active connections; only queried once the gate is open. */
export function useBankConnections(enabled: boolean) {
  const trpc = useTRPC()
  return useQuery(
    trpc.connectedBanking.connections.queryOptions(
      { includeDisconnected: false },
      { enabled, retry: false },
    ),
  )
}

/**
 * Who is acting, from the existing tenant context: the business name for
 * the copy message and the role for owner-only actions.
 */
export function useBankingActor(enabled: boolean) {
  const trpc = useTRPC()
  const context = useQuery(
    trpc.tenant.current.queryOptions(undefined, { enabled, retry: false }),
  )
  const role = normalizeRole(context.data?.membership.role)
  return {
    ready: context.isSuccess,
    pending: context.isPending,
    businessName: context.data?.tenant.name ?? "your business",
    isOwner: role === "OWNER",
    canRefresh: role === "OWNER" || role === "ADMIN",
  }
}

export function useInvalidateConnectedBanking() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: trpc.connectedBanking.pathKey(),
      }),
    [queryClient, trpc],
  )
}

export type ConnectBankView =
  | "choose"
  | "setup"
  | "connect"
  | "detail"
  | "replace"
  | "payouts"

/** URL-driven navigation inside the connect sheet (no credentials or reasons). */
export function useConnectBankNavigation() {
  const { setParams } = useFinanceParams()
  return useCallback(
    (
      view: ConnectBankView,
      options: {
        provider?: BankProvider | null
        connectionId?: string | null
        payoutId?: string | null
      } = {},
    ) =>
      void setParams({
        financeSheet: "connect-bank",
        bankView: view,
        bankProvider: options.provider ? providerParam[options.provider] : null,
        bankConnectionId: options.connectionId ?? null,
        bankPayoutId: options.payoutId ?? null,
        bankDraftId: null,
        bankDraftMoneyKind: null,
        statementId: null,
        billId: null,
        supplierId: null,
        countId: null,
        moneyEntryId: null,
        moneyFromId: null,
        paymentAccountId: null,
      }),
    [setParams],
  )
}
