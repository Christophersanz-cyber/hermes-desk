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

    /**
     * "cortana" (the default from 1.2.0), "mybot" or "desktop". The first read after updating moves
     * a phone that never picked a colour set to Cortana, once. A pick in Settings is kept forever.
     */
    var themeColors: String
        get() {
            val stored = prefs.getString("themeColors", null)
            val migrated = prefs.getBoolean(THEME_MIGRATED_KEY, false)
            val chosen = prefs.getBoolean(THEME_CHOSEN_KEY, false)
            val next = themeColorsAfterMigration(stored, migrated, chosen)
            if (!migrated) prefs.edit().putString("themeColors", next).putBoolean(THEME_MIGRATED_KEY, true).apply()
            return next
        }
        set(value) {
            prefs.edit()
                .putString("themeColors", value)
                .putBoolean(THEME_CHOSEN_KEY, true)
                .putBoolean(THEME_MIGRATED_KEY, true)
                .apply()
        }

    var speakReplies: Boolean
        get() = prefs.getBoolean("speakReplies", true)
        set(value) { prefs.edit().putBoolean("speakReplies", value).apply() }

    /** Whether Elevate OS may use this phone's texts. Off until the owner turns it on in Settings. */
    var textsEnabled: Boolean
        get() = prefs.getBoolean("textsEnabled", false)
        set(value) { prefs.edit().putBoolean("textsEnabled", value).apply() }

    /** Show Elevation HFC workspace screens on this phone (off by default). */
    var elevationWorkspaceEnabled: Boolean
        get() = prefs.getBoolean("elevationWorkspaceEnabled", false)
        set(value) { prefs.edit().putBoolean("elevationWorkspaceEnabled", value).apply() }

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
        private const val THEME_MIGRATED_KEY = "themeColorsMigrated014"
        private const val THEME_CHOSEN_KEY = "themeColorsChosen"
        private const val EXTRA_PAIRINGS = "extraPairings"
    }
}
