package app.mybot.android.ui

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h780dp-xxhdpi")
class CalendarChatUiTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun finishedCalendarAnswerShowsOnceAndComposerReturnsToIdle() {
        compose.setContent { PreviewChatCalendar() }
        compose.onNodeWithText("What's on my calendar for today").assertIsDisplayed()
        compose.onAllNodesWithText("Site walk", substring = true).assertCountEquals(1)
        compose.onAllNodesWithText("Budget review", substring = true).assertCountEquals(1)
        compose.onNodeWithText("Used Google Calendar").assertIsDisplayed()
        compose.onNodeWithText("Google Calendar is working", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Google Calendar: Google Calendar", substring = true).assertDoesNotExist()
        compose.onNodeWithTag("attach-file").assertIsDisplayed()
        compose.onNodeWithContentDescription("Send").assertIsDisplayed()
        compose.onNodeWithContentDescription("Stop").assertDoesNotExist()
    }
}
