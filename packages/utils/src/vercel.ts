export type VercelAddDomainResult = { ok: true } | { ok: false; error: string }

const VERCEL_API_BASE = "https://api.vercel.com"

function readEnv(name: string) {
  return (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env?.[name]
}

/**
 * Register a custom domain with a Vercel project.
 * Requires VERCEL_API_TOKEN to be set in the environment.
 * Never throws — returns { ok: false, error } on any failure.
 */
export async function addVercelDomain(
  domain: string,
  projectId: string,
): Promise<VercelAddDomainResult> {
  const token = readEnv("VERCEL_API_TOKEN")
  const trimmedProjectId = projectId.trim()

  if (!token) {
    return { ok: false, error: "VERCEL_API_TOKEN is not set" }
  }

  if (!trimmedProjectId) {
    return { ok: false, error: "projectId is required" }
  }

  try {
    const response = await fetch(
      `${VERCEL_API_BASE}/v10/projects/${trimmedProjectId}/domains`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: domain }),
      },
    )

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: { message?: string }
      }
      return {
        ok: false,
        error: body?.error?.message ?? `Vercel API error: ${response.status}`,
      }
    }

    return { ok: true }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Unknown error adding domain to Vercel",
    }
  }
}

/**
 * Provision tenant-owned public/store-operation surfaces on Vercel.
 * The dashboard is a shared platform surface and is never tenant-provisioned.
 * Non-blocking — logs results but does not throw.
 */
export async function provisionTenantVercelDomains(params: {
  storefrontDomain: string
  posDomain: string
}): Promise<void> {
  const token = readEnv("VERCEL_API_TOKEN")?.trim()

  if (!token) {
    console.warn(
      "[vercel] VERCEL_API_TOKEN is not set; skipping tenant domain provisioning.",
    )
    return
  }

  const storefrontProjectId = readEnv("VERCEL_STOREFRONT_PROJECT_ID") ?? ""
  const posProjectId = readEnv("VERCEL_POS_PROJECT_ID") ?? ""
  const configuredDomains = [
    {
      surface: "storefront",
      domain: params.storefrontDomain,
      projectId: storefrontProjectId,
    },
    { surface: "pos", domain: params.posDomain, projectId: posProjectId },
  ].filter(({ projectId }) => projectId.trim().length > 0)

  const results = await Promise.allSettled(
    configuredDomains.map(({ domain, projectId }) =>
      addVercelDomain(domain, projectId),
    ),
  )

  for (const [index, result] of results.entries()) {
    const surface = configuredDomains[index]?.surface ?? "unknown"

    if (result.status === "rejected") {
      console.error(`[vercel] Failed to add ${surface} domain:`, result.reason)
    } else if (result.value.ok === false) {
      console.warn(
        `[vercel] Could not add ${surface} domain:`,
        result.value.error,
      )
    }
  }
}

/**
 * Hosted Preview only: attach a published `<slug>-qa` store host to the Preview
 * Storefront project and point it at the build its stable alias serves.
 * A project domain is exempt from Vercel's preview login wall; the alias picks
 * the deployment. Never throws — returns { ok: false, error } instead.
 */
export async function attachPreviewStorefrontHost(
  hostname: string,
): Promise<VercelAddDomainResult> {
  const token = readEnv("VERCEL_API_TOKEN")?.trim()
  const projectId = readEnv("VERCEL_STOREFRONT_PREVIEW_PROJECT_ID")?.trim()
  const stableAlias = readEnv("VERCEL_STOREFRONT_PREVIEW_ALIAS")?.trim()
  const teamId = readEnv("VERCEL_TEAM_ID")?.trim()
  if (!token || !projectId || !stableAlias)
    return {
      ok: false,
      error: "Preview Storefront Vercel settings are not set",
    }

  const url = (path: string) =>
    `${VERCEL_API_BASE}${path}${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ""}`
  const request = async (path: string, init?: RequestInit) => {
    const response = await fetch(url(path), {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    })
    const body = (await response.json().catch(() => ({}))) as {
      id?: string
      error?: { code?: string; message?: string }
    }
    return { response, body }
  }

  try {
    const domain = await request(
      `/v10/projects/${encodeURIComponent(projectId)}/domains`,
      { method: "POST", body: JSON.stringify({ name: hostname }) },
    )
    if (
      !domain.response.ok &&
      domain.body.error?.code !== "domain_already_in_use" &&
      domain.response.status !== 409
    )
      return {
        ok: false,
        error:
          domain.body.error?.message ??
          `Vercel API error: ${domain.response.status}`,
      }

    const current = await request(
      `/v13/deployments/${encodeURIComponent(stableAlias)}`,
    )
    if (!current.response.ok || !current.body.id)
      return { ok: false, error: "Preview Storefront deployment not found" }

    const aliasPath = `/v2/deployments/${encodeURIComponent(current.body.id)}/aliases`
    const aliasBody = JSON.stringify({ alias: hostname })
    let alias = await request(aliasPath, { method: "POST", body: aliasBody })
    // A just-added host has no certificate yet, so Vercel refuses the alias.
    // Issue one (about 10s) and alias again, as `vercel alias set` does.
    if (!alias.response.ok) {
      const cert = await request("/v8/certs", {
        method: "POST",
        body: JSON.stringify({ cns: [hostname] }),
      })
      if (cert.response.ok)
        alias = await request(aliasPath, { method: "POST", body: aliasBody })
    }
    return alias.response.ok
      ? { ok: true }
      : {
          ok: false,
          error:
            alias.body.error?.message ??
            `Vercel API error: ${alias.response.status}`,
        }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unknown Vercel error",
    }
  }
}
