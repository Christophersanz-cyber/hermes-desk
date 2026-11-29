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
    for (index in messages.indices.reversed()) {
        val message = messages[index]
        var key = "m-${message.id}"
        // LazyColumn crashes on duplicate keys; a history with a repeated id must still render.
        if (!seen.add(key)) key = "m-${message.id}-$index".also { seen.add(it) }
        rows += ChatRow.Message(message, key)
    }
    return rows
}

/** True when the newest message is on screen, so new replies should keep the chat pinned. */
fun isAtLatest(firstVisibleIndex: Int, firstVisibleOffsetPx: Int, slopPx: Int = 48): Boolean =
    firstVisibleIndex == 0 && firstVisibleOffsetPx <= slopPx
