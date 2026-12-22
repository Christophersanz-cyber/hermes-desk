package app.mybot.android.data

/**
 * Desktop SSE `delta` events are the full reply so far. The phone must replace
 * the visible text with that snapshot. Appending each snapshot doubles the reply.
 */
class StreamBuffer {
    private var text: String = ""

    fun apply(piece: String): String {
        text = piece
        return text
    }

    fun snapshot(): String = text
}

data class ApprovalPrompt(val id: String, val text: String)

fun approvalPrompt(id: String, text: String): ApprovalPrompt? {
    val clean = id.trim()
    if (clean.isEmpty()) return null
    return ApprovalPrompt(clean, text.trim().ifBlank { "Elevate OS needs approval before it continues." })
}

/** HTTP responses are final. Only a missing status (offline or a dropped connection) is retried. */
fun queueAfterSendFailure(httpCode: Int): Boolean = httpCode == 0

fun httpCodeOf(error: Throwable): Int = (error as? CompanionException)?.code ?: 0

fun sameOpenChat(openSlug: String?, eventSlug: String): Boolean =
    !openSlug.isNullOrBlank() && openSlug == eventSlug

fun <T> applyFlushedMessages(openSlug: String?, flushedSlug: String, open: List<T>, flushed: List<T>): List<T> =
    if (sameOpenChat(openSlug, flushedSlug)) flushed else open

/**
 * `since` returns only messages after that id. Merge them onto the ones the phone
 * already has. A full list (the id is missing, or it comes back inside the payload)
 * replaces. An empty delta keeps the open chat, including a send that has not landed yet.
 */
fun mergeSinceMessages(known: List<ChatMessage>, incoming: List<ChatMessage>, sinceId: String?): List<ChatMessage> {
    if (sinceId.isNullOrBlank()) return incoming
    if (incoming.any { it.id == sinceId }) return incoming
    val anchor = known.indexOfFirst { it.id == sinceId }
    if (anchor < 0) return incoming
    val before = known.take(anchor).map { it.id }.toSet()
    if (incoming.any { it.id in before }) return incoming
    if (incoming.isEmpty()) return known
    val prefix = known.take(anchor + 1).filter { !it.id.startsWith("local-") }
    val seen = prefix.map { it.id }.toSet()
    return prefix + incoming.filter { it.id !in seen }
}

data class StreamState(
    val messages: List<ChatMessage> = emptyList(),
    val streaming: String = "",
    val approvalId: String = "",
    val approvalText: String = "",
    val notice: String? = null,
    /** The live status line: the latest step the brain really reported ("" until it reports one). */
    val activity: String = "",
    /** When the laptop says the work started (ISO), for the live timer. */
    val workStart: String = "",
)

fun reduceStream(
    state: StreamState,
    openSlug: String?,
    eventSlug: String,
    type: String,
    text: String,
    id: String,
    notice: Boolean = false,
    fallback: Boolean = false,
    worked: WorkedSpan? = null,
    payload: org.json.JSONObject? = null,
): StreamState {
    if (!sameOpenChat(openSlug, eventSlug)) return state
    return when (type) {
        "delta", "text", "assistant" -> {
            if (text.isBlank()) state else state.copy(streaming = StreamBuffer().apply(text))
        }
        "approval" -> {
            val prompt = approvalPrompt(id, text) ?: return state
            val exists = state.messages.any { it.id == prompt.id }
            val messages = if (exists) state.messages else state.messages + ChatMessage(
                id = prompt.id,
                role = "approval",
                text = prompt.text,
                approvalState = "pending",
            )
            state.copy(messages = messages, approvalId = prompt.id, approvalText = prompt.text)
        }
        "clarify" -> {
            val clean = id.trim()
            if (clean.isEmpty() || state.messages.any { it.id == clean }) return state
            val questions = parseClarify(payload)?.questions.orEmpty()
            val prompt = text.ifBlank { questions.joinToString("\n") { it.question } }.ifBlank { "Hermes has a question." }
            state.copy(
                messages = state.messages + ChatMessage(
                    id = clean,
                    role = "assistant",
                    text = prompt,
                    question = QuestionPrompt(prompt, questions.flatMap { it.choices }),
                    clarify = ClarifyState("pending", "", questions),
                ),
            )
        }
        "activity" -> if (text.isBlank()) state else state.copy(activity = text.trim())
        "start" -> if (text.isBlank()) state else state.copy(workStart = text.trim())
        "done" -> {
            val finalText = text.ifBlank { state.streaming }
            if (finalText.isBlank()) state.copy(streaming = "", approvalId = "", approvalText = "", activity = "", workStart = "")
            else state.copy(
                messages = state.messages + ChatMessage(
                    id = id.ifBlank { "asst" },
                    role = "assistant",
                    text = finalText,
                    worked = worked,
                    page = parsePageRef(payload?.optJSONObject("page")),
                    bot = parseBotRef(payload?.optJSONObject("bot")),
                ),
                streaming = "",
                approvalId = "",
                approvalText = "",
                activity = "",
                workStart = "",
            )
        }
        "status" -> {
            // Only notices are kept (for example "Claude hit its 5-hour limit. Switched to ChatGPT.").
            if (text.isBlank()) state
            else if (!notice) state.copy(activity = text.trim())
            else state.copy(messages = state.messages + ChatMessage(id = id.ifBlank { "note-${state.messages.size}" }, role = "status", text = text, fallback = fallback))
        }
        "error" -> state.copy(notice = text.ifBlank { "Elevate OS could not finish that." }, streaming = "", activity = "", workStart = "")
        else -> state
    }
}
