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
