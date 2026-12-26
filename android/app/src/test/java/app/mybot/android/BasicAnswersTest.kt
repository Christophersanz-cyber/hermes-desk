package app.mybot.android

import app.mybot.android.data.ChatMessage
import app.mybot.android.data.StreamState
import app.mybot.android.data.mergeSinceMessages
import app.mybot.android.data.reduceStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BasicAnswersTest {
    private val calendarAnswer = """
        Google Calendar for today (Saturday, December 26): 2 events.
        - 9:00 AM – 10:00 AM  Site walk
        - 2:30 PM – 3:00 PM  Budget review
    """.trimIndent()

    @Test
    fun doneEventPutsTodaysCalendarInTheChat() {
        var state = StreamState()
        state = reduceStream(state, "my-bot", "my-bot", "status", "Google Calendar: Running in Tasks.", "s1")
        val done = reduceStream(state, "my-bot", "my-bot", "done", calendarAnswer, "asst-cal")
        assertEquals(calendarAnswer, done.messages.last().text)
        assertEquals("assistant", done.messages.last().role)
        assertFalse(done.messages.last().text.contains("currently running", ignoreCase = true))
        assertFalse(done.messages.last().text.startsWith("Google Calendar: Google Calendar"))
        assertEquals("", done.streaming)
    }

    @Test
    fun finishedCalendarChatFoldsTheLookupAndKeepsOneAnswer() {
        val messages = listOf(
            ChatMessage("u", "user", "What's on my calendar for today"),
            ChatMessage("t", "tool", "Google Calendar"),
            ChatMessage("a", "assistant", calendarAnswer),
        )
        val rows = app.mybot.android.ui.chatRows(messages, streaming = "", sending = false)
        val steps = rows.filterIsInstance<app.mybot.android.ui.ChatRow.Steps>().single()
        assertEquals("Used Google Calendar", app.mybot.android.ui.stepsLabel(steps.names, steps.active))
        val answers = rows.filterIsInstance<app.mybot.android.ui.ChatRow.Message>().map { it.message }.filter { it.role == "assistant" }
        assertEquals(1, answers.size)
        assertEquals(calendarAnswer, answers.single().text)
        assertFalse(answers.single().text.startsWith("Google Calendar: Google Calendar"))
        assertTrue(rows.none { it is app.mybot.android.ui.ChatRow.Live })
    }

    @Test
    fun emptyDayAndLookupFailureAreShownAsTheReply() {
        val empty = reduceStream(StreamState(), "my-bot", "my-bot", "done", "There are no events on your Google Calendar today.", "asst-empty")
        assertEquals("There are no events on your Google Calendar today.", empty.messages.single().text)
        val failed = reduceStream(StreamState(), "my-bot", "my-bot", "done", "The service did not accept the request.", "asst-fail")
        assertTrue(failed.messages.single().text.contains("did not accept"))
    }

    @Test
    fun followUpAfterTheFirstReplyIsMergedIntoTheOpenChat() {
        val known = listOf(
            ChatMessage("u1", "user", "use deskjob"),
            ChatMessage("a1", "assistant", "Deskjob is still working. The result will appear in this chat."),
        )
        val incoming = known + ChatMessage("a2", "assistant", "The roof inspection is booked for 3:00 PM.")
        val merged = mergeSinceMessages(known, incoming, sinceId = null)
        assertEquals("The roof inspection is booked for 3:00 PM.", merged.last().text)
        val later = mergeSinceMessages(known, listOf(ChatMessage("a2", "assistant", "The roof inspection is booked for 3:00 PM.")), sinceId = "a1")
        assertEquals(3, later.size)
        assertEquals("The roof inspection is booked for 3:00 PM.", later.last().text)
    }
}
