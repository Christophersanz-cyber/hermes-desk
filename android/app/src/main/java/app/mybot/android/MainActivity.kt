package app.mybot.android

import android.Manifest
import android.content.pm.PackageManager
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

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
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
                    onSend = { model.send() },
                    onStop = { model.stop() },
                    onApproval = { id, choice -> model.answerApproval(id, choice) },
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

    private fun requestTalk() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            model.toggleTalk()
        } else {
            askMic.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
}
