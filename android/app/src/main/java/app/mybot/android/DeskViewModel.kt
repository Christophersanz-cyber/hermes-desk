package app.mybot.android

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.ChatModelCatalog
import app.mybot.android.data.ChatModelChoice
import app.mybot.android.data.ChatModelGroup
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.CompanionException
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.LiveActivity
import app.mybot.android.data.QueuedMessage
import app.mybot.android.data.SecureStore
import app.mybot.android.data.StreamState
import app.mybot.android.data.UsageMeter
import app.mybot.android.data.applyFlushedMessages
import app.mybot.android.data.httpCodeOf
import app.mybot.android.data.normalizePairingCode
import app.mybot.android.data.parsePairingInput
import app.mybot.android.data.queueAfterSendFailure
import app.mybot.android.data.reconnectDelayMs
import app.mybot.android.data.reduceStream
import app.mybot.android.data.sameOpenChat
import app.mybot.android.voice.ReplySpeech
import app.mybot.android.voice.TalkInput
import java.util.UUID
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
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
    val version: String = "1.0.5",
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
    /** A chat started on the laptop that is still working, with its latest real step. */
    val remote: LiveActivity = LiveActivity(),
)

class DeskViewModel(application: Application) : AndroidViewModel(application) {
    private val store = SecureStore(application)
    private val client = CompanionClient()
    private val talk = TalkInput(application)
    private val speech = ReplySpeech(application)
    private val _state = MutableStateFlow(
        DeskUiState(voiceSpeed = store.voiceSpeed, speakReplies = store.speakReplies, themeColors = store.themeColors, queued = store.loadQueue().size)
    )
    val state: StateFlow<DeskUiState> = _state
    private var reconnectJob: Job? = null
    private var attempts = 0
    private var lastFlush = 0L

    private var activityJob: Job? = null

    init {
        speech.speed = store.voiceSpeed
        if (store.isPaired()) startLink() else _state.update { it.copy(status = LinkStatus.Unpaired) }
        activityJob = viewModelScope.launch {
            while (true) {
                delay(2_000)
                runCatching { pollActivity() }
            }
        }
    }

    /** Chats started on the laptop show the same live line the desktop shows, then the reply. */
    private suspend fun pollActivity() {
        val current = _state.value
        val slug = current.selected?.slug ?: return
        if (current.sending || current.status != LinkStatus.Connected || current.showSettings) return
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

    fun setDraft(value: String) { _state.update { it.copy(draft = value) } }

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
        val bot = _state.value.selected ?: return
        if (clean.isEmpty()) return
        _state.update { it.copy(draft = "", sending = true, notice = null, activity = "", remote = LiveActivity()) }
        viewModelScope.launch {
            if (_state.value.status != LinkStatus.Connected) {
                enqueue(bot.slug, clean)
                _state.update { it.copy(sending = false, notice = "Saved. I'll send this when the laptop is back.") }
                return@launch
            }
            try {
                dispatch(bot.slug, clean)
            } catch (error: Exception) {
                if (queueAfterSendFailure(httpCodeOf(error))) {
                    enqueue(bot.slug, clean)
                    _state.update { it.copy(notice = "Saved. I'll send this when the laptop is back.") }
                } else {
                    val detail = error.message?.takeIf { it.isNotBlank() } ?: "My Bot could not send that."
                    _state.update { it.copy(notice = detail) }
                }
            } finally {
                _state.update { it.copy(sending = false, streaming = "", activity = "") }
            }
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
    }

    private suspend fun refreshMessages(slug: String) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val messages = client.messages(base, token, slug)
        _state.update { state ->
            state.copy(messages = applyFlushedMessages(state.selected?.slug, slug, state.messages, messages))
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

    private suspend fun dispatch(slug: String, text: String) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val local = ChatMessage(id = "local-${UUID.randomUUID()}", role = "user", text = text)
        _state.update { state ->
            val messages = applyFlushedMessages(state.selected?.slug, slug, state.messages, state.messages + local)
            if (!sameOpenChat(state.selected?.slug, slug)) state
            else state.copy(messages = messages, streaming = "", approvalId = "", approvalText = "")
        }
        client.sendChat(base, token, slug, text) { type, payload ->
            val eventText = payload.optString("text", payload.optString("delta", payload.optString("title")))
            val eventId = payload.optString("id").ifBlank { if (type == "done") "asst-${UUID.randomUUID()}" else "" }
            val spoken = if (type == "done") eventText.ifBlank { _state.value.streaming } else ""
            _state.update { state ->
                val reduced = reduceStream(
                    StreamState(state.messages, state.streaming, state.approvalId, state.approvalText, state.notice, state.activity),
                    state.selected?.slug,
                    slug,
                    type,
                    eventText,
                    eventId,
                    notice = payload.optBoolean("notice"),
                    fallback = payload.optBoolean("fallback"),
                )
                state.copy(
                    messages = reduced.messages,
                    streaming = reduced.streaming,
                    approvalId = reduced.approvalId,
                    approvalText = reduced.approvalText,
                    notice = reduced.notice,
                    activity = reduced.activity,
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
