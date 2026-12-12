package app.mybot.android.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONArray
import org.json.JSONObject

class SecureStore(context: Context) {
    private val prefs: SharedPreferences = openOrRecover(
        create = { createEncrypted(context) },
        recover = { resetSecureStore(context) },
    )

    private fun createEncrypted(context: Context): SharedPreferences {
        val master = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            context,
            STORE_NAME,
            master,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    private fun resetSecureStore(context: Context) {
        context.deleteSharedPreferences(STORE_NAME)
        runCatching {
            val keyStore = java.security.KeyStore.getInstance("AndroidKeyStore")
            keyStore.load(null)
            keyStore.deleteEntry(MasterKey.DEFAULT_MASTER_KEY_ALIAS)
        }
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

    /** "mybot" (default) or "desktop". */
    var themeColors: String
        get() = prefs.getString("themeColors", "mybot") ?: "mybot"
        set(value) { prefs.edit().putString("themeColors", value).apply() }

    var speakReplies: Boolean
        get() = prefs.getBoolean("speakReplies", true)
        set(value) { prefs.edit().putBoolean("speakReplies", value).apply() }

    /** Whether My Bot may use this phone's texts. Off until the owner turns it on in Settings. */
    var textsEnabled: Boolean
        get() = prefs.getBoolean("textsEnabled", false)
        set(value) { prefs.edit().putBoolean("textsEnabled", value).apply() }

    /** Wall clock of the last automatic or manual update check. 0 means never. */
    var lastUpdateCheckMs: Long
        get() = prefs.getLong("lastUpdateCheckMs", 0L)
        set(value) { prefs.edit().putLong("lastUpdateCheckMs", value).apply() }

    fun isPaired(): Boolean = !token.isNullOrBlank() && !baseUrl.isNullOrBlank()

    /**
     * Other computers this phone is already paired with, if any were stored.
     * The laptop in [baseUrl] stays primary. An empty list means there is no fallback.
     */
    fun extraPairings(): List<PairedHost> = parseExtraPairings(prefs.getString(EXTRA_PAIRINGS, null))

    /** Writes the backup list only. The laptop baseUrl and token stay as they are. */
    fun saveExtraPairings(hosts: List<PairedHost>) {
        val encoded = encodeExtraPairings(hosts)
        if (encoded == "[]") prefs.edit().remove(EXTRA_PAIRINGS).apply()
        else prefs.edit().putString(EXTRA_PAIRINGS, encoded).apply()
    }

    fun clearPairing() {
        // The laptop only. A backup computer stays until Remove backup.
        prefs.edit().remove("token").remove("baseUrl").apply()
    }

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
                        kind = obj.optString("kind").ifBlank { "chat" },
                        pageId = obj.optString("pageId"),
                        itemId = obj.optString("itemId"),
                        done = obj.optBoolean("done"),
                    )
                )
            }
        }
    }

    fun saveQueue(items: List<QueuedMessage>) {
        val array = JSONArray()
        items.forEach { item ->
            array.put(
                JSONObject()
                    .put("id", item.id)
                    .put("slug", item.slug)
                    .put("text", item.text)
                    .put("createdAt", item.createdAt)
                    .put("kind", item.kind)
                    .put("pageId", item.pageId)
                    .put("itemId", item.itemId)
                    .put("done", item.done),
            )
        }
        prefs.edit().putString("queue", array.toString()).apply()
    }

    companion object {
        private const val STORE_NAME = "mybot.secure"
        private const val EXTRA_PAIRINGS = "extraPairings"
    }
}
