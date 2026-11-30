import UIKit
import UniformTypeIdentifiers

final class SharedDocumentViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    let spinner = UIActivityIndicatorView(style: .large)
    spinner.translatesAutoresizingMaskIntoConstraints = false
    spinner.accessibilityLabel = "Preparing shared document"
    view.addSubview(spinner)
    NSLayoutConstraint.activate([
      spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
    spinner.startAnimating()

    let identifiers = [UTType.pdf.identifier, UTType.jpeg.identifier, UTType.png.identifier, UTType.webP.identifier]
    let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
    let attachments = items.flatMap { $0.attachments ?? [] }
    let matches = attachments.compactMap { provider in
      identifiers.first(where: provider.hasItemConformingToTypeIdentifier).map { (provider, $0) }
    }
    // Safari and Mail add the page or message link as a separate item beside
    // the file, so only count supported files. More than one is still refused.
    guard matches.count == 1, let (provider, identifier) = matches.first else {
      showResult(saved: false)
      return
    }

    provider.loadFileRepresentation(forTypeIdentifier: identifier) { url, _ in
      let saved = url.map { (try? SharedDocumentFile.stage($0, name: provider.suggestedName ?? $0.lastPathComponent)) != nil } ?? false
      DispatchQueue.main.async { self.showResult(saved: saved) }
    }
  }

  private func showResult(saved: Bool) {
    let alert = UIAlertController(
      title: saved ? "Document ready" : "Couldn’t import document",
      message: saved
        ? "Open EwaTrade to choose what to use this document for."
        : "Share one readable JPG, PNG, WebP or PDF up to 10 MB.",
      preferredStyle: .alert
    )
    alert.addAction(UIAlertAction(title: "Done", style: .default) { _ in
      self.extensionContext?.completeRequest(returningItems: nil)
    })
    if view.window != nil {
      present(alert, animated: true)
    } else {
      pendingAlert = alert
    }
  }

  private var pendingAlert: UIAlertController?

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    if let alert = pendingAlert {
      pendingAlert = nil
      present(alert, animated: true)
    }
  }
}
