package app.mybot.android

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import app.mybot.android.ui.DeskRoot
import app.mybot.android.ui.MyBotTheme
import app.mybot.android.ui.ThemeColors
import app.mybot.android.watch.ReplyWatchWorker
import io.github.g00fy2.quickie.QRResult
import io.github.g00fy2.quickie.ScanQRCode

class MainActivity : ComponentActivity() {
    private val model: DeskViewModel by viewModels()
    private val scanQr = registerForActivityResult(ScanQRCode()) { result ->
        val text = (result as? QRResult.QRSuccess)?.content?.rawValue
        if (!text.isNullOrBlank()) model.pair(text, "", "")
    }
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) model.toggleTalk()
        else { /* DeskViewModel keeps listening off */ }
    }

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* replies still catch up on return */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        model.openChat(intent?.getStringExtra(ReplyWatchWorker.EXTRA_SLUG))
        setContent {
            val state by model.state.collectAsState()
            MyBotTheme(colors = ThemeColors.from(state.themeColors)) {
                DeskRoot(
                    state = state,
                    onPair = { scanned, host, code -> model.pair(scanned, host, code) },
                    onScan = { scanQr.launch(null) },
                    onOpenTailscale = { model.openTailscale() },
                    onSelect = { model.select(it) },
                    onOpenSettings = { model.openSettings(it) },
                    onDraft = { model.setDraft(it) },
                    onSend = {
                        maybeAskNotifications()
                        model.send()
                    },
                    onStop = { model.stop() },
                    onApproval = { id, choice -> model.answerApproval(id, choice) },
                    onQuestion = { id, option -> model.pickQuestion(id, option) },
                    onClarify = { id, answers -> model.answerClarify(id, answers) },
                    onSendDraft = { id, recipients, subject, body, from -> model.sendDraft(id, recipients, subject, body, from) },
                    onDiscardDraft = { id -> model.discardDraft(id) },
                    onOpenPage = { id -> model.openPage(id) },
                    onOpenBot = { slug -> model.openCreatedBot(slug) },
                    onClosePage = { model.closePage() },
                    onTalk = { requestTalk() },
                    onVoiceSpeed = { model.setVoiceSpeed(it) },
                    onSpeakReplies = { model.setSpeakReplies(it) },
                    onThemeColors = { model.setThemeColors(it) },
                    onForget = { model.forget() },
                    onOpenModels = { model.openModelPicker(it) },
                    onPickModel = { mode, provider, id -> model.pickModel(mode, provider, id) },
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        model.openChat(intent.getStringExtra(ReplyWatchWorker.EXTRA_SLUG))
    }

    override fun onStart() {
        super.onStart()
        // Back on screen: stop the background watcher and catch up from the laptop.
        ReplyWatchWorker.cancel(this)
        model.onForeground()
    }

    override fun onStop() {
        model.onBackground()
        // The laptop keeps working. Watch for the reply only while one is pending.
        model.pendingWatch()?.let { ReplyWatchWorker.enqueue(this, it) }
        super.onStop()
    }

    /** Android 13+: ask once, the first time a message is sent, so a finished reply can notify. */
    private fun maybeAskNotifications() {
        if (Build.VERSION.SDK_INT < 33) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        val prefs = getSharedPreferences("mybot-ui", MODE_PRIVATE)
        if (prefs.getBoolean("asked-notifications", false)) return
        prefs.edit().putBoolean("asked-notifications", true).apply()
        askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun requestTalk() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            model.toggleTalk()
        } else {
            askMic.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
}
