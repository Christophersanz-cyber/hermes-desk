package app.mybot.android.data

import org.json.JSONArray
import org.json.JSONObject

data class Bot(
    val slug: String,
    val displayName: String,
    val title: String = "",
    val avatar: String = "",
    val pinned: Boolean = false,
    val preview: String = "",
    val protected: Boolean = false,
    val unread: Int = 0,
    /** "#RRGGBB" from Elevate OS 0.13.0 and later; blank from an older laptop (the phone then picks the default). */
    val color: String = "",
)

data class ChatMessage(
    val id: String,
    val role: String,
    val text: String,
    val createdAt: String = "",
    val approvalState: String? = null,
    val fallback: Boolean = false,
    /** Real start and end of the work behind a reply, saved on the laptop. */
    val worked: WorkedSpan? = null,
    val question: QuestionPrompt? = null,
    val draft: OutgoingDraft? = null,
    val clarify: ClarifyState? = null,
    val page: PageRef? = null,
    /** A bot Elevate OS created from this chat, with an Open bot button. */
    val bot: BotRef? = null,
    val attachments: List<ChatAttachment> = emptyList(),
    /** In a group chat: the member who wrote this reply (Elevate OS 0.14.1 and later), else null. */
    val speaker: Speaker? = null,
)

/** One member of a group chat, with the colour the laptop gave that bot. */
data class Speaker(val slug: String, val displayName: String, val color: String = "")

/** A group chat made on the laptop. Its chat slug is "group-<id>", so it opens like any other chat. */
data class Group(
    val id: String,
    val name: String,
    val members: List<String> = emptyList(),
    val preview: String = "",
) {
    val slug: String get() = "group-$id"
}

fun isGroupSlug(slug: String): Boolean = slug.startsWith("group-")

/** A group shown with the bot screens: same list row, same chat, no model picker. */
fun groupAsBot(group: Group): Bot = Bot(
    slug = group.slug,
    displayName = group.name,
    title = if (group.members.size == 1) "1 bot" else "${group.members.size} bots",
    preview = group.preview,
    color = "#3DA5FF",
)

fun parseSpeaker(json: JSONObject?): Speaker? {
    if (json == null) return null
    val slug = json.optString("slug")
    if (slug.isBlank()) return null
    return Speaker(slug, json.optString("displayName").ifBlank { slug }, json.optString("color"))
}

/** GET /api/groups. Every field but id is optional, so a short or odd row never breaks the list. */
fun parseGroupList(json: JSONObject): List<Group> {
    val rows = json.optJSONArray("groups") ?: JSONArray()
    return (0 until rows.length()).mapNotNull { index ->
        val row = rows.optJSONObject(index) ?: return@mapNotNull null
        val id = row.optString("id")
        if (id.isBlank()) return@mapNotNull null
        val list = row.optJSONArray("members") ?: JSONArray()
        val members = (0 until list.length()).map { list.optString(it) }.filter { it.isNotBlank() }
        Group(id, row.optString("name").ifBlank { id }, members, row.optString("preview"))
    }
}

data class QuestionPrompt(val prompt: String, val options: List<String> = emptyList(), val picked: String = "")

data class OutgoingDraft(
    val channel: String = "",
    val from: String = "",
    val recipients: String = "",
    val subject: String = "",
    val body: String = "",
    val state: String = "pending",
)

data class ClarifyQuestion(val qid: String, val question: String, val choices: List<String> = emptyList())

data class ClarifyState(val state: String = "pending", val answer: String = "", val questions: List<ClarifyQuestion> = emptyList())

data class PageRef(val id: String, val title: String)

data class BotRef(val slug: String, val displayName: String)

data class PageView(
    val id: String,
    val title: String,
    val body: String,
    val sections: List<JSONObject> = emptyList(),
    val updatedAt: String = "",
)

data class PageSummary(
    val id: String,
    val title: String,
    val slug: String = "",
    val updatedAt: String = "",
)

/** ISO timestamps from the laptop; "Worked for 34s" is finishedAt minus startedAt. */
data class WorkedSpan(val startedAt: String, val finishedAt: String)

fun parseWorked(json: org.json.JSONObject?): WorkedSpan? {
    if (json == null) return null
    val start = json.optString("startedAt")
    val end = json.optString("finishedAt")
    return if (start.isBlank() || end.isBlank()) null else WorkedSpan(start, end)
}

private fun parseInstantMs(value: String?): Long? =
    if (value.isNullOrBlank()) null else runCatching { java.time.Instant.parse(value).toEpochMilli() }.getOrNull()

/** Milliseconds between a real start and [nowMs], or null when the start is missing or bad. */
fun spanMs(startedAt: String?, endMs: Long?): Long? {
    val start = parseInstantMs(startedAt) ?: return null
    val end = endMs ?: return null
    return (end - start).coerceAtLeast(0)
}

