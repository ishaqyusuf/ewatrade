import Foundation
import ImageIO
import PDFKit
import UIKit

enum SharedDocumentFile {
  static let maxBytes = 10 * 1024 * 1024
  private static let lifetime: TimeInterval = 24 * 60 * 60

  private enum Format: String {
    case jpg, png, webp, pdf
    var contentType: String {
      switch self {
      case .jpg: return "image/jpeg"
      case .png: return "image/png"
      case .webp: return "image/webp"
      case .pdf: return "application/pdf"
      }
    }
  }

  private static func invalid() -> CocoaError { CocoaError(.fileReadCorruptFile) }

  static func groupInbox() throws -> URL {
    let manager = FileManager.default
    guard let group = Bundle.main.object(forInfoDictionaryKey: "SharedDocumentGroup") as? String,
          let container = manager.containerURL(forSecurityApplicationGroupIdentifier: group) else {
      throw CocoaError(.fileWriteNoPermission)
    }
    return try inbox(container.appendingPathComponent("Library/Caches", isDirectory: true))
  }

  static func appInbox() throws -> URL {
    let cache = try FileManager.default.url(
      for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true
    )
    return try inbox(cache)
  }

  private static func inbox(_ cache: URL) throws -> URL {
    var url = cache.appendingPathComponent("shared-documents", isDirectory: true)
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try url.setResourceValues(values)
    return url
  }

  static func stage(_ source: URL, name: String?) throws {
    let manager = FileManager.default
    let directory = try groupInbox()
    let queued = try entries(in: directory)
    guard queued.filter({ $0.pathExtension == "pending" }).count < 4 else {
      throw CocoaError(.fileWriteOutOfSpace)
    }
    let id = UUID().uuidString.lowercased()
    let temp = directory.appendingPathComponent(id + ".staging", isDirectory: true)
    try manager.createDirectory(at: temp, withIntermediateDirectories: false)
    defer { try? manager.removeItem(at: temp) }
    let content = temp.appendingPathComponent("content", isDirectory: true)
    try manager.createDirectory(at: content, withIntermediateDirectories: false)
    let (bytes, format) = try read(source)
    let file = content.appendingPathComponent(fileName(name, format: format))
    try bytes.write(to: file, options: [.atomic, .completeFileProtection])
    _ = try inspect(file, format: format)
    try manager.moveItem(at: temp, to: directory.appendingPathComponent(id + ".pending"))
  }

  static func claimNext() throws -> [String: Any]? {
    let manager = FileManager.default
    let destination = try appInbox()
    _ = try entries(in: destination)
    let queued = try entries(in: groupInbox()).filter { $0.pathExtension == "pending" }
    for entry in queued {
      let id = entry.deletingPathExtension().lastPathComponent
      guard isID(id) else { continue }
      let scratch = destination.appendingPathComponent(id + ".staging")
      let active = destination.appendingPathComponent(id + ".active")
      do {
        if !manager.fileExists(atPath: active.path) {
          defer { try? manager.removeItem(at: scratch) }
          try manager.copyItem(at: entry, to: scratch)
          try manager.moveItem(at: scratch, to: active)
        }
        let content = try contentFile(active)
        let (preview, format) = try read(content)
        let pageCount = try inspect(content, format: format)
        try manager.removeItem(at: entry)
        return [
          "id": id, "uri": content.absoluteString, "fileName": content.lastPathComponent,
          "contentType": format.contentType, "size": preview.count, "pageCount": pageCount
        ]
      } catch {
        // Drop an unreadable share so it can't block newer ones behind it,
        // matching the Android inbox.
        try? manager.removeItem(at: active)
        try? manager.removeItem(at: entry)
        continue
      }
    }
    return nil
  }

