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

    private fun status(id: String, text: String, fallback: Boolean = false) = ChatMessage(id, "status", text, fallback = fallback)

    @Test
    fun toolStepsFoldIntoOneLineThatUpdatesInPlace() {
        val first = listOf(
            ChatMessage("u", "user", "Make a test image"),
            status("s1", "Working on image_generate."),
        )
        val more = first + listOf(
            ChatMessage("t1", "tool", "image_generate"),
            status("s2", "Working on vision_analyze."),
            status("s3", "Working on terminal."),
        )
        val early = chatRows(first, "", sending = true).filterIsInstance<ChatRow.Steps>().single()
        val later = chatRows(more, "", sending = true).filterIsInstance<ChatRow.Steps>().single()
        // Same key, so the list updates the one line instead of adding new ones.
        assertEquals(early.key, later.key)
        assertEquals(listOf("image_generate", "image_generate", "vision_analyze", "terminal"), later.names)
        assertTrue(later.active)
        assertEquals("Working on terminal.", stepsLabel(later.names, later.active))
        // Live line, then the folded steps, then the user's message.
        val rows = chatRows(more, "", sending = true)
        assertEquals(3, rows.size)
        assertTrue(rows[0] is ChatRow.Live)
        assertTrue(rows[1] is ChatRow.Steps)
    }

    @Test
    fun finishedStepsReadAsASummaryAndOtherNoticesStay() {
        val messages = listOf(
            ChatMessage("u", "user", "Make a test image"),
            status("s1", "Working on image_generate."),
            status("s2", "Working on vision_analyze."),
            status("s3", "Working on terminal."),
            status("f", "Claude hit its limit. Switched to ChatGPT.", fallback = true),
            status("n", "Grok Build is not installed."),
            ChatMessage("a", "assistant", "Here it is."),
        )
        val rows = chatRows(messages, "", sending = false)
        val steps = rows.filterIsInstance<ChatRow.Steps>().single()
        assertFalse(steps.active)
        assertEquals("Used image_generate, vision_analyze and terminal", stepsLabel(steps.names, steps.active))
        val kept = rows.filterIsInstance<ChatRow.Message>().map { it.message.id }
        assertEquals(listOf("a", "n", "f", "u"), kept)
        assertEquals("Used terminal", stepsLabel(listOf("terminal", "terminal"), false))
        assertEquals("Used a, b and 3 more", stepsLabel(listOf("a", "b", "c", "d", "e"), false))
    }

    @Test
    fun stepNamesComeFromProgressLinesOnly() {
        assertEquals("terminal", stepName(status("x", "Working on terminal.")))
        assertEquals("web_search", stepName(status("x", "web_search is working. query: weather")))
        assertEquals("Google Calendar", stepName(status("x", "Google Calendar is working.")))
        assertEquals("image_generate", stepName(ChatMessage("t", "tool", "image_generate")))
        assertEquals("Google Calendar", stepName(ChatMessage("t2", "tool", "Google Calendar: Google Calendar for today: 2 events.\n- 9:00 AM Site walk")))
        assertEquals("Used Google Calendar", toolLineLabel("Google Calendar: Site walk"))
        assertEquals(null, stepName(status("x", "Grok Build is not installed.")))
        assertEquals(null, stepName(status("x", "Working on terminal.", fallback = true)))
        assertEquals(null, stepName(ChatMessage("a", "assistant", "Working on terminal.")))
    }
}
