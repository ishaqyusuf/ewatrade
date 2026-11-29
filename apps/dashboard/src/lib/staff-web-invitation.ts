import { prisma } from "@ewatrade/db"
import { resolveRetailOpsStaffInviteToken } from "@ewatrade/db/staff-onboarding"

export async function getStaffWebInvitation(token: string) {
  const invite = await resolveRetailOpsStaffInviteToken(prisma, { token })
  if (!invite.membershipId) throw new Error("This invitation is unavailable.")
  const membership = await prisma.membership.findUnique({
    where: { id: invite.membershipId },
    select: {
      role: true,
      status: true,
      user: {
        select: {
          id: true,
          email: true,
          ageBand: true,
          name: true,
          emailVerified: true,
          // Only whether a password exists; never read the hash itself.
          accounts: {
            where: { providerId: "credential", password: { not: null } },
            select: { id: true },
            take: 1,
          },
        },
      },
      tenant: { select: { isActive: true } },
    },
  })
  if (
    !membership ||
    !membership.tenant.isActive ||
    membership.status !== "INVITED" ||
    membership.role !== invite.role ||
    membership.user.email.toLowerCase() !== invite.email.toLowerCase()
  )
    throw new Error(
      "This invitation is no longer available. Ask the business owner for a new link.",
    )
  const { accounts, emailVerified, ...user } = membership.user
  return {
    ...invite,
    user,
    // better-auth 1.7 drops the password of an unverified account when it
    // signs in with an email code, so those staff set a fresh one here.
    needsPassword: accounts.length === 0 || !emailVerified,
  }
}
