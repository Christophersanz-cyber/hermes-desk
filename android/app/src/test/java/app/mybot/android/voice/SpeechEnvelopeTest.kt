package app.mybot.android.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpeechEnvelopeTest {
    @Test fun breathesBetweenWords() {
        val e = SpeechEnvelope()
        val level = e.tick(50)
        assertTrue(level in 0.05f..0.25f)
    }

    @Test fun aWordJumpsTheLevelAndItDecays() {
        val e = SpeechEnvelope()
        e.tick(50)
        e.onWord(8)
        val up = e.tick(10)
        assertTrue(up > 0.7f)
        var last = up
        repeat(20) { last = e.tick(50) }
        assertTrue(last < 0.3f)
    }

    @Test fun longWordsJumpHigherThanShortOnes() {
        val a = SpeechEnvelope().apply { onWord(2) }.tick(1)
        val b = SpeechEnvelope().apply { onWord(10) }.tick(1)
        assertTrue(b > a)
    }

    @Test fun staysInRange() {
        val e = SpeechEnvelope()
        repeat(100) { e.onWord(50); assertTrue(e.tick(5) in 0f..1f) }
        e.reset()
        assertEquals(true, e.tick(1) < 0.3f)
    }
}
