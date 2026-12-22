package app.mybot.android.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import app.mybot.android.DeskUiState
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LinkStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h780dp-xxhdpi")
class VoiceStopUiTest {
    @get:Rule val compose = createComposeRule()

    private val bot = Bot("my-bot", "Elevate OS")
    private var state by mutableStateOf(
        DeskUiState(status = LinkStatus.Connected, selected = bot, messages = listOf(ChatMessage("1", "assistant", "Hello there"))),
    )
    private val calls = ArrayList<String>()

    private fun show() {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                ChatScreen(
                    state, onSelect = { calls.add("select") }, onDraft = {}, onSend = { calls.add("send") }, onStop = { calls.add("stop") },
                    onApproval = { _, _ -> }, onTalk = { calls.add("talk") }, onOpenDrawer = {}, onStopSpeech = { calls.add("stopSpeech") },
                )
            }
        }
    }

    @Test fun speakingShowsTheBigHaloAndTappingItOnlyStopsSpeech() {
        state = state.copy(speaking = true, speechLevel = 0.6f)
        show()
        compose.onNodeWithTag("halo-stop").assertExists()
        compose.onNodeWithTag("halo-stop").assertContentDescriptionEquals("Stop speaking")
        compose.onNodeWithTag("halo-stop").performClick()
        assertEquals(listOf("stopSpeech"), calls)
    }

    @Test fun theTopBarHaloAlsoStopsWhileSpeaking() {
        state = state.copy(speaking = true)
        show()
        compose.onNodeWithTag("halo-stop-top").performClick()
        assertEquals(listOf("stopSpeech"), calls)
    }

    @Test fun notSpeakingThereIsNoStopHaloAndTheTopHaloDoesNothing() {
        show()
        compose.onNodeWithTag("halo-stop").assertDoesNotExist()
        compose.onNodeWithTag("halo-stop-top").assertDoesNotExist()
        compose.onNodeWithTag("halo").performClick()
        assertTrue(calls.isEmpty())
    }

    @Test fun theStopHaloComesAndGoesWithTheSpeakingFlag() {
        show()
        compose.onNodeWithTag("halo-stop").assertDoesNotExist()
        state = state.copy(speaking = true)
        compose.waitForIdle()
        compose.onNodeWithTag("halo-stop").assertExists()
        state = state.copy(speaking = false)
        compose.waitForIdle()
        compose.onNodeWithTag("halo-stop").assertDoesNotExist()
    }

    @Test fun noVisibleTapToStopHintExists() {
        state = state.copy(speaking = true)
        show()
        for (hint in listOf("tap to stop", "stop speaking", "tap to", "Stop")) {
            compose.onAllNodesWithText(hint, substring = true, ignoreCase = true).assertCountEquals0()
        }
    }

    @Test fun theMicDuringSpeechJustCallsTalk() {
        state = state.copy(speaking = true)
        show()
        compose.onNodeWithContentDescription("Tap to talk").performClick()
        assertEquals(listOf("talk"), calls)
    }

    @Test fun speakingHaloStateIsSpeaking() {
        assertEquals(HaloState.Speaking, chatHaloState(state.copy(speaking = true)))
        assertEquals(HaloState.Idle, chatHaloState(state))
        assertEquals(HaloState.Listening, chatHaloState(state.copy(speaking = true, listening = true)))
        assertEquals(HaloState.Speaking, chatHaloState(state.copy(streaming = "Hi")))
        assertEquals(HaloState.Thinking, chatHaloState(state.copy(sending = true)))
    }
}

private fun androidx.compose.ui.test.SemanticsNodeInteractionCollection.assertCountEquals0() =
    assertEquals(0, fetchSemanticsNodes().size)
