package app.mybot.android.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import app.mybot.android.DeskUiState
import app.mybot.android.data.LinkStatus
import org.junit.Assert.assertEquals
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
    fun myBotColoursAreTheDefault() {
        assertEquals(ThemeColors.MyBot, ThemeColors.from(null))
        assertEquals(ThemeColors.MyBot, ThemeColors.from("nonsense"))
        assertEquals(ThemeColors.Desktop, ThemeColors.from("desktop"))
        assertEquals(Color(0xFF7C9CFF), paletteFor(ThemeColors.MyBot, dark = true).accent)
        assertEquals(Color(0xFF116DD2), paletteFor(ThemeColors.Desktop, dark = true).accent)
        assertEquals(Color(0xFF121212), paletteFor(ThemeColors.Desktop, dark = true).ink)
        assertEquals(Color(0xFFF7F7F7), paletteFor(ThemeColors.Desktop, dark = false).ink)
        assertEquals(Color(0xFFFFFFFF), paletteFor(ThemeColors.MyBot, dark = false).ink)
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
        compose.onNodeWithContentDescription("Theme colors Match desktop").performScrollTo().performClick()
        compose.onNodeWithContentDescription("Theme colors My Bot").performScrollTo().performClick()
        assertEquals(listOf("desktop", "mybot"), picked)
    }
}
