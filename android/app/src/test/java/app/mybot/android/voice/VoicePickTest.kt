package app.mybot.android.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VoicePickTest {
    private fun v(name: String, tag: String = "en-US", quality: Int = 300, net: Boolean = false, missing: Boolean = false, latency: Int = 200) =
        VoiceChoice(name, tag, quality, net, missing, latency)

    @Test fun picksTheHigherQuality() {
        val best = pickBestVoice(listOf(v("a", quality = 300), v("b", quality = 500), v("c", quality = 400)), "en-US")
        assertEquals("b", best?.name)
    }

    @Test fun dropsVoicesThatAreNotInstalled() {
        val best = pickBestVoice(listOf(v("fancy", quality = 500, missing = true), v("plain", quality = 300)), "en-US")
        assertEquals("plain", best?.name)
    }

    @Test fun onlyTheSameLanguage() {
        assertEquals("en-b", pickBestVoice(listOf(v("fr-a", "fr-FR", 500), v("en-b", "en-GB", 300)), "en-US")?.name)
        assertNull(pickBestVoice(listOf(v("fr-a", "fr-FR", 500)), "en-US"))
    }

    @Test fun preferNeuralNames() {
        val best = pickBestVoice(listOf(v("en-us-x-sfg-local", quality = 400), v("en-us-x-tpf-neural", quality = 300)), "en-US")
        assertEquals("en-us-x-tpf-neural", best?.name)
    }

    @Test fun prefersTheUsersOwnCountry() {
        val best = pickBestVoice(listOf(v("uk", "en-GB", 400), v("us", "en-US", 400), v("au", "en-AU", 400)), "en-US")
        assertEquals("us", best?.name)
    }

    @Test fun networkVoicesAreAllowedAndWinWhenBetter() {
        val best = pickBestVoice(listOf(v("local", quality = 300), v("cloud", quality = 500, net = true)), "en-US")
        assertEquals("cloud", best?.name)
    }

    @Test fun offlineWinsATie() {
        val best = pickBestVoice(listOf(v("cloud", quality = 400, net = true), v("local", quality = 400)), "en-US")
        assertEquals("local", best?.name)
    }

    @Test fun notInstalledFeatureIsDroppedToo() {
        val flagged = VoiceChoice("flagged", "en-US", 500, false, false, 0, setOf("notInstalled"))
        assertEquals("ok", pickBestVoice(listOf(flagged, v("ok")), "en-US")?.name)
    }

    @Test fun emptyListGivesNull() = assertNull(pickBestVoice(emptyList(), "en-US"))

    @Test fun acceptsUnderscoreLocales() {
        assertEquals("us", pickBestVoice(listOf(v("us", "en_US"), v("gb", "en_GB")), "en_US")?.name)
    }
}
