package app.mybot.android

import app.mybot.android.data.groupAsBot
import app.mybot.android.data.isGroupSlug
import app.mybot.android.data.parseChatMessage
import app.mybot.android.data.parseGroupList
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GroupsTest {
    @Test
    fun parsesGroupsAndToleratesMissingFields() {
        val json = JSONObject(
            """{"groups":[
                {"id":"ab12cd34","name":"Morning brief","members":["my-bot","scout"],"preview":"Done."},
                {"id":"ef56ab78"},
                {"name":"no id"},
                "junk"
            ]}"""
        )
        val groups = parseGroupList(json)
        assertEquals(2, groups.size)
        assertEquals("group-ab12cd34", groups[0].slug)
        assertEquals(listOf("my-bot", "scout"), groups[0].members)
        assertEquals("Done.", groups[0].preview)
        assertEquals("ef56ab78", groups[1].name)
        assertTrue(groups[1].members.isEmpty())
    }

    @Test
    fun noGroupsKeyMeansNoGroups() {
        assertTrue(parseGroupList(JSONObject("{}")).isEmpty())
    }

    @Test
    fun aGroupOpensLikeABot() {
        val groups = parseGroupList(JSONObject("""{"groups":[{"id":"ab12cd34","name":"Morning brief","members":["a","b"]}]}"""))
        val bot = groupAsBot(groups[0])
        assertEquals("group-ab12cd34", bot.slug)
        assertEquals("Morning brief", bot.displayName)
        assertEquals("2 bots", bot.title)
        assertTrue(isGroupSlug(bot.slug))
        assertFalse(isGroupSlug("my-bot"))
    }

    @Test
    fun aReplyCarriesItsSpeakerWhenTheComputerSendsOne() {
        val withSpeaker = parseChatMessage(JSONObject("""{"id":"m1","role":"assistant","text":"Hi","speaker":{"slug":"scout","displayName":"Scout","color":"#A78BFA"}}"""))
        assertEquals("Scout", withSpeaker.speaker?.displayName)
        assertEquals("#A78BFA", withSpeaker.speaker?.color)
        val without = parseChatMessage(JSONObject("""{"id":"m2","role":"assistant","text":"Hi"}"""))
        assertNull(without.speaker)
        val nullSpeaker = parseChatMessage(JSONObject("""{"id":"m3","role":"assistant","text":"Hi","speaker":null}"""))
        assertNull(nullSpeaker.speaker)
    }
}