/** The live counter next to the status line: m:ss, or h:mm:ss past an hour. */
fun formatElapsed(ms: Long): String {
    val total = (ms.coerceAtLeast(0) / 1000)
    val hours = total / 3600
    val minutes = (total % 3600) / 60
    val seconds = total % 60
    return if (hours > 0) "%d:%02d:%02d".format(hours, minutes, seconds) else "%d:%02d".format(minutes, seconds)
}

/** The stamp on a finished reply: "34s", "1m 12s", "1h 5m". */
fun formatWorked(ms: Long): String {
    val total = Math.round(ms.coerceAtLeast(0) / 1000.0)
    if (total < 60) return "${total}s"
    val hours = total / 3600
    val minutes = (total % 3600) / 60
    val seconds = total % 60
    if (hours > 0) return if (minutes > 0) "${hours}h ${minutes}m" else "${hours}h"
    return if (seconds > 0) "${minutes}m ${seconds}s" else "${minutes}m"
}

fun workedLabel(worked: WorkedSpan?): String? {
    val ms = worked?.let { spanMs(it.startedAt, parseInstantMs(it.finishedAt)) } ?: return null
    return "Worked for ${formatWorked(ms)}"
}

/** Plan usage for the bot's brain. The laptop reads it; the phone only shows it. */
data class UsageMeter(
    val brain: String = "",
    val state: String = "unknown",
    val percent: Int? = null,
    val lines: List<String> = listOf("Usage unknown"),
)

fun parseUsageMeter(json: JSONObject): UsageMeter {
    val snapshot = json.optJSONObject("snapshot") ?: JSONObject()
    val linesJson = json.optJSONArray("lines") ?: JSONArray()
    val lines = buildList {
        for (i in 0 until linesJson.length()) {
            val line = linesJson.optString(i)
            if (line.isNotBlank()) add(line)
        }
    }
    val percent = if (json.has("percent") && !json.isNull("percent")) json.optDouble("percent", Double.NaN) else Double.NaN
    val state = snapshot.optString("state").ifBlank { "unknown" }
    return UsageMeter(
        brain = json.optString("brain").ifBlank { snapshot.optString("brain") },
        state = if (state in setOf("ok", "warning", "limited", "unknown", "local", "offline")) state else "unknown",
        percent = if (percent.isNaN()) null else percent.coerceIn(0.0, 100.0).toInt(),
        lines = lines.ifEmpty { listOf("Usage unknown") },
    )
}

data class QueuedMessage(
    val id: String,
    val slug: String,
    val text: String,
    val createdAt: Long,
    /** chat, page-check, or page-clear. Older queues omit this and stay chats. */
    val kind: String = "chat",
    val pageId: String = "",
    val itemId: String = "",
    val done: Boolean = false,
)

enum class LinkStatus {
    Connected,
    Reconnecting,
    LaptopOffline,
    TailscaleOff,
    Unpaired,
}

fun LinkStatus.label(): String = when (this) {
    LinkStatus.Connected -> "Connected"
    LinkStatus.Reconnecting -> "Reconnecting"
    LinkStatus.LaptopOffline -> "Laptop offline"
    LinkStatus.TailscaleOff -> "Tailscale off"
    LinkStatus.Unpaired -> "Not paired"
}

data class ChatModelChoice(
    val mode: String = "auto",
    val provider: String = "claude",
    val model: String = "",
)

data class ChatModelOption(
    val id: String,
    val label: String,
)

data class ChatModelGroup(
    val id: String,
    val label: String,
    val connected: Boolean,
    val models: List<ChatModelOption> = emptyList(),
)

data class ChatModelCatalog(
    val slug: String = "",
    val choice: ChatModelChoice = ChatModelChoice(),
    val label: String = "Auto",
    val groups: List<ChatModelGroup> = emptyList(),
)

fun ChatModelChoice.selectionLabel(): String = if (mode == "auto") "Auto" else {
    when {
        provider == "claude" && model.isBlank() -> "Claude"
        provider == "chatgpt" && (model.isBlank() || model == "chatgpt") -> "ChatGPT"
        provider == "grok" && (model.isBlank() || model == "grok" || model == "grok-build") -> "Grok Build"
        provider == "nous" -> "Nous"
        model.isNotBlank() -> model
        else -> provider.replaceFirstChar { it.uppercase() }
    }
}

fun parseChatModelCatalog(json: JSONObject): ChatModelCatalog {
    val choiceJson = json.optJSONObject("choice") ?: JSONObject()
    val groupsJson = json.optJSONArray("groups") ?: JSONArray()
    val groups = buildList {
        for (i in 0 until groupsJson.length()) {
            val group = groupsJson.optJSONObject(i) ?: continue
            val modelsJson = group.optJSONArray("models") ?: JSONArray()
            val models = buildList {
                for (j in 0 until modelsJson.length()) {
                    val model = modelsJson.optJSONObject(j) ?: continue
                    val id = model.optString("id")
                    if (id.isBlank()) continue
                    add(ChatModelOption(id = id, label = model.optString("label").ifBlank { id }))
                }
            }
            add(
                ChatModelGroup(
                    id = group.optString("id"),
                    label = group.optString("label").ifBlank { group.optString("id") },
                    connected = group.optBoolean("connected"),
                    models = models,
                )
            )
        }
    }
    val choice = ChatModelChoice(
        mode = if (choiceJson.optString("mode") == "manual") "manual" else "auto",
        provider = choiceJson.optString("provider").ifBlank { "claude" },
        model = choiceJson.optString("model"),
    )
    return ChatModelCatalog(
        slug = json.optString("slug"),
        choice = choice,
        label = json.optString("label").ifBlank { choice.selectionLabel() },
        groups = groups,
    )
}


