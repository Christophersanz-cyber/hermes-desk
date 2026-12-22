package app.mybot.android.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import app.mybot.android.DeskUiState
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LinkStatus
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Opening or switching a chat must land on the newest message (the "opens at the top" bug). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h780dp-xxhdpi")
class ChatScrollTest {
    @get:Rule val compose = createComposeRule()

    private val myBot = Bot("my-bot", "Elevate OS")
    private val mail = Bot("mail", "Mail")

    private fun history(prefix: String, n: Int) =
        (0 until n).map { ChatMessage("$prefix$it", if (it % 2 == 0) "user" else "assistant", "$prefix message $it\nwith a second line") }

    private var state by mutableStateOf(DeskUiState(status = LinkStatus.Connected))

    private fun show() {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                ChatScreen(state, onSelect = {}, onDraft = {}, onSend = {}, onStop = {}, onApproval = { _, _ -> }, onTalk = {}, onOpenDrawer = {})
            }
        }
    }

    @Test
    fun historyThatArrivesAfterOpeningStillLandsOnTheNewestMessage() {
        state = DeskUiState(status = LinkStatus.Connected, selected = myBot)
        show()
        compose.waitForIdle()
        state = state.copy(messages = history("My", 60))
        compose.waitForIdle()
        compose.onNodeWithText("My message 59", substring = true).assertIsDisplayed()
        compose.onNodeWithText("My message 0", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("Jump to latest").assertDoesNotExist()
    }

    @Test
    fun switchingFromOneBotToAnotherOpensTheNewChatAtTheBottom() {
        state = DeskUiState(status = LinkStatus.Connected, selected = myBot, messages = history("My", 60))
        show()
        compose.waitForIdle()
        // Scroll the first chat up to the top, like reading old messages.
        compose.onNodeWithTag("chat-list").performScrollToIndex(59)
        compose.waitForIdle()
        compose.onNodeWithText("My message 0", substring = true).assertIsDisplayed()
        // Switch to Mail the way the view model does: clear, then history arrives.
        state = state.copy(selected = mail, messages = emptyList())
        compose.waitForIdle()
        state = state.copy(messages = history("Mail", 45))
        compose.waitForIdle()
        compose.onNodeWithText("Mail message 44", substring = true).assertIsDisplayed()
        compose.onNodeWithText("Mail message 0", substring = true).assertDoesNotExist()
    }

    @Test
    fun newRepliesKeepThePinWhenAtTheBottomButDoNotYankWhenReadingOlderMessages() {
        state = DeskUiState(status = LinkStatus.Connected, selected = myBot, messages = history("My", 40))
        show()
        compose.waitForIdle()
        state = state.copy(messages = state.messages + ChatMessage("new1", "assistant", "Fresh reply one"))
        compose.waitForIdle()
        compose.onNodeWithText("Fresh reply one").assertIsDisplayed()

        compose.onNodeWithTag("chat-list").performScrollToIndex(40)
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Jump to latest").assertIsDisplayed()
        state = state.copy(messages = state.messages + ChatMessage("new2", "assistant", "Fresh reply two"))
        compose.waitForIdle()
        compose.onNodeWithText("My message 0", substring = true).assertIsDisplayed()
        compose.onNodeWithContentDescription("Jump to latest").assertIsDisplayed()
        compose.onNodeWithText("1").assertIsDisplayed()
        compose.onNodeWithContentDescription("Jump to latest").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Fresh reply two").assertIsDisplayed()
        compose.onNodeWithContentDescription("Jump to latest").assertDoesNotExist()
    }

    @Test
    fun drawerHasAWayBackToAllChats() {
        var home = 0
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                BotDrawer(DeskUiState(bots = listOf(myBot, mail), selected = mail), onSelect = {}, onOpenSettings = {}, onHome = { home += 1 })
            }
        }
        compose.onNodeWithContentDescription("All chats").performClick()
        assertEquals(1, home)
    }

    @Test
    fun offlineChatSaysMessagesWillWait() {
        state = DeskUiState(status = LinkStatus.LaptopOffline, selected = mail, messages = history("Mail", 3))
        show()
        compose.onNodeWithText("Laptop offline", substring = true).assertIsDisplayed()
    }
}
