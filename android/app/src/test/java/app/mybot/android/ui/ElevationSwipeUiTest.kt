package app.mybot.android.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeWithVelocity
import androidx.compose.ui.geometry.Offset
import app.mybot.android.data.ElevationApprovalRow
import app.mybot.android.data.ElevationChecklistRow
import app.mybot.android.data.ElevationDocumentRow
import app.mybot.android.data.ElevationEngagementDetail
import app.mybot.android.data.ElevationQuestionMessage
import app.mybot.android.data.ElevationQuestionThread
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h780dp-xxhdpi")
class ElevationSwipeUiTest {
    @get:Rule val compose = createComposeRule()

    private val detail = ElevationEngagementDetail(
        id = "deal-1",
        name = "Example Engagement",
        stage = "Diligence",
        value = "$1.2M",
        summary = "Sample sell-side file for swipe checks.",
        clientName = "Sample Client",
        closingLine = "Target close next quarter",
        nextStep = "Collect remaining files",
    )
    private val questions = listOf(
        ElevationQuestionThread(
            id = "q-1",
            dealId = "deal-1",
            businessName = "Example Engagement",
            contactName = "Sample Client",
            clientEmail = "client@example.test",
            needsReply = true,
            messages = listOf(ElevationQuestionMessage("m-1", "client", "Can you confirm the timeline?", "Sample Client")),
        ),
    )

    private fun showDetail(onRunHalo: () -> Unit = {}, onReply: (String, String) -> Unit = { _, _ -> }) {
        compose.setContent {
            MyBotTheme(darkTheme = true) {
                ElevationDetailScreen(
                    detail = detail,
                    checklist = listOf(ElevationChecklistRow("c-1", "Tax returns", "Financials", "Needed")),
                    documents = listOf(ElevationDocumentRow("d-1", "overview.pdf", "Deal", "120 KB")),
                    approvals = listOf(ElevationApprovalRow("a-1", "NDA", "Intake", "Waiting")),
                    questions = questions,
                    haloText = "",
                    haloLoading = false,
                    loading = false,
                    error = null,
                    onBack = {},
                    onRunHalo = onRunHalo,
                    onReply = onReply,
                )
            }
        }
        compose.waitForIdle()
    }

    private fun swipeBodyLeft() {
        compose.onNodeWithTag("elevation-section-body").performTouchInput {
            swipeWithVelocity(Offset(width * 0.75f, centerY), Offset(width * 0.25f, centerY), 1_200f)
        }
        compose.waitForIdle()
    }

    private fun swipeBodyRight() {
        compose.onNodeWithTag("elevation-section-body").performTouchInput {
            swipeWithVelocity(Offset(width * 0.25f, centerY), Offset(width * 0.75f, centerY), 1_200f)
        }
        compose.waitForIdle()
    }

    @Test
    fun swipeLeftAndRightFollowTheTabOrderAndStopAtTheEnds() {
        showDetail()
        compose.onNodeWithTag("elevation-tab-Overview").assertIsSelected()
        compose.onNodeWithText("Sample sell-side file for swipe checks.").assertIsDisplayed()

        swipeBodyRight()
        compose.onNodeWithTag("elevation-tab-Overview").assertIsSelected()

        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Checklist").assertIsSelected()
        compose.onNodeWithText("Tax returns · Needed").assertIsDisplayed()

        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Documents").assertIsSelected()
        compose.onNodeWithText("overview.pdf").assertIsDisplayed()

        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Questions").assertIsSelected()
        compose.onNodeWithText("Can you confirm the timeline?").assertIsDisplayed()

        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Approvals").assertIsSelected()
        compose.onNodeWithText("NDA").assertIsDisplayed()

        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Halo").assertIsSelected()
        compose.onNodeWithText("Run SDE / EBITDA review").assertIsDisplayed()

        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Halo").assertIsSelected()

        swipeBodyRight()
        compose.onNodeWithTag("elevation-tab-Approvals").assertIsSelected()
    }

    @Test
    fun tappingATabUsesTheSameSectionAsSwiping() {
        showDetail()
        compose.onNodeWithTag("elevation-tab-Documents").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("overview.pdf").assertIsDisplayed()
        swipeBodyRight()
        compose.onNodeWithTag("elevation-tab-Checklist").assertIsSelected()
    }

    @Test
    fun verticalScrollDoesNotChangeSections() {
        showDetail()
        compose.onNodeWithTag("elevation-section-body").performTouchInput {
            swipeWithVelocity(Offset(centerX, centerY + 80f), Offset(centerX, centerY - 80f), 800f)
        }
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-tab-Overview").assertIsSelected()
        compose.onNodeWithText("Sample sell-side file for swipe checks.").assertIsDisplayed()
    }

    @Test
    fun swipingTheTabStripDoesNotChangeSections() {
        showDetail()
        compose.onNodeWithTag("elevation-section-tabs").performTouchInput { swipeLeft() }
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-tab-Overview").assertIsSelected()
    }

    @Test
    fun edgeSwipeDoesNotChangeSections() {
        showDetail()
        compose.onNodeWithTag("elevation-section-body").performTouchInput {
            swipeWithVelocity(Offset(8f, centerY), Offset(180f, centerY), 1200f)
        }
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-tab-Overview").assertIsSelected()
    }

    @Test
    fun replyDraftsSurviveASwipeAndSwipeDoesNotSendOrRunHalo() {
        var replies = 0
        var haloRuns = 0
        showDetail(onRunHalo = { haloRuns += 1 }, onReply = { _, _ -> replies += 1 })
        compose.onNodeWithTag("elevation-tab-Questions").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-reply-q-1").performTextInput("Draft stays here")
        compose.waitForIdle()
        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Approvals").assertIsSelected()
        swipeBodyRight()
        compose.onNodeWithTag("elevation-tab-Questions").assertIsSelected()
        compose.onNodeWithText("Draft stays here").assertIsDisplayed()
        compose.onNodeWithTag("elevation-tab-Halo").performClick()
        compose.waitForIdle()
        swipeBodyLeft()
        compose.onNodeWithTag("elevation-tab-Halo").assertIsSelected()
        org.junit.Assert.assertEquals(0, replies)
        org.junit.Assert.assertEquals(0, haloRuns)
    }

    @Test
    fun swipeStartingInTheReplyFieldDoesNotChangeSections() {
        showDetail()
        compose.onNodeWithTag("elevation-tab-Questions").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-reply-q-1").performTouchInput { swipeLeft() }
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-tab-Questions").assertIsSelected()
    }
}
