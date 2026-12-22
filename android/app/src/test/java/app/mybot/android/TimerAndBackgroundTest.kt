package app.mybot.android

import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LiveActivity
import app.mybot.android.data.ResumeAction
import app.mybot.android.data.StreamState
import app.mybot.android.data.WorkedSpan
import app.mybot.android.data.formatElapsed
import app.mybot.android.data.formatWorked
import app.mybot.android.data.parseLiveActivity
import app.mybot.android.data.parseWorked
import app.mybot.android.data.reduceStream
import app.mybot.android.data.replyNote
import app.mybot.android.data.replyPreview
import app.mybot.android.data.resumeAction
import app.mybot.android.data.shouldWatchInBackground
import app.mybot.android.data.spanMs
import app.mybot.android.data.workedLabel
import app.mybot.android.ui.ChatRow
import app.mybot.android.ui.chatRows
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class TimerAndBackgroundTest {
    @Test
    fun formatsTheLiveCounterAndTheWorkedStamp() {
        assertEquals("0:00", formatElapsed(0))
        assertEquals("0:07", formatElapsed(7_900))
        assertEquals("1:12", formatElapsed(72_000))
        assertEquals("1:02:03", formatElapsed(3_723_000))
        assertEquals("34s", formatWorked(34_000))
        assertEquals("1m 12s", formatWorked(72_000))
        assertEquals("2m", formatWorked(120_000))
        assertEquals("1h 5m", formatWorked(3_900_000))
    }

    @Test
    fun timesComeOnlyFromRealTimestamps() {
        assertEquals(72_000L, spanMs("2026-11-29T17:00:00.000Z", java.time.Instant.parse("2026-11-29T17:01:12.000Z").toEpochMilli()))
        assertNull(spanMs(null, 1L))
        assertNull(spanMs("not a time", 1L))
        assertEquals("Worked for 1m 12s", workedLabel(WorkedSpan("2026-11-29T17:00:00.000Z", "2026-11-29T17:01:12.000Z")))
        assertNull(workedLabel(null))
        assertNull(parseWorked(JSONObject("""{"startedAt":"2026-11-29T17:00:00.000Z"}""")))
        assertEquals("2026-11-29T17:00:00.000Z", parseLiveActivity(JSONObject("""{"busy":true,"text":"x","startedAt":"2026-11-29T17:00:00.000Z"}""")).startedAt)
        assertNull(parseLiveActivity(JSONObject("""{"busy":false,"startedAt":"2026-11-29T17:00:00.000Z"}""")).startedAt)
        assertNull(parseLiveActivity(JSONObject("""{"busy":true,"startedAt":null}""")).startedAt)
    }

    @Test
    fun startAndDoneEventsCarryTheRealSpan() {
        var state = reduceStream(StreamState(), "my-bot", "my-bot", "start", "2026-11-29T17:00:00.000Z", "")
        assertEquals("2026-11-29T17:00:00.000Z", state.workStart)
        val worked = WorkedSpan("2026-11-29T17:00:00.000Z", "2026-11-29T17:00:34.000Z")
        state = reduceStream(state, "my-bot", "my-bot", "done", "Done.", "a1", worked = worked)
        assertEquals("", state.workStart)
        assertEquals(worked, state.messages.last().worked)
        assertEquals("Worked for 34s", workedLabel(state.messages.last().worked))
    }

    @Test
    fun liveRowCarriesTheStartTimeForTheTimer() {
        val rows = chatRows(emptyList(), "", sending = true, activity = "Reading a.md…", startedAt = "2026-11-29T17:00:00.000Z")
        assertEquals(ChatRow.Live("Reading a.md…", "2026-11-29T17:00:00.000Z"), rows.first())
        assertEquals(ChatRow.Live("Thinking…"), chatRows(emptyList(), "", sending = true, startedAt = "").first())
    }

    @Test
    fun watchesInTheBackgroundOnlyWhileAReplyIsPending() {
        assertTrue(shouldWatchInBackground(sending = true, remoteBusy = false))
        assertTrue(shouldWatchInBackground(sending = false, remoteBusy = true))
        assertEquals(false, shouldWatchInBackground(sending = false, remoteBusy = false))
    }

    @Test
    fun notifiesOnlyForANewFinishedReplyWhileOffScreen() {
        val old = ChatMessage("a1", "assistant", "Old answer")
        val fresh = ChatMessage("a2", "assistant", "**Found it.** The Harbor Dental invoice came in at 9:14.")
        val messages = listOf(old, ChatMessage("u2", "user", "invoice?"), fresh)
        val done = LiveActivity(busy = false)
        val note = replyNote("front-desk", "Front Desk", done, messages, "a1", "Old answer", foreground = false)
        assertEquals("Front Desk replied", note?.title)
        assertEquals("Found it. The Harbor Dental invoice came in at 9:14.", note?.body)
        assertEquals("front-desk", note?.slug)
        // Still working, on screen, or the same reply the phone already had: no notification.
        assertNull(replyNote("front-desk", "Front Desk", LiveActivity(busy = true), messages, "a1", null, foreground = false))
        assertNull(replyNote("front-desk", "Front Desk", done, messages, "a1", null, foreground = true))
        assertNull(replyNote("front-desk", "Front Desk", done, messages, "a2", null, foreground = false))
        assertNull(replyNote("front-desk", "Front Desk", done, listOf(old), "local-x", "Old answer", foreground = false))
        assertNull(replyNote("front-desk", "Front Desk", done, emptyList(), null, null, foreground = false))
        assertEquals("Elevate OS replied", replyNote("my-bot", "", done, messages, null, null, foreground = false)?.title)
    }

    @Test
    fun previewsAreShortAndPlain() {
        assertEquals(140, replyPreview("word ".repeat(100)).length)
        assertTrue(replyPreview("word ".repeat(100)).endsWith("…"))
        assertEquals("Heading text", replyPreview("# Heading\n\n`text`"))
    }

    @Test
    fun resumeCatchesUpWithTheLaptop() {
        assertEquals(ResumeAction.KeepStreaming, resumeAction(sending = true, live = LiveActivity(busy = true)))
        assertEquals(ResumeAction.StopAndReload, resumeAction(sending = true, live = LiveActivity(busy = false)))
        assertEquals(ResumeAction.Reload, resumeAction(sending = false, live = LiveActivity(busy = true)))
        assertEquals(ResumeAction.Reload, resumeAction(sending = false, live = LiveActivity(busy = false)))
    }
}
