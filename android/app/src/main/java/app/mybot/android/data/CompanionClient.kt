package app.mybot.android.data

import app.mybot.android.sms.ToolCall
import app.mybot.android.sms.parseToolCalls
import app.mybot.android.sms.toolResultBody
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.TimeUnit

class CompanionException(message: String, val code: Int = 0) : IOException(message)

/** Messages URL. `since` is omitted for a full list and for a local optimistic id. */
fun messagesQuery(slug: String, since: String? = null): String {
    val path = "/api/messages?slug=${java.net.URLEncoder.encode(slug, "UTF-8")}"
    val id = since?.trim().orEmpty()
    if (id.isEmpty() || id.startsWith("local-")) return path
    return "$path&since=${java.net.URLEncoder.encode(id, "UTF-8")}"
}

class TailnetDns : Dns {
    override fun lookup(hostname: String): List<InetAddress> {
        val ip = cgnatFromAlias(hostname)
        if (ip != null) return listOf(InetAddress.getByName(ip))
        return Dns.SYSTEM.lookup(hostname)
    }
}

class CompanionClient(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .dns(TailnetDns())
        .build(),
) {
    /** Session checks must finish. A stalled socket after an app switch cannot pin the reconnect loop. */
    private val probeHttp: OkHttpClient by lazy {
        http.newBuilder()
            .callTimeout(6, TimeUnit.SECONDS)
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(4, TimeUnit.SECONDS)
            .build()
    }
    suspend fun health(baseUrl: String): Boolean = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(url(baseUrl, "/api/health")).get().build()
        http.newCall(request).execute().use { it.isSuccessful }
    }

    suspend fun pair(baseUrl: String, code: String): String = withContext(Dispatchers.IO) {
        val body = JSONObject().put("code", code).toString()
        val request = Request.Builder()
            .url(url(baseUrl, "/api/pair"))
            .post(body.toRequestBody(JSON))
            .build()
        http.newCall(request).execute().use { response ->
            val json = response.json()
            if (!response.isSuccessful) throw CompanionException(json.optString("error", "That pairing code is not valid."), response.code)
            json.optString("token").ifBlank { throw CompanionException("Elevate OS did not return a pairing token.") }
        }
    }

    suspend fun session(baseUrl: String, token: String): JSONObject = authed(baseUrl, token, "/api/session")

    /** Bounded session probe. Cancelling the coroutine cancels the socket. */
    suspend fun probeSession(baseUrl: String, token: String): JSONObject {
        val request = Request.Builder()
            .url(url(baseUrl, "/api/session"))
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        return suspendCancellableCoroutine { cont ->
            val call = probeHttp.newCall(request)
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (cont.isActive) cont.resumeWithException(e)
                }

                override fun onResponse(call: Call, response: Response) {
                    try {
                        val json = response.use { it.requireJson(token) }
                        if (cont.isActive) cont.resume(json)
                    } catch (error: Throwable) {
                        if (cont.isActive) cont.resumeWithException(error)
                    }
                }
            })
        }
    }

    suspend fun bots(baseUrl: String, token: String): List<Bot> = withContext(Dispatchers.IO) {
        val json = authed(baseUrl, token, "/api/bots")
        val array = json.optJSONArray("bots") ?: JSONArray()
        buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                add(
                    Bot(
                        slug = item.optString("slug"),
                        displayName = item.optString("displayName"),
                        title = item.optString("title"),
                        avatar = item.optString("avatar"),
                        pinned = item.optBoolean("pinned"),
                        preview = item.optString("preview"),
                        protected = item.optBoolean("protected"),
                        unread = item.optInt("unread"),
                        color = item.optString("color"),
                    )
                )
            }
        }
    }

    /** Group chats (Elevate OS 0.14.1). An older computer answers 404, which callers treat as no groups. */
    suspend fun groups(baseUrl: String, token: String): List<Group> = withContext(Dispatchers.IO) {
        parseGroupList(authed(baseUrl, token, "/api/groups"))
    }

    suspend fun messages(baseUrl: String, token: String, slug: String, since: String? = null): List<ChatMessage> = withContext(Dispatchers.IO) {
        val json = authed(baseUrl, token, messagesQuery(slug, since))
        val array = json.optJSONArray("messages") ?: JSONArray()
        buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                add(parseChatMessage(item))
            }
        }
    }

    /**
     * Bytes of one attachment on one chat message (an image a bot made, for example). The
     * computer only serves files Elevate OS stored itself. Refuses anything over [REPLY_FILE_MAX_BYTES].
     */
    suspend fun attachment(baseUrl: String, token: String, slug: String, messageId: String, index: Int): ByteArray = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url(baseUrl, attachmentQuery(slug, messageId, index)))
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        http.newBuilder().callTimeout(90, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).build()
            .newCall(request).execute().use { response ->
                if (response.code == 401) throw CompanionException("This phone is not paired.", 401)
                if (!response.isSuccessful) {
                    val error = runCatching { response.body?.string().orEmpty() }.getOrDefault("")
                    throw CompanionException(errorMessage(error, "That file could not be downloaded."), response.code)
                }
                val body = response.body ?: throw CompanionException("That file could not be downloaded.")
                val declared = body.contentLength()
                if (declared > REPLY_FILE_MAX_BYTES) throw CompanionException("That file is too large to download to the phone.")
                val bytes = body.source().use { source ->
                    val buffer = okio.Buffer()
                    while (true) {
                        val read = source.read(buffer, 64 * 1024)
                        if (read == -1L) break
                        if (buffer.size > REPLY_FILE_MAX_BYTES) throw CompanionException("That file is too large to download to the phone.")
                    }
                    buffer.readByteArray()
                }
                if (bytes.isEmpty()) throw CompanionException("That file is empty.")
                bytes
            }
    }

    suspend fun sendChat(
        baseUrl: String,
        token: String,
        slug: String,
        text: String,
        attachments: List<PendingAttachment> = emptyList(),
        onEvent: (type: String, payload: JSONObject) -> Unit,
    ) = withContext(Dispatchers.IO) {
        val payload = JSONObject().put("slug", slug).put("text", text)
        if (attachments.isNotEmpty()) {
            val files = JSONArray()
            for (file in attachments) {
                files.put(JSONObject().put("name", file.name).put("base64", file.base64))
            }
            payload.put("attachments", files)
        }
        val body = payload.toString()
        val caller = if (attachments.isEmpty()) http else http.newBuilder().writeTimeout(90, TimeUnit.SECONDS).build()
        val request = Request.Builder()
            .url(url(baseUrl, "/api/chat"))
            .header("Authorization", "Bearer $token")
            .post(body.toRequestBody(JSON))
            .build()
        caller.newCall(request).execute().use { response ->
            if (response.code == 401) throw CompanionException("This phone is not paired.", 401)
            if (!response.isSuccessful) {
                val error = runCatching { response.body?.string().orEmpty() }.getOrDefault("")
                throw CompanionException(errorMessage(error, "Elevate OS could not send that."), response.code)
            }
            val source = response.body?.source() ?: return@use
            val event = StringBuilder()
            val data = StringBuilder()
            while (!source.exhausted()) {
                val line = source.readUtf8Line() ?: break
                when {
                    line.startsWith("event:") -> {
                        event.clear()
                        event.append(line.substring(6).trim())
                    }
                    line.startsWith("data:") -> data.append(line.substring(5).trim())
                    line.isEmpty() && (event.isNotEmpty() || data.isNotEmpty()) -> {
                        val payload = runCatching { JSONObject(data.toString().ifBlank { "{}" }) }.getOrDefault(JSONObject())
                        val type = event.toString().ifBlank { payload.optString("type") }
                        onEvent(type, payload)
                        event.clear()
                        data.clear()
                    }
                }
            }
        }
    }

    /**
     * Long poll: the computer holds this request until the brain wants a phone tool run
     * (or [waitSeconds] pass with nothing, which answers an empty list).
     */
    suspend fun phoneCalls(baseUrl: String, token: String, waitSeconds: Int = 20): List<ToolCall> = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url(baseUrl, "/api/phone/calls?wait=$waitSeconds"))
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        val caller = http.newBuilder()
            .callTimeout((waitSeconds + 15).toLong(), TimeUnit.SECONDS)
            .readTimeout((waitSeconds + 10).toLong(), TimeUnit.SECONDS)
            .build()
        parseToolCalls(caller.newCall(request).execute().use { it.requireJson(token) })
    }

    /** The phone's answer to one tool_call. */
    suspend fun phoneResult(baseUrl: String, token: String, id: String, result: JSONObject) {
        authedPost(baseUrl, token, "/api/phone/result", toolResultBody(id, result))
    }

    suspend fun stop(baseUrl: String, token: String, slug: String) {
        authedPost(baseUrl, token, "/api/stop", JSONObject().put("slug", slug))
    }

    suspend fun approval(baseUrl: String, token: String, id: String, choice: String) {
        val decision = if (choice == "once") "once" else "deny"
        authedPost(baseUrl, token, "/api/approval", JSONObject().put("id", id).put("choice", decision))
    }

    suspend fun pickQuestion(baseUrl: String, token: String, slug: String, id: String, option: String) {
        authedPost(baseUrl, token, "/api/question", JSONObject().put("slug", slug).put("id", id).put("option", option))
    }

    suspend fun clarify(baseUrl: String, token: String, id: String, answers: Map<String, String>) {
        val payload = JSONObject()
        answers.forEach { (qid, value) -> payload.put(qid, value) }
        authedPost(baseUrl, token, "/api/clarify", JSONObject().put("id", id).put("answers", payload))
    }

    suspend fun sendOutgoing(baseUrl: String, token: String, slug: String, id: String, recipients: String, subject: String, body: String, from: String): Pair<Boolean, String> {
        val response = authedPost(
            baseUrl,
            token,
            "/api/outgoing",
            JSONObject().put("slug", slug).put("id", id).put("action", "send").put("recipients", recipients).put("subject", subject).put("body", body).put("from", from),
        )
        val ok = response.optBoolean("ok", true)
        val message = response.optString("error").ifBlank { response.optString("message") }
        return ok to message
    }

    suspend fun discardOutgoing(baseUrl: String, token: String, slug: String, id: String) {
        authedPost(baseUrl, token, "/api/outgoing", JSONObject().put("slug", slug).put("id", id).put("action", "discard"))
    }

    suspend fun page(baseUrl: String, token: String, id: String): PageView = withContext(Dispatchers.IO) {
        parsePageView(authed(baseUrl, token, "/api/page?id=${java.net.URLEncoder.encode(id, "UTF-8")}"))
    }

    suspend fun pages(baseUrl: String, token: String): List<PageSummary> = withContext(Dispatchers.IO) {
        parsePageList(authed(baseUrl, token, "/api/pages"))
    }

    suspend fun checkPage(baseUrl: String, token: String, id: String, itemId: String, done: Boolean): PageView = withContext(Dispatchers.IO) {
        parsePageView(authedPost(baseUrl, token, "/api/page/check", JSONObject().put("id", id).put("itemId", itemId).put("done", done)))
    }

    suspend fun clearPage(baseUrl: String, token: String, id: String): PageView = withContext(Dispatchers.IO) {
        parsePageView(authedPost(baseUrl, token, "/api/page/clear", JSONObject().put("id", id)))
    }

    suspend fun usageMeter(baseUrl: String, token: String, slug: String, refresh: Boolean = false): UsageMeter = withContext(Dispatchers.IO) {
        val query = "/api/usage/meter?slug=${java.net.URLEncoder.encode(slug, "UTF-8")}" + if (refresh) "&refresh=1" else ""
        parseUsageMeter(authed(baseUrl, token, query))
    }

    suspend fun activity(baseUrl: String, token: String, slug: String): LiveActivity = withContext(Dispatchers.IO) {
        parseLiveActivity(authed(baseUrl, token, "/api/activity?slug=${java.net.URLEncoder.encode(slug, "UTF-8")}"))
    }

    suspend fun models(baseUrl: String, token: String, slug: String): ChatModelCatalog = withContext(Dispatchers.IO) {
        val json = authed(baseUrl, token, "/api/models?slug=${java.net.URLEncoder.encode(slug, "UTF-8")}")
        parseChatModelCatalog(json)
    }

    suspend fun setModel(
        baseUrl: String,
        token: String,
        slug: String,
        mode: String,
        provider: String,
        model: String,
    ): ChatModelCatalog = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("slug", slug)
            .put("mode", mode)
            .put("provider", provider)
            .put("model", model)
        parseChatModelCatalog(authedPut(baseUrl, token, "/api/models", body))
    }

    suspend fun elevationStatus(baseUrl: String, token: String): ElevationStatus = withContext(Dispatchers.IO) {
        parseElevationStatus(authed(baseUrl, token, "/api/elevation/status"))
    }

    suspend fun elevationCommandCenter(baseUrl: String, token: String): ElevationCommandCenter? = withContext(Dispatchers.IO) {
        parseElevationCommandCenter(authed(baseUrl, token, "/api/elevation/command-center"))
    }

    suspend fun elevationEngagement(baseUrl: String, token: String, id: String): ElevationEngagementDetail? = withContext(Dispatchers.IO) {
        val encoded = java.net.URLEncoder.encode(id, "UTF-8")
        parseElevationEngagementDetail(authed(baseUrl, token, "/api/elevation/engagement?id=$encoded"))
    }

    suspend fun elevationChecklist(baseUrl: String, token: String, id: String): List<ElevationChecklistRow> = withContext(Dispatchers.IO) {
        val encoded = java.net.URLEncoder.encode(id, "UTF-8")
        parseChecklist(authed(baseUrl, token, "/api/elevation/checklist?id=$encoded"))
    }

    suspend fun elevationDocuments(baseUrl: String, token: String, id: String): List<ElevationDocumentRow> = withContext(Dispatchers.IO) {
        val encoded = java.net.URLEncoder.encode(id, "UTF-8")
        parseDocuments(authed(baseUrl, token, "/api/elevation/documents?id=$encoded"))
    }

    suspend fun elevationApprovals(baseUrl: String, token: String): List<ElevationApprovalRow> = withContext(Dispatchers.IO) {
        parseApprovals(authed(baseUrl, token, "/api/elevation/approvals"))
    }

    suspend fun elevationQuestions(baseUrl: String, token: String, dealId: String? = null): List<ElevationQuestionThread> = withContext(Dispatchers.IO) {
        val path = if (dealId.isNullOrBlank()) "/api/elevation/questions" else "/api/elevation/questions?id=${java.net.URLEncoder.encode(dealId, "UTF-8")}"
        parseElevationQuestions(authed(baseUrl, token, path))
    }

    suspend fun elevationReplyQuestion(baseUrl: String, token: String, dealId: String, reply: String): Boolean = withContext(Dispatchers.IO) {
        val body = JSONObject().put("dealId", dealId).put("reply", reply)
        val json = authedPost(baseUrl, token, "/api/elevation/questions/reply", body)
        json.optBoolean("ok", false)
    }

    suspend fun elevationHaloRun(baseUrl: String, token: String, engagementId: String, skillId: String): String = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("engagementId", engagementId)
            .put("request", JSONObject().put("requestId", "android-${System.currentTimeMillis()}").put("skillId", skillId))
        val json = authedPost(baseUrl, token, "/api/elevation/halo/run", body)
        if (!json.optBoolean("ok", false)) {
            throw CompanionException(json.optString("message", "Halo could not run on the laptop."))
        }
        json.optString("text")
    }

    private suspend fun authed(baseUrl: String, token: String, path: String): JSONObject = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url(baseUrl, path))
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        http.newCall(request).execute().use { it.requireJson(token) }
    }

    private suspend fun authedPost(baseUrl: String, token: String, path: String, json: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url(baseUrl, path))
            .header("Authorization", "Bearer $token")
            .post(json.toString().toRequestBody(JSON))
            .build()
        http.newCall(request).execute().use { it.requireJson(token) }
    }

    private suspend fun authedPut(baseUrl: String, token: String, path: String, json: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(url(baseUrl, path))
            .header("Authorization", "Bearer $token")
            .put(json.toString().toRequestBody(JSON))
            .build()
        http.newCall(request).execute().use { it.requireJson(token) }
    }

    private fun Response.requireJson(token: String): JSONObject {
        val json = json()
        if (code == 401) throw CompanionException("This phone is not paired.", 401)
        if (!isSuccessful) throw CompanionException(json.optString("error", "Elevate OS could not do that."), code)
        return json
    }

    private fun Response.json(): JSONObject {
        val raw = body?.string().orEmpty()
        return runCatching { JSONObject(raw) }.getOrDefault(JSONObject())
    }

    private fun errorMessage(raw: String, fallback: String): String {
        val trimmed = raw.trim()
        if (trimmed.startsWith("{")) {
            val message = runCatching { JSONObject(trimmed).optString("error") }.getOrNull()?.trim().orEmpty()
            if (message.isNotBlank()) return message.take(240)
        }
        return trimmed.take(240).ifBlank { fallback }
    }

    private fun url(baseUrl: String, path: String): String {
        val base = baseUrl.trimEnd('/')
        val suffix = if (path.startsWith("/")) path else "/$path"
        return try {
            prepareRequestUrl(base + suffix)
        } catch (_: CleartextRefused) {
            throw CompanionException("Elevate OS only uses HTTP on this phone, localhost, and your tailnet.", 400)
        }
    }

    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()
    }
}
