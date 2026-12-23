#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { readEnvironmentFile } from "./environment-profile.mjs"
import { parseVercelDeploymentOutput } from "./release-vercel-deployment-output.mjs"
import {
  STOREFRONT_PREVIEW,
  assertMobileChatPreview,
  assertStorefrontPreviewAlias,
  assertStorefrontPreviewAsset,
  assertStorefrontPreviewDeployment,
  assertStorefrontPreviewMode,
  assertStorefrontPreviewProjectLink,
  assertStorefrontPreviewSmoke,
  assertStorefrontPreviewSource,
  assertStorefrontPreviewUrl,
  storefrontPreviewAssetPath,
} from "./storefront-preview-guards.mjs"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const mode = process.argv[2]

if (mode === "--help" || mode === "-h") {
  console.log(
    "Usage: node scripts/deploy-storefront-preview.mjs --prepare-only|--verify-only|--deploy|--verify-deployment URL|--promote-existing URL\nDeploy and promote-existing require RELEASE_SHA matching clean committed HEAD. Read-only verification uses factory checks when RELEASE_SHA is supplied; otherwise it uses historical surface checks.",
  )
  process.exit(0)
}
assertStorefrontPreviewMode(process.argv.slice(2), process.env)

function run(command, args, cwd, step) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=14336" },
  })
  if (result.error || result.status !== 0)
    throw new Error(`${step} failed (exit ${result.status ?? "unknown"}).`)
  return result.stdout
}

function exactReleaseSource() {
  return assertStorefrontPreviewSource({
    expectedRevision: process.env.RELEASE_SHA,
    head: run("git", ["rev-parse", "HEAD"], root, "Storefront release source"),
    dirty: run(
      "git",
      ["status", "--porcelain", "--untracked-files=all"],
      root,
      "Storefront source cleanliness",
    ),
  })
}

function vercelJson(args, cwd, step) {
  const output = run("vercel", args, cwd, step)
  const start = output.indexOf("{")
  if (start < 0) throw new Error(`${step} returned no JSON.`)
  return JSON.parse(output.slice(start))
}

function inspect(url, cwd) {
  const deployment = vercelJson(
    ["inspect", url, "--format=json", "--scope", STOREFRONT_PREVIEW.scope],
    cwd,
    "Storefront Preview inspection",
  )
  if (!/^dpl_[A-Za-z0-9]+$/.test(deployment.id ?? ""))
    throw new Error("Storefront Preview inspection returned no deployment ID.")
  // `vercel inspect --format=json` omits projectId. Recheck the same deployment
  // through Vercel's read-only API before trusting its project identity.
  const identity = vercelJson(
    [
      "api",
      `/v13/deployments/${deployment.id}`,
      "--scope",
      STOREFRONT_PREVIEW.scope,
      "--raw",
    ],
    cwd,
    "Storefront Preview project identity",
  )
  if (
    identity.id !== deployment.id ||
    identity.name !== deployment.name ||
    identity.readyState !== deployment.readyState
  )
    throw new Error("Storefront Preview identity sources disagree.")
  return { ...deployment, projectId: identity.projectId, meta: identity.meta }
}

function protectedGet(route, deployment, cwd, headers = false) {
  return run(
    "vercel",
    [
      "curl",
      route,
      "--deployment",
      deployment,
      "--",
      "--silent",
      "--show-error",
      ...(headers ? ["--include"] : []),
    ],
    cwd,
    "Protected Storefront Preview request",
  )
}

function verify(url, cwd, expectedRevision) {
  const deployment = inspect(url, cwd)
  const id = assertStorefrontPreviewDeployment(deployment, expectedRevision)
  const rootResponse = protectedGet("/", url, cwd, true)
  const legal = JSON.parse(
    protectedGet(
      "/api/store-conversations/account/legal-publication",
      url,
      cwd,
    ),
  )
  const invalidTokenResponse = protectedGet(
    "/r/invalid-preview-safety-token",
    url,
    cwd,
    true,
  )
  const associationResponse = protectedGet(
    "/.well-known/apple-app-site-association",
    url,
    cwd,
    true,
  )
  const androidAssociationResponse = protectedGet(
    "/.well-known/assetlinks.json",
    url,
    cwd,
    true,
  )
  assertStorefrontPreviewSmoke({
    rootResponse,
    legal,
    invalidTokenResponse,
    associationResponse,
    androidAssociationResponse,
    rootMode:
      expectedRevision === undefined ? "historical" : "factory-unavailable",
    expectedSurface:
      url === `https://${STOREFRONT_PREVIEW.alias}`
        ? "customer-chat"
        : "storefront",
  })
  if (expectedRevision !== undefined) {
    assertStorefrontPreviewAsset(
      protectedGet(storefrontPreviewAssetPath(rootResponse), url, cwd, true),
    )
  }
  return id
}

