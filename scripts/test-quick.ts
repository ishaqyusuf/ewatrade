import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"

// Explicit, reviewed source-only smoke tests. Never discover/run arbitrary tests:
// many existing integration tests intentionally connect to databases/providers.
export const suites = {
  core: [
    "scripts/qa-workflow.test.ts",
    "scripts/qa-release.test.ts",
    "scripts/environment-profile.test.ts",
    "scripts/database-profile.test.ts",
  ],
  web: [
    "apps/dashboard/src/lib/inventory-quantity.test.ts",
    "apps/marketing/src/lib/signup-phone.test.ts",
    "apps/marketing/src/components/domains/domain-search-state.test.ts",
    "apps/storefront/src/lib/service-display.test.ts",
    "apps/storefront/src/lib/service-request-selection.test.ts",
    "apps/storefront/src/lib/storefront-request-result.test.ts",
    "apps/dashboard/src/components/storefront/storefront-preview-navigation.test.ts",
    "packages/storefront-contracts/src/resources.test.ts",
    "packages/storefront-contracts/src/features.test.ts",
    "packages/storefront-templates/src/shared-features.test.tsx",
    "packages/ai/src/storefront-design.test.ts",
    "packages/ai/src/storefront-content.test.ts",
    "packages/storefront-contracts/src/content.test.ts",
    "apps/dashboard/src/components/storefront/storefront-content-model.test.tsx",
    "packages/storefront-runtime/src/commerce/provider.test.tsx",
    "packages/storefront-runtime/src/features/features.test.tsx",
    "packages/storefront-runtime/src/links.test.ts",
    "packages/storefront-runtime/src/share.test.ts",
    "packages/storefront-templates/src/shared/enquiry-selection.test.ts",
    "packages/storefront-templates/src/shared/detail-history.test.ts",
    "packages/onboarding/src/lib/signup-chat.test.ts",
    "packages/storefront-components/src/contracts.test.ts",
    "packages/storefront-components/src/operations.test.ts",
    "packages/storefront-components/src/sdk.test.tsx",
    "packages/storefront-components/src/source-policy.test.ts",
  ],
  mobile: [
    "apps/mobile/src/lib/qa-runtime-identity.test.ts",
    "apps/mobile/src/lib/quantity.test.ts",
    "apps/mobile/src/lib/background-query-policy.test.ts",
    "apps/mobile/scripts/prepare-android-dev.test.ts",
  ],
  domain: [
    "packages/customer-messages/test/customer-messages.test.ts",
    "packages/order-receipts/src/statement.test.ts",
    "packages/private-media/src/tenant-object-erasure.test.ts",
    "packages/email/templates/manual-payment-report.test.ts",
    "packages/storefront-templates/src/updates.test.ts",
    "packages/notifications/src/business-events/template-updates.test.ts",
    "packages/jobs/src/handlers/storefront-template-update-email.test.ts",
    "packages/db/src/queries/storefront-template-updates.test.ts",
    "packages/utils/src/payment-alerts-view.test.ts",
    "packages/db/src/queries/manual-payment-alert-rules.test.ts",
    "packages/utils/src/payment-report-notification-policy.test.ts",
    "packages/oversight/src/payment-notifications.test.ts",
    "apps/oversight-api/src/index.test.ts",
    "packages/utils/src/finance-money.test.ts",
    "packages/utils/src/currency.test.ts",
    "packages/errors/src/error-system.test.ts",
    "packages/service-commerce/src/contracts.test.ts",
    "packages/jobs/src/schedule-policy.test.ts",
    "packages/communications/src/whatsapp-typing.test.ts",
    "apps/api/src/health-routes.test.ts",
    "packages/db/src/queries/public-storefront-listing.test.ts",
    "packages/db/src/queries/storefront-customer-scope.test.ts",
    "packages/ai/src/runtime-config.test.ts",
    "packages/events/src/policy.test.ts",
    "packages/events/src/storefront.test.ts",
    "packages/domain-search/src/client.test.ts",
    "packages/domain-search/src/handler.test.ts",
  ],
  // Standalone prototype outside the workspaces; nothing imports or deploys it.
  experiments: ["experiments/petrol-station/model.test.mjs"],
}
type Suite = keyof typeof suites
// Root manifests/config reach every workspace, not the standalone experiments.
const workspaceSuites: Suite[] = ["core", "web", "mobile", "domain"]
export type QuickOptions = {
  base?: string
  files?: string[]
  plan: boolean
  help: boolean
}
export const usage = `Usage: bun run test:quick [--base GIT_REF | --files PATH ...] [--plan]
Default: staged + unstaged + untracked files against HEAD.
--base checks the merge-base..HEAD plus current local changes; no fetch is run.
--plan prints the selected smoke tests without running checks.
Unsupported source areas fail visibly; extend the explicit mapping after review.
This fast source suite does not replace feature-specific types, integration or UI acceptance.`

