package app.mybot.android

import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.mybot.android.data.ActiveLink
import app.mybot.android.data.AuthCallback
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.CloudApi
import app.mybot.android.data.CloudConfig
import app.mybot.android.data.CloudSession
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.CompanionException
import app.mybot.android.data.Connector
import app.mybot.android.data.LAPTOP_OFFLINE
import app.mybot.android.data.LaptopState
import app.mybot.android.data.LinkCode
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.Pkce
import app.mybot.android.data.QueuedMessage
import app.mybot.android.data.SecureStore
import app.mybot.android.data.chooseLink
import app.mybot.android.data.googleAuthorizeUrl
import app.mybot.android.data.needsRefresh
import app.mybot.android.data.normalizeCloudUrl
import app.mybot.android.data.normalizePairingCode
import app.mybot.android.data.parseAuthCallback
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

const val APP_VERSION_NAME = "1.1.0"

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
    val version: String = APP_VERSION_NAME,
    val desktopVersion: String = "",
    // My Bot Cloud
    val signedIn: Boolean = false,
    val paired: Boolean = false,
    val accountEmail: String = "",
    val cloudUrl: String = "",
    val activeLink: ActiveLink = ActiveLink.None,
    val laptop: LaptopState? = null,
    val googleEnabled: Boolean = false,
    val showPairing: Boolean = false,
    val showSignIn: Boolean = false,
    val authBusy: Boolean = false,
    val authNotice: String? = null,
    val linkCode: LinkCode? = null,
    val connectors: List<Connector> = emptyList(),
)

class DeskViewModel(application: Application) : AndroidViewModel(application) {
    private val store = SecureStore(application)
    private val client = CompanionClient()
    private val cloud = CloudApi()
    private val talk = TalkInput(application)
    private val speech = ReplySpeech(application)
    private val _state = MutableStateFlow(
        DeskUiState(
            voiceSpeed = store.voiceSpeed,
            speakReplies = store.speakReplies,
            queued = store.loadQueue().size,
            signedIn = store.isSignedIn(),
            paired = store.isPaired(),
            accountEmail = store.cloudSession?.email.orEmpty(),
            cloudUrl = store.cloudUrl ?: normalizeCloudUrl(application.getString(R.string.mybot_cloud_url)).orEmpty(),
        )
    )
    val state: StateFlow<DeskUiState> = _state
    private var reconnectJob: Job? = null
    private var attempts = 0
    private var lastFlush = 0L
    private var config: CloudConfig? = null
    private var configUrl: String? = null

    init {
        speech.speed = store.voiceSpeed
        if (store.isSignedIn() || store.isPaired()) startLink() else _state.update { it.copy(status = LinkStatus.Unpaired) }
        val url = _state.value.cloudUrl
        if (url.isNotBlank()) viewModelScope.launch { runCatching { loadConfig(url) } }
    }

    fun startLink() {
        reconnectJob?.cancel()
        reconnectJob = viewModelScope.launch { loop() }
    }

    private suspend fun loop() {
        while (store.isSignedIn() || store.isPaired()) {
            val link = probeLinks()
            if (link != ActiveLink.None) {
                attempts = 0
                runCatching { refreshBots() }
                flushQueue()
                delay(8_000)
            } else {
                delay(reconnectDelayMs(attempts))
                attempts += 1
            }
        }
        _state.update { it.copy(status = LinkStatus.Unpaired, activeLink = ActiveLink.None, bots = emptyList(), messages = emptyList()) }
    }

