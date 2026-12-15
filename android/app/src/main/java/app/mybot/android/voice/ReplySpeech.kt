package app.mybot.android.voice

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale

/** What the view model needs from the voice, so tests can use a fake. */
interface SpeechEngine {
    var onSpeakingChanged: ((Boolean) -> Unit)?
    var onLevel: ((Float) -> Unit)?
    fun speak(text: String)
    fun stop()
    fun shutdown()
}

/**
 * Reads replies aloud: cleans the text, speaks it a sentence at a time with short pauses, and tells
 * the app when speech really starts and ends and how lively it is.
 */
class ReplySpeech(context: Context) : SpeechEngine {
    override var onSpeakingChanged: ((Boolean) -> Unit)? = null
    override var onLevel: ((Float) -> Unit)? = null

    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var failed = false
    private var generation = 0
    private val outstanding = HashSet<String>()
    private var counter = 0
    private var speaking = false
    private var pendingText: String? = null
    private val envelope = SpeechEnvelope()
    private var lastTick = 0L
    private var lastSent = -1f
    private var lastSentAt = 0L

    var speed: Float = 1.0f
        set(value) {
            field = value.coerceIn(0.6f, 1.6f)
            runCatching { tts?.setSpeechRate(field) }
        }

    private val ticker = object : Runnable {
        override fun run() {
            if (!speaking) return
            val now = System.currentTimeMillis()
            val level = envelope.tick((now - lastTick).coerceIn(1L, 200L))
            lastTick = now
            emitLevel(level)
            main.postDelayed(this, TICK_MS)
        }
    }

    init {
        try {
            tts = TextToSpeech(context) { status ->
                main.post {
                    if (status != TextToSpeech.SUCCESS) {
                        failed = true
                        return@post
                    }
                    val engine = tts ?: return@post
                    runCatching {
                        engine.language = Locale.getDefault()
                        engine.setSpeechRate(speed)
                        engine.setOnUtteranceProgressListener(listener)
                        chooseVoice(engine)
                    }.onFailure { failed = true }
                    ready = !failed
                    pendingText?.let { text -> pendingText = null; speak(text) }
                }
            }
        } catch (_: Throwable) {
            failed = true
        }
    }

    private fun chooseVoice(engine: TextToSpeech) {
        val tag = Locale.getDefault().toLanguageTag()
        val choices = runCatching { engine.voices.orEmpty() }.getOrDefault(emptySet()).map {
            VoiceChoice(it.name, it.locale.toLanguageTag(), it.quality, it.isNetworkConnectionRequired, "notInstalled" in it.features, it.latency, it.features.orEmpty())
        }
        val best = pickBestVoice(choices, tag) ?: return
        engine.voices.firstOrNull { it.name == best.name }?.let { engine.voice = it }
    }

    private val listener = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) { post(utteranceId) { markStarted() } }
        override fun onDone(utteranceId: String?) { post(utteranceId) { finished(utteranceId) } }
        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) { post(utteranceId) { finished(utteranceId) } }
        override fun onError(utteranceId: String?, errorCode: Int) { post(utteranceId) { finished(utteranceId) } }
        override fun onStop(utteranceId: String?, interrupted: Boolean) { post(utteranceId) { finished(utteranceId) } }
        override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
            post(utteranceId) { envelope.onWord(end - start) }
        }
    }

    /** Callbacks come on a binder thread; hop to the main thread and drop anything from before a stop. */
    private fun post(id: String?, block: () -> Unit) {
        val gen = id?.substringAfter("mybot-")?.substringBefore('-')?.toIntOrNull() ?: return
        main.post { if (gen == generation) block() }
    }

    private fun markStarted() {
        if (speaking) return
        speaking = true
        envelope.reset()
        lastTick = System.currentTimeMillis()
        onSpeakingChanged?.invoke(true)
        main.post(ticker)
    }

    private fun finished(id: String?) {
        if (id != null) outstanding.remove(id)
        if (outstanding.isEmpty()) endSpeaking()
    }

    private fun endSpeaking(force: Boolean = false) {
        main.removeCallbacks(ticker)
        if (!speaking && !force) return
        speaking = false
        lastSent = -1f
        onLevel?.invoke(0f)
        onSpeakingChanged?.invoke(false)
    }

    private fun emitLevel(level: Float) {
        val now = System.currentTimeMillis()
        if (now - lastSentAt < 50 || kotlin.math.abs(level - lastSent) < 0.02f) return
        lastSentAt = now
        lastSent = level
        onLevel?.invoke(level)
    }

    override fun speak(text: String) {
        if (failed || text.isBlank()) return
        if (!ready) {
            pendingText = text
            return
        }
        val engine = tts ?: return
        val groups = chunkParagraphs(cleanForSpeech(text))
        if (groups.isEmpty()) return
        runCatching {
            // A new reply replaces whatever is still being read.
            generation += 1
            outstanding.clear()
            var first = true
            fun queue(chunk: String) {
                val id = "mybot-$generation-${counter++}"
                outstanding.add(id)
                val mode = if (first) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                first = false
                engine.speak(chunk, mode, null, id)
            }
            fun pause(ms: Long) {
                val id = "mybot-$generation-${counter++}"
                outstanding.add(id)
                val mode = if (first) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                first = false
                engine.playSilentUtterance(ms, mode, id)
            }
            groups.forEachIndexed { g, sentences ->
                sentences.forEachIndexed { i, sentence ->
                    queue(sentence)
                    if (i < sentences.size - 1) pause(SENTENCE_PAUSE_MS)
                }
                if (g < groups.size - 1) pause(PARAGRAPH_PAUSE_MS)
            }
        }.onFailure {
            outstanding.clear()
            endSpeaking()
        }
    }

    override fun stop() {
        pendingText = null
        generation += 1
        outstanding.clear()
        runCatching { tts?.stop() }
        endSpeaking(force = true)
    }

    override fun shutdown() {
        stop()
        runCatching { tts?.shutdown() }
        tts = null
        ready = false
        onSpeakingChanged = null
        onLevel = null
    }

    private companion object {
        const val SENTENCE_PAUSE_MS = 180L
        const val PARAGRAPH_PAUSE_MS = 320L
        const val TICK_MS = 50L
    }
}