export function parseQuickArgs(args: string[]): QuickOptions {
  const options: QuickOptions = { plan: false, help: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === "--plan") options.plan = true
    else if (arg === "--help" || arg === "-h") options.help = true
    else if (arg === "--base") {
      options.base = args[++i]
      if (!options.base || options.base.startsWith("-"))
        throw new Error("--base needs a Git ref")
    } else if (arg === "--files") {
      options.files = []
      while (args[i + 1] && !args[i + 1].startsWith("--"))
        options.files.push(args[++i])
      if (!options.files.length)
        throw new Error("--files needs at least one repository-relative path")
    } else throw new Error(`Unknown argument: ${arg}`)
  }
  if (options.base && options.files)
    throw new Error("Use --base or --files, not both")
  return options
}

export function normalizeQuickPaths(files: string[]) {
  return [
    ...new Set(
      files.map((file) => {
        if (
          !file ||
          file.startsWith("/") ||
          file.startsWith("-") ||
          file.includes("\\") ||
          file.split("/").includes("..") ||
          /[\0\r\n]/.test(file)
        )
          throw new Error(
            "Expected repository-relative file paths without traversal or control characters",
          )
        return file.replace(/^\.\//, "")
      }),
    ),
  ].sort()
}

export function selectQuickPlan(files: string[]) {
  const paths = normalizeQuickPaths(files)
  const groups = new Set<Suite>(["core"])
  const unknown: string[] = []
  for (const file of paths) {
    if (file.endsWith(".md") || /^(\.brain|docs|artifacts)\//.test(file))
      continue
    if (
      [
        "package.json",
        "bun.lock",
        "bun.lockb",
        "turbo.json",
        "biome.json",
        "qa.smoke.example.json",
        ".env.example",
        // Deploy-input filter shared by every Vercel project.
        ".vercelignore",
      ].includes(file) ||
      /^(release\.config\.|tooling\/)/.test(file) ||
      /^(apps|packages)\/[^/]+\/package\.json$/.test(file)
    ) {
      for (const group of workspaceSuites) groups.add(group)
    } else if (
      /^scripts\//.test(file) ||
      file === ".gitignore" ||
      file === ".github/workflows/fast-checks.yml" ||
      file === ".github/workflows/assistant-gate.yml" ||
      /^\.maestro\/.+\.yaml$/.test(file)
    )
      groups.add("core")
    else if (
      /^packages\/ai\/src\/storefront-(?:design|content)(?:\.test)?\.ts$/.test(
        file,
      ) ||
      /^apps\/(dashboard|marketing|storefront)\//.test(file) ||
      /^packages\/(onboarding|storefront-components|ui)\//.test(file)
    ) {
      groups.add("web")
      groups.add("domain")
    } else if (/^apps\/oversight-api\//.test(file)) {
      groups.add("domain")
    } else if (/^apps\/mobile\//.test(file) || file === ".easignore") {
      groups.add("mobile")
      groups.add("domain")
    } else if (
      /^(apps\/api|packages\/(ai|auth|db|assistant|events|communications|notifications|utils|payments|catalog|errors|email|jobs|domains|domain-search|oversight|customer-messages|order-receipts|private-media|service-commerce|storefront-runtime|storefront-contracts|storefront-templates))\//.test(
        file,
      )
    ) {
      groups.add("domain")
      // Shared contracts can affect every client; broaden the bounded smoke set.
      groups.add("web")
      groups.add("mobile")
    } else if (/^experiments\/petrol-station\//.test(file))
      groups.add("experiments")
    else unknown.push(file)
  }
  return {
    paths,
    groups: [...groups],
    tests: [...new Set([...groups].flatMap((group) => suites[group]))],
    unknown,
  }
}

export function readQuickChanges(root: string, base?: string) {
  function git(args: string[]) {
    const result = spawnSync("git", args, {
      cwd: root,
      encoding: "utf8",
      timeout: 10000,
    })
    if (result.status !== 0)
      throw new Error(
        "Cannot determine changed files. Verify the base ref exists locally; no checks were skipped.",
      )
    return result.stdout
  }
  const changed = git([
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    "HEAD",
    "--",
  ])
    .split("\0")
    .filter(Boolean)
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"])
    .split("\0")
    .filter(Boolean)
  if (base) {
    const commit = git(["rev-parse", "--verify", `${base}^{commit}`]).trim()
    const ancestor = git(["merge-base", commit, "HEAD"]).trim()
    changed.push(
      ...git([
        "diff",
        "--name-only",
        "--no-renames",
        "-z",
        ancestor,
        "HEAD",
        "--",
      ])
        .split("\0")
        .filter(Boolean),
    )
  }
  return normalizeQuickPaths([...changed, ...untracked])
}

export function quickEnvironment(seed: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // Do not forward developer credentials, opt-in RUN_* flags, or profile files.
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    EWATRADE_DATABASE_URL: "postgresql://unit-only@127.0.0.1:1/unused",
  }
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "TMPDIR",
    "TEMP",
    "SYSTEMROOT",
    "CI",
    "TERM",
  ])
    if (seed[key]) env[key] = seed[key]
  return env
}

