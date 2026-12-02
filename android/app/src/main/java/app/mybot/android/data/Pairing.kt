package app.mybot.android.data

const val DEFAULT_PORT = 18791
private val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toSet()

fun normalizePairingCode(value: String): String =
    value.uppercase().filter { it in alphabet }

fun formatPairingCode(value: String): String {
    val normal = normalizePairingCode(value)
    return if (normal.length == 8) "${normal.substring(0, 4)}-${normal.substring(4)}" else normal
}

data class PairingTarget(val baseUrl: String, val code: String?)

fun parsePairingInput(raw: String, typedCode: String = "", typedHost: String = ""): PairingTarget? {
    val trimmed = raw.trim()
    // A pasted http://host:18791/?pair=CODE URL is accepted in the address field, not only as a QR scan.
    val fromQr = parsePairingQr(trimmed) ?: parsePairingQr(typedHost.trim())
    if (fromQr != null) {
        val code = fromQr.code?.ifBlank { normalizePairingCode(typedCode) } ?: normalizePairingCode(typedCode)
        return fromQr.copy(code = code.ifBlank { null })
    }
    val host = typedHost.trim().ifBlank { trimmed }
    val base = normalizeBaseUrl(host) ?: return null
    val code = normalizePairingCode(typedCode)
    return PairingTarget(base, code.ifBlank { null })
}

fun parsePairingQr(value: String): PairingTarget? {
    val text = value.trim()
    if (text.isEmpty()) return null
    if (text.startsWith("mybot://", ignoreCase = true)) {
        val uri = runCatching { java.net.URI(text) }.getOrNull() ?: return null
        val query = uri.rawQuery ?: uri.query ?: return null
        val params = query.split("&").mapNotNull { part ->
            val i = part.indexOf("=")
            if (i <= 0) null else part.substring(0, i) to java.net.URLDecoder.decode(part.substring(i + 1), "UTF-8")
        }.toMap()
        val url = params["url"] ?: params["base"] ?: return null
        val base = normalizeBaseUrl(url) ?: return null
        val code = normalizePairingCode(params["code"] ?: params["pair"] ?: "")
        return PairingTarget(base, code.ifBlank { null })
    }
    val uri = runCatching { java.net.URI(text) }.getOrNull() ?: return null
    if (uri.scheme != "http" && uri.scheme != "https") return null
    if (uri.host.isNullOrBlank()) return null
    val params = (uri.rawQuery ?: "").split("&").mapNotNull { part ->
        val i = part.indexOf("=")
        if (i <= 0) null else part.substring(0, i) to java.net.URLDecoder.decode(part.substring(i + 1), "UTF-8")
    }.toMap()
    val path = uri.path ?: "/"
    val basePath = if (path.startsWith("/mybot")) "/mybot/" else "/"
    val portPart = if (uri.port > 0) ":${uri.port}" else if (uri.scheme == "http") ":$DEFAULT_PORT" else ""
    val base = "${uri.scheme}://${uri.host}$portPart$basePath"
    val code = normalizePairingCode(params["pair"] ?: params["code"] ?: "")
    return PairingTarget(normalizeBaseUrl(base)!!, code.ifBlank { null })
}

fun normalizeBaseUrl(value: String): String? {
    var text = value.trim()
    if (text.isEmpty()) return null
    if (!text.contains("://")) text = "http://$text"
    val uri = runCatching { java.net.URI(text) }.getOrNull() ?: return null
    if (uri.scheme != "http" && uri.scheme != "https") return null
    val host = uri.host ?: return null
    val port = when {
        uri.port > 0 -> uri.port
        uri.scheme == "http" -> DEFAULT_PORT
        else -> -1
    }
    if (port == 3847 || port == 8791) return null
    val path = uri.path.orEmpty()
    val suffix = if (path.startsWith("/mybot")) "/mybot/" else "/"
    val portPart = if (port > 0 && !((uri.scheme == "http" && port == 80) || (uri.scheme == "https" && port == 443))) ":$port" else ""
    return "${uri.scheme}://$host$portPart$suffix"
}
