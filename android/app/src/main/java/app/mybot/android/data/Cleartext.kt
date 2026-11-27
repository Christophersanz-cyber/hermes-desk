package app.mybot.android.data

import java.net.URI

class CleartextRefused(val host: String) : IllegalArgumentException(host)

/**
 * Android's network security XML can name hosts, not a CIDR. Tailscale CGNAT
 * (100.64.0.0/10) is therefore requested as a localhost alias and resolved back
 * to the tailnet address. Public hosts stay on HTTPS.
 */
fun isCgnat(host: String): Boolean {
    val parts = host.split('.')
    if (parts.size != 4) return false
    if (parts.any { it.length > 1 && it.startsWith('0') }) return false
    val nums = parts.map { it.toIntOrNull() ?: return false }
    if (nums.any { it !in 0..255 }) return false
    return nums[0] == 100 && nums[1] in 64..127
}

fun cleartextHostAllowed(host: String): Boolean {
    val name = host.trim().trimEnd('.').lowercase()
    if (name == "localhost" || name.endsWith(".localhost")) return true
    if (name == "127.0.0.1") return true
    if (name == "ts.net" || name.endsWith(".ts.net")) return true
    return isCgnat(name)
}

fun cgnatAlias(ip: String): String = "${ip.replace('.', '-')}.mybot.localhost"

fun cgnatFromAlias(host: String): String? {
    val match = Regex("""^(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})\.mybot\.localhost$""")
        .matchEntire(host.trim().trimEnd('.').lowercase())
        ?: return null
    val ip = match.groupValues.drop(1).joinToString(".")
    return if (isCgnat(ip)) ip else null
}

fun prepareRequestUrl(raw: String): String {
    val uri = try {
        URI(raw)
    } catch (_: Exception) {
        throw CleartextRefused(raw)
    }
    val scheme = uri.scheme?.lowercase() ?: throw CleartextRefused(raw)
    val host = uri.host?.trim()?.trimEnd('.')?.lowercase() ?: throw CleartextRefused(raw)
    if (scheme == "https") return raw
    if (scheme != "http" || !cleartextHostAllowed(host)) throw CleartextRefused(host)
    if (!isCgnat(host)) return raw
    val port = if (uri.port == -1) "" else ":${uri.port}"
    val path = uri.rawPath ?: ""
    val query = if (uri.rawQuery.isNullOrEmpty()) "" else "?${uri.rawQuery}"
    return "http://${cgnatAlias(host)}$port$path$query"
}
