package app.mybot.android

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import android.net.Uri
import app.mybot.android.data.ATTACHMENT_MAX_BYTES
import app.mybot.android.data.CHECKING_DETAIL
import app.mybot.android.data.NETWORK_DETAIL
import app.mybot.android.data.PhoneUpdateClient
import app.mybot.android.data.READY_DETAIL
import app.mybot.android.data.UpdateCheckException
import app.mybot.android.data.shouldAutoCheck
import app.mybot.android.data.ATTACHMENT_OFFLINE
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatAttachment
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.ChatModelCatalog
import app.mybot.android.data.ChatModelChoice
import app.mybot.android.data.ChatModelGroup
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.CompanionException
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.AppVisibility
import app.mybot.android.data.LiveActivity
import app.mybot.android.data.PendingAttachment
import app.mybot.android.data.PendingWatch
import app.mybot.android.data.ResumeAction
import app.mybot.android.data.parseWorked
import app.mybot.android.data.resumeAction
import app.mybot.android.data.shouldWatchInBackground
import app.mybot.android.data.QueuedMessage
import app.mybot.android.data.SecureStore
import app.mybot.android.data.StreamState
import app.mybot.android.data.UsageMeter
import app.mybot.android.data.applyFlushedMessages
import app.mybot.android.data.mergeSinceMessages
import app.mybot.android.data.httpCodeOf
import app.mybot.android.data.normalizePairingCode
import app.mybot.android.data.parsePairingInput
import app.mybot.android.data.attachmentTooLarge
import app.mybot.android.data.queueAfterSendFailure
import app.mybot.android.data.readPickedAttachments
import app.mybot.android.data.reconnectDelayMs
import app.mybot.android.data.reduceStream
import app.mybot.android.data.sameOpenChat
import app.mybot.android.voice.ReplySpeech
import app.mybot.android.voice.TalkInput
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

data class DeskUiState(
    val status: LinkStatus = LinkStatus.Unpaired,
    val notice: String? = null,
    val bots: List<Bot> = emptyList(),
    val messages: List<ChatMessage> = emptyList(),
    val streaming: String = "",
    val sending: Boolean = false,
    val listening: Boolean = false,
    val draft: String = "",
    val selected: Bot? = null,
    val showSettings: Boolean = false,
    val voiceSpeed: Float = 1.0f,
    val speakReplies: Boolean = true,
    val themeColors: String = "mybot",
    val queued: Int = 0,
    val accountName: String = "",
    val version: String = "1.0.11",
    /** idle, checking, current, available, downloading, ready, error */
    val updatePhase: String = "idle",
    val updateDetail: String = "",
    val updateLatest: String = "",
    val updatePercent: Int? = null,
    val updateNotes: String = "",
    val updateInstallRequest: Int = 0,
    val showUnknownApps: Boolean = false,
    /** Files chosen in the composer, not sent yet. */
    val pending: List<PendingAttachment> = emptyList(),
    val desktopVersion: String = "",
    val approvalId: String = "",
    val approvalText: String = "",
    val modelLabel: String = "Auto",
    val modelChoice: ChatModelChoice = ChatModelChoice(),
    val modelGroups: List<ChatModelGroup> = emptyList(),
    val showModelPicker: Boolean = false,
    val meter: UsageMeter? = null,
    /** The live status line for this phone's own send: the latest real step from the laptop. */
    val activity: String = "",
    /** When the laptop says this phone's request started (ISO), for the live timer. */
    val workStart: String = "",
    /** A chat started on the laptop that is still working, with its latest real step. */
    val remote: LiveActivity = LiveActivity(),
    val openPage: app.mybot.android.data.PageView? = null,
)

class DeskViewModel(application: Application) : AndroidViewModel(application) {
    private val store = SecureStore(application)
    private val client = CompanionClient()
    private val updates = PhoneUpdateClient()
    private val currentCode = packageVersionCode(application)
    private var pendingApkUrl: String? = null
    private var downloadedApk: File? = null
    private var waitingForUnknownApps = false
    private val talk = TalkInput(application)
    private val speech = ReplySpeech(application)
    private val _state = MutableStateFlow(
        DeskUiState(
            voiceSpeed = store.voiceSpeed,
            speakReplies = store.speakReplies,
            themeColors = store.themeColors,
            queued = store.loadQueue().size,
            version = packageVersion(application),
        )
    )
    val state: StateFlow<DeskUiState> = _state
    private var reconnectJob: Job? = null
    private var attempts = 0
    private var lastFlush = 0L

