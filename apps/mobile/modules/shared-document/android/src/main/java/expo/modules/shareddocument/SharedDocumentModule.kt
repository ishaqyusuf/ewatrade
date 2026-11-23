package expo.modules.shareddocument

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SharedDocumentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SharedDocument")
    Events("onSharedDocument")
    OnNewIntent { intent: Intent? ->
      if (intent?.action == SharedDocumentStore.OPEN_ACTION) sendEvent("onSharedDocument")
    }
    AsyncFunction("claimNext") {
      appContext.reactContext?.let(SharedDocumentStore::claimNext)
    }
    AsyncFunction("renderPage") { id: String, page: Int ->
      SharedDocumentStore.renderPage(requireNotNull(appContext.reactContext), id, page)
    }
    AsyncFunction("discard") { id: String ->
      appContext.reactContext?.let { SharedDocumentStore.discard(it, id) }
    }
  }
}
