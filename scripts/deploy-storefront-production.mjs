import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { parseVercelDeploymentOutput } from "./release-vercel-deployment-output.mjs"

const root = fileURLToPath(new URL("../", import.meta.url))
const projectId = "prj_TyMj7dDShzxw0qIRgRjFXoXV0UNU"
const orgId = "team_BV5rgKHJH4fMyFL1YfscZIZK"
const projectName = "ewatrade-storefront"
const sha = process.env.RELEASE_SHA
function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
}
if (
  process.env.RELEASE_ENV !== "production" ||
  !/^[a-f0-9]{40}$/.test(sha ?? "") ||
  git("rev-parse", "HEAD") !== sha ||
  git("status", "--porcelain") ||
  git("rev-parse", "origin/main") !== sha
) {
  throw new Error(
    "Storefront requires the clean pushed Production release SHA.",
  )
}

const stage = mkdtempSync(join(tmpdir(), "ewatrade-storefront-prod-"))
function vercel(...args) {
  return execFileSync("vercel", [...args, "--scope", "ishaqyusufs-projects"], {
    cwd: stage,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, VERCEL_ORG_ID: orgId, VERCEL_PROJECT_ID: projectId },
  })
}
function inspect(path) {
  return JSON.parse(vercel("api", path, "--raw"))
}
try {
  const project = inspect(`/v9/projects/${projectId}`)
  if (
    project.id !== projectId ||
    project.accountId !== orgId ||
    project.name !== projectName ||
    project.rootDirectory !== "apps/storefront" ||
    project.link
  )
    throw new Error("Unexpected Production Storefront target.")
  // Export tracked build inputs only. Never pull hosted secrets into the stage.
  const archive = join(stage, "source.tar")
  execFileSync(
    "git",
    [
      "archive",
      "-o",
      archive,
      sha,
      "apps/storefront",
      "apps/api",
      "packages",
      "scripts",
      "patches",
      "package.json",
      "bun.lock",
      "tsconfig.json",
    ],
    { cwd: root },
  )
  execFileSync("tar", ["-xf", archive], { cwd: stage })
  rmSync(archive)
  mkdirSync(join(stage, ".vercel"))
  writeFileSync(
    join(stage, ".vercel/project.json"),
    JSON.stringify({ projectId, orgId, projectName }),
  )
  const result = parseVercelDeploymentOutput(
    vercel(
      "deploy",
      "--project",
      projectId,
      "--prod",
      "--skip-domain",
      "--meta",
      `githubCommitSha=${sha}`,
      "--yes",
      "--format=json",
    ),
  )
  const url = new URL(
    result.url.startsWith("https://") ? result.url : `https://${result.url}`,
  )
  if (!/^[a-z0-9-]+\.vercel\.app$/.test(url.hostname))
    throw new Error("Unexpected deployment host.")
  const deployment = inspect(`/v13/deployments/${url.hostname}`)
  if (
    deployment.id !== result.id ||
    deployment.projectId !== projectId ||
    deployment.target !== "production" ||
    deployment.readyState !== "READY" ||
    deployment.meta?.githubCommitSha !== sha ||
    !/^dpl_[a-zA-Z0-9]+$/.test(deployment.id)
  )
    throw new Error("Storefront candidate mismatch.")
  console.log("Verified Storefront candidate", deployment.id)
  vercel("promote", deployment.id, "--yes")
  const live = inspect("/v13/deployments/chat.ewatrade.com")
  if (live.id !== deployment.id)
    throw new Error("Check Storefront promotion before retrying.")
} finally {
  rmSync(stage, { recursive: true, force: true })
}
