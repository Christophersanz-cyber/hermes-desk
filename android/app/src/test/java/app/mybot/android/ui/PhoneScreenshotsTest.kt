package app.mybot.android.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeWithVelocity
import java.io.File
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Renders the phone screens to PNGs when run with -Pshots=<dir>. Skipped otherwise. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w360dp-h780dp-xxhdpi")
class PhoneScreenshotsTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private fun shoot(name: String, advanceMs: Long = 1_500, content: @Composable () -> Unit) {
        val dir = System.getProperty("mybot.shots").orEmpty()
        assumeTrue("set -Pshots=<dir> to render screenshots", dir.isNotBlank())
        // The shimmer loops forever, so drive the clock by hand instead of waiting for idle.
        compose.mainClock.autoAdvance = false
        compose.setContent(content)
        compose.mainClock.advanceTimeBy(advanceMs)
        val view = compose.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        File(dir, "$name.png").parentFile?.mkdirs()
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun pair() = shoot("pair") { PreviewPair() }
    @Test fun bots() = shoot("bots") { PreviewBots() }
    @Test fun chat() = shoot("chat") { PreviewChat() }
    @Test fun settings() = shoot("settings") { PreviewSettings() }
    @Test fun settingsVersion() = shoot("settings-update-version") { PreviewSettingsVersion() }
    @Test fun settingsUpToDate() = shoot("settings-update-current") { PreviewSettingsCurrent() }
    @Test fun settingsUpdateAvailable() = shoot("settings-update-available") { PreviewSettingsAvailable() }
    @Test fun settingsDownloading() = shoot("settings-update-downloading") { PreviewSettingsDownloading() }
    @Test fun botsLight() = shoot("bots-light") { PreviewBotsLight() }
    @Test fun chatLight() = shoot("chat-light") { PreviewChatLight() }
    @Test fun chatApproval() = shoot("chat-approval") { PreviewChatApproval() }
    @Test fun chatEmpty() = shoot("chat-empty") { PreviewChatEmpty() }
    @Test fun chatCalendar() = shoot("android-calendar-chat") { PreviewChatCalendar() }
    @Test fun drawer() = shoot("drawer") { PreviewDrawer() }
    @Test fun brainPicker() = shoot("brain-picker") { PreviewModelSheet() }
    @Test fun chatOffline() = shoot("chat-offline") { PreviewChatOffline() }
    @Test fun chatDesktop() = shoot("chat-desktop") { PreviewChatDesktop() }
    @Test fun chatDesktopLight() = shoot("chat-desktop-light") { PreviewChatDesktopLight() }
    @Test fun botsDesktop() = shoot("bots-desktop") { PreviewBotsDesktop() }
    @Test fun chatFallback() = shoot("usage-meter/chat-fallback") { PreviewChatFallback() }
    @Test fun chatMeter() = shoot("usage-meter/chat-meter") { PreviewChatMeter() }
    @Test fun usageTip() = shoot("usage-meter/usage-tooltip") { PreviewUsageTip() }
    @Test fun usageRings() = shoot("usage-meter/usage-rings") { PreviewUsageRings() }
    @Test fun settingsDesktop() = shoot("settings-desktop") { PreviewSettingsDesktop() }
    @Test fun shimmer() = shoot("shimmer/android-working") { PreviewChatWorking() }
    @Test fun shimmerMid() = shoot("shimmer/android-working-mid", 2_400) { PreviewChatWorking() }
    @Test fun shimmerLight() = shoot("shimmer/android-working-light") { PreviewChatWorkingLight() }
    @Test fun shimmerDesktop() = shoot("shimmer/android-working-desktop") { PreviewChatWorkingDesktop() }
    @Test fun shimmerThinking() = shoot("shimmer/android-thinking") { PreviewChatThinking() }
    @Test fun timer() = shoot("timer/android-timer") { PreviewChatTimer() }
    @Test fun timerLight() = shoot("timer/android-timer-light") { PreviewChatTimerLight() }
    @Test fun timerDesktop() = shoot("timer/android-timer-desktop") { PreviewChatTimerDesktop() }
    @Test fun worked() = shoot("timer/android-worked") { PreviewChatWorked() }
    @Test fun attachComposer() = shoot("attachments/composer-chips") { PreviewAttachComposer() }
    @Test fun attachSent() = shoot("attachments/sent-bubble") { PreviewAttachSent() }
    @Test fun backupUnpaired() = shoot("backup-unpaired") { PreviewBackupUnpaired() }
    @Test fun backupPaired() = shoot("backup-paired") { PreviewBackupPaired() }
    @Test fun voiceSpeaking1() = shoot("voice/speaking-1", 1_700) { PreviewChatSpeakingLow() }
    @Test fun voiceSpeaking2() = shoot("voice/speaking-2", 2_050) { PreviewChatSpeakingMid() }
    @Test fun voiceSpeaking3() = shoot("voice/speaking-3", 2_400) { PreviewChatSpeakingHigh() }
    @Test fun voiceSpeakingLight() = shoot("voice/speaking-light", 2_000) { PreviewChatSpeakingLight() }
    @Test fun voiceListening() = shoot("voice/listening", 2_000) { PreviewChatListening() }
    @Test fun voiceThinking() = shoot("voice/thinking", 2_000) { PreviewChatThinkingVoice() }
    @Test fun elevationCommand() = shoot("elevation/command") { PreviewElevationCommand() }
    @Test fun elevationOverview() = shoot("elevation/overview") { PreviewElevationOverview() }
    @Test fun elevationChecklist() = shoot("elevation/checklist") { PreviewElevationChecklist() }
    @Test fun elevationQuestions() = shoot("elevation/questions") { PreviewElevationQuestions() }

    @Test
    fun elevationSwipeToChecklist() {
        val dir = System.getProperty("mybot.shots").orEmpty()
        assumeTrue("set -Pshots=<dir> to render screenshots", dir.isNotBlank())
        compose.setContent { PreviewElevationOverview() }
        compose.waitForIdle()
        compose.onNodeWithTag("elevation-section-body").performTouchInput {
            swipeWithVelocity(Offset(width * 0.75f, centerY), Offset(width * 0.25f, centerY), 1_200f)
        }
        compose.waitForIdle()
        val view = compose.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        compose.runOnUiThread { view.draw(Canvas(bitmap)) }
        File(dir, "elevation/after-swipe-checklist.png").parentFile?.mkdirs()
        File(dir, "elevation/after-swipe-checklist.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
