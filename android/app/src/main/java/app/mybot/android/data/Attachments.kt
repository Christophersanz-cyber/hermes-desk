package app.mybot.android.data

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

/** PDFs may be 12 MB. Every other kind stays at 4 MB, the same caps the desktop uses. */
const val ATTACHMENT_MAX_BYTES = 4_000_000L
const val PDF_MAX_BYTES = 12_000_000L
const val ATTACHMENT_MAX_COUNT = 8
const val ATTACHMENT_LIMIT_TEXT = "Elevate OS reads PDFs up to 12 MB and other attachments up to 4 MB."

fun attachmentByteLimit(name: String): Long = if (extensionOf(name) == "pdf") PDF_MAX_BYTES else ATTACHMENT_MAX_BYTES
const val ATTACHMENT_TYPE = "Elevate OS can attach a PDF, Word document, Excel sheet, text file, CSV, or photo."
const val ATTACHMENT_TOO_MANY = "Elevate OS can attach up to 8 files at a time."
const val ATTACHMENT_EMPTY = "That file is empty."
const val ATTACHMENT_UNREADABLE = "That file could not be read."
const val ATTACHMENT_OFFLINE = "The laptop is offline, so that file was not sent. Try again when Elevate OS on the laptop is on."

val ATTACHMENT_MIME = arrayOf(
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/plain",
    "text/csv",
    "text/comma-separated-values",
    "image/*",
)

private val ALLOWED = setOf("pdf", "docx", "txt", "csv", "xlsx", "png", "jpg", "jpeg", "gif", "webp", "heic", "heif")

/**
 * A file on a chat message. [served] is true when the computer will hand the file to this phone
 * (GET /api/attachment), which is the case for files Elevate OS stored itself: phone uploads and
 * files a bot made during a reply, such as an image from image_generate.
 */
data class ChatAttachment(val name: String, val bytes: Long = 0, val image: Boolean = false, val served: Boolean = false)

/** A file chosen on the phone, held until Send. base64 goes to the laptop and is not shown. */
data class PendingAttachment(
    val id: String,
    val name: String,
    val bytes: Long,
    val base64: String,
)

data class PickedAttachments(val files: List<PendingAttachment>, val error: String?)

fun attachmentTooLarge(name: String = ""): String {
    val clean = name.trim()
    val safe = clean.length in 1..80 && clean.all { it.isLetterOrDigit() || it in "._- ()" }
    return if (safe) "$clean is too large. $ATTACHMENT_LIMIT_TEXT" else "That file is too large. $ATTACHMENT_LIMIT_TEXT"
}

fun formatAttachmentSize(bytes: Long): String {
    if (bytes < 0) return "0 B"
    if (bytes < 1024) return "$bytes B"
    if (bytes < 1024 * 1024) {
        val kb = ((bytes + 512) / 1024).coerceAtLeast(1)
        return "$kb KB"
    }
    val mbTimes10 = ((bytes * 10) + (512 * 1024)) / (1024 * 1024)
    val whole = mbTimes10 / 10
    val frac = mbTimes10 % 10
    return if (whole >= 10) "$whole MB" else "$whole.$frac MB"
}

fun extensionOf(name: String): String {
    val leaf = name.substringAfterLast('/').substringAfterLast('\\')
    val dot = leaf.lastIndexOf('.')
    if (dot <= 0) return ""
    return leaf.substring(dot + 1).lowercase()
}

/** A display name the laptop will accept, or "" when the kind is not supported. */
fun attachmentFileName(display: String?, mime: String?): String {
    val raw = display?.substringAfterLast('/')?.substringAfterLast('\\')?.trim().orEmpty()
    val cleaned = raw.replace(Regex("[^\\w.\\- ()]+"), "_").trim().take(80)
    if (cleaned.equals(".env", ignoreCase = true) || cleaned.lowercase().endsWith(".env")) return ""
    val ext = extensionOf(cleaned)
    if (ext in ALLOWED && cleaned.isNotBlank() && !cleaned.lowercase().endsWith(".env")) return cleaned
    val fromMime = when (mime?.lowercase()) {
        "application/pdf" -> "pdf"
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" -> "docx"
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" -> "xlsx"
        "text/plain" -> "txt"
        "text/csv", "text/comma-separated-values" -> "csv"
        "image/png" -> "png"
        "image/gif" -> "gif"
        "image/webp" -> "webp"
        "image/heic", "image/heif" -> "heic"
        else -> if (mime?.startsWith("image/") == true) "jpg" else ""
    }
    if (fromMime.isEmpty()) return ""
    val stem = cleaned.substringBeforeLast('.', cleaned).trim('.').ifBlank { "photo" }.take(60)
    return "$stem.$fromMime"
}

