package app.mybot.android

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import app.mybot.android.data.ATTACHMENT_MIME
import app.mybot.android.data.attachmentMime
import app.mybot.android.data.newCameraUri
import app.mybot.android.sms.SmsRuntime
import app.mybot.android.ui.DeskRoot
import app.mybot.android.ui.SmsConfirmCard
import app.mybot.android.ui.SmsConfirmDialog
import app.mybot.android.ui.LocalReplyFiles
import app.mybot.android.ui.ReplyFileActions
import app.mybot.android.ui.MyBotTheme
import app.mybot.android.ui.ThemeColors
import app.mybot.android.watch.ReplyWatchWorker
import io.github.g00fy2.quickie.QRResult
import io.github.g00fy2.quickie.ScanQRCode

class MainActivity : ComponentActivity() {
    private val model: DeskViewModel by viewModels()
    private var scanBackup = false
    private val scanQr = registerForActivityResult(ScanQRCode()) { result ->
        val text = (result as? QRResult.QRSuccess)?.content?.rawValue
        val forBackup = scanBackup
        scanBackup = false
        if (!text.isNullOrBlank()) {
            if (forBackup) model.pairBackup(text, "", "") else model.pair(text, "", "")
        }
    }
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) model.toggleTalk()
        else { /* DeskViewModel keeps listening off */ }
    }

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* replies still catch up on return */ }
    private var cameraUri: Uri? = null
    private val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (!uris.isNullOrEmpty()) model.addAttachments(uris)
    }
    private val takePhoto = registerForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val uri = cameraUri
        cameraUri = null
        if (saved && uri != null) model.addAttachments(listOf(uri))
    }
    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launchCamera()
        else model.showNotice("The camera is off for Elevate OS. You can still choose a photo from files.")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        model.openChat(intent?.getStringExtra(ReplyWatchWorker.EXTRA_SLUG))
        setContent {
            val state by model.state.collectAsState()
            MyBotTheme(colors = ThemeColors.from(state.themeColors)) {
              CompositionLocalProvider(LocalReplyFiles provides replyFiles) {
                var handledInstall by remember { mutableIntStateOf(0) }
                LaunchedEffect(state.updateInstallRequest) {
                    val request = state.updateInstallRequest
                    if (request == 0 || request == handledInstall) return@LaunchedEffect
                    handledInstall = request
                    val file = model.updateApk() ?: return@LaunchedEffect
                    if (!canInstallPackages(this@MainActivity)) {
                        model.showUnknownApps()
                    } else {
                        startActivity(installPackageIntent(this@MainActivity, file))
                    }
                }
                DeskRoot(
                    state = state,
                    onPair = { scanned, host, code -> model.pair(scanned, host, code) },
                    onScan = {
                        scanBackup = false
                        scanQr.launch(null)
                    },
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
                    onCheckPage = { itemId, done -> model.togglePageItem(itemId, done) },
                    onClearPage = { model.clearPageTicks() },
                    onOpenPageList = { model.openPageList() },
                    onClosePageList = { model.closePageList() },
                    onOpenBot = { slug -> model.openCreatedBot(slug) },
                    onClosePage = { model.closePage() },
                    onTalk = { requestTalk() },
                    onStopSpeech = { model.stopSpeech() },
                    onVoiceSpeed = { model.setVoiceSpeed(it) },
                    onSpeakReplies = { model.setSpeakReplies(it) },
                    onThemeColors = { model.setThemeColors(it) },
                    onForget = { model.forget() },
                    onOpenModels = { model.openModelPicker(it) },
                    onPickModel = { mode, provider, id -> model.pickModel(mode, provider, id) },
                    onAttachFiles = { pickFiles.launch(ATTACHMENT_MIME) },
                    onTakePhoto = { requestPhoto() },
                    onRemoveAttachment = { model.removeAttachment(it) },
                    onCheckUpdates = { model.checkForUpdates() },
                    onApplyUpdate = { model.applyUpdate() },
                    onDismissUnknownApps = { model.dismissUnknownApps() },
                    onRetry = { model.retryLink() },
                    onPairBackup = { scanned, host, code -> model.pairBackup(scanned, host, code) },
                    onScanBackup = {
                        scanBackup = true
                        scanQr.launch(null)
                    },
                    onRemoveBackup = { model.removeBackup() },
                    onOpenUnknownApps = {
                        model.awaitUnknownAppsReturn()
                        startActivity(unknownAppsIntent(this@MainActivity))
                    },
                    onTextsEnabled = { on ->
                        model.setTextsEnabled(on)
                        if (on) requestTextPermissions()
                    },
                    onAllowTexts = { requestTextPermissions() },
                    onNotificationAccess = { openNotificationAccess() },
                    onElevationWorkspace = { model.setElevationWorkspaceEnabled(it) },
                    onOpenElevation = { model.openElevation() },
                    onCloseElevation = { model.closeElevation() },
                    onRefreshElevation = { model.refreshElevationCommand() },
                    onElevationSearch = { model.setElevationSearch(it) },
                    onOpenElevationEngagement = { model.openElevationEngagement(it) },
                    onCloseElevationEngagement = { model.closeElevationEngagement() },
                    onRunElevationHalo = { model.runElevationHalo() },
                    onReplyElevationQuestion = { dealId, reply -> model.replyElevationQuestion(dealId, reply) },
                )
                val waiting by SmsRuntime.pending.collectAsState()
                SmsConfirmDialog(
                    card = waiting.firstOrNull()?.let { SmsConfirmCard(it.id, it.name, it.number, it.body) },
                    onSend = { SmsRuntime.confirm(it) },
                    onCancel = { SmsRuntime.cancel(it) },
                )
              }
            }
        }
    }

    /** Reply files: download from the computer that holds the chat, then open or share. */
    private val replyFiles = object : ReplyFileActions {
        override suspend fun load(messageId: String, index: Int): ByteArray? = model.attachmentBytes(messageId, index)
        override fun open(messageId: String, index: Int, name: String, share: Boolean) {
            lifecycleScope.launch {
                val file = model.attachmentFile(messageId, index, name)
                if (file == null) {
                    model.showNotice("$name could not be downloaded from your computer.")
                    return@launch
                }
                val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.files", file)
                val mime = attachmentMime(name)
                val intent = if (share) {
                    Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
                } else {
                    Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                }
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                val chooser = Intent.createChooser(intent, if (share) "Share $name" else "Open $name")
                try {
                    startActivity(chooser)
                } catch (_: ActivityNotFoundException) {
                    model.showNotice("No app on this phone can open $name.")
                }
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
        if (model.takeUnknownAppsReturn() && canInstallPackages(this)) {
            model.updateApk()?.let { startActivity(installPackageIntent(this, it)) }
        }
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

    private val askTexts = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        model.refreshTextAccess()
    }

    /** Contacts, read texts and send texts: one prompt each for whatever is still missing. */
    private fun requestTextPermissions() {
        val missing = model.missingTextPermissions().map { "android.permission.$it" }
        if (missing.isNotEmpty()) askTexts.launch(missing.toTypedArray())
    }

    /** Notification access is not a runtime permission. Android only grants it from its own settings page. */
    private fun openNotificationAccess() {
        try {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        } catch (_: ActivityNotFoundException) {
            model.showNotice("Open Settings, then Notifications, then Notification access, and turn on Elevate OS.")
        }
    }

    private fun requestPhoto() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            launchCamera()
        } else {
            askCamera.launch(Manifest.permission.CAMERA)
        }
    }

    private fun launchCamera() {
        val uri = runCatching { newCameraUri(this) }.getOrNull() ?: run {
            model.showNotice("The camera could not be opened. You can still choose a photo from files.")
            return
        }
        cameraUri = uri
        takePhoto.launch(uri)
    }

    private fun requestTalk() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            model.toggleTalk()
        } else {
            askMic.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
}
