package app.mybot.android.ui

import app.mybot.android.data.ChatMessage

/**
 * What the chat list shows, newest first. The list uses reverseLayout, so index 0 sits at the
 * bottom of the screen. A fresh list state therefore always opens on the newest message, no
 * matter when the history arrives. That is the fix for chats opening at the top.
 */
sealed interface ChatRow {
    val key: String

    data class Message(val message: ChatMessage, override val key: String) : ChatRow
    data class Streaming(val text: String) : ChatRow { override val key: String get() = "stream" }
    data object Thinking : ChatRow { override val key: String get() = "thinking" }
}

fun chatRows(messages: List<ChatMessage>, streaming: String, sending: Boolean): List<ChatRow> {
    val rows = ArrayList<ChatRow>(messages.size + 1)
    if (streaming.isNotBlank()) rows += ChatRow.Streaming(streaming)
    else if (sending) rows += ChatRow.Thinking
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
