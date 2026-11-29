package app.mybot.android.ui

import app.mybot.android.data.ChatMessage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatRowsTest {
    private fun msgs(n: Int) = (0 until n).map { ChatMessage("id$it", if (it % 2 == 0) "user" else "assistant", "Message $it") }

    @Test
    fun newestMessageIsRowZeroSoAFreshListOpensAtTheBottom() {
        val rows = chatRows(msgs(30), streaming = "", sending = false)
        assertEquals(30, rows.size)
        assertEquals("Message 29", (rows.first() as ChatRow.Message).message.text)
        assertEquals("Message 0", (rows.last() as ChatRow.Message).message.text)
    }

    @Test
    fun streamingReplyAndThinkingSitBelowEverything() {
        assertTrue(chatRows(msgs(3), streaming = "Hel", sending = true).first() is ChatRow.Streaming)
        assertTrue(chatRows(msgs(3), streaming = "", sending = true).first() == ChatRow.Thinking)
        assertTrue(chatRows(msgs(3), streaming = "", sending = false).first() is ChatRow.Message)
    }

    @Test
    fun duplicateIdsStillGetUniqueKeys() {
        val rows = chatRows(listOf(ChatMessage("a", "user", "x"), ChatMessage("a", "assistant", "y")), "", false)
        assertEquals(2, rows.map { it.key }.toSet().size)
    }

    @Test
    fun atLatestOnlyWhenTheNewestRowIsInView() {
        assertTrue(isAtLatest(0, 0))
        assertTrue(isAtLatest(0, 20))
        assertFalse(isAtLatest(0, 400))
        assertFalse(isAtLatest(3, 0))
    }
}