    private var activityJob: Job? = null

    init {
        speech.speed = store.voiceSpeed
        if (store.isPaired()) startLink() else _state.update { it.copy(status = LinkStatus.Unpaired) }
        if (shouldAutoCheck(store.lastUpdateCheckMs, System.currentTimeMillis())) checkForUpdates()
        activityJob = viewModelScope.launch {
            while (true) {
                delay(2_000)
                runCatching { pollActivity() }
            }
        }
    }

    private var sendJob: Job? = null
    @Volatile private var sendTurn = 0
    private var pendingOpen: String? = null

    /** A notification tap: open that chat now, or as soon as the bot list arrives. */
    fun openChat(slug: String?) {
        val clean = slug?.trim().orEmpty()
        if (clean.isEmpty()) return
        val bot = _state.value.bots.find { it.slug == clean }
        if (bot != null) { pendingOpen = null; select(bot) } else pendingOpen = clean
    }

    /** What the background watcher needs when the app leaves the screen, or null when nothing is pending. */
    fun pendingWatch(): PendingWatch? {
        val current = _state.value
        val bot = current.selected ?: return null
        if (!shouldWatchInBackground(current.sending, current.remote.busy)) return null
        val last = current.messages.lastOrNull { it.role == "assistant" }
        return PendingWatch(bot.slug, bot.displayName, last?.id, last?.text)
    }

    /**
     * Back on screen (onStart): reconnect and pull the latest messages and live line, so a reply
     * that finished while away appears and a running one keeps its true timer.
     */
    fun onForeground() {
        AppVisibility.foreground = true
        viewModelScope.launch { runCatching { catchUp() } }
    }

    fun onBackground() {
        AppVisibility.foreground = false
    }

    private suspend fun catchUp() {
        val slug = _state.value.selected?.slug ?: return
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val live = client.activity(base, token, slug)
        when (resumeAction(_state.value.sending, live)) {
            ResumeAction.KeepStreaming -> Unit
            ResumeAction.StopAndReload -> {
                // The stream died in the background; the laptop already finished and saved the reply.
                sendTurn += 1
                sendJob?.cancel()
                _state.update { it.copy(sending = false, streaming = "", activity = "", workStart = "", remote = live) }
                refreshMessages(slug)
            }
            ResumeAction.Reload -> {
                _state.update { if (it.selected?.slug == slug) it.copy(remote = live) else it }
                refreshMessages(slug)
            }
        }
    }

    /** Chats started on the laptop show the same live line the desktop shows, then the reply. */
    private suspend fun pollActivity() {
        val current = _state.value
        val slug = current.selected?.slug ?: return
        if (current.sending || current.status != LinkStatus.Connected || current.showSettings) return
        // Off screen, the background watcher (ReplyWatchWorker) does the polling instead.
        if (!AppVisibility.foreground) return
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val next = client.activity(base, token, slug)
        val before = _state.value
        if (before.selected?.slug != slug || before.sending) return
        _state.update { it.copy(remote = next) }
        if (before.remote.busy != next.busy) runCatching { refreshMessages(slug) }
    }

    fun startLink() {
        reconnectJob?.cancel()
        reconnectJob = viewModelScope.launch { loop() }
    }

    private suspend fun loop() {
        while (store.isPaired()) {
            val status = probe()
            _state.update { it.copy(status = status) }
            if (status == LinkStatus.Connected) {
                attempts = 0
                runCatching { refreshBots() }
                flushQueue()
                delay(8_000)
            } else {
                _state.update { it.copy(status = if (status == LinkStatus.TailscaleOff) status else LinkStatus.Reconnecting) }
                delay(reconnectDelayMs(attempts))
                attempts += 1
                if (status == LinkStatus.TailscaleOff) {
                    _state.update { it.copy(status = LinkStatus.TailscaleOff) }
                }
            }
        }
        _state.update { it.copy(status = LinkStatus.Unpaired, bots = emptyList(), messages = emptyList()) }
    }