    /** Cloud first. If the cloud is unreachable and a Tailscale pairing exists, use the companion server. */
    private suspend fun probeLinks(): ActiveLink {
        val signedIn = store.isSignedIn()
        val cloudOk = signedIn && probeCloud()
        val paired = store.isPaired()
        var companion = LinkStatus.Unpaired
        if (!cloudOk && paired) companion = probeCompanion()
        val link = chooseLink(store.isSignedIn(), cloudOk, store.isPaired(), companion == LinkStatus.Connected)
        val status = when {
            link != ActiveLink.None -> LinkStatus.Connected
            !store.isSignedIn() && !store.isPaired() -> LinkStatus.Unpaired
            companion == LinkStatus.TailscaleOff && !store.isSignedIn() -> LinkStatus.TailscaleOff
            else -> LinkStatus.Reconnecting
        }
        _state.update {
            it.copy(
                activeLink = link,
                status = status,
                signedIn = store.isSignedIn(),
                paired = store.isPaired(),
                laptop = if (link == ActiveLink.Cloud) it.laptop else null,
            )
        }
        return link
    }

    private suspend fun probeCloud(): Boolean {
        val url = store.cloudUrl ?: return false
        val session = freshSession() ?: return false
        return try {
            val (json, laptop) = cloud.session(url, session.accessToken)
            _state.update {
                it.copy(
                    accountName = json.optString("accountName"),
                    desktopVersion = json.optString("version"),
                    laptop = laptop,
                )
            }
            true
        } catch (error: CompanionException) {
            val renewed = if (error.code == 401) refreshSession() else null
            if (renewed != null) {
                runCatching { cloud.session(url, renewed.accessToken) }.isSuccess
            } else false
        } catch (_: Exception) {
            false
        }
    }

    private suspend fun freshSession(): CloudSession? {
        val session = store.cloudSession ?: return null
        if (!needsRefresh(session, System.currentTimeMillis())) return session
        return refreshSession() ?: store.cloudSession
    }

