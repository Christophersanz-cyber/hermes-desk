package app.mybot.android.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import app.mybot.android.DeskUiState
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatAttachment
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.PendingAttachment
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h780dp-xxhdpi")
class AttachmentUiTest {
    @get:Rule val compose = createComposeRule()

    private var removed = ""
    private var state by mutableStateOf(DeskUiState(status = LinkStatus.Connected))

    private fun show() {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                ChatScreen(
                    state,
                    onSelect = {},
                    onDraft = {},
                    onSend = {},
                    onStop = {},
                    onApproval = { _, _ -> },
                    onTalk = {},
                    onRemoveAttachment = { removed = it },
                )
            }
        }
    }

    @Test
    fun composerShowsTheAttachButtonAndRemovableChips() {
        state = DeskUiState(
            status = LinkStatus.Connected,
            selected = Bot("front-desk", "Front Desk"),
            draft = "Please review these.",
            pending = listOf(
                PendingAttachment("a", "FAKE-invoice.pdf", 18432, ""),
                PendingAttachment("b", "FAKE-referral.docx", 22016, ""),
            ),
        )
        show()
        compose.onNodeWithContentDescription("Attach a file").assertIsDisplayed().performClick()
        compose.onNodeWithText("Choose files").assertIsDisplayed()
        compose.onNodeWithText("Take a photo").assertIsDisplayed()
        compose.onNodeWithText("FAKE-invoice.pdf").assertIsDisplayed()
        compose.onNodeWithText("18 KB").assertIsDisplayed()
        compose.onNodeWithContentDescription("Remove FAKE-invoice.pdf").performClick()
        assertEquals("a", removed)
    }

    @Test
    fun sentBubbleShowsTheFileAndTheReplyCanQuoteIt() {
        state = DeskUiState(
            status = LinkStatus.Connected,
            selected = Bot("clinic", "Clinic"),
            messages = listOf(
                ChatMessage(
                    "1",
                    "user",
                    "(attachment)",
                    attachments = listOf(ChatAttachment("FAKE-invoice.pdf", 18432)),
                ),
                ChatMessage("2", "assistant", "The FAKE invoice total is 42 dollars."),
            ),
        )
        show()
        compose.onNodeWithText("FAKE-invoice.pdf").assertIsDisplayed()
        compose.onNodeWithText("18 KB").assertIsDisplayed()
        compose.onNodeWithText("(attachment)").assertDoesNotExist()
        compose.onNodeWithText("The FAKE invoice total is 42 dollars.").assertIsDisplayed()
    }

    @Test
    fun mailHasNoAttachButton() {
        state = DeskUiState(status = LinkStatus.Connected, selected = Bot("mail", "Mail", protected = true))
        show()
        compose.onNodeWithContentDescription("Attach a file").assertDoesNotExist()
    }

    @Test
    fun offlineNoticeStaysReadable() {
        state = DeskUiState(
            status = LinkStatus.LaptopOffline,
            selected = Bot("front-desk", "Front Desk"),
            notice = "The laptop is offline, so that file was not sent. Try again when Elevate OS on the laptop is on.",
            pending = listOf(PendingAttachment("a", "FAKE-note.txt", 24, "")),
        )
        show()
        compose.onNodeWithText("The laptop is offline, so that file was not sent. Try again when Elevate OS on the laptop is on.", substring = true).assertIsDisplayed()
        compose.onNodeWithText("FAKE-note.txt").assertIsDisplayed()
    }
}
