package app.mybot.android

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.mybot.android.BuildConfig
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.CompanionException
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.QueuedMessage
import app.mybot.android.data.SecureStore
import app.mybot.android.data.normalizePairingCode
import app.mybot.android.data.parsePairingInput
import app.mybot.android.data.reconnectDelayMs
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
    val queued: Int = 0,
    val accountName: String = "",
    val version: String = BuildConfig.VERSION_NAME,
    val desktopVersion: String = "",
)

class DeskViewModel(application: Application) : AndroidViewModel(application) {
    private val store = SecureStore(application)
    private val client = CompanionClient()
    private val talk = TalkInput(application)
    private val speech = ReplySpeech(application)
    private val _state = MutableStateFlow(
        DeskUiState(voiceSpeed = store.voiceSpeed, speakReplies = store.speakReplies, queued = store.loadQueue().size)
    )
    val state: StateFlow<DeskUiState> = _state
    private var reconnectJob: Job? = null
    private var attempts = 0
    private var lastFlush = 0L

    init {
        speech.speed = store.voiceSpeed
        if (store.isPaired()) startLink() else _state.update { it.copy(status = LinkStatus.Unpaired) }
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
        _state.update { DeskUiState(voiceSpeed = store.voiceSpeed, speakReplies = store.speakReplies) }
    }

    fun select(bot: Bot?) {
        _state.update { it.copy(selected = bot, messages = emptyList(), streaming = "", showSettings = false, draft = "") }
        if (bot != null) viewModelScope.launch { refreshMessages(bot.slug) }
    }

    fun openSettings(open: Boolean) { _state.update { it.copy(showSettings = open) } }

    fun setDraft(value: String) { _state.update { it.copy(draft = value) } }

    fun setVoiceSpeed(value: Float) {
        store.voiceSpeed = value
        speech.speed = value
        _state.update { it.copy(voiceSpeed = store.voiceSpeed) }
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
        _state.update { it.copy(draft = "", sending = true, notice = null) }
        viewModelScope.launch {
            if (_state.value.status != LinkStatus.Connected) {
                enqueue(bot.slug, clean)
                _state.update { it.copy(sending = false, notice = "Saved. I'll send this when the laptop is back.") }
                return@launch
            }
            try {
                dispatch(bot.slug, clean)
            } catch (_: Exception) {
                enqueue(bot.slug, clean)
                _state.update { it.copy(notice = "Saved. I'll send this when the laptop is back.") }
            } finally {
                _state.update { it.copy(sending = false, streaming = "") }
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
        _state.update { it.copy(messages = messages) }
    }

    private suspend fun dispatch(slug: String, text: String) {
        val base = store.baseUrl ?: return
        val token = store.token ?: return
        val local = ChatMessage(id = "local-${UUID.randomUUID()}", role = "user", text = text)
        _state.update { it.copy(messages = it.messages + local, streaming = "") }
        val buffer = StringBuilder()
        client.sendChat(base, token, slug, text) { type, payload ->
            when (type) {
                "delta", "text", "assistant" -> {
                    val piece = payload.optString("text", payload.optString("delta"))
                    if (piece.isNotBlank()) {
                        buffer.append(piece)
                        _state.update { it.copy(streaming = buffer.toString()) }
                    }
                }
                "done" -> {
                    val finalText = payload.optString("text").ifBlank { buffer.toString() }
                    if (finalText.isNotBlank()) {
                        val reply = ChatMessage(id = "asst-${UUID.randomUUID()}", role = "assistant", text = finalText)
                        _state.update { it.copy(messages = it.messages + reply, streaming = "") }
                        if (store.speakReplies) speech.speak(finalText)
                    }
                }
                "error" -> _state.update { it.copy(notice = payload.optString("text", "My Bot could not finish that."), streaming = "") }
            }
        }
        if (buffer.isNotEmpty() && _state.value.streaming.isNotEmpty()) {
            val reply = ChatMessage(id = "asst-${UUID.randomUUID()}", role = "assistant", text = buffer.toString())
            _state.update { it.copy(messages = it.messages + reply, streaming = "") }
            if (store.speakReplies) speech.speak(buffer.toString())
        }
        runCatching { refreshMessages(slug) }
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
            try { dispatch(item.slug, item.text) } catch (_: Exception) { left += item }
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
