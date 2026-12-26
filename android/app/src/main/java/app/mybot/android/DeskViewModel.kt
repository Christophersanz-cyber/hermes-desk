package app.mybot.android

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import android.net.Uri
import app.mybot.android.data.attachmentByteLimit
import app.mybot.android.data.CHECKING_DETAIL
import app.mybot.android.data.NETWORK_DETAIL
import app.mybot.android.data.PhoneUpdateClient
import app.mybot.android.data.READY_DETAIL
import app.mybot.android.data.UpdateCheckException
import app.mybot.android.data.shouldAutoCheck
import app.mybot.android.data.ATTACHMENT_OFFLINE
import app.mybot.android.data.Bot
import app.mybot.android.data.Group
import app.mybot.android.data.isGroupSlug
import app.mybot.android.data.ChatAttachment
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.ChatModelCatalog
import app.mybot.android.data.ChatModelChoice
import app.mybot.android.data.ChatModelGroup
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.CompanionException
import app.mybot.android.data.ElevationApprovalRow
import app.mybot.android.data.ElevationChecklistRow
import app.mybot.android.data.ElevationCommandCenter
import app.mybot.android.data.ElevationDocumentRow
import app.mybot.android.data.ElevationEngagementDetail
import app.mybot.android.data.ElevationQuestionThread
import app.mybot.android.data.parseElevationStatus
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
import app.mybot.android.data.applyPageTick
import app.mybot.android.data.attachmentTooLarge
import app.mybot.android.data.clearPageTicks as clearTicksOn
import app.mybot.android.data.enqueuePageClear
import app.mybot.android.data.enqueuePageTick
import app.mybot.android.data.withQueuedTicks
import app.mybot.android.data.queueAfterSendFailure
import app.mybot.android.data.readPickedAttachments
import app.mybot.android.data.LinkCycle
import app.mybot.android.data.PairedHost
import app.mybot.android.data.applyBannerTick
import app.mybot.android.data.failureStatus
import app.mybot.android.data.failureWait
import app.mybot.android.data.chooseComputer
import app.mybot.android.data.fallbackHost
import app.mybot.android.data.hostUrlKey
import app.mybot.android.data.shareFileName
import app.mybot.android.data.removeExtraPairing
import app.mybot.android.data.shouldClearStoredPairing
import app.mybot.android.data.storeExtraPairing
import app.mybot.android.data.immediateProbe
import app.mybot.android.data.onProbeResult
import app.mybot.android.data.rememberVpn
import app.mybot.android.data.shouldReconnectForNetwork
import app.mybot.android.data.vpnCountsAsOn
import app.mybot.android.data.reduceStream
import app.mybot.android.data.sameOpenChat
import app.mybot.android.sms.AndroidTextPermissions
import app.mybot.android.sms.PhoneToolsService
import app.mybot.android.sms.SmsRuntime
import app.mybot.android.sms.TextAccess
import app.mybot.android.sms.textAccessOf
import app.mybot.android.voice.ReplySpeech
import app.mybot.android.voice.SpeechEngine
import app.mybot.android.voice.TalkInput
import app.mybot.android.voice.VoiceFlow
import java.io.File
import java.util.UUID
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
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
    val groups: List<Group> = emptyList(),
    val messages: List<ChatMessage> = emptyList(),
    val streaming: String = "",
    val sending: Boolean = false,
    val listening: Boolean = false,
    /** True while the phone is really reading a reply aloud. */
    val speaking: Boolean = false,
    /** 0..1, how lively the voice is right now (drives the halo's wave). */
    val speechLevel: Float = 0f,
    val draft: String = "",
    val selected: Bot? = null,
    val showSettings: Boolean = false,
    val voiceSpeed: Float = 1.0f,
    val speakReplies: Boolean = true,
    val themeColors: String = "cortana",
    val queued: Int = 0,
    val accountName: String = "",
    val version: String = "1.0.14",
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
    val pageList: List<app.mybot.android.data.PageSummary> = emptyList(),
    val showPageList: Boolean = false,
    /** Null until a probe has split the laptop from the backup. The screen then uses [status]. */
    val laptopStatus: LinkStatus? = null,
    val backupUrl: String = "",
    /** Null until the backup has been probed. */
    val backupReachable: Boolean? = null,
    val usingBackup: Boolean = false,
    val backupNotice: String? = null,
    /** Settings > Texts: the master switch, and which pieces the phone has allowed. */
    val textsOn: Boolean = false,
    val textAccess: TextAccess = TextAccess(),
    val elevationWorkspaceEnabled: Boolean = false,
    val elevationLaptopEnabled: Boolean = false,
    val elevationStatusDetail: String = "",
    val showElevation: Boolean = false,
    val elevationEngagementId: String? = null,
    val elevationCommand: ElevationCommandCenter? = null,
    val elevationDetail: ElevationEngagementDetail? = null,
    val elevationChecklist: List<ElevationChecklistRow> = emptyList(),
    val elevationDocuments: List<ElevationDocumentRow> = emptyList(),
    val elevationApprovals: List<ElevationApprovalRow> = emptyList(),
    val elevationQuestions: List<ElevationQuestionThread> = emptyList(),
    val elevationHaloText: String = "",
    val elevationLoading: Boolean = false,
    val elevationError: String? = null,
    val elevationHaloLoading: Boolean = false,
    val elevationSearch: String = "",
)

