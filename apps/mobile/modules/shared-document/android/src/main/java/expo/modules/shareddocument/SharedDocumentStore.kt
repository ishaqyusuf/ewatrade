package expo.modules.shareddocument

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.DataInputStream
import java.io.File
import java.util.UUID
import kotlin.math.roundToInt

internal object SharedDocumentStore {
  const val OPEN_ACTION = "expo.modules.shareddocument.OPEN"
  private const val MAX_BYTES = 10L * 1024 * 1024
  private const val MAX_PENDING = 4
  private const val LIFETIME_MS = 24 * 60 * 60 * 1000L
  private const val MAX_DIMENSION = 12_000
  private const val MAX_PIXELS = 40_000_000L

  private data class Format(val extension: String, val contentType: String)
  private val jpeg = Format("jpg", "image/jpeg")
  private val png = Format("png", "image/png")
  private val webp = Format("webp", "image/webp")
  private val pdf = Format("pdf", "application/pdf")

  @Synchronized
  fun save(context: Context, uri: Uri): Boolean = runCatching {
    val inbox = directory(context)
    sweep(inbox)
    require((inbox.listFiles()?.count { it.name.endsWith(".pending") } ?: 0) < MAX_PENDING)
    val id = UUID.randomUUID().toString()
    val staging = File(inbox, "$id.staging")
    check(staging.mkdir())
    try {
      val scratch = File(staging, "upload")
      val resolver = context.contentResolver
      requireNotNull(resolver.openInputStream(uri)).use { source ->
        scratch.outputStream().use { destination ->
          val buffer = ByteArray(64 * 1024)
          var total = 0L
          while (true) {
            val count = source.read(buffer)
            if (count == -1) break
            total += count
            require(total <= MAX_BYTES)
            destination.write(buffer, 0, count)
          }
          require(total > 0)
        }
      }
      val format = format(scratch)
      inspect(scratch, format)
      val displayName = runCatching {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
          ?.use { if (it.moveToFirst()) it.getString(0) else null }
      }.getOrNull()
      val content = File(staging, "content")
      check(content.mkdir() && scratch.renameTo(File(content, fileName(displayName, format))))
      check(staging.renameTo(File(inbox, "$id.pending")))
      true
    } finally {
      staging.deleteRecursively()
    }
  }.getOrDefault(false)

  @Synchronized
  fun claimNext(context: Context): Map<String, Any>? {
    val inbox = directory(context)
    sweep(inbox)
    val queued = inbox.listFiles().orEmpty()
      .filter { it.name.endsWith(".pending") }
      .sortedWith(compareBy({ it.lastModified() }, { it.name }))
    for (entry in queued) {
      val id = entry.name.removeSuffix(".pending")
      if (!validId(id)) continue
      val claimed = File(inbox, "$id.active")
      if (!entry.renameTo(claimed)) continue
      val result = runCatching {
        val file = contentFile(claimed)
        val format = format(file)
        mapOf(
          "id" to id, "uri" to Uri.fromFile(file).toString(),
          "fileName" to file.name, "contentType" to format.contentType,
          "size" to file.length(), "pageCount" to inspect(file, format)
        )
      }.getOrNull()
      if (result != null) return result
      claimed.deleteRecursively()
    }
    return null
  }

  @Synchronized
  fun renderPage(context: Context, id: String, page: Int): String {
    require(validId(id))
    val entry = File(directory(context), "$id.active")
    val file = contentFile(entry)
    require(format(file) == pdf)
    val thumbnail = File(entry, "preview-$page.png")
    if (thumbnail.isFile) return Uri.fromFile(thumbnail).toString()
    withPdf(file) { renderer ->
      require(page in 0 until renderer.pageCount)
      renderer.openPage(page).use { open ->
        val scale = 1440f / maxOf(open.width, open.height)
        val bitmap = Bitmap.createBitmap(
          (open.width * scale).roundToInt().coerceAtLeast(1),
          (open.height * scale).roundToInt().coerceAtLeast(1),
          Bitmap.Config.ARGB_8888
        )
        try {
          bitmap.eraseColor(Color.WHITE)
          open.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          val scratch = File(entry, "preview.tmp")
          try {
            scratch.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
            check(scratch.renameTo(thumbnail))
          } finally {
            scratch.delete()
          }
        } finally {
          bitmap.recycle()
        }
      }
    }
    entry.listFiles()?.filter { it.name.startsWith("preview-") && it != thumbnail }
      ?.forEach { it.delete() }
    return Uri.fromFile(thumbnail).toString()
  }

  @Synchronized
  fun discard(context: Context, id: String) {
    if (validId(id)) File(directory(context), "$id.active").deleteRecursively()
  }

  private fun directory(context: Context) = File(context.cacheDir, "shared-documents").apply { mkdirs() }

  private fun sweep(inbox: File) {
    val expired = System.currentTimeMillis() - LIFETIME_MS
    inbox.listFiles()?.filter { it.lastModified() < expired }?.forEach { it.deleteRecursively() }
  }

  private fun validId(id: String) = runCatching { UUID.fromString(id).toString() == id }.getOrDefault(false)

  private fun contentFile(entry: File) =
    requireNotNull(File(entry, "content").listFiles()?.singleOrNull()?.takeIf(File::isFile))

  private fun fileName(name: String?, format: Format): String {
    val stem = name?.substringBeforeLast('.')?.replace(Regex("[\\p{C}/\\\\:]"), "_")?.trim(' ', '.')
      ?.take(96)?.ifBlank { null } ?: "Shared document"
    return "$stem.${format.extension}"
  }

  private fun format(file: File): Format {
    require(file.length() in 1..MAX_BYTES)
    val header = ByteArray(minOf(12L, file.length()).toInt())
    DataInputStream(file.inputStream()).use { it.readFully(header) }
    return when {
      header.startsWith(0x25, 0x50, 0x44, 0x46, 0x2D) -> pdf
      header.startsWith(0xFF, 0xD8, 0xFF) -> jpeg
      header.startsWith(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) -> png
      header.size == 12 && String(header, 0, 4) == "RIFF" && String(header, 8, 4) == "WEBP" -> webp
      else -> error("Unsupported shared document")
    }
  }

  private fun inspect(file: File, format: Format): Int {
    if (format == pdf) return withPdf(file) { renderer ->
      renderer.pageCount.also { require(it in 1..100) }
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    require(options.outWidth in 1..MAX_DIMENSION && options.outHeight in 1..MAX_DIMENSION &&
      options.outWidth.toLong() * options.outHeight <= MAX_PIXELS)
    return 0
  }

  private fun <T> withPdf(file: File, read: (PdfRenderer) -> T): T {
    val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val renderer = try {
      PdfRenderer(descriptor)
    } catch (error: Exception) {
      descriptor.close()
      throw error
    }
    return renderer.use(read)
  }

  private fun ByteArray.startsWith(vararg prefix: Int) =
    size >= prefix.size && prefix.indices.all { this[it].toInt() and 0xff == prefix[it] }
}
