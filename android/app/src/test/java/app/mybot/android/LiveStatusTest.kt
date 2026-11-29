package app.mybot.android

import app.mybot.android.data.LiveActivity
import app.mybot.android.data.StreamState
import app.mybot.android.data.THINKING_TEXT
import app.mybot.android.data.liveStatusText
import app.mybot.android.data.parseLiveActivity
import app.mybot.android.data.reduceStream
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class LiveStatusTest {
    @Test
    fun activityEventsUpdateTheLineAndDoneClearsIt() {
        var state = StreamState()
        state = reduceStream(state, "my-bot", "my-bot", "activity", "Searching mail…", "")
        assertEquals("Searching mail…", state.activity)
        assertTrue(state.messages.isEmpty())
        state = reduceStream(state, "my-bot", "my-bot", "activity", "Running: npm test…", "")
        assertEquals("Running: npm test…", state.activity)
        // A blank event keeps the last real step instead of inventing one.
        state = reduceStream(state, "my-bot", "my-bot", "activity", "  ", "")
        assertEquals("Running: npm test…", state.activity)
        state = reduceStream(state, "my-bot", "my-bot", "done", "All tests pass.", "a1")
        assertEquals("", state.activity)
    }

    @Test
    fun otherChatsDoNotTouchTheLine() {
        val state = reduceStream(StreamState(activity = "Reading a.txt…"), "my-bot", "front-desk", "activity", "Secret step", "")
        assertEquals("Reading a.txt…", state.activity)
    }

    @Test
    fun plainStatusIsALiveLineButNoticesStayInTheChat() {
        val plain = reduceStream(StreamState(), "my-bot", "my-bot", "status", "Hermes accepted the session.", "")
        assertEquals("Hermes accepted the session.", plain.activity)
        assertTrue(plain.messages.isEmpty())
        val notice = reduceStream(StreamState(), "my-bot", "my-bot", "status", "Switched to ChatGPT.", "", notice = true, fallback = true)
        assertEquals("", notice.activity)
        assertEquals(1, notice.messages.size)
    }

    @Test
    fun errorClearsTheLine() {
        val state = reduceStream(StreamState(activity = "Reading a.txt…"), "my-bot", "my-bot", "error", "Stopped.", "")
        assertEquals("", state.activity)
    }

    @Test
    fun thinkingIsTheOnlyFallback() {
        assertEquals(THINKING_TEXT, liveStatusText(null))
        assertEquals("Thinking…", liveStatusText(""))
        assertEquals("Reading notes.md…", liveStatusText("  Reading   notes.md…  "))
    }

    @Test
    fun parsesTheLaptopActivityEndpoint() {
        assertEquals(LiveActivity(true, "Calling web_search…"), parseLiveActivity(JSONObject("""{"busy":true,"text":"Calling web_search…"}""")))
        assertEquals(LiveActivity(false, ""), parseLiveActivity(JSONObject("""{"busy":false,"text":"stale"}""")))
        assertEquals(120, parseLiveActivity(JSONObject().put("busy", true).put("text", "x".repeat(400))).text.length)
    }
}
