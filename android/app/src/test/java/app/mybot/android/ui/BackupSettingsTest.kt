package app.mybot.android.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import app.mybot.android.DeskUiState
import app.mybot.android.data.LinkStatus
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class BackupSettingsTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun settingsShowsTheBackupFormUntilOneIsSaved() {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SettingsScreen(
                    DeskUiState(status = LinkStatus.Connected, version = "1.0.19"),
                    onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {},
                )
            }
        }
        compose.onNodeWithText("Add backup").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Scan QR code").assertIsDisplayed()
        compose.onNodeWithText("Backup address").assertIsDisplayed()
    }

    @Test
    fun aSavedBackupShowsItsAddressAndRemove() {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SettingsScreen(
                    DeskUiState(
                        status = LinkStatus.Connected,
                        laptopStatus = LinkStatus.LaptopOffline,
                        version = "1.0.19",
                        backupUrl = "http://mybot-node.taila78c8c.ts.net:18791/",
                        backupReachable = false,
                        usingBackup = false,
                    ),
                    onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {},
                )
            }
        }
        compose.onNodeWithText("Laptop offline").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("mybot-node.taila78c8c.ts.net").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Not connected").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Remove backup").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun usingTheBackupNamesThatComputer() {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                SettingsScreen(
                    DeskUiState(
                        status = LinkStatus.Connected,
                        laptopStatus = LinkStatus.LaptopOffline,
                        version = "1.0.19",
                        backupUrl = "http://mybot-node.taila78c8c.ts.net:18791/",
                        backupReachable = true,
                        usingBackup = true,
                    ),
                    onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {},
                )
            }
        }
        compose.onNodeWithText("On your backup computer", substring = true).performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Connected").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("This phone is using this computer.").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Remove backup").performScrollTo().assertIsDisplayed()
    }
}
