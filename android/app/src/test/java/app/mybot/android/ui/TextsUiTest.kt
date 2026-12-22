package app.mybot.android.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import app.mybot.android.DeskUiState
import app.mybot.android.data.LinkStatus
import app.mybot.android.sms.TextAccess
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TextsUiTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun settingsListsEachTextPieceWithItsOwnStatus() {
        var asked = 0
        var opened = 0
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SettingsScreen(
                    DeskUiState(status = LinkStatus.Connected, version = "1.0.20", textsOn = true, textAccess = TextAccess(notificationAccess = true)),
                    onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {},
                    onAllowTexts = { asked += 1 },
                    onNotificationAccess = { opened += 1 },
                )
            }
        }
        compose.onNodeWithText("Let Elevate OS use texts").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Contacts").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Notification access").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Allow contacts and texts").performScrollTo().performClick()
        assertEquals(1, asked)
        // Notification access is already on, so there is nothing to open.
        assertEquals(0, opened)
    }

    @Test
    fun theConfirmCardShowsTheExactTextAndOnlySendsOnTheTap() {
        val sent = ArrayList<String>()
        val cancelled = ArrayList<String>()
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SmsConfirmDialog(SmsConfirmCard("p1", "Ann Lee", "+15551234567", "On my way, 10 minutes"), { sent.add(it) }, { cancelled.add(it) })
            }
        }
        compose.onNodeWithText("Ann Lee").assertIsDisplayed()
        compose.onNodeWithText("+15551234567").assertIsDisplayed()
        compose.onNodeWithText("On my way, 10 minutes").assertIsDisplayed()
        assertEquals(0, sent.size)
        compose.onNodeWithText("Send").performClick()
        assertEquals(listOf("p1"), sent)
        assertEquals(0, cancelled.size)
    }

    @Test
    fun cancelDoesNotSend() {
        val sent = ArrayList<String>()
        val cancelled = ArrayList<String>()
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SmsConfirmDialog(SmsConfirmCard("p2", null, "5551234567", "hi"), { sent.add(it) }, { cancelled.add(it) })
            }
        }
        compose.onNodeWithText("Not in your contacts").assertIsDisplayed()
        compose.onNodeWithText("Cancel").performClick()
        assertEquals(listOf("p2"), cancelled)
        assertEquals(0, sent.size)
    }
}
