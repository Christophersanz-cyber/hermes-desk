package app.mybot.android

import app.mybot.android.data.DEFAULT_PORT
import app.mybot.android.data.formatPairingCode
import app.mybot.android.data.normalizeBaseUrl
import app.mybot.android.data.normalizePairingCode
import app.mybot.android.data.parsePairingInput
import app.mybot.android.data.parsePairingQr
import app.mybot.android.data.reconnectDelayMs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PairingTest {
    @Test
    fun defaultPortIsStable() {
        assertEquals(18791, DEFAULT_PORT)
    }

    @Test
    fun normalizesTypedCode() {
        assertEquals("K7P3QD2M", normalizePairingCode("k7p3-qd2m"))
        assertEquals("K7P3-QD2M", formatPairingCode("k7p3qd2m"))
    }

    @Test
    fun parsesHttpQr() {
        val parsed = parsePairingQr("http://elevation-hfc.example.ts.net:18791/?pair=K7P3-QD2M")
        assertEquals("http://elevation-hfc.example.ts.net:18791/", parsed?.baseUrl)
        assertEquals("K7P3QD2M", parsed?.code)
    }

    @Test
    fun parsesMyBotScheme() {
        val parsed = parsePairingQr("mybot://pair?url=http://100.102.23.124:18791/&code=K7P3QD2M")
        assertEquals("http://100.102.23.124:18791/", parsed?.baseUrl)
        assertEquals("K7P3QD2M", parsed?.code)
    }

    @Test
    fun pastedPairUrlInTheAddressFieldKeepsTheCode() {
        val parsed = parsePairingInput("", "", "http://mybot-node.taila78c8c.ts.net:18791/?pair=PD4K-AQLG")
        assertEquals("http://mybot-node.taila78c8c.ts.net:18791/", parsed?.baseUrl)
        assertEquals("PD4KAQLG", parsed?.code)
    }

    @Test
    fun typedHostGetsDefaultPort() {
        val parsed = parsePairingInput("", "K7P3-QD2M", "elevation-hfc.example.ts.net")
        assertEquals("http://elevation-hfc.example.ts.net:18791/", parsed?.baseUrl)
        assertEquals("K7P3QD2M", parsed?.code)
    }

    @Test
    fun rejectsReservedPorts() {
        assertNull(normalizeBaseUrl("http://example.ts.net:3847/"))
        assertNull(normalizeBaseUrl("http://example.ts.net:8791/"))
    }

    @Test
    fun backoffGrowsAndCaps() {
        assertEquals(1000L, reconnectDelayMs(0))
        assertEquals(2000L, reconnectDelayMs(1))
        assertEquals(30000L, reconnectDelayMs(20))
    }
}
