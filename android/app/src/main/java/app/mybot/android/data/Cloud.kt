package app.mybot.android.data

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/** Redirect the Supabase Google sign-in returns to (docs/CLOUD_PLAN.md section 4.1). */
const val AUTH_REDIRECT = "app.mybot.android://auth-callback"

/** Exact text the cloud uses when a bot needs the laptop and it is off. */
const val LAPTOP_OFFLINE = "Laptop offline"

/** Which link the phone is using right now. */
enum class ActiveLink { Cloud, Tailscale, None }

fun ActiveLink.label(): String = when (this) {
    ActiveLink.Cloud -> "Cloud"
    ActiveLink.Tailscale -> "Laptop (Tailscale)"
    ActiveLink.None -> "None"
}

/** Cloud is tried first. Tailscale is used only when the cloud cannot be reached and a pairing exists. */
fun chooseLink(signedIn: Boolean, cloudReachable: Boolean, paired: Boolean, companionReachable: Boolean): ActiveLink = when {
    signedIn && cloudReachable -> ActiveLink.Cloud
    paired && companionReachable -> ActiveLink.Tailscale
    else -> ActiveLink.None
}

data class CloudConfig(val supabaseUrl: String, val supabaseAnonKey: String, val googleEnabled: Boolean, val version: String)

data class CloudSession(
    val accessToken: String,
    val refreshToken: String,
    val expiresAtMs: Long,
    val email: String,
)

data class LaptopState(val online: Boolean, val label: String?, val lastSeenAt: String?)

data class Connector(val id: String, val name: String, val connected: Boolean)

data class LinkCode(val code: String, val expiresAt: String)

/** PKCE helpers (RFC 7636, S256). */
object Pkce {
    private val random = SecureRandom()

    fun verifier(): String {
        val bytes = ByteArray(48)
        random.nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    fun challenge(verifier: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(digest)
    }
}

/** Supabase Google sign-in URL with PKCE. */
fun googleAuthorizeUrl(supabaseUrl: String, challenge: String): String {
    val base = supabaseUrl.trimEnd('/')
    val redirect = URLEncoder.encode(AUTH_REDIRECT, "UTF-8")
    return "$base/auth/v1/authorize?provider=google&redirect_to=$redirect&code_challenge=$challenge&code_challenge_method=s256"
}

/** Pulls `code` (or a plain error) out of app.mybot.android://auth-callback?code=... */
sealed class AuthCallback {
    data class Code(val code: String) : AuthCallback()
    data class Failed(val message: String) : AuthCallback()
}

fun parseAuthCallback(raw: String?): AuthCallback? {
    val text = raw?.trim().orEmpty()
    if (!text.startsWith(AUTH_REDIRECT)) return null
    val uri = runCatching { URI(text) }.getOrNull() ?: return null
    val params = mutableMapOf<String, String>()
    listOfNotNull(uri.rawQuery, uri.rawFragment).forEach { part ->
        part.split('&').forEach { pair ->
            val at = pair.indexOf('=')
            if (at > 0) {
                val key = URLDecoder.decode(pair.substring(0, at), "UTF-8")
                val value = URLDecoder.decode(pair.substring(at + 1), "UTF-8")
                params[key] = value
            }
        }
    }
    params["code"]?.takeIf { it.isNotBlank() && it.length < 400 }?.let { return AuthCallback.Code(it) }
    val error = params["error_description"] ?: params["error"]
    return AuthCallback.Failed(if (error.isNullOrBlank()) "Google sign-in did not finish." else "Google sign-in did not finish: ${error.take(160)}")
}

/** Only https is allowed for the cloud. Returns the origin without a trailing slash. */
fun normalizeCloudUrl(raw: String?): String? {
    val text = raw?.trim().orEmpty()
    if (text.isEmpty() || text.length > 300) return null
    val uri = runCatching { URI(if (text.contains("://")) text else "https://$text") }.getOrNull() ?: return null
    if (uri.scheme?.lowercase() != "https" || uri.host.isNullOrBlank() || uri.userInfo != null) return null
    val port = if (uri.port > 0) ":${uri.port}" else ""
    return "https://${uri.host.lowercase()}$port"
}

/** The session needs a refresh when it has less than a minute left. */
fun needsRefresh(session: CloudSession, nowMs: Long): Boolean = session.expiresAtMs - nowMs < 60_000

fun connectorLabel(connected: Boolean): String = if (connected) "Connected" else "Not connected"