function assertNoSecrets(stage) {
  const secretValues = []
  for (const profile of [".env.local", ".env.preview", ".env.production"]) {
    const variables = readEnvironmentFile(path.join(root, profile))
    for (const [key, value] of Object.entries(variables)) {
      if (
        /(?:DATABASE_URL|SECRET|TOKEN|PRIVATE_KEY|INTERNAL_API_KEY)/.test(
          key,
        ) &&
        value?.length >= 16
      )
        secretValues.push(value)
    }
  }
  const inspectFile = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".env"))
        throw new Error(
          "Storefront Preview stage contains an environment file.",
        )
      const target = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        inspectFile(target)
      } else if (
        entry.isFile() &&
        /\.(?:[cm]?[jt]sx?|json|md|ya?ml|css|txt)$/.test(entry.name)
      ) {
        const content = readFileSync(target, "utf8")
        if (secretValues.some((value) => content.includes(value)))
          throw new Error(
            "Storefront Preview stage contains a profile credential.",
          )
      }
    }
  }
  inspectFile(stage)
}

function verifyMobileAlias(cwd, id, revision) {
  const origin = `https://${STOREFRONT_PREVIEW.mobileAlias}`
  assertStorefrontPreviewAlias(inspect(origin, cwd), id, revision)
  assertMobileChatPreview(
    run(
      "curl",
      [
        "--disable",
        "--silent",
        "--show-error",
        "--include",
        "--max-time",
        "20",
        `${origin}/r/invalid-preview-safety-token`,
      ],
      cwd,
      "Public Preview chat request",
    ),
  )
}

function moveMobileAlias(url, cwd, id, revision) {
  run(
    "vercel",
    [
      "alias",
      "set",
      url,
      STOREFRONT_PREVIEW.mobileAlias,
      "--scope",
      STOREFRONT_PREVIEW.scope,
    ],
    cwd,
    "Preview mobile chat alias move",
  )
  verifyMobileAlias(cwd, id, revision)
}

/** Published Preview stores (`<slug>-qa.ewatrade.com` project domains) follow the new build. */
function moveQaStoreHosts(url, cwd) {
  const { domains = [] } = JSON.parse(
    run(
      "vercel",
      [
        "api",
        `/v9/projects/${STOREFRONT_PREVIEW.projectId}/domains?limit=100`,
        "--raw",
        "--scope",
        STOREFRONT_PREVIEW.scope,
      ],
      cwd,
      "Preview store host list",
    ),
  )
  const hosts = domains
    .map((domain) => domain.name)
    .filter((name) => /^[a-z0-9-]+-qa\.ewatrade\.com$/.test(name))
  for (const host of hosts)
    run(
      "vercel",
      ["alias", "set", url, host, "--scope", STOREFRONT_PREVIEW.scope],
      cwd,
      `Preview store host move (${host})`,
    )
  console.log(`Moved ${hosts.length} Preview store host(s) to the new build.`)
}

function prepareStage(stage) {
  for (const directory of [
    "apps/storefront",
    "apps/api",
    "packages",
    "scripts",
    "patches",
  ]) {
    mkdirSync(path.join(stage, directory), { recursive: true })
    run(
      "rsync",
      [
        "-a",
        "--exclude=node_modules",
        "--exclude=.next",
        "--exclude=.turbo",
        "--exclude=.vercel",
        "--exclude=.env*",
        "--exclude=.git",
        `${directory}/`,
        `${path.join(stage, directory)}/`,
      ],
      root,
      "Isolated Storefront Preview copy",
    )
  }
  for (const file of ["package.json", "bun.lock", "tsconfig.json"])
    copyFileSync(path.join(root, file), path.join(stage, file))
  const configPath = path.join(stage, "apps/storefront/next.config.ts")
  const config = readFileSync(configPath, "utf8")
  const marker = "const nextConfig: NextConfig = {"
  // The perf-budget build sets its own nested override (8-space indent); only
  // a top-level `typescript` key would clash with the one injected here.
  if (!config.includes(marker) || /^ {2}typescript:/m.test(config))
    throw new Error("Storefront build-only TypeScript override is ambiguous.")
  writeFileSync(
    configPath,
    config.replace(
      marker,
      `${marker}\n  typescript: { ignoreBuildErrors: true },`,
    ),
  )
  assertNoSecrets(stage)
  const linkDir = path.join(stage, ".vercel")
  mkdirSync(linkDir)
  const linkPath = path.join(linkDir, "project.json")
  writeFileSync(
    linkPath,
    JSON.stringify({
      projectId: STOREFRONT_PREVIEW.projectId,
      orgId: STOREFRONT_PREVIEW.orgId,
      projectName: STOREFRONT_PREVIEW.projectName,
    }),
  )
  assertStorefrontPreviewProjectLink(JSON.parse(readFileSync(linkPath, "utf8")))
}

