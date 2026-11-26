package app.mybot.android.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONArray
import org.json.JSONObject

class SecureStore(context: Context) {
    private val prefs: SharedPreferences

    init {
        val master = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        prefs = EncryptedSharedPreferences.create(
            context,
            "mybot.secure",
            master,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    var baseUrl: String?
        get() = prefs.getString("baseUrl", null)
        set(value) { prefs.edit().putString("baseUrl", value).apply() }

    var token: String?
        get() = prefs.getString("token", null)
        set(value) { prefs.edit().putString("token", value).apply() }

    var voiceSpeed: Float
        get() = prefs.getFloat("voiceSpeed", 1.0f)
        set(value) { prefs.edit().putFloat("voiceSpeed", value.coerceIn(0.6f, 1.6f)).apply() }

    var speakReplies: Boolean
        get() = prefs.getBoolean("speakReplies", true)
        set(value) { prefs.edit().putBoolean("speakReplies", value).apply() }

    fun isPaired(): Boolean = !token.isNullOrBlank() && !baseUrl.isNullOrBlank()

    fun clearPairing() {
        prefs.edit().remove("token").remove("baseUrl").apply()
    }

    // My Bot Cloud (encrypted like the pairing token)

    var cloudUrl: String?
        get() = prefs.getString("cloudUrl", null)
        set(value) { prefs.edit().putString("cloudUrl", value).apply() }

    var cloudDeviceId: String?
        get() = prefs.getString("cloudDeviceId", null)
        set(value) { prefs.edit().putString("cloudDeviceId", value).apply() }

    /** Held only between opening the Google sign-in page and the auth-callback. */
    var pkceVerifier: String?
        get() = prefs.getString("pkceVerifier", null)
        set(value) { prefs.edit().putString("pkceVerifier", value).apply() }

    var cloudSession: CloudSession?
        get() {
            val access = prefs.getString("cloudAccess", null) ?: return null
            val refresh = prefs.getString("cloudRefresh", null) ?: return null
            return CloudSession(access, refresh, prefs.getLong("cloudExpiresAt", 0L), prefs.getString("cloudEmail", "") ?: "")
        }
        set(value) {
            val edit = prefs.edit()
            if (value == null) {
                edit.remove("cloudAccess").remove("cloudRefresh").remove("cloudExpiresAt").remove("cloudEmail")
            } else {
                edit.putString("cloudAccess", value.accessToken)
                    .putString("cloudRefresh", value.refreshToken)
                    .putLong("cloudExpiresAt", value.expiresAtMs)
                    .putString("cloudEmail", value.email)
            }
            edit.apply()
        }

    fun isSignedIn(): Boolean = cloudSession != null && !cloudUrl.isNullOrBlank()

    fun loadQueue(): List<QueuedMessage> {
        val raw = prefs.getString("queue", "[]") ?: "[]"
        val array = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        return buildList {
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                add(
                    QueuedMessage(
                        id = obj.optString("id"),
                        slug = obj.optString("slug"),
                        text = obj.optString("text"),
                        createdAt = obj.optLong("createdAt"),
                    )
                )
            }
        }
    }

    fun saveQueue(items: List<QueuedMessage>) {
        val array = JSONArray()
        items.forEach { item ->
            array.put(JSONObject().put("id", item.id).put("slug", item.slug).put("text", item.text).put("createdAt", item.createdAt))
        }
        prefs.edit().putString("queue", array.toString()).apply()
    }
}