fun parseAttachments(array: org.json.JSONArray?): List<ChatAttachment> {
    if (array == null) return emptyList()
    return buildList {
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            val name = item.optString("name").trim()
            if (name.isBlank()) continue
            add(
                ChatAttachment(
                    name = name,
                    bytes = item.optLong("bytes").coerceAtLeast(0),
                    image = item.optBoolean("image", isImageName(name)),
                    served = item.optBoolean("served"),
                ),
            )
        }
    }
}

fun newCameraUri(context: Context): Uri {
    val dir = File(context.cacheDir, "camera").apply { mkdirs() }
    val file = File(dir, "photo-${System.currentTimeMillis()}.jpg")
    return FileProvider.getUriForFile(context, "${context.packageName}.files", file)
}

fun readPickedAttachments(resolver: ContentResolver, uris: List<Uri>, already: Int): PickedAttachments {
    val room = ATTACHMENT_MAX_COUNT - already
    if (room <= 0) return PickedAttachments(emptyList(), ATTACHMENT_TOO_MANY)
    val files = mutableListOf<PendingAttachment>()
    var error: String? = null
    for (uri in uris) {
        if (files.size >= room) {
            error = error ?: ATTACHMENT_TOO_MANY
            break
        }
        when (val one = readOne(resolver, uri)) {
            is Pick.Ok -> files += one.file
            is Pick.Err -> if (error == null) error = one.message
        }
    }
    return PickedAttachments(files, error)
}

private sealed class Pick {
    class Ok(val file: PendingAttachment) : Pick()
    class Err(val message: String) : Pick()
}

private fun readOne(resolver: ContentResolver, uri: Uri): Pick {
    val meta = queryMeta(resolver, uri)
    val mime = runCatching { resolver.getType(uri) }.getOrNull()
    val name = attachmentFileName(meta.name, mime)
    if (name.isBlank()) return Pick.Err(ATTACHMENT_TYPE)
    if (meta.bytes > attachmentByteLimit(name)) return Pick.Err(attachmentTooLarge(name))
    val bytes = try {
        resolver.openInputStream(uri)?.use { input ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            var total = 0
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                if (total > attachmentByteLimit(name)) return Pick.Err(attachmentTooLarge(name))
                out.write(buf, 0, n)
            }
            out.toByteArray()
        }
    } catch (_: Exception) {
        null
    } ?: return Pick.Err(ATTACHMENT_UNREADABLE)
    if (bytes.isEmpty()) return Pick.Err(ATTACHMENT_EMPTY)
    val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
    return Pick.Ok(PendingAttachment(UUID.randomUUID().toString(), name, bytes.size.toLong(), encoded))
}

private data class Meta(val name: String, val bytes: Long)

private fun queryMeta(resolver: ContentResolver, uri: Uri): Meta {
    var name = ""
    var bytes = -1L
    runCatching {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIdx >= 0) name = cursor.getString(nameIdx).orEmpty()
                if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) bytes = cursor.getLong(sizeIdx)
            }
        }
    }
    return Meta(name, bytes)
}

/** The phone draws these kinds inline. HEIC is left to a viewer app, since older phones cannot decode it. */
private val INLINE_IMAGES = setOf("png", "jpg", "jpeg", "gif", "webp")

fun isImageName(name: String): Boolean = extensionOf(name) in INLINE_IMAGES

/** Largest file the phone downloads from the computer for a chat message. */
const val REPLY_FILE_MAX_BYTES: Long = 25_000_000

/** URL path for one attachment of one message. */
fun attachmentQuery(slug: String, messageId: String, index: Int): String {
    fun enc(value: String) = java.net.URLEncoder.encode(value, "UTF-8")
    return "/api/attachment?slug=${enc(slug)}&id=${enc(messageId)}&index=$index"
}

/** A file name that is safe to write in the phone's share folder, keeping the extension. */
fun shareFileName(name: String): String {
    val leaf = name.replace('\\', '/').substringAfterLast('/')
    val cleaned = leaf.replace(Regex("[^A-Za-z0-9._\\- ()]+"), "_").trimStart('.').trim()
    if (cleaned.isEmpty()) return "file"
    if (cleaned.length <= 80) return cleaned
    val ext = extensionOf(cleaned)
    return if (ext.isEmpty()) cleaned.take(80) else cleaned.take(79 - ext.length) + "." + ext
}

/** MIME type for a downloaded attachment, for the share sheet and viewer apps. */
fun attachmentMime(name: String): String = when (extensionOf(name)) {
    "png" -> "image/png"
    "jpg", "jpeg" -> "image/jpeg"
    "gif" -> "image/gif"
    "webp" -> "image/webp"
    "heic" -> "image/heic"
    "heif" -> "image/heif"
    "pdf" -> "application/pdf"
    "mp3" -> "audio/mpeg"
    "wav" -> "audio/wav"
    "ogg" -> "audio/ogg"
    "m4a" -> "audio/mp4"
    "mp4" -> "video/mp4"
    "webm" -> "video/webm"
    "mov" -> "video/quicktime"
    "csv" -> "text/csv"
    "txt" -> "text/plain"
    "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    else -> "application/octet-stream"
}