export function runQuick(
  options: QuickOptions,
  root = resolve(import.meta.dir, ".."),
) {
  if (options.help) {
    console.log(usage)
    return 0
  }
  const plan = selectQuickPlan(
    options.files || readQuickChanges(root, options.base),
  )
  console.log(
    JSON.stringify(
      {
        ...plan,
        scope:
          "source smoke only; feature-specific verification remains required",
      },
      null,
      2,
    ),
  )
  if (plan.unknown.length) {
    console.error(
      "Unmapped changes need a reviewed test mapping; not reporting green.",
    )
    return 2
  }
  for (const test of plan.tests)
    if (!existsSync(resolve(root, test)))
      throw new Error(`Configured test is missing: ${test}`)
  if (options.plan) return 0
  const env = quickEnvironment(process.env)
  function run(label: string, command: string, args: string[]) {
    const started = Date.now()
    console.log(`\n${label}`)
    const result = spawnSync(command, args, {
      cwd: root,
      env,
      stdio: "inherit",
      timeout: 180000,
    })
    console.log(`${label}: ${((Date.now() - started) / 1000).toFixed(1)}s`)
    if (result.error || result.status !== 0)
      throw new Error(`${label} failed or timed out; inspect the output above.`)
  }
  run("QA tooling types", process.execPath, [
    "--env-file=/dev/null",
    "node_modules/typescript/bin/tsc",
    "--project",
    "scripts/tsconfig.qa.json",
  ])
  const lintFiles = plan.paths.filter(
    (file) =>
      /\.(ts|tsx|js|mjs|cjs|json|jsonc)$/.test(file) &&
      !/^(\.brain|artifacts)\//.test(file) &&
      existsSync(resolve(root, file)),
  )
  if (lintFiles.length)
    run("Changed-file Biome", resolve(root, "node_modules/.bin/biome"), [
      "check",
      "--files-ignore-unknown=true",
      "--no-errors-on-unmatched",
      "--",
      ...lintFiles,
    ])
  run("Focused source tests", process.execPath, [
    "--env-file=/dev/null",
    "test",
    ...plan.tests.map((file) => `./${file}`),
  ])
  console.log(
    "Fast checks passed. Existing assistant gates and change-specific acceptance remain separate.",
  )
  return 0
}

if (import.meta.main) {
  try {
    process.exitCode = runQuick(parseQuickArgs(process.argv.slice(2)))
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Quick checks failed.",
    )
    process.exitCode = 1
  }
}
