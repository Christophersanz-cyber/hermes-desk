package app.mybot.android.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * My Bot Cloud and Supabase Auth over plain HTTPS (docs/CLOUD_PLAN.md section 4).
 * Phone endpoints mirror the companion server, so chat, bots, and messages reuse
 * [CompanionClient] with the cloud address and the Supabase access token.
 * Nothing here logs requests or tokens.
 */
class CloudApi(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build(),
) {
    val chat = CompanionClient()

    suspend fun config(cloudUrl: String): CloudConfig = withContext(Dispatchers.IO) {
        val request = Request.Builder().url("$cloudUrl/api/config").get().build()
        http.newCall(request).execute().use { response ->
            val json = response.json()
            if (!response.isSuccessful) throw CompanionException(json.optString("error", "My Bot Cloud did not answer."), response.code)
            val url = json.optString("supabaseUrl")
            val key = json.optString("supabaseAnonKey")
            if (!url.startsWith("https://") || key.isBlank()) throw CompanionException("My Bot Cloud is not set up for sign-in yet.")
            CloudConfig(url.trimEnd('/'), key, json.optBoolean("googleEnabled"), json.optString("version"))
        }
    }

    // Supabase Auth (GoTrue REST)

    suspend fun signInWithPassword(config: CloudConfig, email: String, password: String): CloudSession =
        token(config, "password", JSONObject().put("email", email).put("password", password))

    /** Returns null when Supabase wants the email confirmed before the first sign-in. */
    suspend fun signUp(config: CloudConfig, email: String, password: String): CloudSession? = withContext(Dispatchers.IO) {
        val body = JSONObject().put("email", email).put("password", password)
        val request = authRequest(config, "/auth/v1/signup").post(body.toString().toRequestBody(JSON)).build()
        http.newCall(request).execute().use { response ->
            val json = response.json()
            if (!response.isSuccessful) throw CompanionException(authError(json, "That account could not be created."), response.code)
            if (json.optString("access_token").isBlank()) null else session(json, email)
        }
    }

    suspend fun exchangeCode(config: CloudConfig, code: String, verifier: String): CloudSession =
        token(config, "pkce", JSONObject().put("auth_code", code).put("code_verifier", verifier))

    suspend fun refresh(config: CloudConfig, refreshToken: String, email: String): CloudSession =
        token(config, "refresh_token", JSONObject().put("refresh_token", refreshToken), email)

    suspend fun signOut(config: CloudConfig, accessToken: String) = withContext(Dispatchers.IO) {
        val request = authRequest(config, "/auth/v1/logout")
            .header("Authorization", "Bearer $accessToken")
            .post("{}".toRequestBody(JSON))
            .build()
        runCatching { http.newCall(request).execute().close() }
        Unit
    }

    private suspend fun token(config: CloudConfig, grant: String, body: JSONObject, email: String = ""): CloudSession = withContext(Dispatchers.IO) {
        val request = authRequest(config, "/auth/v1/token?grant_type=$grant").post(body.toString().toRequestBody(JSON)).build()
        http.newCall(request).execute().use { response ->
            val json = response.json()
            if (!response.isSuccessful) {
                val fallback = if (grant == "password") "That email and password did not match." else "Please sign in again."
                throw CompanionException(authError(json, fallback), if (response.code == 400) 401 else response.code)
            }
            session(json, email)
        }
    }

    private fun session(json: JSONObject, fallbackEmail: String): CloudSession {
        val access = json.optString("access_token")
        val refresh = json.optString("refresh_token")
        if (access.isBlank() || refresh.isBlank()) throw CompanionException("Sign-in did not return a session.")
        val expiresIn = json.optLong("expires_in", 3600L).coerceIn(60L, 7 * 24 * 3600L)
        val email = json.optJSONObject("user")?.optString("email").orEmpty().ifBlank { fallbackEmail }
        return CloudSession(access, refresh, System.currentTimeMillis() + expiresIn * 1000L, email)
    }

    private fun authRequest(config: CloudConfig, path: String): Request.Builder =
        Request.Builder().url(config.supabaseUrl + path).header("apikey", config.supabaseAnonKey)

    private fun authError(json: JSONObject, fallback: String): String {
        val raw = listOf("error_description", "msg", "message").map { json.optString(it) }.firstOrNull { it.isNotBlank() }
        return raw?.take(200) ?: fallback
    }

    // My Bot Cloud phone endpoints (section 4.2)

    suspend fun session(cloudUrl: String, accessToken: String): Pair<JSONObject, LaptopState> {
        val json = chat.session(cloudUrl, accessToken)
        val laptop = json.optJSONObject("laptop")
        val state = LaptopState(
            online = laptop?.optBoolean("online") == true,
            label = laptop?.optString("label")?.takeIf { it.isNotBlank() && it != "null" },
            lastSeenAt = laptop?.optString("lastSeenAt")?.takeIf { it.isNotBlank() && it != "null" },
        )
        return json to state
    }

    suspend fun registerDevice(cloudUrl: String, accessToken: String, label: String): String = withContext(Dispatchers.IO) {
        val body = JSONObject().put("kind", "android").put("label", label.take(80))
        cloudPost(cloudUrl, accessToken, "/api/devices", body).optString("id")
    }

    suspend fun revokeDevice(cloudUrl: String, accessToken: String, id: String) = withContext(Dispatchers.IO) {
        if (id.isBlank()) return@withContext
        val request = Request.Builder()
            .url("$cloudUrl/api/devices/${java.net.URLEncoder.encode(id, "UTF-8")}")
            .header("Authorization", "Bearer $accessToken")
            .delete()
            .build()
        runCatching { http.newCall(request).execute().close() }
        Unit
    }

    suspend fun linkCode(cloudUrl: String, accessToken: String): LinkCode = withContext(Dispatchers.IO) {
        val json = cloudPost(cloudUrl, accessToken, "/api/laptop/link-code", JSONObject())
        val code = json.optString("code")
        if (code.isBlank()) throw CompanionException("My Bot Cloud did not return a link code.")
        LinkCode(code, json.optString("expiresAt"))
    }

    /** Unlinks the signed-in user's laptop in the cloud (POST /api/laptop/revoke). */
    suspend fun revokeLaptop(cloudUrl: String, accessToken: String) = withContext(Dispatchers.IO) {
        cloudPost(cloudUrl, accessToken, "/api/laptop/revoke", JSONObject())
        Unit
    }

    suspend fun connectors(cloudUrl: String, accessToken: String): List<Connector> = withContext(Dispatchers.IO) {
        val request = Request.Builder().url("$cloudUrl/api/connectors").header("Authorization", "Bearer $accessToken").get().build()
        http.newCall(request).execute().use { response ->
            val json = response.requireJson()
            val array = json.optJSONArray("connectors") ?: JSONArray()
            buildList {
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    add(Connector(item.optString("id"), item.optString("name"), item.optString("state") == "Connected"))
                }
            }
        }
    }

    private fun cloudPost(cloudUrl: String, accessToken: String, path: String, body: JSONObject): JSONObject {
        val request = Request.Builder()
            .url(cloudUrl + path)
            .header("Authorization", "Bearer $accessToken")
            .post(body.toString().toRequestBody(JSON))
            .build()
        return http.newCall(request).execute().use { it.requireJson() }
    }

    private fun Response.requireJson(): JSONObject {
        val json = json()
        if (code == 401) throw CompanionException("Please sign in again.", 401)
        if (!isSuccessful) throw CompanionException(json.optString("error", "My Bot Cloud could not do that."), code)
        return json
    }

    private fun Response.json(): JSONObject {
        val raw = body?.string().orEmpty()
        return runCatching { JSONObject(raw) }.getOrDefault(JSONObject())
    }

    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()
    }
}