if (
  mode === "--verify-only" ||
  mode === "--verify-deployment" ||
  mode === "--promote-existing"
) {
  const expectedRevision =
    mode === "--promote-existing"
      ? exactReleaseSource()
      : process.env.RELEASE_SHA
  const linked = mkdtempSync(path.join(tmpdir(), "ewatrade-storefront-verify-"))
  try {
    mkdirSync(path.join(linked, ".vercel"))
    writeFileSync(
      path.join(linked, ".vercel/project.json"),
      JSON.stringify({
        projectId: STOREFRONT_PREVIEW.projectId,
        orgId: STOREFRONT_PREVIEW.orgId,
        projectName: STOREFRONT_PREVIEW.projectName,
      }),
    )
    const url =
      mode === "--verify-only"
        ? `https://${STOREFRONT_PREVIEW.alias}`
        : assertStorefrontPreviewUrl(process.argv[3])
    const id = verify(url, linked, expectedRevision)
    if (mode === "--verify-only" && expectedRevision)
      verifyMobileAlias(linked, id, expectedRevision)
    if (mode === "--promote-existing") {
      exactReleaseSource()
      run(
        "vercel",
        [
          "alias",
          "set",
          url,
          STOREFRONT_PREVIEW.alias,
          "--scope",
          STOREFRONT_PREVIEW.scope,
        ],
        linked,
        "Storefront Preview alias move",
      )
      assertStorefrontPreviewAlias(
        inspect(`https://${STOREFRONT_PREVIEW.alias}`, linked),
        id,
        expectedRevision,
      )
      verify(`https://${STOREFRONT_PREVIEW.alias}`, linked, expectedRevision)
      moveMobileAlias(url, linked, id, expectedRevision)
      moveQaStoreHosts(url, linked)
      console.log(
        `Storefront Preview ${id} passed checks and serves the alias.`,
      )
    } else {
      console.log(`Protected Storefront Preview ${id} passed gated checks.`)
    }
  } finally {
    rmSync(linked, { recursive: true, force: true })
  }
} else {
  // Owner's pre-launch instruction: focused source checks, no heavy typecheck gate.
  // Vercel still performs the actual app artifact build.
  const expectedRevision = mode === "--deploy" ? exactReleaseSource() : null
  const stage = mkdtempSync(path.join(tmpdir(), "ewatrade-storefront-preview-"))
  try {
    prepareStage(stage)
    if (mode === "--prepare-only") {
      console.log(
        "Isolated Storefront Preview stage passed project and credential checks. No deployment made.",
      )
    } else {
      run(
        "vercel",
        [
          "pull",
          "--yes",
          "--environment=preview",
          "--cwd",
          stage,
          "--scope",
          STOREFRONT_PREVIEW.scope,
        ],
        root,
        "Preview settings pull",
      )
      assertStorefrontPreviewProjectLink(
        JSON.parse(
          readFileSync(path.join(stage, ".vercel/project.json"), "utf8"),
        ),
      )
      const previewEnvPath = path.join(stage, ".vercel/.env.preview.local")
      if (!existsSync(previewEnvPath))
        throw new Error("Pulled Preview environment is missing.")
      const previewEnv = readEnvironmentFile(previewEnvPath)
      if (previewEnv.APP_ENV !== "preview")
        throw new Error("Pulled Storefront environment is not Preview.")
      exactReleaseSource()
      const deployed = parseVercelDeploymentOutput(
        run(
          "vercel",
          [
            "deploy",
            stage,
            "--project",
            STOREFRONT_PREVIEW.projectId,
            "--target=preview",
            "--meta",
            `githubCommitSha=${expectedRevision}`,
            "--scope",
            STOREFRONT_PREVIEW.scope,
            "--yes",
            "--format=json",
          ],
          root,
          "Storefront Preview deployment",
        ),
      )
      const url = assertStorefrontPreviewUrl(
        deployed.url?.startsWith("https://")
          ? deployed.url
          : `https://${deployed.url ?? ""}`,
      )
      const id = verify(url, stage, expectedRevision)
      exactReleaseSource()
      run(
        "vercel",
        [
          "alias",
          "set",
          url,
          STOREFRONT_PREVIEW.alias,
          "--scope",
          STOREFRONT_PREVIEW.scope,
        ],
        stage,
        "Storefront Preview alias move",
      )
      assertStorefrontPreviewAlias(
        inspect(`https://${STOREFRONT_PREVIEW.alias}`, stage),
        id,
        expectedRevision,
      )
      verify(`https://${STOREFRONT_PREVIEW.alias}`, stage, expectedRevision)
      moveMobileAlias(url, stage, id, expectedRevision)
      moveQaStoreHosts(url, stage)
      console.log(
        `Storefront Preview ${id} passed checks and serves the alias.`,
      )
    }
  } finally {
    // Vercel pull may write Preview credentials. Remove the stage on every exit.
    rmSync(stage, { recursive: true, force: true })
  }
}
