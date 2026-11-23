import ExpoModulesCore

public class SharedDocumentModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SharedDocument")
    Events("onSharedDocument")

    AsyncFunction("claimNext") {
      try SharedDocumentFile.claimNext()
    }
    AsyncFunction("renderPage") { (id: String, page: Int) in
      try SharedDocumentFile.renderPage(id: id, page: page)
    }
    AsyncFunction("discard") { (id: String) in
      try SharedDocumentFile.discard(id)
    }
  }
}