    private suspend fun probe(): LinkStatus {
        val base = store.baseUrl ?: return LinkStatus.Unpaired
        val token = store.token ?: return LinkStatus.Unpaired
        return try {
            val session = client.session(base, token)
            _state.update {
                it.copy(
                    desktopVersion = session.optString("version"),
                    accountName = session.optString("accountName"),
                    notice = null,
                )
            }
            LinkStatus.Connected
        } catch (error: CompanionException) {
            if (error.code == 401) {
                store.clearPairing()
                LinkStatus.Unpaired
            } else if (!tailscaleOn()) LinkStatus.TailscaleOff else LinkStatus.LaptopOffline
        } catch (_: Exception) {
            if (!tailscaleOn()) LinkStatus.TailscaleOff else LinkStatus.LaptopOffline
        }
    }

    private fun tailscaleOn(): Boolean {
        val context = getApplication<Application>()
        val installed = runCatching {
            context.packageManager.getPackageInfo("com.tailscale.ipn", 0)
            true
        }.getOrDefault(false)
        if (!installed) return false
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        return cm.allNetworks.any { network ->
            val caps = cm.getNetworkCapabilities(network) ?: return@any false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        }
    }

    fun openTailscale() {
        val context = getApplication<Application>()
        val launch = context.packageManager.getLaunchIntentForPackage("com.tailscale.ipn")
            ?: Intent(Intent.ACTION_VIEW).setData(android.net.Uri.parse("https://play.google.com/store/apps/details?id=com.tailscale.ipn"))
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launch)
    }

    fun pair(scanned: String, host: String, code: String) {
        viewModelScope.launch {
            val target = parsePairingInput(scanned, code, host)
            val base = target?.baseUrl
            val pairCode = target?.code ?: normalizePairingCode(code)
            if (base == null || pairCode.isBlank()) {
                _state.update { it.copy(notice = "Enter the laptop address and the short code, or scan the QR.") }
                return@launch
            }
            try {
                val token = client.pair(base, pairCode)
                store.baseUrl = base
                store.token = token
                _state.update { it.copy(notice = null, status = LinkStatus.Connected) }
                startLink()
                refreshBots()
            } catch (error: Exception) {
                _state.update { it.copy(notice = error.message ?: "Pairing failed.") }
            }
        }
    }

    fun forget() {
        store.clearPairing()
        store.saveQueue(emptyList())
        _state.update { DeskUiState(voiceSpeed = store.voiceSpeed, speakReplies = store.speakReplies, themeColors = store.themeColors) }
    }

    fun select(bot: Bot?) {
        _state.update {
            it.copy(
                selected = bot,
                messages = emptyList(),
                streaming = "",
                activity = "",
                workStart = "",
                remote = LiveActivity(),
                showSettings = false,
                draft = "",
                approvalId = "",
                approvalText = "",
                showModelPicker = false,
                modelLabel = "Auto",
                modelChoice = ChatModelChoice(),
                modelGroups = emptyList(),
                meter = null,
            )
        }
        if (bot != null) viewModelScope.launch {
            refreshMessages(bot.slug)
            refreshModels(bot.slug)
            refreshMeter(bot.slug)
        }
    }

    fun openModelPicker(open: Boolean) { _state.update { it.copy(showModelPicker = open) } }

    fun pickModel(mode: String, provider: String, model: String) {
        val bot = _state.value.selected ?: return
        viewModelScope.launch {
            val base = store.baseUrl ?: return@launch
            val token = store.token ?: return@launch
            try {
                applyCatalog(client.setModel(base, token, bot.slug, mode, provider, model))
                refreshMeter(bot.slug)
            } catch (error: Exception) {
                _state.update { it.copy(notice = error.message ?: "My Bot could not change the model.", showModelPicker = false) }
            }
        }
    }

    fun openSettings(open: Boolean) { _state.update { it.copy(showSettings = open) } }

    fun checkForUpdates() {
        if (_state.value.updatePhase == "checking" || _state.value.updatePhase == "downloading") return
        store.lastUpdateCheckMs = System.currentTimeMillis()
        _state.update { it.copy(updatePhase = "checking", updateDetail = CHECKING_DETAIL, updatePercent = null) }
        viewModelScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching { updates.check(_state.value.version, currentCode) }
            }
            result.fold(
                onSuccess = { evaluation ->
                    pendingApkUrl = evaluation.apkUrl.ifBlank { null }
                    if (evaluation.phase != "available") downloadedApk = null
                    _state.update {
                        it.copy(
                            updatePhase = evaluation.phase,
                            updateDetail = evaluation.detail,
                            updateLatest = evaluation.latestName,
                            updateNotes = evaluation.notes,
                            updatePercent = null,
                        )
                    }
                },
                onFailure = { error ->
                    val detail = (error as? UpdateCheckException)?.message?.ifBlank { null } ?: NETWORK_DETAIL
                    _state.update { it.copy(updatePhase = "error", updateDetail = detail, updatePercent = null) }
                },
            )
        }
    }

    /** Download the release APK, then ask the activity to open the package installer. */
    fun applyUpdate() {
        val phase = _state.value.updatePhase
        if (phase == "ready" && downloadedApk?.isFile == true) {
            requestInstall()
            return
        }
        if (phase == "downloading" || phase == "checking") return
        val url = pendingApkUrl ?: return
        val dest = File(getApplication<Application>().cacheDir, "updates/MyBot-update.apk")
        _state.update { it.copy(updatePhase = "downloading", updateDetail = "Downloading 0%.", updatePercent = 0) }
        viewModelScope.launch {
            val saved = withContext(Dispatchers.IO) {
                runCatching {
                    updates.download(url, dest) { percent ->
                        _state.update { it.copy(updatePhase = "downloading", updateDetail = "Downloading $percent%.", updatePercent = percent) }
                    }
                    dest
                }
            }
            saved.fold(
                onSuccess = { file ->
                    downloadedApk = file
                    _state.update { it.copy(updatePhase = "ready", updateDetail = READY_DETAIL, updatePercent = 100) }
                    requestInstall()
                },
                onFailure = { error ->
                    val detail = (error as? UpdateCheckException)?.message?.ifBlank { null } ?: "The update did not download."
                    _state.update { it.copy(updatePhase = "available", updateDetail = detail, updatePercent = null) }
                },
            )
        }
    }

    fun updateApk(): File? = downloadedApk?.takeIf { it.isFile }

    fun showUnknownApps() { _state.update { it.copy(showUnknownApps = true) } }

    fun dismissUnknownApps() {
        waitingForUnknownApps = false
        _state.update { it.copy(showUnknownApps = false) }
    }

    /** The activity is about to open the system "install unknown apps" screen. */
    fun awaitUnknownAppsReturn() {
        waitingForUnknownApps = true
        _state.update { it.copy(showUnknownApps = false) }
    }

    fun takeUnknownAppsReturn(): Boolean {
        if (!waitingForUnknownApps) return false
        waitingForUnknownApps = false
        return true
    }

    private fun requestInstall() {
        _state.update { it.copy(updateInstallRequest = it.updateInstallRequest + 1) }
    }

    fun setDraft(value: String) { _state.update { it.copy(draft = value) } }

    fun showNotice(message: String) { _state.update { it.copy(notice = message) } }

    fun addAttachments(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val already = _state.value.pending.size
        viewModelScope.launch(Dispatchers.IO) {
            val picked = readPickedAttachments(getApplication<Application>().contentResolver, uris, already)
            withContext(Dispatchers.Main) {
                _state.update { state ->
                    val room = (8 - state.pending.size).coerceAtLeast(0)
                    state.copy(pending = state.pending + picked.files.take(room), notice = picked.error ?: state.notice)
                }
            }
        }
    }

    fun removeAttachment(id: String) {
        _state.update { it.copy(pending = it.pending.filterNot { file -> file.id == id }) }
    }

    fun setVoiceSpeed(value: Float) {
        store.voiceSpeed = value
        speech.speed = value
        _state.update { it.copy(voiceSpeed = store.voiceSpeed) }
    }

    fun setThemeColors(value: String) {
        val clean = if (value == "desktop") "desktop" else "mybot"
        store.themeColors = clean
        _state.update { it.copy(themeColors = clean) }
    }

    fun setSpeakReplies(value: Boolean) {
        store.speakReplies = value
        if (!value) speech.stop()
        _state.update { it.copy(speakReplies = value) }
    }

    fun send(text: String = _state.value.draft) {
        val clean = text.trim()
        val files = _state.value.pending
        val bot = _state.value.selected ?: return
        if (clean.isEmpty() && files.isEmpty()) return
        val tooBig = files.firstOrNull { it.bytes > ATTACHMENT_MAX_BYTES }
        if (tooBig != null) {
            _state.update { it.copy(notice = attachmentTooLarge(tooBig.name)) }
            return
        }
        if (files.isNotEmpty() && _state.value.status != LinkStatus.Connected) {
            _state.update { it.copy(notice = ATTACHMENT_OFFLINE) }
            return
        }
        val localId = "local-${UUID.randomUUID()}"
        _state.update { it.copy(draft = "", pending = emptyList(), sending = true, notice = null, activity = "", workStart = "", remote = LiveActivity()) }
        sendJob = viewModelScope.launch {
            try {
                if (_state.value.status != LinkStatus.Connected) {
                    if (files.isNotEmpty()) restoreSend(clean, files, ATTACHMENT_OFFLINE, localId)
                    else {
                        enqueue(bot.slug, clean)
                        _state.update { it.copy(notice = "Saved. I'll send this when the laptop is back.") }
                    }
                    return@launch
                }
                dispatch(bot.slug, clean, files, localId)
            } catch (error: Exception) {
                if (files.isNotEmpty()) {
                    val detail = if (queueAfterSendFailure(httpCodeOf(error))) ATTACHMENT_OFFLINE
                        else error.message?.takeIf { it.isNotBlank() } ?: "My Bot could not send that."
                    restoreSend(clean, files, detail, localId)
                } else if (queueAfterSendFailure(httpCodeOf(error))) {
                    enqueue(bot.slug, clean)
                    _state.update { it.copy(notice = "Saved. I'll send this when the laptop is back.") }
                } else {
                    val detail = error.message?.takeIf { it.isNotBlank() } ?: "My Bot could not send that."
                    _state.update { it.copy(notice = detail) }
                }
            } finally {
                _state.update { it.copy(sending = false, streaming = "", activity = "", workStart = "") }
            }
        }
    }

    private fun restoreSend(text: String, files: List<PendingAttachment>, notice: String, localId: String) {
        _state.update { state ->
            state.copy(
                draft = text,
                pending = files,
                notice = notice,
                messages = state.messages.filterNot { it.id == localId },
            )
        }
    }

    fun toggleTalk() {
        if (_state.value.listening) {
            talk.stop()
            _state.update { it.copy(listening = false) }
            return
        }
        talk.start(
            onPartial = { text -> _state.update { it.copy(draft = text, listening = true) } },
            onFinal = { text ->
                _state.update { it.copy(draft = text, listening = false) }
                send(text)
            },
            onError = { message -> _state.update { it.copy(listening = false, notice = message) } },
        )
        _state.update { it.copy(listening = true) }
    }

    fun stop() {
        val bot = _state.value.selected ?: return
        speech.stop()
        viewModelScope.launch {
            val base = store.baseUrl
            val token = store.token
            if (base != null && token != null) runCatching { client.stop(base, token, bot.slug) }
            _state.update { it.copy(sending = false, streaming = "") }
        }
    }

    fun pickQuestion(id: String, option: String) {
        val bot = _state.value.selected ?: return
        viewModelScope.launch {
            val base = store.baseUrl
            val token = store.token
            if (base != null && token != null) runCatching { client.pickQuestion(base, token, bot.slug, id, option) }
            _state.update { state ->
                state.copy(messages = state.messages.map { message ->
                    if (message.id == id && message.question != null) message.copy(question = message.question.copy(picked = option)) else message
                })
            }
            send(option)
        }
    }

    fun answerClarify(id: String, answers: Map<String, String>) {
        viewModelScope.launch {
            val base = store.baseUrl
            val token = store.token
            if (base != null && token != null) runCatching { client.clarify(base, token, id, answers) }
            val answer = answers.values.joinToString("\n")
            _state.update { state ->
                state.copy(messages = state.messages.map { message ->
                    if (message.id == id && message.clarify != null) message.copy(clarify = message.clarify.copy(state = "answered", answer = answer)) else message
                })
            }
        }
    }

    fun sendDraft(id: String, recipients: String, subject: String, body: String, from: String) {
        val bot = _state.value.selected ?: return
        viewModelScope.launch {
            val base = store.baseUrl ?: return@launch
            val token = store.token ?: return@launch
            runCatching { client.sendOutgoing(base, token, bot.slug, id, recipients, subject, body, from) }
            runCatching { refreshMessages(bot.slug) }
        }
    }

    fun discardDraft(id: String) {
        val bot = _state.value.selected ?: return
        viewModelScope.launch {
            val base = store.baseUrl ?: return@launch
            val token = store.token ?: return@launch
            runCatching { client.discardOutgoing(base, token, bot.slug, id) }
            runCatching { refreshMessages(bot.slug) }
        }
    }

    fun openPage(id: String) {
        viewModelScope.launch {
            val base = store.baseUrl ?: return@launch
            val token = store.token ?: return@launch
            val page = runCatching { client.page(base, token, id) }.getOrNull() ?: return@launch
            _state.update { it.copy(openPage = page) }
        }
    }

    /** "Open bot" on a bot My Bot just created: reload the list so it shows, then open its chat. */
    fun openCreatedBot(slug: String) {
        val clean = slug.trim()
        if (clean.isEmpty()) return
        pendingOpen = clean
        viewModelScope.launch { runCatching { refreshBots() } }
    }

    fun closePage() { _state.update { it.copy(openPage = null) } }

    fun answerApproval(id: String, choice: String) {
        val clean = id.trim()
        if (clean.isEmpty()) return
        val decision = if (choice == "once") "once" else "deny"
        viewModelScope.launch {
            val base = store.baseUrl
            val token = store.token
            if (base != null && token != null) runCatching { client.approval(base, token, clean, decision) }
            _state.update { state ->
                state.copy(
                    approvalId = if (state.approvalId == clean) "" else state.approvalId,
                    approvalText = if (state.approvalId == clean) "" else state.approvalText,
                    messages = state.messages.map { message ->
                        if (message.id == clean) message.copy(approvalState = decision) else message
                    },
                )
            }
        }
    }

    private suspend fun refreshBots() {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val bots = client.bots(base, token).sortedWith(compareByDescending<Bot> { it.pinned }.thenBy { it.displayName.lowercase() })
        _state.update { state ->
            val selected = state.selected?.let { current -> bots.find { it.slug == current.slug } }
            state.copy(bots = bots, selected = selected)
        }
        pendingOpen?.let { wanted -> bots.find { it.slug == wanted }?.let { pendingOpen = null; select(it) } }
    }

    private suspend fun refreshMessages(slug: String) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val snapshot = _state.value
        val open = sameOpenChat(snapshot.selected?.slug, slug)
        val since = if (open) snapshot.messages.lastOrNull { !it.id.startsWith("local-") }?.id else null
        val incoming = client.messages(base, token, slug, since)
        val merged = if (open) mergeSinceMessages(snapshot.messages, incoming, since) else incoming
        _state.update { state ->
            state.copy(messages = applyFlushedMessages(state.selected?.slug, slug, state.messages, merged))
        }
    }

    private suspend fun refreshModels(slug: String) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        runCatching { applyCatalog(client.models(base, token, slug)) }
    }

    fun refreshMeterNow() {
        val slug = _state.value.selected?.slug ?: return
        viewModelScope.launch { refreshMeter(slug, refresh = true) }
    }

    private suspend fun refreshMeter(slug: String, refresh: Boolean = false) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val meter = runCatching { client.usageMeter(base, token, slug, refresh) }.getOrNull() ?: return
        _state.update { state -> if (state.selected?.slug == slug) state.copy(meter = meter) else state }
    }

    private fun applyCatalog(catalog: ChatModelCatalog) {
        _state.update { state ->
            if (state.selected?.slug != catalog.slug && catalog.slug.isNotBlank()) state
            else state.copy(
                modelLabel = catalog.label.ifBlank { "Auto" },
                modelChoice = catalog.choice,
                modelGroups = catalog.groups,
                showModelPicker = false,
            )
        }
    }

    private suspend fun dispatch(
        slug: String,
        text: String,
        attachments: List<PendingAttachment> = emptyList(),
        localId: String = "local-${UUID.randomUUID()}",
    ) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val shown = text.ifBlank { "(attachment)" }
        val local = ChatMessage(
            id = localId,
            role = "user",
            text = shown,
            attachments = attachments.map { ChatAttachment(it.name, it.bytes) },
        )
        _state.update { state ->
            val messages = applyFlushedMessages(state.selected?.slug, slug, state.messages, state.messages + local)
            if (!sameOpenChat(state.selected?.slug, slug)) state
            else state.copy(messages = messages, streaming = "", approvalId = "", approvalText = "")
        }
        val turn = ++sendTurn
        var createdBot = false
        client.sendChat(base, token, slug, text, attachments) { type, payload ->
            if (type == "done" && payload.optJSONObject("bot") != null) createdBot = true
            // A stream the phone already gave up on (resume found the laptop done) is ignored.
            if (turn != sendTurn) return@sendChat
            val eventText = if (type == "start") payload.optString("startedAt")
                else payload.optString("text", payload.optString("delta", payload.optString("title")))
            val eventId = payload.optString("id").ifBlank { if (type == "done") "asst-${UUID.randomUUID()}" else "" }
            val spoken = if (type == "done") eventText.ifBlank { _state.value.streaming } else ""
            _state.update { state ->
                val reduced = reduceStream(
                    StreamState(state.messages, state.streaming, state.approvalId, state.approvalText, state.notice, state.activity, state.workStart),
                    state.selected?.slug,
                    slug,
                    type,
                    eventText,
                    eventId,
                    notice = payload.optBoolean("notice"),
                    fallback = payload.optBoolean("fallback"),
                    worked = parseWorked(payload.optJSONObject("worked")),
                    payload = payload,
                )
                state.copy(
                    messages = reduced.messages,
                    streaming = reduced.streaming,
                    approvalId = reduced.approvalId,
                    approvalText = reduced.approvalText,
                    notice = reduced.notice,
                    activity = reduced.activity,
                    workStart = reduced.workStart,
                )
            }
            if (type == "done" && sameOpenChat(_state.value.selected?.slug, slug) && spoken.isNotBlank() && store.speakReplies) {
                speech.speak(spoken)
            }
        }
        val leftover = _state.value.streaming
        if (leftover.isNotBlank() && sameOpenChat(_state.value.selected?.slug, slug)) {
            _state.update { state ->
                val reduced = reduceStream(
                    StreamState(state.messages, state.streaming, state.approvalId, state.approvalText, state.notice),
                    state.selected?.slug,
                    slug,
                    "done",
                    leftover,
                    "asst-${UUID.randomUUID()}",
                )
                state.copy(messages = reduced.messages, streaming = reduced.streaming, approvalId = reduced.approvalId, approvalText = reduced.approvalText, notice = reduced.notice)
            }
            if (store.speakReplies) speech.speak(leftover)
        }
        runCatching { refreshMessages(slug) }
        runCatching { refreshMeter(slug) }
        // A bot created from chat shows in the phone's list right away.
        if (createdBot) runCatching { refreshBots() }
    }

    private fun enqueue(slug: String, text: String) {
        val items = store.loadQueue() + QueuedMessage(UUID.randomUUID().toString(), slug, text, System.currentTimeMillis())
        store.saveQueue(items)
        val pending = ChatMessage(id = "queued-${UUID.randomUUID()}", role = "user", text = text)
        _state.update { it.copy(messages = it.messages + pending, queued = items.size) }
    }

    private suspend fun flushQueue() {
        if (SystemClock.elapsedRealtime() - lastFlush < 2_000) return
        lastFlush = SystemClock.elapsedRealtime()
        val items = store.loadQueue()
        if (items.isEmpty()) return
        val left = mutableListOf<QueuedMessage>()
        for (item in items) {
            try {
                dispatch(item.slug, item.text)
            } catch (error: Exception) {
                if (queueAfterSendFailure(httpCodeOf(error))) {
                    left += item
                } else if (sameOpenChat(_state.value.selected?.slug, item.slug)) {
                    val detail = error.message?.takeIf { it.isNotBlank() } ?: "My Bot could not send that."
                    _state.update { it.copy(notice = detail) }
                }
            }
        }
        store.saveQueue(left)
        _state.update { it.copy(queued = left.size) }
    }

    override fun onCleared() {
        talk.stop()
        speech.shutdown()
        reconnectJob?.cancel()
    }
}

private fun packageVersion(application: Application): String {
    val raw = runCatching { application.packageManager.getPackageInfo(application.packageName, 0).versionName }.getOrNull().orEmpty()
    return raw.substringBefore("-").trim().ifBlank { "1.0.11" }
}

private fun packageVersionCode(application: Application): Int {
    val info = runCatching { application.packageManager.getPackageInfo(application.packageName, 0) }.getOrNull() ?: return 0
    val code = if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    return code.coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()
}
