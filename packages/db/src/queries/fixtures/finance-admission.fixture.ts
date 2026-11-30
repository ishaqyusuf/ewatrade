/**
 * Unit-test adapter for the one-statement Finance admission
 * (`assertFinanceManager` → `SELECT … FROM "Membership" m JOIN "Tenant" t …
 * FOR SHARE OF m`).
 *
 * Wraps a mocked transaction's `$queryRaw` so the admission query is answered
 * from the fixture's existing `membership.findFirst` mock (called with the
 * Owner/Admin filter the old two-statement check used). Every other query
 * still goes to the fixture's own `$queryRaw`.
 */
const ADMISSION_SQL = 'FROM "Membership" m JOIN "Tenant" t'

type SqlLike = { strings?: readonly string[]; values?: readonly unknown[] }

export function isFinanceAdmissionQuery(query: unknown) {
  const strings = Array.isArray(query)
    ? (query as readonly string[])
    : (query as SqlLike | null)?.strings
  return Array.isArray(strings) && strings.join("?").includes(ADMISSION_SQL)
}

type MembershipMock = {
  findFirst?: (args: unknown) => unknown
}

export function withFinanceAdmission<T>(tx: T): T {
  const target = tx as unknown as {
    $queryRaw?: (query: unknown, ...values: unknown[]) => unknown
    membership?: MembershipMock
  }
  const original = target.$queryRaw
  target.$queryRaw = async (query: unknown, ...values: unknown[]) => {
    if (!isFinanceAdmissionQuery(query))
      return original ? original.call(target, query, ...values) : []
    const bound = Array.isArray(query)
      ? values
      : ((query as SqlLike).values ?? [])
    const [tenantId, userId] = bound as [string, string]
    const membership = (await target.membership?.findFirst?.({
      where: {
        tenantId,
        userId,
        status: "ACTIVE",
        role: { in: ["OWNER", "ADMIN"] },
      },
      select: {
        tenant: {
          select: {
            id: true,
            currencyCode: true,
            timezone: true,
            isActive: true,
          },
        },
      },
    })) as {
      tenant?: Partial<{
        id: string
        currencyCode: string
        timezone: string
        isActive: boolean
      }>
    } | null
    if (!membership?.tenant) return []
    return [
      {
        id: membership.tenant.id ?? tenantId,
        currencyCode: membership.tenant.currencyCode ?? "NGN",
        timezone: membership.tenant.timezone ?? "Africa/Lagos",
        isActive: membership.tenant.isActive ?? false,
        role: "OWNER",
        status: "ACTIVE",
      },
    ]
  }
  return tx
}
