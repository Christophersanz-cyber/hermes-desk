package app.mybot.android

import app.mybot.android.data.BotRef
import app.mybot.android.data.StreamState
import app.mybot.android.data.parseBotRef
import app.mybot.android.data.parseChatMessage
import app.mybot.android.data.reduceStream
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CreateBotTest {
    @Test
    fun aCreatedBotRidesOnTheDoneEventAndTheSavedMessage() {
        val payload = JSONObject("""{"type":"done","text":"Created Scout (profile id scout).","bot":{"slug":"scout","displayName":"Scout"}}""")
        val state = reduceStream(StreamState(), "my-bot", "my-bot", "done", payload.optString("text"), "asst-1", payload = payload)
        assertEquals(BotRef("scout", "Scout"), state.messages.last().bot)
        val saved = parseChatMessage(JSONObject("""{"id":"m1","role":"assistant","text":"Created","bot":{"slug":"scout","displayName":"Scout"}}"""))
        assertEquals("scout", saved.bot?.slug)
    }

    @Test
    fun noBotWithoutASlug() {
        assertNull(parseBotRef(JSONObject("""{"displayName":"Scout"}""")))
        assertNull(parseBotRef(null))
        assertEquals("scout", parseBotRef(JSONObject("""{"slug":"scout"}"""))?.displayName)
    }
}
