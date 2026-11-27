package app.mybot.android

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import app.mybot.android.data.AUTH_REDIRECT
import app.mybot.android.ui.AuthActions
import app.mybot.android.ui.DeskRoot
import app.mybot.android.ui.MyBotTheme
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
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handleAuthIntent(intent)
        val auth = AuthActions(
            onCloudUrl = { model.setCloudUrl(it) },
            onSignIn = { email, password -> model.signIn(email, password) },
            onCreateAccount = { email, password -> model.createAccount(email, password) },
            onGoogle = { model.startGoogle() },
            onShowPairing = { model.showPairing(it) },
            onShowSignIn = { model.showSignIn(it) },
            onSignOut = { model.signOut() },
            onLinkLaptop = { model.requestLinkCode() },
            onRemoveLaptop = { model.removeLaptop() },
        )
        setContent {
            val state by model.state.collectAsState()
            MyBotTheme {
                DeskRoot(
                    state = state,
                    onPair = { scanned, host, code -> model.pair(scanned, host, code) },
                    onScan = { scanQr.launch(null) },
                    onOpenTailscale = { model.openTailscale() },
                    onSelect = { model.select(it) },
                    onOpenSettings = { model.openSettings(it) },
                    onDraft = { model.setDraft(it) },
                    onSend = { model.send() },
                    onTalk = { requestTalk() },
                    onVoiceSpeed = { model.setVoiceSpeed(it) },
                    onSpeakReplies = { model.setSpeakReplies(it) },
                    onForget = { model.forget() },
                    auth = auth,
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAuthIntent(intent)
    }

    /** Google sign-in comes back as app.mybot.android://auth-callback?code=... */
    private fun handleAuthIntent(intent: Intent?) {
        val data = intent?.dataString ?: return
        if (intent.action == Intent.ACTION_VIEW && data.startsWith(AUTH_REDIRECT)) model.finishGoogle(data)
    }

    private fun requestTalk() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            model.toggleTalk()
        } else {
            askMic.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
}
