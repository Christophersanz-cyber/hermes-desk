package app.mybot.android

import app.mybot.android.data.StreamState
import app.mybot.android.data.parseUsageMeter
import app.mybot.android.data.reduceStream
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class UsageMeterTest {
    @Test
    fun parsesTheLaptopMeter() {
        val meter = parseUsageMeter(
            JSONObject(
                """{"brain":"claude","percent":62.4,"lines":["Claude","5-hour: 62% used · resets 3:40 PM"],"snapshot":{"brain":"claude","state":"ok","windows":[]}}"""
            )
        )
        assertEquals("claude", meter.brain)
        assertEquals("ok", meter.state)
        assertEquals(62, meter.percent)
        assertEquals(listOf("Claude", "5-hour: 62% used · resets 3:40 PM"), meter.lines)
    }

    @Test
    fun unknownAndOddPayloadsStayGrey() {
        val grok = parseUsageMeter(JSONObject("""{"brain":"grok","percent":null,"lines":[],"snapshot":{"state":"unknown"}}"""))
        assertEquals("unknown", grok.state)
        assertNull(grok.percent)
        assertEquals(listOf("Usage unknown"), grok.lines)
        val odd = parseUsageMeter(JSONObject("""{"percent":250,"snapshot":{"state":"weird"}}"""))
        assertEquals("unknown", odd.state)
        assertEquals(100, odd.percent)
        assertEquals("unknown", parseUsageMeter(JSONObject("{}")).state)
    }

    @Test
    fun fallbackNoticesBecomeChatNotes() {
        var state = StreamState()
        state = reduceStream(state, "my-bot", "my-bot", "status", "Working", "")
        assertTrue(state.messages.isEmpty())
        state = reduceStream(state, "my-bot", "my-bot", "status", "Claude hit its 5-hour limit, resets 3:40 PM. Switched to ChatGPT.", "", notice = true, fallback = true)
        assertEquals(1, state.messages.size)
        assertEquals("status", state.messages[0].role)
        assertTrue(state.messages[0].fallback)
        val other = reduceStream(state, "my-bot", "front-desk", "status", "Switched", "", notice = true, fallback = true)
        assertEquals(1, other.messages.size)
        val plain = reduceStream(StreamState(), "my-bot", "my-bot", "status", "Grok Build is not installed.", "", notice = true)
        assertFalse(plain.messages[0].fallback)
    }
}
