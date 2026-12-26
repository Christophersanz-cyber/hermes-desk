package app.mybot.android.ui

import app.mybot.android.data.ChatMessage
import app.mybot.android.data.liveStatusText

/**
 * What the chat list shows, newest first. The list uses reverseLayout, so index 0 sits at the
 * bottom of the screen. A fresh list state therefore always opens on the newest message, no
 * matter when the history arrives. That is the fix for chats opening at the top.
 */
sealed interface ChatRow {
    val key: String

    data class Message(val message: ChatMessage, override val key: String) : ChatRow
    data class Streaming(val text: String) : ChatRow { override val key: String get() = "stream" }
    /** The live status line (shimmer). Its text is a real step from the laptop, or "Thinking…". */
    data class Live(val text: String, val startedAt: String? = null) : ChatRow { override val key: String get() = "live" }
    /**
     * A run of tool steps ("Working on image_generate.", then vision_analyze, then terminal) folded
     * into one line. [names] are in the order they ran. The key is the run's first message, so the
     * line updates in place as steps arrive instead of stacking new lines.
     */
    data class Steps(val names: List<String>, val active: Boolean, override val key: String) : ChatRow
}

private val WORKING_ON = Regex("^Working on (.+?)\\.?$")
private val IS_WORKING = Regex("^(.{1,60}?) is working\\.(?:\\s|$)")

/** Tool rows store the tool name. Older chats stored "Name: full result". */
fun toolStepName(text: String): String {
    val clean = text.trim()
    if (clean.isBlank()) return "a tool"
    val cut = clean.indexOf(": ")
    return if (cut in 1..60) clean.substring(0, cut).trim().ifBlank { "a tool" } else clean
}

fun toolLineLabel(text: String): String {
    val name = toolStepName(text)
    return if (name.startsWith("Used ", ignoreCase = true)) name else "Used $name"
}

/** The tool a progress message is about, or null when the message is something else. */
fun stepName(message: ChatMessage): String? = when {
    message.role == "tool" -> toolStepName(message.text)
    message.role == "status" && !message.fallback -> {
        val text = message.text.trim()
        WORKING_ON.find(text)?.groupValues?.get(1)?.trim()?.ifBlank { null }
            ?: IS_WORKING.find(text)?.groupValues?.get(1)
    }
    else -> null
}

/** One line for a run of steps: the current step while working, a short summary after. */
fun stepsLabel(names: List<String>, active: Boolean): String {
    if (names.isEmpty()) return ""
    if (active) return "Working on ${names.last()}."
    val unique = names.distinct()
    return when (unique.size) {
        1 -> "Used ${unique[0]}"
        2 -> "Used ${unique[0]} and ${unique[1]}"
        3 -> "Used ${unique[0]}, ${unique[1]} and ${unique[2]}"
        else -> "Used ${unique[0]}, ${unique[1]} and ${unique.size - 2} more"
    }
}

/**
 * [activity] is the latest step the brain reported; [remoteBusy] is true while a chat started on
 * the laptop is still working. The live line sits at the very bottom, under any streaming text.
 */
fun chatRows(
    messages: List<ChatMessage>,
    streaming: String,
    sending: Boolean,
    activity: String = "",
    remoteBusy: Boolean = false,
    startedAt: String? = null,
): List<ChatRow> {
    val rows = ArrayList<ChatRow>(messages.size + 2)
    if (sending || remoteBusy) rows += ChatRow.Live(liveStatusText(activity), startedAt?.ifBlank { null })
    if (streaming.isNotBlank()) rows += ChatRow.Streaming(streaming)
    val seen = HashSet<String>()
    // Steps are gathered newest first while walking back, then flushed as one row.
    val run = ArrayList<String>()
    var runKey = ""
    var newest = true
    val working = sending || remoteBusy
    fun flush() {
        if (run.isEmpty()) return
        var key = "steps-$runKey"
        if (!seen.add(key)) key = "$key-${rows.size}".also { seen.add(it) }
        rows += ChatRow.Steps(run.reversed(), active = working && newest, key = key)
        run.clear()
        newest = false
    }
    for (index in messages.indices.reversed()) {
        val message = messages[index]
        val step = stepName(message)
        if (step != null) {
            run += step
            runKey = message.id.ifBlank { "i$index" }
            continue
        }
        flush()
        newest = false
        var key = "m-${message.id}"
        // LazyColumn crashes on duplicate keys; a history with a repeated id must still render.
        if (!seen.add(key)) key = "m-${message.id}-$index".also { seen.add(it) }
        rows += ChatRow.Message(message, key)
    }
    flush()
    return rows
}

/** True when the newest message is on screen, so new replies should keep the chat pinned. */
fun isAtLatest(firstVisibleIndex: Int, firstVisibleOffsetPx: Int, slopPx: Int = 48): Boolean =
    firstVisibleIndex == 0 && firstVisibleOffsetPx <= slopPx