  static func renderPage(id: String, page: Int) throws -> String {
    guard isID(id), page >= 0 else { throw invalid() }
    let active = try appInbox().appendingPathComponent(id + ".active")
    let file = try contentFile(active)
    guard file.pathExtension == "pdf" else { throw invalid() }
    let thumbnail = active.appendingPathComponent("preview-\(page).png")
    if FileManager.default.fileExists(atPath: thumbnail.path) { return thumbnail.absoluteString }
    guard let document = PDFDocument(url: file), !document.isLocked,
          let source = document.page(at: page) else { throw invalid() }
    let size = source.bounds(for: .cropBox).size
    let largest = max(size.width, size.height)
    guard largest.isFinite && largest > 0 else { throw invalid() }
    let target = CGSize(width: max(1, size.width * 1440 / largest), height: max(1, size.height * 1440 / largest))
    // PDFKit's thumbnail API scales in UIKit points. Draw at scale 1 to bound
    // raster memory regardless of device display density.
    let settings = UIGraphicsImageRendererFormat()
    settings.scale = 1
    settings.opaque = true
    let image = UIGraphicsImageRenderer(size: target, format: settings).image { render in
      let rect = CGRect(origin: .zero, size: target)
      UIColor.white.setFill()
      render.fill(rect)
      guard let ref = source.pageRef else { return }
      let context = render.cgContext
      context.translateBy(x: 0, y: target.height)
      context.scaleBy(x: 1, y: -1)
      context.concatenate(ref.getDrawingTransform(.cropBox, rect: rect, rotate: 0, preserveAspectRatio: true))
      context.drawPDFPage(ref)
    }
    guard let bytes = image.pngData() else { throw invalid() }
    try bytes.write(to: thumbnail, options: [.atomic, .completeFileProtection])
    let manager = FileManager.default
    let previews = try manager.contentsOfDirectory(at: active, includingPropertiesForKeys: nil)
    for old in previews where old.lastPathComponent.hasPrefix("preview-") && old != thumbnail {
      try? manager.removeItem(at: old)
    }
    return thumbnail.absoluteString
  }

  static func discard(_ id: String) throws {
    guard isID(id) else { return }
    let url = try appInbox().appendingPathComponent(id + ".active")
    if FileManager.default.fileExists(atPath: url.path) {
      try FileManager.default.removeItem(at: url)
    }
  }

  private static func entries(in directory: URL) throws -> [URL] {
    let manager = FileManager.default
    let keys: Set<URLResourceKey> = [.contentModificationDateKey]
    let contents = try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: Array(keys))
    let cutoff = Date().addingTimeInterval(-lifetime)
    return contents.compactMap { entry -> (URL, Date)? in
      guard let date = try? entry.resourceValues(forKeys: keys).contentModificationDate else { return nil }
      if date < cutoff {
        try? manager.removeItem(at: entry)
        return nil
      }
      return (entry, date)
    }.sorted { $0.1 < $1.1 }.map(\.0)
  }

  private static func isID(_ id: String) -> Bool {
    UUID(uuidString: id)?.uuidString.lowercased() == id
  }

  private static func contentFile(_ entry: URL) throws -> URL {
    let files = try FileManager.default.contentsOfDirectory(
      at: entry.appendingPathComponent("content"), includingPropertiesForKeys: nil
    )
    guard files.count == 1, let file = files.first else { throw invalid() }
    return file
  }

  private static func read(_ source: URL) throws -> (Data, Format) {
    let file = try FileHandle(forReadingFrom: source)
    defer { try? file.close() }
    var bytes = Data()
    while let chunk = try file.read(upToCount: 64 * 1024), !chunk.isEmpty {
      guard bytes.count + chunk.count <= maxBytes else { throw invalid() }
      bytes.append(chunk)
    }
    let header = [UInt8](bytes.prefix(12))
    if header.starts(with: [0x25, 0x50, 0x44, 0x46, 0x2D]) { return (bytes, .pdf) }
    if header.starts(with: [0xFF, 0xD8, 0xFF]) { return (bytes, .jpg) }
    if header.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) { return (bytes, .png) }
    if header.starts(with: Array("RIFF".utf8)), header.dropFirst(8).elementsEqual("WEBP".utf8) {
      return (bytes, .webp)
    }
    throw invalid()
  }

  private static func inspect(_ file: URL, format: Format) throws -> Int {
    if format == .pdf {
      guard let pdf = PDFDocument(url: file), !pdf.isLocked, (1...100).contains(pdf.pageCount) else {
        throw invalid()
      }
      return pdf.pageCount
    }
    guard let image = CGImageSourceCreateWithURL(file as CFURL, nil),
          let properties = CGImageSourceCopyPropertiesAtIndex(image, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int,
          (1...12_000).contains(width), (1...12_000).contains(height),
          width * height <= 40_000_000 else { throw invalid() }
    return 0
  }

  private static func fileName(_ name: String?, format: Format) -> String {
    let raw = ((name ?? "") as NSString).deletingPathExtension
    let forbidden = CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "/\\:"))
    let stem = String(raw.components(separatedBy: forbidden).joined(separator: "_")
      .trimmingCharacters(in: CharacterSet(charactersIn: " .")).prefix(96))
    return (stem.isEmpty ? "Shared document" : stem) + "." + format.rawValue
  }
}
