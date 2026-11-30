type MobileProfile = {
  role?: string
  status?: string
} | null

export function normalizeMobileRole(role: string | undefined) {
  return role?.trim().toUpperCase() ?? ""
}

export function isSalesRepRole(role: string | undefined) {
  const normalizedRole = normalizeMobileRole(role)

  return normalizedRole === "CASHIER" || normalizedRole === "OPERATOR"
}

/** Counter header label: cashiers and sales reps share the counter layout. */
export function counterRoleLabel(role: string | undefined) {
  return normalizeMobileRole(role) === "CASHIER" ? "Cashier" : "Sales rep"
}

export function canManageMobileOperations(role: string | undefined) {
  const normalizedRole = normalizeMobileRole(role)
  return (
    normalizedRole === "OWNER" ||
    normalizedRole === "ADMIN" ||
    normalizedRole === "MANAGER"
  )
}

export function canManageMobileStock(
  role: string | undefined,
  mode?: "LEGACY" | "SCOPED",
) {
  return (
    canManageMobileOperations(role) ||
    (normalizeMobileRole(role) === "OPERATOR" && mode === "SCOPED")
  )
}

export function isInvitedStaffProfile(profile: MobileProfile) {
  const role = normalizeMobileRole(profile?.role)
  const status = profile?.status?.trim().toUpperCase()

  return (
    status === "INVITED" &&
    (role === "CASHIER" || role === "MANAGER" || role === "OPERATOR")
  )
}

export function getMobileRoleLabel(role: string | undefined) {
  const normalizedRole = normalizeMobileRole(role)

  if (normalizedRole === "CASHIER") return "Cashier"
  // Owners know Operators as sales reps; the stored role stays OPERATOR.
  if (normalizedRole === "OPERATOR") return "Sales rep"
  if (normalizedRole === "MANAGER") return "Manager"
  if (normalizedRole === "OWNER") return "Owner"

  return role ?? "Staff"
}

export function canEditMobileCatalog(
  profile: {
    role?: string
    staffAccessMode?: string
    catalogEditor?: boolean
  } | null,
) {
  return profile?.staffAccessMode === "SCOPED" &&
    !["OWNER", "ADMIN"].includes(normalizeMobileRole(profile?.role))
    ? profile.catalogEditor === true
    : canManageMobileOperations(profile?.role)
}

export function canManageMobileStaff(
  profile: { role?: string; staffAccessMode?: string } | null,
) {
  return (
    canManageMobileOperations(profile?.role) &&
    (profile?.staffAccessMode !== "SCOPED" ||
      ["OWNER", "ADMIN"].includes(normalizeMobileRole(profile?.role)))
  )
}
