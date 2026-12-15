package app.mybot.android.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FakeSpeech(private val log: MutableList<String>) : SpeechEngine {
    override var onSpeakingChanged: ((Boolean) -> Unit)? = null
    override var onLevel: ((Float) -> Unit)? = null
    override fun speak(text: String) { log.add("speak") }
    override fun stop() { log.add("stop") }
    override fun shutdown() { log.add("shutdown") }
}

class VoiceFlowTest {
    private val log = ArrayList<String>()
    private val flow = VoiceFlow { FakeSpeech(log) }

    @Test fun haloTapOnlyStops() {
        flow.onHaloTap()
        assertEquals(listOf("stop"), log)
    }

    @Test fun micWhileSpeakingStopsThenListens() {
        flow.onMicTap(listening = false) { log.add("listen") }
        assertEquals(listOf("stop", "listen"), log)
    }

    @Test fun micWhileListeningJustStopsListening() {
        flow.onMicTap(listening = true) { log.add("unlisten") }
        assertEquals(listOf("unlisten"), log)
    }

    @Test fun leavingBackgroundSendAndPagesStop() {
        flow.onLeaveChat(); flow.onBackground(); flow.onSend(); flow.onOpenPage(); flow.onSettings(true)
        assertEquals(List(5) { "stop" }, log)
    }

    @Test fun closingSettingsDoesNotStop() {
        flow.onSettings(false)
        assertTrue(log.isEmpty())
    }
}
