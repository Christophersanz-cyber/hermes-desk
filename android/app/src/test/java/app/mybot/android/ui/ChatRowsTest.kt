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
    fun liveLineAndStreamingReplySitBelowEverything() {
        val streaming = chatRows(msgs(3), streaming = "Hel", sending = true, activity = "Reading config.yaml…")
        assertEquals(ChatRow.Live("Reading config.yaml…"), streaming[0])
        assertTrue(streaming[1] is ChatRow.Streaming)
        assertEquals(ChatRow.Live("Thinking…"), chatRows(msgs(3), streaming = "", sending = true).first())
        assertTrue(chatRows(msgs(3), streaming = "", sending = false).first() is ChatRow.Message)
        assertTrue(chatRows(msgs(3), streaming = "Done", sending = false).first() is ChatRow.Streaming)
    }

    @Test
    fun liveLineShowsTheRealStepOrThinkingNeverAnythingElse() {
        assertEquals(ChatRow.Live("Thinking…"), chatRows(msgs(1), "", sending = true, activity = "   ").first())
        assertEquals(ChatRow.Live("Running: npm test…"), chatRows(msgs(1), "", sending = true, activity = "Running:  npm test…").first())
        // A chat started on the laptop shows the same line while it works there.
        assertEquals(ChatRow.Live("Searching mail…"), chatRows(msgs(1), "", sending = false, activity = "Searching mail…", remoteBusy = true).first())
        assertEquals(ChatRow.Live("Thinking…"), chatRows(msgs(1), "", sending = false, remoteBusy = true).first())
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
