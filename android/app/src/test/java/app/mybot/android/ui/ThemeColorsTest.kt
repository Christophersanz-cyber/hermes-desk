package app.mybot.android.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import app.mybot.android.DeskUiState
import app.mybot.android.data.LinkStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ThemeColorsTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun cortanaIsTheDefault() {
        assertEquals(ThemeColors.Cortana, ThemeColors.from(null))
        assertEquals(ThemeColors.Cortana, ThemeColors.from("nonsense"))
        assertEquals(ThemeColors.MyBot, ThemeColors.from("mybot"))
        assertEquals(ThemeColors.Desktop, ThemeColors.from("desktop"))
        assertEquals(ThemeColors.Cortana, ThemeColors.from("cortana"))
        assertEquals(Color(0xFF3DA5FF), paletteFor(ThemeColors.Cortana, dark = true).accent)
        assertEquals(Color(0xFF0A1730), paletteFor(ThemeColors.Cortana, dark = true).ink)
        assertEquals(Color(0xFF7C9CFF), paletteFor(ThemeColors.MyBot, dark = true).accent)
        assertEquals(Color(0xFF116DD2), paletteFor(ThemeColors.Desktop, dark = true).accent)
        assertEquals(Color(0xFF121212), paletteFor(ThemeColors.Desktop, dark = true).ink)
        assertEquals(Color(0xFFF7F7F7), paletteFor(ThemeColors.Desktop, dark = false).ink)
        assertEquals(Color(0xFFFFFFFF), paletteFor(ThemeColors.MyBot, dark = false).ink)
        for (colors in ThemeColors.entries) {
            for (dark in listOf(true, false)) {
                val palette = paletteFor(colors, dark)
                for (ink in listOf(palette.fg, palette.fgSoft, palette.fgFaint)) {
                    assertTrue("${colors.id} dark=$dark", contrastRatio(ink, palette.ink) >= 4.5)
                    assertTrue("${colors.id} dark=$dark raised", contrastRatio(ink, palette.raised) >= 4.5)
                }
            }
        }
    }

    @Test
    fun settingsCanSwitchToMatchDesktopAndBack() {
        val picked = mutableListOf<String>()
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SettingsScreen(
                    DeskUiState(status = LinkStatus.Connected),
                    onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {},
                    onThemeColors = { picked += it },
                )
            }
        }
        compose.onNodeWithText("Version 1.0.14").assertIsDisplayed()
        compose.onNodeWithText("Check for updates").assertIsDisplayed()
        compose.onNodeWithContentDescription("Theme colors Match desktop").performScrollTo().performClick()
        compose.onNodeWithContentDescription("Theme colors Elevate OS").performScrollTo().performClick()
        assertEquals(listOf("desktop", "mybot"), picked)
    }
}

private fun contrastRatio(foreground: Color, background: Color): Double {
    val lighter = maxOf(luminance(foreground), luminance(background))
    val darker = minOf(luminance(foreground), luminance(background))
    return (lighter + 0.05) / (darker + 0.05)
}

private fun luminance(color: Color): Double {
    fun channel(value: Float): Double {
        val scaled = value.toDouble()
        return if (scaled <= 0.04045) scaled / 12.92 else Math.pow((scaled + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * channel(color.red) + 0.7152 * channel(color.green) + 0.0722 * channel(color.blue)
}
