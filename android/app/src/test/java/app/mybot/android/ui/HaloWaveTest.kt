package app.mybot.android.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HaloWaveTest {
    @Test fun louderSpeechIsBiggerBrighterAndThicker() {
        val quiet = waveLook(0f)
        val loud = waveLook(1f)
        assertTrue(loud.bloomAlpha > quiet.bloomAlpha)
        assertTrue(loud.ringAlpha > quiet.ringAlpha)
        assertTrue(loud.ringStroke > quiet.ringStroke)
        assertTrue(loud.reach > quiet.reach)
        assertTrue(loud.scale > quiet.scale)
    }

    @Test fun mappingIsMonotonicAndBounded() {
        var last = waveLook(0f)
        for (i in 1..10) {
            val next = waveLook(i / 10f)
            assertTrue(next.bloomAlpha >= last.bloomAlpha && next.ringAlpha >= last.ringAlpha && next.reach >= last.reach)
            last = next
        }
        assertTrue(waveLook(1f).bloomAlpha <= 1f && waveLook(1f).ringAlpha <= 1f)
    }

    @Test fun outOfRangeLevelsAreClamped() {
        assertEquals(waveLook(0f), waveLook(-3f))
        assertEquals(waveLook(1f), waveLook(7f))
        assertEquals(waveLook(0f), waveLook(Float.NaN))
    }

    @Test fun silenceStillDrawsAVisibleHalo() {
        val rest = waveLook(0f)
        assertTrue(rest.bloomAlpha >= 0.5f && rest.ringAlpha >= 0.25f && rest.ringStroke >= 1f)
    }

    @Test fun glowIsLighterOnDarkAndDeeperOnLight() {
        val bot = Color(0xFF3DA5FF)
        val onDark = speakingGlow(bot, darkBackground = true)
        val onLight = speakingGlow(bot, darkBackground = false)
        assertNotEquals(bot, onDark)
        assertTrue(onDark.luminance() > bot.luminance())
        assertTrue("dark theme glow must be bright", onDark.luminance() > 0.5f)
        assertTrue("light theme glow must be darker than the page", onLight.luminance() < 0.4f)
        // warmer: more red than blue relative to the bot colour
        assertTrue(onDark.red - onDark.blue > bot.red - bot.blue)
    }
}
