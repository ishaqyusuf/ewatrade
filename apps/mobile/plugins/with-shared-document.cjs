const fs = require("node:fs/promises")
const path = require("node:path")
const plist = require("@expo/plist").default
const {
  IOSConfig,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins")

const targetName = "SharedDocumentExtension"
const appGroups = "com.apple.security.application-groups"
const supportedTypes = [
  "com.adobe.pdf",
  "public.jpeg",
  "public.png",
  "org.webmproject.webp",
]
const activationRule = [
  "SUBQUERY(extensionItems, $item,",
  "SUBQUERY($item.attachments, $attachment,",
  supportedTypes
    .map(
      (type) =>
        `ANY $attachment.registeredTypeIdentifiers UTI-CONFORMS-TO "${type}"`,
    )
    .join(" OR "),
  ").@count == 1 AND $item.attachments.@count == 1).@count == 1",
].join(" ")

function addShareTarget(project, bundleIdentifier) {
  const existingId =
    project.findTargetKey(`"${targetName}"`) ??
    project.findTargetKey(targetName)
  const target = existingId
    ? {
        uuid: existingId,
        pbxNativeTarget: project.pbxNativeTargetSection()[existingId],
      }
    : project.addTarget(
        targetName,
        "app_extension",
        targetName,
        bundleIdentifier,
      )
  const { uuid, pbxNativeTarget } = target
  if (!project.pbxGroupByName(targetName)) {
    const mainGroup = project.getFirstProject().firstProject.mainGroup
    const group = project.addPbxGroup([], targetName, targetName)
    project.addToPbxGroup(group.uuid, mainGroup)
  }
  if (!project.buildPhase("Sources", uuid)) {
    project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", uuid)
  }
  if (!project.buildPhase("Resources", uuid)) {
    project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", uuid)
  }
  IOSConfig.XcodeUtils.addResourceFileToGroup({
    filepath: "PrivacyInfo.xcprivacy",
    groupName: targetName,
    isBuildFile: true,
    project,
    targetUuid: uuid,
  })
  for (const filepath of [
    "SharedDocumentViewController.swift",
    "SharedDocumentFile.swift",
  ]) {
    IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
      filepath,
      groupName: targetName,
      project,
      targetUuid: uuid,
    })
  }

  const objects = project.hash.project.objects
  const configs =
    objects.XCConfigurationList[pbxNativeTarget.buildConfigurationList]
      .buildConfigurations
  for (const { value } of configs) {
    Object.assign(objects.XCBuildConfiguration[value].buildSettings, {
      APPLICATION_EXTENSION_API_ONLY: "YES",
      CODE_SIGN_ENTITLEMENTS: `${targetName}/${targetName}.entitlements`,
      CODE_SIGN_STYLE: "Automatic",
      PRODUCT_BUNDLE_IDENTIFIER: `"${bundleIdentifier}"`,
      SDKROOT: "iphoneos",
      SWIFT_VERSION: "5.0",
      TARGETED_DEVICE_FAMILY: '"1,2"',
    })
  }
}

module.exports = function withSharedDocument(config) {
  const appId = config.ios?.bundleIdentifier
  if (!appId) return config
  const bundleIdentifier = `${appId}.shared-document`
  const group = `group.${appId}.shared-documents`
  config.extra ??= {}
  config.extra.eas ??= {}
  config.extra.eas.build ??= {}
  config.extra.eas.build.experimental ??= {}
  config.extra.eas.build.experimental.ios ??= {}
  const ios = config.extra.eas.build.experimental.ios
  ios.appExtensions ??= []
  const extensions = ios.appExtensions
  if (!extensions.some((extension) => extension.targetName === targetName)) {
    extensions.push({
      targetName,
      bundleIdentifier,
      entitlements: { [appGroups]: [group] },
    })
  }

  const entitlements = withEntitlementsPlist(config, (mod) => {
    const groups = mod.modResults[appGroups] ?? []
    mod.modResults[appGroups] = [...new Set([...groups, group])]
    return mod
  })
  const info = withInfoPlist(entitlements, (mod) => {
    mod.modResults.SharedDocumentGroup = group
    return mod
  })
  return withXcodeProject(info, async (mod) => {
    addShareTarget(mod.modResults, bundleIdentifier)
    const directory = path.join(mod.modRequest.platformProjectRoot, targetName)
    if (mod.modRequest.introspect) return mod
    await fs.mkdir(directory, { recursive: true })
    await Promise.all([
      fs.copyFile(
        path.join(
          __dirname,
          "shared-document",
          "SharedDocumentViewController.swift",
        ),
        path.join(directory, "SharedDocumentViewController.swift"),
      ),
      fs.copyFile(
        path.join(
          __dirname,
          "../modules/shared-document/ios/SharedDocumentFile.swift",
        ),
        path.join(directory, "SharedDocumentFile.swift"),
      ),
      fs.writeFile(
        path.join(directory, "PrivacyInfo.xcprivacy"),
        plist.build({
          NSPrivacyAccessedAPITypes: [
            {
              NSPrivacyAccessedAPIType:
                "NSPrivacyAccessedAPICategoryFileTimestamp",
              NSPrivacyAccessedAPITypeReasons: ["C617.1", "3B52.1"],
            },
          ],
        }),
      ),
      fs.writeFile(
        path.join(directory, `${targetName}.entitlements`),
        plist.build({ [appGroups]: [group] }),
      ),
      fs.writeFile(
        path.join(directory, `${targetName}-Info.plist`),
        plist.build({
          CFBundleDisplayName: mod.name,
          CFBundleExecutable: "$(EXECUTABLE_NAME)",
          CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
          CFBundleInfoDictionaryVersion: "6.0",
          CFBundleName: "$(PRODUCT_NAME)",
          CFBundlePackageType: "XPC!",
          CFBundleShortVersionString: mod.version,
          CFBundleVersion: IOSConfig.Version.getBuildNumber(mod),
          SharedDocumentGroup: group,
          NSExtension: {
            NSExtensionPointIdentifier: "com.apple.share-services",
            NSExtensionPrincipalClass:
              "$(PRODUCT_MODULE_NAME).SharedDocumentViewController",
            NSExtensionAttributes: {
              NSExtensionActivationRule: activationRule,
            },
          },
        }),
      ),
    ])
    return mod
  })
}
