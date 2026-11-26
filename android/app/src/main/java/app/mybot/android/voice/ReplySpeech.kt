package app.mybot.android.voice

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

class ReplySpeech(context: Context) {
    private var tts: TextToSpeech? = null
    private var ready = false
    var speed: Float = 1.0f
        set(value) {
            field = value.coerceIn(0.6f, 1.6f)
            tts?.setSpeechRate(field)
        }

    init {
        tts = TextToSpeech(context) { status ->
            ready = status == TextToSpeech.SUCCESS
            tts?.language = Locale.getDefault()
            tts?.setSpeechRate(speed)
        }
    }

    fun speak(text: String) {
        if (!ready || text.isBlank()) return
        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "mybot-reply")
    }

    fun stop() { tts?.stop() }

    fun shutdown() {
        tts?.shutdown()
        tts = null
        ready = false
    }
}
