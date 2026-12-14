package app.mybot.android.ui

import androidx.compose.ui.graphics.Color
import app.mybot.android.data.Bot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/** The same values test/bot-color.test.ts checks for the laptop and mobile/app.js. */
class BotColorsTest {
    @Test
    fun defaultsMatchTheLaptop() {
        assertEquals(202272, botColorHash("hermes"))
        assertEquals(343790, botColorHash("mail"))
        assertEquals(MainBotColor, defaultBotColor("my-bot"))
        assertEquals(MainBotColor, defaultBotColor("hermes"))
        assertEquals(Color(0xFFFBBF24), defaultBotColor("mail"))
        assertEquals(Color(0xFFFB923C), defaultBotColor("scout"))
        assertEquals(Color(0xFFA78BFA), defaultBotColor("builder"))
    }

    @Test
    fun savedColourWinsAndOlderLaptopsFallBack() {
        assertEquals(Color(0xFF123456), botColor(Bot(slug = "mail", displayName = "Mail", color = "#123456")))
        assertEquals(Color(0xFFFBBF24), botColor(Bot(slug = "mail", displayName = "Mail")))
        assertEquals(Color(0xFFFBBF24), botColor("mail", "not a colour"))
    }

    @Test
    fun haloStateFollowsTheChat() {
        assertEquals(HaloState.Idle, haloStateFor(listening = false, speaking = false, sending = false, streaming = ""))
        assertEquals(HaloState.Listening, haloStateFor(listening = true, speaking = false, sending = true, streaming = "x"))
        assertEquals(HaloState.Thinking, haloStateFor(listening = false, speaking = false, sending = true, streaming = ""))
        assertEquals(HaloState.Speaking, haloStateFor(listening = false, speaking = false, sending = true, streaming = "Hi"))
        assertEquals(HaloState.Speaking, haloStateFor(listening = false, speaking = true, sending = false, streaming = ""))
    }

    @Test
    fun bubblesAreTintedPerBot() {
        for (colors in ThemeColors.entries) {
            for (dark in listOf(true, false)) {
                val palette = paletteFor(colors, dark)
                assertNotEquals(botBubbleFill(defaultBotColor("hermes"), palette), botBubbleFill(defaultBotColor("mail"), palette))
                assertNotEquals(userBubbleFill(palette), botBubbleFill(defaultBotColor("hermes"), palette))
            }
        }
    }
}