private fun initialBackupUrl(store: SecureStore): String {
    val base = store.baseUrl?.trim().orEmpty()
    val token = store.token?.trim().orEmpty()
    val extras = store.extraPairings()
    if (base.isEmpty() || token.isEmpty()) return extras.firstOrNull()?.baseUrl.orEmpty()
    return fallbackHost(PairedHost(base, token), extras)?.baseUrl.orEmpty()
}

class DeskViewModel(application: Application) : AndroidViewModel(application) {
    private val store = SecureStore(application)
    private val client = CompanionClient()
    private val updates = PhoneUpdateClient()
    private val currentCode = packageVersionCode(application)
    private var pendingApkUrl: String? = null
    private var downloadedApk: File? = null
    private var waitingForUnknownApps = false
    private val talk = TalkInput(application)
    private val speech: SpeechEngine = ReplySpeech(application)
    private val voice = VoiceFlow { speech }
    private val _state = MutableStateFlow(
        DeskUiState(
            voiceSpeed = store.voiceSpeed,
            speakReplies = store.speakReplies,
            themeColors = store.themeColors,
            queued = store.loadQueue().size,
            version = packageVersion(application),
            backupUrl = initialBackupUrl(store),
            textsOn = store.textsEnabled,
            textAccess = textAccessOf(AndroidTextPermissions(application)),
            elevationWorkspaceEnabled = store.elevationWorkspaceEnabled,
        )
    )
    val state: StateFlow<DeskUiState> = _state
    private var reconnectJob: Job? = null
    private var linkGeneration = 0
    private var cycle = LinkCycle()
    private var activeHost: PairedHost? = null
    private var servedKey = ""
    private var reloadChat = false
    private var backupProbeJob: Job? = null
    private var vpnSeenAt: Long? = null
    private var lastNetworkAt = 0L
    private var networkRegistered = false
    private var lastFlush = 0L
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            scheduleNetworkReconnect()
        }

        override fun onLost(network: Network) {
            scheduleNetworkReconnect()
        }
    }

    private var activityJob: Job? = null
    private var pagePoll: Job? = null
    private var phoneJob: Job? = null

    init {
        (speech as? ReplySpeech)?.speed = store.voiceSpeed
        wireSpeech()
        if (store.isPaired()) startLink() else _state.update { it.copy(status = LinkStatus.Unpaired) }
        registerNetwork()
        if (shouldAutoCheck(store.lastUpdateCheckMs, System.currentTimeMillis())) checkForUpdates()
        activityJob = viewModelScope.launch {
            while (true) {
                delay(2_000)
                runCatching { pollActivity() }
            }
        }
        PhoneToolsService.sync(getApplication())
    }

    fun setTextsEnabled(on: Boolean) {
        store.textsEnabled = on
        _state.update { it.copy(textsOn = on) }
        refreshTextAccess()
        PhoneToolsService.sync(getApplication())
    }

    /** The runtime permissions still missing, by short name. */
    fun missingTextPermissions(): List<String> = textAccessOf(AndroidTextPermissions(getApplication())).missingRuntime()

    /** Re-reads what the phone has allowed. Called when the app comes back from a permission screen. */
    fun refreshTextAccess() {
        _state.update { it.copy(textAccess = textAccessOf(AndroidTextPermissions(getApplication()))) }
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
     * Back on screen (onStart): drop a backoff that started in the background, probe now,
     * and pull the latest messages. A successful probe sends anything still waiting.
     */
    fun onForeground() {
        AppVisibility.foreground = true
        refreshTextAccess()
        PhoneToolsService.sync(getApplication())
        reconnectNow()
        viewModelScope.launch {
            runCatching { catchUp() }
            runCatching { refreshOpenPage() }
            runCatching { refreshPages() }
        }
    }

    /** Banner Retry: probe now and, when the session answers, send the waiting queue. */
    fun retryLink() {
        reconnectNow()
    }

    private fun reconnectNow() {
        if (!store.isPaired()) return
        cycle = immediateProbe(cycle, paired = true)
        _state.update { state -> if (state.status == cycle.shown) state else state.copy(status = cycle.shown) }
        startLink()
    }

    private fun scheduleNetworkReconnect() {
        viewModelScope.launch {
            val now = SystemClock.elapsedRealtime()
            if (!shouldReconnectForNetwork(lastNetworkAt, now)) return@launch
            lastNetworkAt = now
            reconnectNow()
        }
    }

    private fun registerNetwork() {
        lastNetworkAt = SystemClock.elapsedRealtime()
        val cm = getApplication<Application>().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        networkRegistered = runCatching {
            cm.registerDefaultNetworkCallback(networkCallback)
            true
        }.getOrDefault(false)
    }

    private fun wireSpeech() {
        speech.onSpeakingChanged = { on -> _state.update { it.copy(speaking = on, speechLevel = if (on) it.speechLevel else 0f) } }
        speech.onLevel = { level -> _state.update { it.copy(speechLevel = level) } }
    }

    /** The halo was tapped while the bot was speaking: just stop. */
    fun stopSpeech() { voice.onHaloTap() }

    fun onBackground() {
        AppVisibility.foreground = false
        voice.onBackground()
    }

    private suspend fun catchUp() {
        val slug = _state.value.selected?.slug ?: return
        val base = baseUrl() ?: return
        val token = authToken() ?: return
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
        val base = baseUrl() ?: return
        val token = authToken() ?: return
        val next = client.activity(base, token, slug)
        val before = _state.value
        if (before.selected?.slug != slug || before.sending) return
        _state.update { it.copy(remote = next) }
        // Follow-up answers can land after the chat stream ends. Reload so the phone
        // shows the result even if the busy edge was missed between polls.
        runCatching { refreshMessages(slug) }
    }

    fun startLink() {
        if (!store.isPaired()) {
            _state.update { it.copy(status = LinkStatus.Unpaired, bots = emptyList(), messages = emptyList()) }
            return
        }
        linkGeneration += 1
        val generation = linkGeneration
        reconnectJob?.cancel()
        reconnectJob = viewModelScope.launch { loop(generation) }
    }

    private suspend fun loop(generation: Int) {
        while (store.isPaired() && generation == linkGeneration) {
            val probed = probe()
            if (generation != linkGeneration) return
            coroutineContext.ensureActive()
            val now = SystemClock.elapsedRealtime()
            val queued = store.loadQueue().size
            val refreshChat = cycle.refreshChat
            val next = onProbeResult(cycle, probed, now, queued)
            if (generation != linkGeneration) return
            cycle = next
            _state.update { it.copy(status = cycle.shown) }
            if (probed == LinkStatus.Connected) {
                val switching = reloadChat
                if (switching) {
                    reloadChat = false
                    _state.update {
                        it.copy(
                            messages = emptyList(),
                            streaming = "",
                            activity = "",
                            workStart = "",
                            remote = LiveActivity(),
                            approvalId = "",
                            approvalText = "",
                        )
                    }
                }
                runCatching { refreshBots() }
                val slug = _state.value.selected?.slug
                if (slug != null && (refreshChat || switching)) {
                    runCatching { refreshMessages(slug, full = switching) }
                    if (switching) {
                        runCatching { refreshModels(slug) }
                        runCatching { refreshMeter(slug) }
                    }
                }
                if (cycle.flush) flushQueue(force = true)
                if (generation != linkGeneration) return
                cycle = cycle.copy(flush = false, refreshChat = false)
                delay(cycle.waitMs)
            } else if (probed == LinkStatus.Unpaired || !store.isPaired()) {
                break
            } else {
                val split = failureWait(cycle, now)
                if (split.beforeBannerMs > 0L) delay(split.beforeBannerMs)
                if (generation != linkGeneration) return
                if (split.afterBannerMs > 0L) {
                    cycle = applyBannerTick(cycle, SystemClock.elapsedRealtime())
                    _state.update { it.copy(status = cycle.shown) }
                    delay(split.afterBannerMs)
                }
            }
        }
        if (generation == linkGeneration && !store.isPaired()) {
            activeHost = null
            cycle = LinkCycle(shown = LinkStatus.Unpaired)
            _state.update { it.copy(status = LinkStatus.Unpaired, bots = emptyList(), messages = emptyList()) }
        }
    }

    private suspend fun probe(): LinkStatus {
        val primary = primaryHost() ?: run {
            _state.update { it.copy(laptopStatus = LinkStatus.Unpaired, usingBackup = false) }
            return LinkStatus.Unpaired
        }
        val extras = store.extraPairings()
        val primaryStatus = probeHost(primary, probingBackup = false, recordSession = true)
        if (primaryStatus == LinkStatus.Unpaired || !store.isPaired()) {
            adopt(null)
            _state.update { it.copy(laptopStatus = LinkStatus.Unpaired, usingBackup = false) }
            return LinkStatus.Unpaired
        }
        val backup = fallbackHost(primary, extras)
        val backupStatus = if (primaryStatus != LinkStatus.Connected && backup != null) {
            probeHost(backup, probingBackup = true, recordSession = true)
        } else {
            null
        }
        val choice = chooseComputer(primary, extras, primaryStatus, backupStatus)
        adopt(if (choice.usingBackup) choice.host else null)
        _state.update {
            it.copy(
                laptopStatus = primaryStatus,
                usingBackup = choice.usingBackup,
                backupUrl = backup?.baseUrl.orEmpty(),
                backupReachable = when {
                    backup == null -> null
                    choice.backupReachable != null -> choice.backupReachable
                    else -> it.backupReachable
                },
            )
        }
        if (primaryStatus == LinkStatus.Connected) noteBackupLater()
        return choice.status
    }

    private fun adopt(backup: PairedHost?) {
        val next = hostUrlKey((backup ?: primaryHost())?.baseUrl.orEmpty())
        if (next.isNotEmpty() && servedKey.isNotEmpty() && next != servedKey) reloadChat = true
        if (next.isNotEmpty()) servedKey = next
        activeHost = backup
    }

    /** Asks the backup if it is up, without taking the phone off the laptop or recording the backup's account. */
    private fun noteBackupLater() {
        val primary = primaryHost() ?: return
        val backup = fallbackHost(primary, store.extraPairings()) ?: return
        if (backupProbeJob?.isActive == true) return
        backupProbeJob = viewModelScope.launch {
            val status = probeHost(backup, probingBackup = true, recordSession = false)
            val still = primaryHost()?.let { fallbackHost(it, store.extraPairings()) }
            if (still == null || hostUrlKey(still.baseUrl) != hostUrlKey(backup.baseUrl)) return@launch
            if (activeHost != null) return@launch
            _state.update { it.copy(backupUrl = backup.baseUrl, backupReachable = status == LinkStatus.Connected) }
        }
    }

    private suspend fun probeHost(host: PairedHost, probingBackup: Boolean, recordSession: Boolean): LinkStatus {
        return try {
            val session = client.probeSession(host.baseUrl, host.token)
            if (recordSession) {
                val elevation = parseElevationStatus(session.optJSONObject("elevation"))
                _state.update {
                    it.copy(
                        desktopVersion = session.optString("version").ifBlank { it.desktopVersion },
                        accountName = session.optString("accountName").ifBlank { it.accountName },
                        elevationLaptopEnabled = session.optBoolean("elevationWorkspaceEnabled", false),
                        elevationStatusDetail = elevation.detail,
                        notice = null,
                    )
                }
            }
            LinkStatus.Connected
        } catch (error: CancellationException) {
            throw error
        } catch (error: CompanionException) {
            if (shouldClearStoredPairing(error.code, probingBackup)) {
                activeHost = null
                store.clearPairing()
                LinkStatus.Unpaired
            } else {
                currentFailureStatus()
            }
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            currentFailureStatus()
        }
    }

    private fun primaryHost(): PairedHost? {
        val base = store.baseUrl?.trim().orEmpty()
        val token = store.token?.trim().orEmpty()
        if (base.isEmpty() || token.isEmpty()) return null
        return PairedHost(base, token)
    }

    private fun baseUrl(): String? = (activeHost ?: primaryHost())?.baseUrl

    private fun authToken(): String? = (activeHost ?: primaryHost())?.token

    /** VPN transport, with a short memory so a Samsung app-switch blip is not "Tailscale is off". */
    private fun currentFailureStatus(): LinkStatus {
        val now = SystemClock.elapsedRealtime()
        val up = runCatching { vpnTransportUp() }.getOrDefault(false)
        vpnSeenAt = rememberVpn(vpnSeenAt, up, now)
        return failureStatus(vpnCountsAsOn(vpnSeenAt, up, now))
    }

    @Suppress("DEPRECATION") // A snapshot of every network is still the way to see a VPN transport.
    private fun vpnTransportUp(): Boolean {
        val cm = getApplication<Application>().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        return cm.allNetworks.any { network ->
            cm.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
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
                activeHost = null
                servedKey = ""
                reloadChat = false
                vpnSeenAt = null
                cycle = LinkCycle(shown = LinkStatus.Connected)
                val kept = removeExtraPairing(store.extraPairings(), base)
                store.saveExtraPairings(kept)
                store.baseUrl = base
                store.token = token
                _state.update {
                    it.copy(
                        notice = null,
                        status = LinkStatus.Connected,
                        laptopStatus = LinkStatus.Connected,
                        usingBackup = false,
                        backupUrl = kept.firstOrNull()?.baseUrl.orEmpty(),
                        backupNotice = null,
                    )
                }
                startLink()
                refreshBots()
            } catch (error: Exception) {
                _state.update { it.copy(notice = error.message ?: "Pairing failed.") }
            }
        }
    }

    fun pairBackup(scanned: String, host: String, code: String) {
        viewModelScope.launch {
            val primary = primaryHost()
            if (primary == null) {
                _state.update { it.copy(backupNotice = "Pair this phone with the laptop first.") }
                return@launch
            }
            val target = parsePairingInput(scanned, code, host)
            val base = target?.baseUrl
            val pairCode = target?.code ?: normalizePairingCode(code)
            if (base == null || pairCode.isBlank()) {
                _state.update { it.copy(backupNotice = "Enter the backup address and the short code, or scan the QR.") }
                return@launch
            }
            if (hostUrlKey(base) == hostUrlKey(primary.baseUrl)) {
                _state.update { it.copy(backupNotice = "That address is the laptop. Use a different computer.") }
                return@launch
            }
            try {
                val token = client.pair(base, pairCode)
                val saved = storeExtraPairing(store.extraPairings(), primary, PairedHost(base, token))
                if (saved == null) {
                    _state.update { it.copy(backupNotice = "That backup could not be saved.") }
                    return@launch
                }
                store.saveExtraPairings(saved)
                val backup = saved.first()
                val reached = probeHost(backup, probingBackup = true, recordSession = false) == LinkStatus.Connected
                _state.update { it.copy(backupUrl = backup.baseUrl, backupNotice = null, backupReachable = reached) }
                val onLaptop = activeHost == null && _state.value.status == LinkStatus.Connected
                if (!onLaptop) startLink()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                _state.update { it.copy(backupNotice = error.message ?: "Could not pair the backup computer.") }
            }
        }
    }

    fun removeBackup() {
        backupProbeJob?.cancel()
        val url = _state.value.backupUrl
        store.saveExtraPairings(removeExtraPairing(store.extraPairings(), url))
        val wasUsing = activeHost != null
        activeHost = null
        if (wasUsing) {
            servedKey = ""
            reloadChat = false
            _state.update {
                it.copy(
                    backupUrl = "",
                    backupReachable = null,
                    usingBackup = false,
                    backupNotice = null,
                    messages = emptyList(),
                    streaming = "",
                    bots = emptyList(),
                    selected = null,
                    activity = "",
                    workStart = "",
                    remote = LiveActivity(),
                )
            }
            startLink()
        } else {
            _state.update { it.copy(backupUrl = "", backupReachable = null, usingBackup = false, backupNotice = null) }
        }
    }

    fun forget() {
        linkGeneration += 1
        reconnectJob?.cancel()
        backupProbeJob?.cancel()
        activeHost = null
        servedKey = ""
        reloadChat = false
        vpnSeenAt = null
        cycle = LinkCycle(shown = LinkStatus.Unpaired)
        store.clearPairing()
        store.saveQueue(emptyList())
        _state.update {
            DeskUiState(
                voiceSpeed = store.voiceSpeed,
                speakReplies = store.speakReplies,
                themeColors = store.themeColors,
                backupUrl = store.extraPairings().firstOrNull()?.baseUrl.orEmpty(),
            )
        }
    }

    fun select(bot: Bot?) {
        voice.onLeaveChat()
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
            val base = baseUrl() ?: return@launch
            val token = authToken() ?: return@launch
            try {
                applyCatalog(client.setModel(base, token, bot.slug, mode, provider, model))
                refreshMeter(bot.slug)
            } catch (error: Exception) {
                _state.update { it.copy(notice = error.message ?: "Elevate OS could not change the model.", showModelPicker = false) }
            }
        }
    }

    fun openSettings(open: Boolean) {
        voice.onSettings(open)
        _state.update { it.copy(showSettings = open) }
        if (open) noteBackupLater()
    }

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

    /** Downloaded reply files, by computer, chat, message and position. Bounded by total bytes. */
    private val attachmentCache = object : android.util.LruCache<String, ByteArray>(32 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ByteArray): Int = value.size
    }

    /**
     * Bytes of one attachment in the open chat, from the computer that holds the chat. Null when
     * the phone is offline or the computer no longer has the file.
     */
    suspend fun attachmentBytes(messageId: String, index: Int): ByteArray? {
        val slug = _state.value.selected?.slug ?: return null
        val base = baseUrl() ?: return null
        val token = authToken() ?: return null
        val key = "${hostUrlKey(base)}|$slug|$messageId|$index"
        attachmentCache.get(key)?.let { return it }
        val bytes = try {
            client.attachment(base, token, slug, messageId, index)
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            return null
        }
        attachmentCache.put(key, bytes)
        return bytes
    }

    /** Writes one attachment into the phone's share folder so another app can open or keep it. */
    suspend fun attachmentFile(messageId: String, index: Int, name: String): File? {
        val bytes = attachmentBytes(messageId, index) ?: return null
        return withContext(Dispatchers.IO) {
            runCatching {
                val dir = File(getApplication<Application>().cacheDir, "shared").apply { mkdirs() }
                dir.listFiles()?.forEach { old -> if (System.currentTimeMillis() - old.lastModified() > 86_400_000L) old.delete() }
                File(dir, shareFileName(name)).apply { writeBytes(bytes) }
            }.getOrNull()
        }
    }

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
        (speech as? ReplySpeech)?.speed = value
        _state.update { it.copy(voiceSpeed = store.voiceSpeed) }
    }

    fun setThemeColors(value: String) {
        val clean = app.mybot.android.ui.ThemeColors.from(value).id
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
        val tooBig = files.firstOrNull { it.bytes > attachmentByteLimit(it.name) }
        if (tooBig != null) {
            _state.update { it.copy(notice = attachmentTooLarge(tooBig.name)) }
            return
        }
        if (files.isNotEmpty() && _state.value.status != LinkStatus.Connected) {
            _state.update { it.copy(notice = ATTACHMENT_OFFLINE) }
            return
        }
        val localId = "local-${UUID.randomUUID()}"
        voice.onSend()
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
                        else error.message?.takeIf { it.isNotBlank() } ?: "Elevate OS could not send that."
                    restoreSend(clean, files, detail, localId)
                } else if (queueAfterSendFailure(httpCodeOf(error))) {
                    enqueue(bot.slug, clean)
                    _state.update { it.copy(notice = "Saved. I'll send this when the laptop is back.") }
                } else {
                    val detail = error.message?.takeIf { it.isNotBlank() } ?: "Elevate OS could not send that."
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

    fun toggleTalk() { voice.onMicTap(_state.value.listening) { toggleListening() } }

    private fun toggleListening() {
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
            val base = baseUrl()
            val token = authToken()
            if (base != null && token != null) runCatching { client.stop(base, token, bot.slug) }
            _state.update { it.copy(sending = false, streaming = "") }
        }
    }

    fun pickQuestion(id: String, option: String) {
        val bot = _state.value.selected ?: return
        viewModelScope.launch {
            val base = baseUrl()
            val token = authToken()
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
            val base = baseUrl()
            val token = authToken()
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
            val base = baseUrl() ?: return@launch
            val token = authToken() ?: return@launch
            val sent = runCatching { client.sendOutgoing(base, token, bot.slug, id, recipients, subject, body, from) }
            sent.onSuccess { (ok, message) ->
                if (!ok) _state.update { it.copy(notice = message.ifBlank { "The draft was not sent." }) }
            }.onFailure { error ->
                _state.update { it.copy(notice = error.message ?: "The draft was not sent.") }
            }
            runCatching { refreshMessages(bot.slug) }
        }
    }

    fun discardDraft(id: String) {
        val bot = _state.value.selected ?: return
        viewModelScope.launch {
            val base = baseUrl() ?: return@launch
            val token = authToken() ?: return@launch
            runCatching { client.discardOutgoing(base, token, bot.slug, id) }
            runCatching { refreshMessages(bot.slug) }
        }
    }

    fun openPage(id: String) {
        voice.onOpenPage()
        viewModelScope.launch {
            val base = baseUrl() ?: return@launch
            val token = authToken() ?: return@launch
            val page = runCatching { client.page(base, token, id) }.getOrNull() ?: return@launch
            _state.update { it.copy(openPage = withQueuedTicks(page, store.loadQueue()), showPageList = false) }
            startPagePoll()
        }
    }

    fun openPageList() {
        voice.onOpenPage()
        _state.update { it.copy(showPageList = true, selected = null, openPage = null) }
        viewModelScope.launch { runCatching { refreshPages() } }
    }

    fun closePageList() { _state.update { it.copy(showPageList = false) } }

    fun togglePageItem(itemId: String, done: Boolean) {
        val page = _state.value.openPage ?: return
        _state.update { state ->
            val open = state.openPage ?: return@update state
            state.copy(openPage = applyPageTick(open, itemId, done))
        }
        viewModelScope.launch {
            val base = baseUrl()
            val token = authToken()
            val offline = base == null || token == null || _state.value.status != LinkStatus.Connected
            if (offline) {
                store.saveQueue(enqueuePageTick(store.loadQueue(), page.id, itemId, done, System.currentTimeMillis()))
                _state.update { it.copy(queued = store.loadQueue().size) }
                return@launch
            }
            val updated = runCatching { client.checkPage(base, token, page.id, itemId, done) }.getOrElse { error ->
                if (queueAfterSendFailure(httpCodeOf(error))) {
                    store.saveQueue(enqueuePageTick(store.loadQueue(), page.id, itemId, done, System.currentTimeMillis()))
                    _state.update { it.copy(queued = store.loadQueue().size) }
                }
                return@launch
            }
            _state.update { state ->
                if (state.openPage?.id != updated.id) state
                else state.copy(openPage = withQueuedTicks(updated, store.loadQueue()))
            }
        }
    }

    fun clearPageTicks() {
        val page = _state.value.openPage ?: return
        _state.update { state ->
            val open = state.openPage ?: return@update state
            state.copy(openPage = clearTicksOn(open))
        }
        viewModelScope.launch {
            val base = baseUrl()
            val token = authToken()
            val offline = base == null || token == null || _state.value.status != LinkStatus.Connected
            if (offline) {
                store.saveQueue(enqueuePageClear(store.loadQueue(), page.id, System.currentTimeMillis()))
                _state.update { it.copy(queued = store.loadQueue().size) }
                return@launch
            }
            val updated = runCatching { client.clearPage(base, token, page.id) }.getOrElse { error ->
                if (queueAfterSendFailure(httpCodeOf(error))) {
                    store.saveQueue(enqueuePageClear(store.loadQueue(), page.id, System.currentTimeMillis()))
                    _state.update { it.copy(queued = store.loadQueue().size) }
                }
                return@launch
            }
            _state.update { state ->
                if (state.openPage?.id != updated.id) state
                else state.copy(openPage = withQueuedTicks(updated, store.loadQueue()))
            }
        }
    }

    /** "Open bot" on a bot Elevate OS just created: reload the list so it shows, then open its chat. */
    fun openCreatedBot(slug: String) {
        val clean = slug.trim()
        if (clean.isEmpty()) return
        pendingOpen = clean
        viewModelScope.launch { runCatching { refreshBots() } }
    }

    fun closePage() {
        pagePoll?.cancel()
        _state.update { it.copy(openPage = null) }
    }

    private fun startPagePoll() {
        pagePoll?.cancel()
        pagePoll = viewModelScope.launch {
            while (true) {
                delay(5_000)
                ensureActive()
                if (_state.value.openPage == null || _state.value.status != LinkStatus.Connected) continue
                refreshOpenPage()
            }
        }
    }

    private suspend fun refreshOpenPage() {
        val id = _state.value.openPage?.id ?: return
        val base = baseUrl() ?: return
        val token = authToken() ?: return
        val page = runCatching { client.page(base, token, id) }.getOrNull() ?: return
        _state.update { state ->
            if (state.openPage?.id != id) state
            else state.copy(openPage = withQueuedTicks(page, store.loadQueue()))
        }
    }

    private suspend fun refreshPages() {
        val base = baseUrl() ?: return
        val token = authToken() ?: return
        val pages = runCatching { client.pages(base, token) }.getOrNull() ?: return
        _state.update { it.copy(pageList = pages) }
    }

    private suspend fun replayPageQueue(item: QueuedMessage) {
        val base = baseUrl() ?: error("offline")
        val token = authToken() ?: error("offline")
        val page = if (item.kind == "page-clear") client.clearPage(base, token, item.pageId)
        else client.checkPage(base, token, item.pageId, item.itemId, item.done)
        _state.update { state ->
            if (state.openPage?.id != page.id) state
            else state.copy(openPage = withQueuedTicks(page, store.loadQueue()))
        }
    }

    fun answerApproval(id: String, choice: String) {
        val clean = id.trim()
        if (clean.isEmpty()) return
        val decision = if (choice == "once") "once" else "deny"
        viewModelScope.launch {
            val base = baseUrl()
            val token = authToken()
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
        val base = baseUrl() ?: return
        val token = authToken() ?: return
        val bots = client.bots(base, token).sortedWith(compareByDescending<Bot> { it.pinned }.thenBy { it.displayName.lowercase() })
        // Groups are optional: an older computer has no /api/groups and simply shows none.
        val groups = runCatching { client.groups(base, token) }.getOrDefault(emptyList())
        _state.update { state ->
            val selected = state.selected?.let { current ->
                bots.find { it.slug == current.slug } ?: current.takeIf { isGroupSlug(it.slug) }
            }
            state.copy(bots = bots, groups = groups, selected = selected)
        }
        pendingOpen?.let { wanted -> bots.find { it.slug == wanted }?.let { pendingOpen = null; select(it) } }
    }

    private suspend fun refreshMessages(slug: String, full: Boolean = false) {
        val base = baseUrl() ?: return
        val token = authToken() ?: return
        val snapshot = _state.value
        val open = sameOpenChat(snapshot.selected?.slug, slug)
        val since = if (open && !full) snapshot.messages.lastOrNull { !it.id.startsWith("local-") }?.id else null
        val incoming = client.messages(base, token, slug, since)
        val merged = if (open) mergeSinceMessages(snapshot.messages, incoming, since) else incoming
        _state.update { state ->
            state.copy(messages = applyFlushedMessages(state.selected?.slug, slug, state.messages, merged))
        }
    }

    private suspend fun refreshModels(slug: String) {
        val base = baseUrl() ?: return
        val token = authToken() ?: return
        runCatching { applyCatalog(client.models(base, token, slug)) }
    }

    fun refreshMeterNow() {
        val slug = _state.value.selected?.slug ?: return
        viewModelScope.launch { refreshMeter(slug, refresh = true) }
    }

    private suspend fun refreshMeter(slug: String, refresh: Boolean = false) {
        val base = baseUrl() ?: return
        val token = authToken() ?: return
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
        val base = baseUrl() ?: return
        val token = authToken() ?: return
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
        // A group's replies are re-read in full so each one carries the member who wrote it.
        runCatching { refreshMessages(slug, full = isGroupSlug(slug)) }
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

    private suspend fun flushQueue(force: Boolean = false) {
        if (!force && SystemClock.elapsedRealtime() - lastFlush < 2_000) return
        lastFlush = SystemClock.elapsedRealtime()
        val pending = store.loadQueue().toMutableList()
        if (pending.isEmpty()) return
        while (pending.isNotEmpty()) {
            val item = pending.removeAt(0)
            // Drop it before the send so a second probe cannot deliver the same text.
            store.saveQueue(pending)
            try {
                if (item.kind == "page-check" || item.kind == "page-clear") replayPageQueue(item)
                else dispatch(item.slug, item.text)
            } catch (error: CancellationException) {
                pending.add(0, item)
                store.saveQueue(pending)
                _state.update { it.copy(queued = pending.size) }
                throw error
            } catch (error: Exception) {
                if (queueAfterSendFailure(httpCodeOf(error))) {
                    pending.add(0, item)
                    store.saveQueue(pending)
                    break
                } else if (sameOpenChat(_state.value.selected?.slug, item.slug)) {
                    val detail = error.message?.takeIf { it.isNotBlank() } ?: "Elevate OS could not send that."
                    _state.update { it.copy(notice = detail) }
                }
            }
        }
        _state.update { it.copy(queued = store.loadQueue().size) }
    }

    fun setElevationWorkspaceEnabled(on: Boolean) {
        store.elevationWorkspaceEnabled = on
        _state.update { it.copy(elevationWorkspaceEnabled = on) }
        if (!on) {
            _state.update {
                it.copy(showElevation = false, elevationEngagementId = null, elevationDetail = null, elevationCommand = null, elevationError = null)
            }
        }
    }

    fun openElevation() {
        _state.update { it.copy(showElevation = true, selected = null, showSettings = false, showPageList = false, openPage = null) }
        refreshElevationCommand()
    }

    fun closeElevation() {
        _state.update { it.copy(showElevation = false, elevationEngagementId = null, elevationDetail = null) }
    }

    fun setElevationSearch(value: String) {
        _state.update { it.copy(elevationSearch = value) }
        refreshElevationCommand()
    }

    fun refreshElevationCommand() {
        val host = activeHost ?: primaryHost() ?: return
        if (!_state.value.elevationWorkspaceEnabled) return
        viewModelScope.launch {
            _state.update { it.copy(elevationLoading = true, elevationError = null) }
            try {
                val command = client.elevationCommandCenter(host.baseUrl, host.token)
                val questions = runCatching { client.elevationQuestions(host.baseUrl, host.token) }.getOrDefault(emptyList())
                _state.update { it.copy(elevationLoading = false, elevationCommand = command, elevationQuestions = questions, elevationError = if (command == null) "Could not load Command Center from the laptop." else null) }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(elevationLoading = false, elevationError = error.message ?: "Elevation HFC is offline.") }
            }
        }
    }

    fun openElevationEngagement(id: String) {
        _state.update { it.copy(elevationEngagementId = id) }
        refreshElevationDetail(id)
    }

    fun closeElevationEngagement() {
        _state.update { it.copy(elevationEngagementId = null, elevationDetail = null, elevationHaloText = "") }
    }

    private fun refreshElevationDetail(id: String) {
        val host = activeHost ?: primaryHost() ?: return
        viewModelScope.launch {
            _state.update { it.copy(elevationLoading = true, elevationError = null) }
            try {
                val detail = client.elevationEngagement(host.baseUrl, host.token, id)
                val checklist = client.elevationChecklist(host.baseUrl, host.token, id)
                val documents = client.elevationDocuments(host.baseUrl, host.token, id)
                val approvals = client.elevationApprovals(host.baseUrl, host.token)
                val questions = runCatching { client.elevationQuestions(host.baseUrl, host.token, id) }.getOrDefault(emptyList())
                _state.update {
                    it.copy(
                        elevationLoading = false,
                        elevationDetail = detail,
                        elevationChecklist = checklist,
                        elevationDocuments = documents,
                        elevationApprovals = approvals,
                        elevationQuestions = questions,
                        elevationError = if (detail == null) "Engagement not found on the laptop." else null,
                    )
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(elevationLoading = false, elevationError = error.message ?: "Could not load engagement.") }
            }
        }
    }

    fun replyElevationQuestion(dealId: String, reply: String) {
        val host = activeHost ?: primaryHost() ?: return
        viewModelScope.launch {
            try {
                val ok = client.elevationReplyQuestion(host.baseUrl, host.token, dealId, reply)
                if (!ok) {
                    _state.update { it.copy(elevationError = "The reply could not be sent.") }
                    return@launch
                }
                val questions = client.elevationQuestions(host.baseUrl, host.token, _state.value.elevationEngagementId)
                _state.update { it.copy(elevationQuestions = questions, elevationError = null) }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(elevationError = error.message ?: "The reply could not be sent.") }
            }
        }
    }

    fun runElevationHalo() {
        val host = activeHost ?: primaryHost() ?: return
        val id = _state.value.elevationEngagementId ?: return
        viewModelScope.launch {
            _state.update { it.copy(elevationHaloLoading = true) }
            try {
                val text = client.elevationHaloRun(host.baseUrl, host.token, id, "sde-ebitda-review")
                _state.update { it.copy(elevationHaloLoading = false, elevationHaloText = text) }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                _state.update { it.copy(elevationHaloLoading = false, elevationHaloText = "", elevationError = error.message) }
            }
        }
    }

    override fun onCleared() {
        talk.stop()
        speech.shutdown()
        if (networkRegistered) {
            val cm = getApplication<Application>().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            runCatching { cm.unregisterNetworkCallback(networkCallback) }
            networkRegistered = false
        }
        reconnectJob?.cancel()
        pagePoll?.cancel()
        phoneJob?.cancel()
    }
}

private fun packageVersion(application: Application): String {
    val raw = runCatching { application.packageManager.getPackageInfo(application.packageName, 0).versionName }.getOrNull().orEmpty()
    return raw.substringBefore("-").trim().ifBlank { "1.0.14" }
}

private fun packageVersionCode(application: Application): Int {
    val info = runCatching { application.packageManager.getPackageInfo(application.packageName, 0) }.getOrNull() ?: return 0
    val code = if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    return code.coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()
}
