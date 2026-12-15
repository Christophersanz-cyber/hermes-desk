package app.mybot.android.voice

import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * Android's TTS reports no loudness, so the "level" of the voice is guessed from its cadence: each
 * word boundary jumps the level up (a longer word, a bigger jump), then it decays, and a gentle
 * breathing keeps the wave alive between words.
 */
class SpeechEnvelope(private val decayMs: Float = 240f) {
    private var peak = 0f
    private var clock = 0L

    /** A word began; [length] is its length in characters. */
    fun onWord(length: Int) {
        val jump = 0.5f + 0.5f * (length.coerceIn(1, 10) / 10f)
        peak = maxOf(peak, jump)
    }

    /** Advance by [dtMs] and return the level 0..1. */
    fun tick(dtMs: Long): Float {
        clock += dtMs
        peak *= exp(-dtMs / decayMs)
        if (peak < 0.01f) peak = 0f
        val breathing = 0.14f + 0.06f * sin(2.0 * PI * clock / 1_600.0).toFloat()
        return maxOf(peak, breathing).coerceIn(0f, 1f)
    }

    fun reset() {
        peak = 0f
        clock = 0L
    }
}