    /** Returns the new session, or null. A refused refresh signs the phone out of the cloud. */
    private suspend fun refreshSession(): CloudSession? {
        val session = store.cloudSession ?: return null
        val url = store.cloudUrl ?: return null
        val cfg = runCatching { loadConfig(url) }.getOrNull() ?: return null
        return try {
            val next = cloud.refresh(cfg, session.refreshToken, session.email)
            store.cloudSession = next
            next
        } catch (error: CompanionException) {
            // Only a refused refresh token signs the phone out. Network trouble keeps the session.
            if (error.code == 401) {
                store.cloudSession = null
                _state.update { it.copy(signedIn = false, accountEmail = "", authNotice = "Please sign in again.") }
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    private suspend fun loadConfig(url: String): CloudConfig {
        config?.let { if (configUrl == url) return it }
        val next = cloud.config(url)
        config = next
        configUrl = url
        _state.update { it.copy(googleEnabled = next.googleEnabled) }
        return next
    }

    private suspend fun probeCompanion(): LinkStatus {
        val base = store.baseUrl ?: return LinkStatus.Unpaired
        val token = store.token ?: return LinkStatus.Unpaired
        return try {
            val session = client.session(base, token)
            _state.update {
                it.copy(
                    desktopVersion = session.optString("version"),
                    accountName = session.optString("accountName"),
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
            ?: Intent(Intent.ACTION_VIEW).setData(Uri.parse("https://play.google.com/store/apps/details?id=com.tailscale.ipn"))
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launch)
    }

    // Sign-in (section 5)

    fun setCloudUrl(value: String) { _state.update { it.copy(cloudUrl = value, authNotice = null) } }

    fun showPairing(open: Boolean) { _state.update { it.copy(showPairing = open, notice = null) } }

    fun showSignIn(open: Boolean) { _state.update { it.copy(showSignIn = open, showSettings = false, authNotice = null) } }

    private fun cloudUrlOrNotice(): String? {
        val url = normalizeCloudUrl(_state.value.cloudUrl)
        if (url == null) _state.update { it.copy(authNotice = "Type the https address of My Bot Cloud.") }
        return url
    }

    fun signIn(email: String, password: String) = authenticate(email, password, create = false)

    fun createAccount(email: String, password: String) = authenticate(email, password, create = true)

    private fun authenticate(email: String, password: String, create: Boolean) {
        val url = cloudUrlOrNotice() ?: return
        val cleanEmail = email.trim()
        if (!cleanEmail.contains('@') || password.length < 6) {
            _state.update { it.copy(authNotice = "Type your email and a password of at least 6 characters.") }
            return
        }
        _state.update { it.copy(authBusy = true, authNotice = null) }
        viewModelScope.launch {
            try {
                val cfg = loadConfig(url)
                val session = if (create) cloud.signUp(cfg, cleanEmail, password) else cloud.signInWithPassword(cfg, cleanEmail, password)
                if (session == null) {
                    _state.update { it.copy(authNotice = "Check your email to confirm the account, then sign in.") }
                } else {
                    signedIn(url, session)
                }
            } catch (error: Exception) {
                _state.update { it.copy(authNotice = error.message ?: "Sign-in failed.") }
            } finally {
                _state.update { it.copy(authBusy = false) }
            }
        }
    }

    fun startGoogle() {
        val url = cloudUrlOrNotice() ?: return
        _state.update { it.copy(authBusy = true, authNotice = null) }
        viewModelScope.launch {
            try {
                val cfg = loadConfig(url)
                if (!cfg.googleEnabled) {
                    _state.update { it.copy(authNotice = "Google sign-in is not turned on for My Bot Cloud yet.") }
                    return@launch
                }
                val verifier = Pkce.verifier()
                store.pkceVerifier = verifier
                store.cloudUrl = url
                val context = getApplication<Application>()
                val open = Intent(Intent.ACTION_VIEW, Uri.parse(googleAuthorizeUrl(cfg.supabaseUrl, Pkce.challenge(verifier))))
                open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(open)
            } catch (error: Exception) {
                _state.update { it.copy(authNotice = error.message ?: "Google sign-in could not start.") }
            } finally {
                _state.update { it.copy(authBusy = false) }
            }
        }
    }

    /** Called with app.mybot.android://auth-callback?code=... */
    fun finishGoogle(raw: String?) {
        val parsed = parseAuthCallback(raw) ?: return
        val verifier = store.pkceVerifier
        store.pkceVerifier = null
        when (parsed) {
            is AuthCallback.Failed -> _state.update { it.copy(authNotice = parsed.message) }
            is AuthCallback.Code -> {
                val url = store.cloudUrl ?: normalizeCloudUrl(_state.value.cloudUrl)
                if (verifier.isNullOrBlank() || url == null) {
                    _state.update { it.copy(authNotice = "Start Google sign-in again from this phone.") }
                    return
                }
                _state.update { it.copy(authBusy = true, authNotice = null) }
                viewModelScope.launch {
                    try {
                        signedIn(url, cloud.exchangeCode(loadConfig(url), parsed.code, verifier))
                    } catch (error: Exception) {
                        _state.update { it.copy(authNotice = error.message ?: "Google sign-in did not finish.") }
                    } finally {
                        _state.update { it.copy(authBusy = false) }
                    }
                }
            }
        }
    }

    private suspend fun signedIn(url: String, session: CloudSession) {
        store.cloudUrl = url
        store.cloudSession = session
        _state.update { it.copy(signedIn = true, accountEmail = session.email, cloudUrl = url, authNotice = null, showPairing = false, showSignIn = false) }
        if (store.cloudDeviceId.isNullOrBlank()) {
            runCatching { cloud.registerDevice(url, session.accessToken, "${Build.MANUFACTURER} ${Build.MODEL}".trim()) }
                .onSuccess { id -> if (id.isNotBlank()) store.cloudDeviceId = id }
        }
        startLink()
    }

    fun signOut() {
        viewModelScope.launch {
            val url = store.cloudUrl
            val session = store.cloudSession
            if (url != null && session != null) {
                runCatching { cloud.revokeDevice(url, session.accessToken, store.cloudDeviceId.orEmpty()) }
                config?.let { cfg -> runCatching { cloud.signOut(cfg, session.accessToken) } }
            }
            store.cloudSession = null
            store.cloudDeviceId = null
            _state.update {
                it.copy(
                    signedIn = false,
                    accountEmail = "",
                    linkCode = null,
                    connectors = emptyList(),
                    laptop = null,
                    showSettings = false,
                    selected = null,
                    bots = if (store.isPaired()) it.bots else emptyList(),
                )
            }
            if (!store.isPaired()) store.saveQueue(emptyList())
            startLink()
        }
    }

    fun requestLinkCode() {
        viewModelScope.launch {
            val url = store.cloudUrl ?: return@launch
            val session = freshSession() ?: return@launch
            try {
                val code = cloud.linkCode(url, session.accessToken)
                _state.update { it.copy(linkCode = code, notice = null) }
            } catch (error: Exception) {
                _state.update { it.copy(notice = error.message ?: "A link code could not be made.") }
            }
        }
    }

    /** Removes the linked laptop from the cloud. Only called after the user confirms. */
    fun removeLaptop() {
        viewModelScope.launch {
            val url = store.cloudUrl ?: return@launch
            val session = freshSession() ?: return@launch
            try {
                cloud.revokeLaptop(url, session.accessToken)
                _state.update { it.copy(laptop = null, linkCode = null, notice = "This laptop was removed. Link it again any time.") }
            } catch (error: CompanionException) {
                if (error.code == 404) {
                    _state.update { it.copy(laptop = null, notice = "No laptop is linked.") }
                } else {
                    _state.update { it.copy(notice = error.message ?: "The laptop could not be removed.") }
                }
            } catch (_: Exception) {
                _state.update { it.copy(notice = "The laptop could not be removed. Check your connection and try again.") }
            }
        }
    }

    private fun loadConnectors() {
        viewModelScope.launch {
            val url = store.cloudUrl ?: return@launch
            val session = freshSession() ?: return@launch
            runCatching { cloud.connectors(url, session.accessToken) }
                .onSuccess { list -> _state.update { it.copy(connectors = list) } }
        }
    }

    // Tailscale pairing (kept as the secondary link)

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
                _state.update { it.copy(notice = null, status = LinkStatus.Connected, paired = true, showPairing = false) }
                startLink()
            } catch (error: Exception) {
                _state.update { it.copy(notice = error.message ?: "Pairing failed.") }
            }
        }
    }

    fun forget() {
        store.clearPairing()
        if (!store.isSignedIn()) {
            store.saveQueue(emptyList())
            _state.update {
                DeskUiState(
                    voiceSpeed = store.voiceSpeed,
                    speakReplies = store.speakReplies,
                    cloudUrl = it.cloudUrl,
                    googleEnabled = it.googleEnabled,
                )
            }
        } else {
            _state.update { it.copy(paired = false) }
        }
        startLink()
    }

    fun select(bot: Bot?) {
        _state.update { it.copy(selected = bot, messages = emptyList(), streaming = "", showSettings = false, draft = "") }
        if (bot != null) viewModelScope.launch { runCatching { refreshMessages(bot.slug) } }
    }

    fun openSettings(open: Boolean) {
        _state.update { it.copy(showSettings = open, linkCode = if (open) it.linkCode else null) }
        if (open && store.isSignedIn()) loadConnectors()
    }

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
            val waitNotice = if (!bot.available) "$LAPTOP_OFFLINE. I'll send this when the laptop is back." else "Saved. I'll send this when the laptop is back."
            if (_state.value.status != LinkStatus.Connected || !bot.available) {
                enqueue(bot.slug, clean)
                _state.update { it.copy(sending = false, notice = waitNotice) }
                return@launch
            }
            val clientId = UUID.randomUUID().toString()
            try {
                if (!dispatch(bot.slug, clean, clientId)) {
                    enqueue(bot.slug, clean, clientId, showBubble = false)
                    _state.update { it.copy(notice = "$LAPTOP_OFFLINE. I'll send this when the laptop is back.") }
                }
            } catch (_: Exception) {
                enqueue(bot.slug, clean, clientId, showBubble = false)
                _state.update { it.copy(notice = waitNotice) }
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

    /** Address and bearer token for the link in use. */
    private fun target(): Pair<String, String>? = when (_state.value.activeLink) {
        ActiveLink.Cloud -> {
            val url = store.cloudUrl
            val token = store.cloudSession?.accessToken
            if (url != null && token != null) url to token else null
        }
        ActiveLink.Tailscale -> {
            val base = store.baseUrl
            val token = store.token
            if (base != null && token != null) base to token else null
        }
        ActiveLink.None -> null
    }

    private suspend fun refreshBots() {
        val (base, token) = target() ?: return
        val bots = client.bots(base, token).sortedWith(compareByDescending<Bot> { it.pinned }.thenBy { it.displayName.lowercase() })
        _state.update { state ->
            val selected = state.selected?.let { current -> bots.find { it.slug == current.slug } }
            state.copy(bots = bots, selected = selected)
        }
    }

    private suspend fun refreshMessages(slug: String) {
        val (base, token) = target() ?: return
        val messages = client.messages(base, token, slug)
        _state.update { it.copy(messages = messages) }
    }

    /** Sends one message. Returns false when the bot needs the laptop and it is off. */
    private suspend fun dispatch(slug: String, text: String, clientId: String, showBubble: Boolean = true): Boolean {
        val (base, token) = target() ?: throw CompanionException("No link is available.")
        if (showBubble) {
            val local = ChatMessage(id = "local-$clientId", role = "user", text = text)
            _state.update { it.copy(messages = it.messages + local, streaming = "") }
        }
        val buffer = StringBuilder()
        var laptopOff = false
        client.sendChat(base, token, slug, text, clientId) { type, payload ->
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
                    buffer.clear()
                    if (finalText.isNotBlank()) {
                        val reply = ChatMessage(id = "asst-${UUID.randomUUID()}", role = "assistant", text = finalText)
                        _state.update { it.copy(messages = it.messages + reply, streaming = "") }
                        if (store.speakReplies) speech.speak(finalText)
                    }
                }
                "error" -> {
                    val message = payload.optString("text", "My Bot could not finish that.")
                    if (message == LAPTOP_OFFLINE) laptopOff = true
                    else _state.update { it.copy(notice = message, streaming = "") }
                }
            }
        }
        if (laptopOff) return false
        if (buffer.isNotEmpty() && _state.value.streaming.isNotEmpty()) {
            val reply = ChatMessage(id = "asst-${UUID.randomUUID()}", role = "assistant", text = buffer.toString())
            _state.update { it.copy(messages = it.messages + reply, streaming = "") }
            if (store.speakReplies) speech.speak(buffer.toString())
        }
        if (_state.value.selected?.slug == slug) runCatching { refreshMessages(slug) }
        return true
    }

    private fun enqueue(slug: String, text: String, id: String = UUID.randomUUID().toString(), showBubble: Boolean = true) {
        val items = store.loadQueue().filter { it.id != id } + QueuedMessage(id, slug, text, System.currentTimeMillis())
        store.saveQueue(items)
        if (showBubble) {
            val pending = ChatMessage(id = "queued-$id", role = "user", text = text)
            _state.update { it.copy(messages = it.messages + pending, queued = items.size) }
        } else {
            _state.update { it.copy(queued = items.size) }
        }
    }

    private suspend fun flushQueue() {
        if (SystemClock.elapsedRealtime() - lastFlush < 2_000) return
        lastFlush = SystemClock.elapsedRealtime()
        val items = store.loadQueue()
        if (items.isEmpty()) return
        val bots = _state.value.bots
        val left = mutableListOf<QueuedMessage>()
        for (item in items) {
            val bot = bots.find { it.slug == item.slug }
            if (bot != null && !bot.available) {
                left += item
                continue
            }
            // The queued id doubles as the clientId, so a resend after a dropped reply is not doubled.
            val sent = runCatching { dispatch(item.slug, item.text, item.id, showBubble = false) }.getOrDefault(false)
            if (!sent) left += item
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