/** The live status line's fallback when the brain has not reported a step. */
const val THINKING_TEXT = "Thinking…"

/** What the live line shows: the latest real step from the laptop, or "Thinking…". */
fun liveStatusText(latest: String?): String = latest?.replace(Regex("\\s+"), " ")?.trim().orEmpty().ifBlank { THINKING_TEXT }

/** GET /api/activity: whether a chat is working on the laptop and the latest real step it reported. */
data class LiveActivity(val busy: Boolean = false, val text: String = "", val startedAt: String? = null)

fun parseLiveActivity(json: org.json.JSONObject): LiveActivity {
    val busy = json.optBoolean("busy")
    val started = if (busy && !json.isNull("startedAt")) json.optString("startedAt").ifBlank { null } else null
    return LiveActivity(busy = busy, text = if (busy) json.optString("text").take(120) else "", startedAt = started)
}

fun parseQuestion(json: JSONObject?): QuestionPrompt? {
    if (json == null) return null
    val options = json.optJSONArray("options") ?: JSONArray()
    return QuestionPrompt(
        prompt = json.optString("prompt"),
        options = (0 until options.length()).map { options.optString(it) }.filter { it.isNotBlank() },
        picked = json.optString("picked"),
    )
}

fun parseDraft(json: JSONObject?): OutgoingDraft? {
    if (json == null) return null
    return OutgoingDraft(
        channel = json.optString("channel"),
        from = json.optString("from"),
        recipients = json.optString("recipients"),
        subject = json.optString("subject"),
        body = json.optString("body"),
        state = json.optString("state").ifBlank { "pending" },
    )
}

fun parseClarify(json: JSONObject?): ClarifyState? {
    if (json == null) return null
    val questions = json.optJSONArray("questions") ?: JSONArray()
    return ClarifyState(
        state = json.optString("state").ifBlank { "pending" },
        answer = json.optString("answer"),
        questions = (0 until questions.length()).mapNotNull { i ->
            val row = questions.optJSONObject(i) ?: return@mapNotNull null
            val choices = row.optJSONArray("choices") ?: JSONArray()
            ClarifyQuestion(
                qid = row.optString("qid").ifBlank { "q$i" },
                question = row.optString("question"),
                choices = (0 until choices.length()).map { choices.optString(it) }.filter { it.isNotBlank() },
            )
        },
    )
}

fun parsePageRef(json: JSONObject?): PageRef? {
    if (json == null) return null
    val id = json.optString("id")
    val title = json.optString("title")
    return if (id.isBlank()) null else PageRef(id, title)
}

fun parseBotRef(json: JSONObject?): BotRef? {
    if (json == null) return null
    val slug = json.optString("slug")
    val name = json.optString("displayName").ifBlank { slug }
    return if (slug.isBlank()) null else BotRef(slug, name)
}

fun parsePageView(json: JSONObject): PageView {
    val page = json.optJSONObject("page") ?: json
    val document = page.optJSONObject("document")
    val sections = document?.optJSONArray("sections") ?: JSONArray()
    return PageView(
        id = page.optString("id"),
        title = page.optString("title"),
        body = page.optString("body"),
        sections = (0 until sections.length()).mapNotNull { sections.optJSONObject(it) },
        updatedAt = page.optString("updatedAt"),
    )
}

fun parsePageList(json: JSONObject): List<PageSummary> {
    val rows = json.optJSONArray("pages") ?: JSONArray()
    return (0 until rows.length()).mapNotNull { index ->
        val row = rows.optJSONObject(index) ?: return@mapNotNull null
        val id = row.optString("id")
        if (id.isBlank()) null else PageSummary(id, row.optString("title"), row.optString("slug"), row.optString("updatedAt"))
    }
}

fun parseChatMessage(item: JSONObject): ChatMessage = ChatMessage(
    id = item.optString("id"),
    role = item.optString("role"),
    text = item.optString("text"),
    createdAt = item.optString("createdAt"),
    approvalState = item.optString("approvalState").ifBlank { null },
    fallback = item.optBoolean("fallback"),
    worked = parseWorked(item.optJSONObject("worked")),
    question = parseQuestion(item.optJSONObject("question")),
    draft = parseDraft(item.optJSONObject("draft")),
    clarify = parseClarify(item.optJSONObject("clarify")),
    page = parsePageRef(item.optJSONObject("page")),
    bot = parseBotRef(item.optJSONObject("bot")),
    attachments = parseAttachments(item.optJSONArray("attachments")),
    speaker = parseSpeaker(item.optJSONObject("speaker")),
)
