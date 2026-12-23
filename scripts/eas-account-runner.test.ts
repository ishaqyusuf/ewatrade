import { afterEach, expect, test } from "bun:test"
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { validatePreviewMobileTarget } from "./eas-preview-mobile-target"

const runDirs: string[] = []

afterEach(async () => {
  await Promise.all(
    runDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  )
})

const exactBuildId = "00000000-0000-4000-8000-000000000001"
const reviewedCommit = "c".repeat(40)

for (const [
  expectedExitCode,
  platform,
  operation,
  mismatch,
  validationOnly,
  artifactOnly,
] of [
  [0, "android", "build", "preview_play_test"],
  [0, "android", "build", "preview_play_test_local"],
  [0, "android", "build", "preview_private_local", false, true],
  [1, "android", "build", "preview_missing_local", false, true],
  [1, "android", "build", "preview_corrupt_local", false, true],
  [1, "android", "build", "preview_play_test_local_output"],
  [1, "android", "build", "preview_play_test_local_submit"],
  [1, "android", "build", "preview_play_test", false, true],
  [1, "ios", "build", "preview_play_test"],
  [1, "android", "update", "preview_play_test"],
  [1, "android", "submit", "preview_play_test"],
  [1, "android", "build", "production_play_test"],
  [1, "android", "build", "preview_play_test_config"],
  [1, "android", "build", "preview_play_test_attachment"],
  [1, "android", "build", "preview_play_test_dirty"],
  [0, "android", "build", "preview", false, true],
  [1, "android", "build", "preview_attachment", false, true],
  [1, "android", "build", "preview_artifact_duplicate", false, true],
  [1, "android", "build", undefined, false, true],
  [1, "android", "build", "dev", false, true],
  [1, "ios", "build", "preview", false, true],
  [1, "android", "submit", "preview", false, true],
  [1, "android", "update", "preview", false, true],
  [0, "android", "build", undefined, true],
  [1, "android", "build", "api", true],
  [1, "android", "build", "dirty", true],
  [1, "android", "build", "dirty_after_login", true],
  [1, "android", "build", "attachment", true],
  [1, "android", "build", "auto_submit", true],
  [1, "android", "build", "validation_duplicate", true],
  [1, "ios", "build", undefined, true],
  [1, "android", "build", "preview", true],
  [1, "android", "build", "dev", true],
  [1, "android", "submit", undefined, true],
  [1, "android", "update", undefined, true],
  [0, "android", "build"],
  [23, "android", "build"],
  [0, "android", "build", "dev"],
  [1, "android", "build", "missing_expected_commit"],
  [1, "android", "build", "short_expected_commit"],
  [1, "android", "build", "duplicate_expected_commit"],
  [1, "android", "build", "profile_override"],
  [0, "android", "build", "validation_local", true],
  [1, "android", "build", "local_override"],
  [1, "android", "build", "auto_submit"],
  [1, "android", "build", "revision"],
  [1, "android", "build", "dirty"],
  [1, "android", "build", "dirty_after_login"],
  [1, "android", "build", "attachment"],
  [0, "android", "build", "preview"],
  [0, "ios", "build", "preview_simulator"],
  [0, "ios", "build", "preview_testflight"],
  [0, "ios", "submit", "preview_testflight"],
  [0, "ios", "update", "preview_testflight"],
  [0, "ios", "build", "production_testflight"],
  [0, "ios", "build", "production_testflight_urls"],
  [0, "ios", "submit", "production_testflight"],
  [1, "ios", "update", "production_testflight"],
  [1, "android", "build", "production_testflight"],
  [1, "ios", "build", "production_testflight_target"],
  [1, "ios", "build", "production_testflight_api"],
  [1, "ios", "build", "production_testflight_login"],
  [1, "ios", "build", "production_testflight_identity"],
  [1, "ios", "build", "production_testflight_dirty"],
  [1, "ios", "build", "production_testflight_after_login"],
  [1, "ios", "build", "production_testflight_attachment"],
  [1, "ios", "submit", "production_testflight_profile"],
  [1, "ios", "submit", "production_testflight_channel"],
  [1, "ios", "submit", "production_testflight_commit"],
  [1, "ios", "submit", "production_testflight_version"],
  [1, "android", "build", "preview_simulator"],
  [1, "ios", "build", "simulator_prod"],
  [1, "ios", "update", "preview_simulator_update"],
  [1, "android", "build", "preview_attachment"],
  [1, "android", "update", "attachment"],
  [1, "android", "update", "teen"],
  [0, "ios", "build"],
  [1, "ios", "build", "ios_identity"],
  [0, "android", "submit"],
  [1, "android", "submit", "attachment"],
  [1, "android", "submit", "version"],
  [1, "android", "submit", "commit"],
  [1, "android", "submit", "missing_commit"],
  [0, "ios", "submit"],
  [1, "ios", "submit"],
  [0, "android", "view"],
  [0, "android", "env-sync"],
  [0, "android", "env-legal-sync"],
  [0, "android", "env-analytics-sync"],
  [0, "android", "env-check"],
  [1, "android", "env-check", "attachment"],
  [0, "android", "update", "preview_quick"],
  [0, "ios", "update", "preview_quick"],
  [0, "all", "update", "preview_quick"],
  [1, "android", "update", "preview_quick_attachment"],
  [1, "android", "update", "preview_release_missing"],
  [0, "android", "update", "preview_reviewed"],
  [1, "android", "update", "preview_quick_override"],
  [0, "android", "update"],
  [0, "ios", "update"],
  [0, "all", "update"],
  [1, "android", "update", "revision"],
  [1, "android", "update", "dirty"],
  [1, "android", "update", "missing_expected_commit"],
  [1, "android", "update", "dirty_after_login"],
] as const) {
  test(`handles ${platform} ${operation} with expected exit ${expectedExitCode}${mismatch ? ` (${mismatch})` : ""}${validationOnly ? " (validation only)" : ""}${artifactOnly ? " (artifact only)" : ""} and isolates EAS authentication`, async () => {
    const root = await mkdtemp(path.join(tmpdir(), "ewatrade-eas-test-"))
    runDirs.push(root)
    const cli = path.join(root, "node_modules", "eas-cli")
    const fakeBin = path.join(root, "bin")
    const sharedHome = path.join(root, "shared-home")
    const capturePath = path.join(root, "capture.json")
    const preflightCapturePath = path.join(root, "preflight.txt")
    const authCapturePath = path.join(root, "auth.txt")
    const development = mismatch === "dev"
    const preview = mismatch?.startsWith("preview") ?? false
    const productionTestFlight =
      mismatch?.startsWith("production_testflight") ?? false
    const local = mismatch?.endsWith("_local") ?? false
    const playTest = mismatch?.includes("play_test") ?? false
    const quickPreview = mismatch?.startsWith("preview_quick") ?? false
    await mkdir(path.join(root, "scripts"), { recursive: true })
    await writeFile(
      path.join(root, "scripts", "eas-ios-simulator-artifact.ts"),
      await readFile(
        path.join(import.meta.dir, "eas-ios-simulator-artifact.ts"),
        "utf8",
      ),
    )
    await mkdir(path.join(root, "apps", "mobile", "scripts"), {
      recursive: true,
    })
    await writeFile(
      path.join(root, "apps", "mobile", "app.config.ts"),
      'export const UPDATE_VERSION = "2026.09.22"\n',
    )
    await writeFile(
      path.join(root, "apps", "mobile", "eas.json"),
      JSON.stringify({
        build: {
          "testflight-preview": { env: {} },
          "testflight-production": {
            env:
              mismatch === "production_testflight_urls"
                ? { EXPO_PUBLIC_API_URL: "https://profile-api.example.test" }
                : {},
          },
        },
      }),
    )
    await mkdir(path.join(cli, "bin"), { recursive: true })
    await mkdir(path.join(cli, "build", "user"), { recursive: true })
    await mkdir(fakeBin, { recursive: true })
    await mkdir(path.join(sharedHome, ".expo"), { recursive: true })
    await writeFile(
      path.join(root, ".env"),
      "EAS_EMAIL=test@example.test\nEAS_PASSWORD=fixture-password\n",
    )
    await writeFile(
      path.join(root, ".env.dev"),
      "EXPO_PUBLIC_API_URL=https://api-dev.example.test\n",
    )
    await writeFile(
      path.join(root, ".env.local"),
      "EXPO_PUBLIC_API_URL=https://wrong.local.test\nEXPO_PUBLIC_LOCAL_ONLY=must-not-leak\n",
    )
    await writeFile(
      path.join(root, ".env.preview"),
      "API_URL=https://api-preview.example.test\n",
    )
    await writeFile(
      path.join(root, ".env.production"),
      "API_URL=https://api.example.test\nEXPO_PUBLIC_API_URL=https://api.example.test\nEXPO_PUBLIC_LOGLY_ENABLED=false\nNEXT_PUBLIC_MARKETING_URL=https://ewatrade.com\n",
    )
    await writeFile(
      path.join(root, "apps", "mobile", ".env.preview"),
      "EXPO_PUBLIC_API_URL=https://api-preview.example.test\nEXPO_PUBLIC_LEGAL_ORIGIN=https://legal-preview.example.test\nEXPO_PUBLIC_BASE_URL=https://mobile-preview.example.test\nEXPO_PUBLIC_WEB_URL=https://web-preview.example.test\nEXPO_PUBLIC_CHAT_URL=https://chat-preview.example.test\n",
    )
    await writeFile(
      path.join(root, "apps", "mobile", ".env.production"),
      "EXPO_PUBLIC_LEGAL_ORIGIN=https://ewatrade.com\nEXPO_PUBLIC_API_URL=https://api.example.test\nEXPO_PUBLIC_BASE_URL=https://mobile.example.test\nEXPO_PUBLIC_WEB_URL=https://web.example.test\nEXPO_PUBLIC_CHAT_URL=https://chat.example.test\n",
    )
    await writeFile(
      path.join(sharedHome, ".expo", "state.json"),
      '{"auth":{"username":"other-app"}}\n',
    )
    const runner = await readFile(
      path.join(import.meta.dir, "eas-account-runner.ts"),
      "utf8",
    )
    // Substitute the digest only in the temporary CLI copy. Tests never
    // fetch a distribution or allow a runtime checksum override.
    await writeFile(
      path.join(root, "scripts", "eas-account-runner.ts"),
      local
        ? runner.replace(
            "bd71102213493060956ec229d946beee57158dbd89d0e62b91bca0fa2c5f3531",
            "f16d05ec6b29248d2c61adb1e9263f78e4f7bace1b955014a2d17872cfe4064d",
          )
        : runner,
    )
    if (local && mismatch !== "preview_missing_local") {
      const cache = path.join(root, ".scratch", "local-android")
      await mkdir(cache, { recursive: true })
      await writeFile(
        path.join(cache, "gradle-8.14.3-bin.zip"),
        mismatch === "preview_corrupt_local" ? "partial" : "fixture",
      )
    }
    await writeFile(
      path.join(root, "scripts", "eas-preview-mobile-target.ts"),
      await readFile(
        path.join(import.meta.dir, "eas-preview-mobile-target.ts"),
      ),
    )
    await writeFile(
      path.join(root, "scripts", "release-app-update.ts"),
      `import { writeFileSync } from "node:fs"; export async function assertPreviewPublisherReady() {} export async function runPreviewBuildAndPublish(input) { const result = await input.runJson(input.command); if (result.code === 0) writeFileSync(${JSON.stringify(path.join(root, "preview-publication.txt"))}, input.expectedCommit); return result.code; }\n`,
    )
    for (const [label, relativePath] of [
      ["play-preview", "scripts/check-play-preview.mjs"],
      ["testflight", "scripts/check-testflight-preview.mjs"],
      ["testflight-production", "scripts/check-testflight-production.mjs"],
      ["teen", "scripts/check-teen-release-readiness.mjs"],
      ["api", "apps/mobile/scripts/check-production-api-live.mjs"],
      ["legal", "scripts/check-production-legal-live.mjs"],
      ["billing", "scripts/check-store-billing-readiness.mjs"],
      ["ios-login", "scripts/check-ios-login-readiness.mjs"],
      ["ios-identity", "scripts/check-production-ios-identity.mjs"],
      ["attachment", "apps/mobile/scripts/check-expo-env-attachment.mjs"],
    ]) {
      await writeFile(
        path.join(root, relativePath),
        `import { appendFileSync, writeFileSync } from "node:fs"; appendFileSync(process.env.EAS_TEST_PREFLIGHT_CAPTURE, "${label}\\n"); if ("${label}" === "attachment") writeFileSync(process.env.EAS_TEST_PREFLIGHT_CAPTURE + ".environment", process.env.EXPO_ENV_ATTACHMENT_ONLY ?? "missing"); if ("${label}" === "attachment" && process.env.EAS_TEST_DIRTY_AFTER_ATTACHMENT === "1") writeFileSync("${path.join(root, "apps", "mobile", "app.config.ts")}", "changed after initial preflight\\n"); if (process.env.EAS_TEST_PREFLIGHT_FAIL === "${label}") process.exit(7);\n`,
      )
    }
    await writeFile(
      path.join(cli, "package.json"),
      '{"name":"eas-cli","type":"commonjs"}\n',
    )
    await writeFile(
      path.join(cli, "build", "user", "fetchSessionSecretAndUser.js"),
      'exports.fetchSessionSecretAndUserAsync = async () => { require("node:fs").writeFileSync(process.env.EAS_TEST_AUTH_CAPTURE, "login\\n"); return { sessionSecret: "fixture-secret", id: "fixture-id", username: "fixture-user" }; };\n',
    )
    const easBin = path.join(cli, "bin", "run")
    await writeFile(
      easBin,
      `#!/usr/bin/env bun\nconst fs = require("node:fs"); const path = require("node:path"); const state = JSON.parse(fs.readFileSync(path.join(process.env.HOME, ".expo", "state.json"), "utf8")); if (process.argv.includes("--local") && (process.env.EAS_PASSWORD || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.EAS_LOCAL_BUILD_PLUGIN_PATH || process.env.EXPO_NO_DOTENV !== "1")) process.exit(42); const gradleHome = process.env.GRADLE_USER_HOME;
if (process.argv.includes("--local") && fs.readFileSync(path.join(gradleHome, "wrapper/dists/gradle-8.14.3-bin/cv11ve7ro1n3o1j4so8xd9n66/gradle-8.14.3-bin.zip"),"utf8") !== "fixture") process.exit(43);
const gradleConfig = process.argv.includes("--local") ? fs.readFileSync(path.join(gradleHome, "gradle.properties"), "utf8") : undefined;
fs.writeFileSync(${JSON.stringify(capturePath)}, JSON.stringify({ gradleHome, gradleConfig, gradleOpts: process.env.GRADLE_OPTS, home: process.env.HOME, username: state.auth.username, args: process.argv.slice(2), apiUrl: process.env.EXPO_PUBLIC_API_URL, localOnly: process.env.EXPO_PUBLIC_LOCAL_ONLY, profile: process.env.APP_ENV, playTestFlag: process.env.ANDROID_PLAY_TEST })); if (process.argv.includes("build:view")) console.log(JSON.stringify({ id: process.argv.find((arg) => /^[0-9a-f]{8}-/.test(arg)), status: "FINISHED", platform: process.env.EAS_TEST_BUILD_PLATFORM, buildProfile: process.env.EAS_TEST_BUILD_PROFILE || (process.env.IOS_TESTFLIGHT === "1" ? process.env.EAS_BUILD_PROFILE : "production"), distribution: "STORE", channel: process.env.EAS_TEST_BUILD_CHANNEL || (process.env.IOS_TESTFLIGHT === "1" ? process.env.EAS_BUILD_PROFILE : "production"), appBuildVersion: process.env.EAS_TEST_BUILD_VERSION, gitCommitHash: process.env.EAS_TEST_BUILD_COMMIT === "missing" ? undefined : process.env.EAS_TEST_BUILD_COMMIT, isForIosSimulator: false, project: { id: "532f9a55-f4f6-4d4e-b60b-ea6fa8807a3b", ownerAccount: { name: "cipron-startups" } }, artifacts: { buildUrl: "https://secret.example.test/artifact" } })); if (process.argv.includes("env:list")) console.log("EXPO_PUBLIC_API_URL=https://api.example.test\\nEXPO_PUBLIC_LEGAL_ORIGIN=https://ewatrade.com\\nEXPO_PUBLIC_LOGLY_ENABLED=false"); if (process.argv.includes("--local")) fs.writeFileSync(process.argv[process.argv.indexOf("--output")+1], "fixture"); process.exitCode = Number(process.env.EAS_TEST_EXIT_CODE ?? 0);\n`,
    )
    await chmod(easBin, 0o755)
    await symlink(easBin, path.join(fakeBin, "eas"))
    const gitBin = path.join(fakeBin, "git")
    await writeFile(
      gitBin,
      `#!/usr/bin/env bun\nconst fs = require("node:fs"); const args = process.argv.slice(2); if (args[0] === "rev-parse") process.stdout.write(process.env.EAS_TEST_GIT_REVISION_MISMATCH === "1" ? "${"d".repeat(40)}\\n" : "${"c".repeat(40)}\\n"); else if (args[0] === "status" && (process.env.EAS_TEST_GIT_DIRTY === "1" || fs.readFileSync("${path.join(root, "apps", "mobile", "app.config.ts")}", "utf8").includes("changed after initial preflight"))) process.stdout.write(" M apps/mobile/app.config.ts\\n");\n`,
    )
    await chmod(gitBin, 0o755)

    const proc = Bun.spawn({
      cmd: [
        "bun",
        "--env-file=/dev/null",
        path.join(root, "scripts", "eas-account-runner.ts"),
        operation,
        development ? "--dev" : preview ? "--preview" : "--prod",
        ...(playTest ? ["--android-play-test"] : []),
        ...(validationOnly ? ["--validation-only"] : []),
        ...(artifactOnly ? ["--artifact-only"] : []),
        ...(mismatch === "preview_artifact_duplicate"
          ? ["--artifact-only"]
          : []),
        ...(mismatch === "validation_duplicate" ? ["--validation-only"] : []),
        ...(platform !== "android" ? [`--platform=${platform}`] : []),
        ...((operation === "update" ||
          (operation === "build" && !development)) &&
        mismatch !== "missing_expected_commit" &&
        !quickPreview &&
        mismatch !== "preview_release_missing"
          ? [
              "--expected-commit",
              mismatch === "short_expected_commit"
                ? reviewedCommit.slice(0, 12)
                : reviewedCommit,
            ]
          : []),
        ...(mismatch === "preview_release_missing" ||
        mismatch === "preview_reviewed"
          ? ["--release-checks"]
          : []),
        ...(mismatch === "preview_quick_override"
          ? ["--channel=production"]
          : []),
        ...(mismatch === "duplicate_expected_commit"
          ? ["--expected-commit", reviewedCommit]
          : []),
        ...(mismatch === "profile_override"
          ? ["--profile", "development"]
          : []),
        ...(mismatch === "local_override" ||
        local ||
        mismatch?.includes("_local_")
          ? ["--local"]
          : []),
        ...(mismatch === "preview_play_test_local_output"
          ? ["--output", "wrong.aab"]
          : []),
        ...(mismatch === "preview_play_test_local_submit"
          ? ["--auto-submit"]
          : []),
        ...(mismatch?.includes("simulator") ? ["--ios-simulator"] : []),
        ...(mismatch === "preview_testflight" || productionTestFlight
          ? ["--ios-testflight"]
          : []),
        ...(mismatch === "auto_submit" ? ["--auto-submit"] : []),
        ...(operation === "submit" || operation === "view"
          ? ["--id", exactBuildId]
          : []),
        ...(operation === "submit"
          ? ["--expected-version", "21", "--expected-commit", reviewedCommit]
          : []),
        "--non-interactive",
      ],
      cwd: root,
      env: {
        ...process.env,
        HOME: sharedHome,
        PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ""}`,
        ...(local
          ? {
              GOOGLE_APPLICATION_CREDENTIALS: "fixture-private",
              EAS_LOCAL_BUILD_PLUGIN_PATH: "unexpected",
              GRADLE_USER_HOME: sharedHome,
              GRADLE_OPTS: "-Dorg.gradle.workers.max=99",
            }
          : {}),
        EAS_TEST_AUTH_CAPTURE: authCapturePath,
        EAS_TEST_PREFLIGHT_CAPTURE: preflightCapturePath,

        ...(mismatch === "preview"
          ? { ANDROID_PLAY_TEST: "1", EAS_BUILD_PROFILE: "play-preview" }
          : {}),
        EAS_TEST_PREFLIGHT_FAIL:
          mismatch === "preview_play_test_config"
            ? "play-preview"
            : mismatch === "preview_play_test_attachment"
              ? "attachment"
              : mismatch === "production_testflight_target"
                ? "testflight-production"
                : mismatch === "production_testflight_login"
                  ? "ios-login"
                  : mismatch === "production_testflight_identity"
                    ? "ios-identity"
                    : mismatch === "production_testflight_attachment"
                      ? "attachment"
                      : mismatch === "api" ||
                          mismatch === "production_testflight_api"
                        ? "api"
                        : validationOnly && mismatch === undefined
                          ? "teen"
                          : mismatch === "attachment" ||
                              mismatch === "preview_attachment" ||
                              mismatch === "preview_quick_attachment"
                            ? "attachment"
                            : mismatch === "teen"
                              ? "teen"
                              : mismatch === "ios_identity"
                                ? "ios-identity"
                                : expectedExitCode === 1 &&
                                    platform === "ios" &&
                                    mismatch === undefined
                                  ? "legal"
                                  : undefined,
        EAS_TEST_DIRTY_AFTER_ATTACHMENT:
          mismatch === "dirty_after_login" ||
          mismatch === "production_testflight_after_login"
            ? "1"
            : undefined,
        EAS_TEST_GIT_REVISION_MISMATCH:
          mismatch === "revision" ? "1" : undefined,
        EAS_TEST_GIT_DIRTY:
          mismatch === "preview_play_test_dirty" ||
          mismatch === "dirty" ||
          mismatch === "production_testflight_dirty" ||
          quickPreview
            ? "1"
            : undefined,
        EAS_TEST_GIT_REVISION: reviewedCommit,
        EAS_TEST_BUILD_PLATFORM: platform.toUpperCase(),
        EAS_TEST_BUILD_PROFILE:
          mismatch === "production_testflight_profile"
            ? "production"
            : undefined,
        EAS_TEST_BUILD_CHANNEL:
          mismatch === "production_testflight_channel"
            ? "production"
            : undefined,
        EAS_TEST_BUILD_VERSION:
          mismatch === "version" || mismatch === "production_testflight_version"
            ? "20"
            : "21",
        EAS_TEST_BUILD_COMMIT:
          mismatch === "commit" || mismatch === "production_testflight_commit"
            ? "d".repeat(40)
            : mismatch === "missing_commit"
              ? "missing"
              : reviewedCommit,
        EAS_TEST_EXIT_CODE: String(
          expectedExitCode === 1 ? 0 : expectedExitCode,
        ),
      },
      stdout: "pipe",
      stderr: "pipe",
    })
    const stdoutPromise = new Response(proc.stdout).text()
    const stderrPromise = new Response(proc.stderr).text()
    const exitCode = await proc.exited
    const stderr = await stderrPromise
    const stdout = await stdoutPromise
    if (local && expectedExitCode === 0)
      expect(stdout).toContain(
        "Local artifact SHA-256: f16d05ec6b29248d2c61adb1e9263f78e4f7bace1b955014a2d17872cfe4064d",
      )
    expect(exitCode, stderr).toBe(expectedExitCode)
    if (
      mismatch === "preview_missing_local" ||
      mismatch === "preview_corrupt_local"
    ) {
      expect(stderr).toContain(
        mismatch === "preview_missing_local"
          ? "Missing local Gradle ZIP"
          : "Local Gradle ZIP checksum mismatch",
      )
      await expect(readFile(capturePath)).rejects.toMatchObject({
        code: "ENOENT",
      })
      return
    }
    if (playTest) {
      await expect(
        readFile(path.join(root, "preview-publication.txt")),
      ).rejects.toMatchObject({ code: "ENOENT" })
      if (expectedExitCode === 1) {
        if (
          platform !== "android" ||
          operation !== "build" ||
          !preview ||
          mismatch?.includes("_local_") ||
          artifactOnly
        ) {
          for (const file of [
            capturePath,
            authCapturePath,
            preflightCapturePath,
          ])
            await expect(readFile(file)).rejects.toMatchObject({
              code: "ENOENT",
            })
        } else {
          expect(await readFile(preflightCapturePath, "utf8")).toBe(
            mismatch === "preview_play_test_attachment"
              ? "play-preview\nattachment\n"
              : "play-preview\n",
          )
          await expect(readFile(capturePath)).rejects.toMatchObject({
            code: "ENOENT",
          })
        }
        return
      }
    }
    if (productionTestFlight && expectedExitCode === 1) {
      if (platform !== "ios" || operation === "update") {
        expect(stderr).toContain("--ios-testflight requires")
        for (const file of [capturePath, authCapturePath, preflightCapturePath])
          await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" })
        return
      }
      const beforeLogin =
        "testflight-production\napi\nios-login\nios-identity\n"
      const expectedEvents =
        mismatch === "production_testflight_target"
          ? "testflight-production\n"
          : mismatch === "production_testflight_api"
            ? "testflight-production\napi\n"
            : mismatch === "production_testflight_login"
              ? "testflight-production\napi\nios-login\n"
              : mismatch === "production_testflight_dirty" ||
                  mismatch === "production_testflight_identity"
                ? beforeLogin
                : `${beforeLogin}attachment\n`
      expect(await readFile(preflightCapturePath, "utf8")).toBe(expectedEvents)
      if (operation === "submit") {
        const inspected = JSON.parse(await readFile(capturePath, "utf8"))
        expect(inspected.args).toEqual(["build:view", exactBuildId, "--json"])
        expect(stderr).toContain("EAS submission stopped")
      } else
        await expect(readFile(capturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      if (
        [
          "production_testflight_attachment",
          "production_testflight_after_login",
          "production_testflight_profile",
          "production_testflight_channel",
          "production_testflight_commit",
          "production_testflight_version",
        ].includes(mismatch ?? "")
      )
        expect(await readFile(authCapturePath, "utf8")).toBe("login\n")
      else
        await expect(readFile(authCapturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      return
    }
    if (
      artifactOnly &&
      (operation !== "build" ||
        platform !== "android" ||
        !preview ||
        mismatch === "preview_artifact_duplicate")
    ) {
      for (const file of [capturePath, authCapturePath, preflightCapturePath])
        await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" })
      return
    }
    if (
      validationOnly &&
      (operation !== "build" ||
        platform !== "android" ||
        preview ||
        development ||
        mismatch === "validation_duplicate")
    ) {
      expect(stderr).toContain("--validation-only is available only")
      for (const file of [capturePath, authCapturePath, preflightCapturePath])
        await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" })
      return
    }
    if (expectedExitCode === 1 && mismatch?.includes("simulator")) {
      for (const file of [capturePath, authCapturePath, preflightCapturePath])
        await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" })
      return
    }
    if (artifactOnly) {
      await expect(
        readFile(path.join(root, "preview-publication.txt")),
      ).rejects.toMatchObject({ code: "ENOENT" })
    } else if (operation === "build" && mismatch === "preview") {
      expect(
        await readFile(path.join(root, "preview-publication.txt"), "utf8"),
      ).toBe(reviewedCommit)
    }

    if (expectedExitCode === 1 && operation === "build") {
      const noPreflight = [
        "missing_expected_commit",
        "short_expected_commit",
        "duplicate_expected_commit",
        "profile_override",
        "local_override",
        "auto_submit",
      ].includes(mismatch ?? "")
      if (noPreflight) {
        await expect(readFile(preflightCapturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      } else {
        const ordinary = validationOnly
          ? "api\n"
          : preview
            ? ""
            : platform === "ios"
              ? "teen\napi\nlegal\nios-login\nios-identity\n"
              : "teen\napi\nlegal\n"
        const events =
          mismatch === "ios_identity" ||
          mismatch === "api" ||
          mismatch === "revision" ||
          mismatch === "dirty"
            ? ordinary
            : `${ordinary}attachment\n`
        expect(await readFile(preflightCapturePath, "utf8")).toBe(events)
      }
      await expect(readFile(capturePath)).rejects.toMatchObject({
        code: "ENOENT",
      })
      if (
        ["attachment", "preview_attachment", "dirty_after_login"].includes(
          mismatch ?? "",
        )
      )
        expect(await readFile(authCapturePath, "utf8")).toBe("login\n")
      else
        await expect(readFile(authCapturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      return
    }

    if (expectedExitCode === 1) {
      if (
        operation === "update" &&
        [
          "missing_expected_commit",
          "preview_release_missing",
          "preview_quick_override",
        ].includes(mismatch ?? "")
      ) {
        await expect(readFile(preflightCapturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
        await expect(readFile(capturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
        return
      }
      expect(await readFile(preflightCapturePath, "utf8")).toBe(
        operation === "env-check"
          ? "attachment\n"
          : preview
            ? "attachment\n"
            : operation === "update"
              ? mismatch === "teen"
                ? "teen\n"
                : mismatch === "attachment" || mismatch === "dirty_after_login"
                  ? "teen\napi\nlegal\nattachment\n"
                  : "teen\napi\nlegal\n"
              : mismatch === "attachment"
                ? "teen\napi\nlegal\nbilling\nattachment\n"
                : platform === "ios"
                  ? "teen\napi\nlegal\n"
                  : "teen\napi\nlegal\nbilling\nattachment\n",
      )
      if (operation === "update") {
        await expect(readFile(capturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      } else if (platform === "ios" || mismatch === "attachment") {
        await expect(readFile(capturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      } else {
        const inspected = JSON.parse(await readFile(capturePath, "utf8"))
        expect(inspected.args).toEqual(["build:view", exactBuildId, "--json"])
      }
      return
    }

    if (operation === "env-check") {
      expect(await readFile(preflightCapturePath, "utf8")).toBe("attachment\n")
      await expect(readFile(capturePath)).rejects.toMatchObject({
        code: "ENOENT",
      })
      expect(
        await readFile(path.join(sharedHome, ".expo", "state.json"), "utf8"),
      ).toBe('{"auth":{"username":"other-app"}}\n')
      return
    }

    if (productionTestFlight)
      expect(
        await readFile(`${preflightCapturePath}.environment`, "utf8"),
      ).toBe("production")
    const capture = JSON.parse(await readFile(capturePath, "utf8")) as {
      home: string
      username: string
      args: string[]
      apiUrl: string
      localOnly?: string
      profile: string
      playTestFlag?: string
      gradleHome?: string
      gradleConfig?: string
      gradleOpts?: string
    }
    if (local) {
      expect(capture.gradleHome).toBe(path.join(capture.home, ".gradle"))
      expect(capture.gradleOpts).toBeUndefined()
      expect(capture.gradleConfig?.trim().split("\n")).toEqual([
        "org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=2048m",
        "org.gradle.workers.max=3",
        "org.gradle.parallel=false",
        "org.gradle.daemon=false",
      ])
    } else {
      expect(capture.gradleHome).not.toBe(path.join(capture.home, ".gradle"))
    }
    expect(capture.home).not.toBe(sharedHome)
    expect(capture.username).toBe("fixture-user")
    expect(capture.apiUrl).toBe(
      mismatch === "production_testflight_urls"
        ? "https://profile-api.example.test"
        : development
          ? "https://api-dev.example.test"
          : preview
            ? "https://api-preview.example.test"
            : "https://api.example.test",
    )
    expect(capture.localOnly).toBeUndefined()
    expect(capture.playTestFlag).toBe(playTest ? "1" : undefined)
    expect(capture.profile).toBe(
      development ? "dev" : preview ? "preview" : "production",
    )
    expect(capture.args).toEqual(
      operation === "view"
        ? ["build:view", exactBuildId, "--json"]
        : operation === "env-sync" ||
            operation === "env-legal-sync" ||
            operation === "env-analytics-sync"
          ? [
              "env:list",
              "production",
              "--format",
              "short",
              "--scope",
              "project",
            ]
          : operation === "update" && mismatch === "preview_testflight"
            ? [
                "env:exec",
                "preview",
                "bun --env-file=/dev/null ../../scripts/publish-testflight-preview.ts",
                "--non-interactive",
              ]
            : operation === "update"
              ? [
                  "update",
                  "--platform",
                  platform,
                  "--channel",
                  preview ? "preview" : "production",
                  "--environment",
                  preview ? "preview" : "production",
                  "--message",
                  quickPreview
                    ? "Preview OTA update"
                    : `OTA update ${reviewedCommit.slice(0, 12)}`,
                  "--non-interactive",
                ]
              : [
                  operation,
                  "--platform",
                  platform,
                  "--profile",
                  development
                    ? "development"
                    : playTest
                      ? "play-preview"
                      : productionTestFlight
                        ? "testflight-production"
                        : mismatch === "preview_testflight"
                          ? "testflight-preview"
                          : mismatch === "preview_simulator"
                            ? "preview-simulator"
                            : preview
                              ? "preview"
                              : "production",
                  ...(operation === "submit" ? ["--id", exactBuildId] : []),
                  ...(local ? ["--local"] : []),
                  "--non-interactive",
                  ...(local
                    ? [
                        "--output",
                        expect.stringMatching(
                          new RegExp(
                            `/\\.scratch/local-android/${reviewedCommit}-[^/]+/${validationOnly ? "production-validation\\.aab" : playTest ? "play-preview\\.aab" : "preview\\.apk"}$`,
                          ),
                        ),
                      ]
                    : []),
                ],
    )
    if (operation === "submit") {
      expect(await readFile(preflightCapturePath, "utf8")).toBe(
        productionTestFlight
          ? "testflight-production\napi\nios-login\nios-identity\nattachment\n"
          : mismatch === "preview_testflight"
            ? "testflight\nattachment\n"
            : platform === "ios"
              ? "teen\napi\nlegal\nbilling\nios-login\nios-identity\nattachment\n"
              : "teen\napi\nlegal\nbilling\nattachment\n",
      )
    }
    if (operation === "build") {
      if (development)
        await expect(readFile(preflightCapturePath)).rejects.toMatchObject({
          code: "ENOENT",
        })
      else
        expect(await readFile(preflightCapturePath, "utf8")).toBe(
          `${playTest ? "play-preview\n" : productionTestFlight ? "testflight-production\napi\nios-login\nios-identity\n" : validationOnly ? "api\n" : mismatch === "preview_testflight" ? "testflight\n" : preview ? "" : platform === "ios" ? "teen\napi\nlegal\nios-login\nios-identity\n" : "teen\napi\nlegal\n"}attachment\n`,
        )
    }
    if (operation === "update") {
      expect(await readFile(preflightCapturePath, "utf8")).toBe(
        quickPreview
          ? "attachment\n"
          : `${mismatch === "preview_testflight" ? "testflight\n" : preview ? "" : platform === "ios" || platform === "all" ? "teen\napi\nlegal\nios-login\nios-identity\n" : "teen\napi\nlegal\n"}attachment\n`,
      )
      expect(
        await readFile(
          path.join(root, "apps", "mobile", "app.config.ts"),
          "utf8",
        ),
      ).toBe(`export const UPDATE_VERSION = "2026.09.22"\n`)
    }
    if (operation === "env-sync") {
      expect(await readFile(preflightCapturePath, "utf8")).toBe("api\n")
    }
    expect(
      await readFile(path.join(sharedHome, ".expo", "state.json"), "utf8"),
    ).toBe('{"auth":{"username":"other-app"}}\n')
    await expect(readFile(capture.home)).rejects.toMatchObject({
      code: "ENOENT",
    })
  })
}

test("preview mobile target rejects absent, production and malformed endpoints", () => {
  const good = {
    apiUrl: "https://api-preview.example.test",
    expectedApiUrl: "https://api-preview.example.test",
    legalOrigin: "https://legal-preview.example.test",
    productionApiUrl: "https://api.example.test",
    baseUrl: "https://web-preview.example.test",
    webUrl: "https://web-preview.example.test",
    chatUrl: "https://chat-preview.example.test",
    productionBaseUrl: "https://web.example.test",
    productionWebUrl: "https://web.example.test",
    productionChatUrl: "https://chat.example.test",
  }
  expect(() => validatePreviewMobileTarget(good)).not.toThrow()
  expect(() =>
    validatePreviewMobileTarget({ ...good, apiUrl: undefined }),
  ).toThrow("Preview mobile API must explicitly match")
  expect(() =>
    validatePreviewMobileTarget({ ...good, apiUrl: good.productionApiUrl }),
  ).toThrow("Preview mobile API must explicitly match")
  expect(() =>
    validatePreviewMobileTarget({ ...good, apiUrl: "http://localhost:3095" }),
  ).toThrow("Preview mobile API must explicitly match")
  expect(() =>
    validatePreviewMobileTarget({ ...good, productionApiUrl: undefined }),
  ).toThrow("Preview mobile API must explicitly match")
  expect(() =>
    validatePreviewMobileTarget({ ...good, legalOrigin: undefined }),
  ).toThrow("Preview mobile legal origin must be an explicit HTTPS origin")
  expect(() =>
    validatePreviewMobileTarget({ ...good, chatUrl: good.productionChatUrl }),
  ).toThrow("Preview mobile chat origin must be explicit HTTPS")
  expect(() =>
    validatePreviewMobileTarget({ ...good, webUrl: undefined }),
  ).toThrow("Preview mobile web origin must be explicit HTTPS")
})
