package app.mybot.android

import app.mybot.android.data.LINK_BANNER_FAILURES
import app.mybot.android.data.LINK_BANNER_SUSTAIN_MS
import app.mybot.android.data.LinkCycle
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.PairedHost
import app.mybot.android.data.applyBannerTick
import app.mybot.android.data.bannerOffersRetry
import app.mybot.android.data.failureStatus
import app.mybot.android.data.failureWait
import app.mybot.android.data.fallbackHost
import app.mybot.android.data.hostAfterPrimaryProbe
import app.mybot.android.data.linkBannerKind
import app.mybot.android.data.LinkBannerKind
import app.mybot.android.data.onNetworkChange
import app.mybot.android.data.onProbeResult
import app.mybot.android.data.onResume
import app.mybot.android.data.onRetry
import app.mybot.android.data.parseExtraPairings
import app.mybot.android.data.reconnectDelayMs
import app.mybot.android.data.rememberVpn
import app.mybot.android.data.shouldFlushQueue
import app.mybot.android.data.shouldReconnectForNetwork
import app.mybot.android.data.vpnCountsAsOn
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReconnectTest {
    private val laptop = PairedHost("http://100.102.23.124:18791/", "laptop")
    private val oracle = PairedHost("http://100.102.1.55:18791/", "oracle")

    @Test
    fun resumeProbesImmediatelyAndDropsABackgroundBackoff() {
        var stuck = LinkCycle()
        repeat(8) { index ->
            stuck = onProbeResult(stuck, LinkStatus.LaptopOffline, index * 1_000L, queued = 1)
        }
        assertTrue(stuck.attempts >= 8)
        assertTrue(stuck.waitMs >= 8_000L)
        val resumed = onResume(stuck, paired = true)
        assertTrue(resumed.probeNow)
        assertEquals(0, resumed.attempts)
        assertEquals(0L, resumed.waitMs)
        assertEquals(LinkStatus.Reconnecting, resumed.shown)
        assertTrue(resumed.refreshChat)
        assertFalse(resumed.flush)
        val nextWait = onProbeResult(resumed, LinkStatus.LaptopOffline, 50L, queued = 1).waitMs
        assertEquals(reconnectDelayMs(0), nextWait)
    }

    @Test
    fun networkChangeAndRetryUseTheSameImmediateProbe() {
        val away = LinkCycle(attempts = 6, shown = LinkStatus.TailscaleOff, waitMs = 30_000L)
        for (next in listOf(onNetworkChange(away, paired = true), onRetry(away, paired = true))) {
            assertTrue(next.probeNow)
            assertEquals(0, next.attempts)
            assertEquals(0L, next.waitMs)
            assertEquals(LinkStatus.Reconnecting, next.shown)
        }
        val live = onNetworkChange(LinkCycle(shown = LinkStatus.Connected, attempts = 2, waitMs = 8_000L), paired = true)
        assertTrue(live.probeNow)
        assertEquals(LinkStatus.Connected, live.shown)
    }

    @Test
    fun unpairedResumeDoesNotProbe() {
        val next = onResume(LinkCycle(shown = LinkStatus.TailscaleOff, attempts = 4), paired = false)
        assertFalse(next.probeNow)
        assertEquals(LinkStatus.Unpaired, next.shown)
    }

    @Test
    fun oneFailedProbeDoesNotShowTheLoudBanner() {
        assertEquals(5_000L, LINK_BANNER_SUSTAIN_MS)
        assertEquals(2, LINK_BANNER_FAILURES)
        val once = onProbeResult(LinkCycle(), LinkStatus.TailscaleOff, nowMs = 0L, queued = 1)
        assertEquals(LinkStatus.Reconnecting, once.shown)
        assertEquals(LinkStatus.Reconnecting, applyBannerTick(once, 10_000L).shown)
        assertEquals(LinkBannerKind.Reconnecting, linkBannerKind(once.shown))
        assertFalse(once.flush)
        val offline = onProbeResult(LinkCycle(), LinkStatus.LaptopOffline, nowMs = 0L, queued = 1)
        assertEquals(LinkStatus.Reconnecting, applyBannerTick(offline, 10_000L).shown)
    }

    @Test
    fun twoFailuresOverAboutFiveSecondsMayShowTheLoudBanner() {
        var cycle = onProbeResult(LinkCycle(), LinkStatus.TailscaleOff, nowMs = 0L, queued = 1)
        cycle = onProbeResult(cycle, LinkStatus.TailscaleOff, nowMs = 1_000L, queued = 1)
        assertEquals(LinkStatus.Reconnecting, cycle.shown)
        assertEquals(LinkStatus.Reconnecting, applyBannerTick(cycle, 4_999L).shown)
        assertEquals(LinkStatus.TailscaleOff, applyBannerTick(cycle, 5_000L).shown)

        val early = failureWait(cycle, nowMs = 1_000L)
        assertEquals(cycle.waitMs, early.beforeBannerMs)
        assertEquals(0L, early.afterBannerMs)

        val third = onProbeResult(cycle, LinkStatus.TailscaleOff, nowMs = 3_000L, queued = 1)
        assertEquals(LinkStatus.Reconnecting, third.shown)
        val split = failureWait(third, nowMs = 3_000L)
        assertEquals(2_000L, split.beforeBannerMs)
        assertTrue(split.afterBannerMs > 0L)
        assertEquals(LinkStatus.TailscaleOff, applyBannerTick(third, 3_000L + split.beforeBannerMs).shown)
    }

    @Test
    fun laptopOfflineUsesTheSameSustainWindow() {
        var cycle = onProbeResult(LinkCycle(), LinkStatus.LaptopOffline, nowMs = 0L, queued = 0)
        cycle = onProbeResult(cycle, LinkStatus.LaptopOffline, nowMs = 5_000L, queued = 0)
        assertEquals(LinkStatus.LaptopOffline, cycle.shown)
        assertEquals(LinkBannerKind.LaptopOffline, linkBannerKind(cycle.shown))
    }

    @Test
    fun aSuccessfulProbeFlushesTheQueue() {
        val waiting = onProbeResult(LinkCycle(), LinkStatus.TailscaleOff, nowMs = 0L, queued = 1)
        val sent = onProbeResult(onRetry(waiting, paired = true), LinkStatus.Connected, nowMs = 200L, queued = 1)
        assertEquals(LinkStatus.Connected, sent.shown)
        assertTrue(sent.flush)
        assertTrue(shouldFlushQueue(LinkStatus.Connected, 1))
        assertEquals(0, sent.attempts)
    }

    @Test
    fun anEmptyQueueIsNotFlushed() {
        val sent = onProbeResult(LinkCycle(), LinkStatus.Connected, nowMs = 0L, queued = 0)
        assertFalse(sent.flush)
        assertFalse(shouldFlushQueue(LinkStatus.Connected, 0))
        assertFalse(shouldFlushQueue(LinkStatus.Reconnecting, 3))
        assertFalse(shouldFlushQueue(LinkStatus.TailscaleOff, 3))
    }

    @Test
    fun retryThenASuccessfulProbeFlushes() {
        var stuck = onProbeResult(LinkCycle(), LinkStatus.TailscaleOff, nowMs = 0L, queued = 1)
        stuck = onProbeResult(stuck, LinkStatus.TailscaleOff, nowMs = 5_000L, queued = 1)
        assertEquals(LinkStatus.TailscaleOff, stuck.shown)
        assertTrue(bannerOffersRetry(stuck.shown))
        val retry = onRetry(stuck, paired = true)
        assertTrue(retry.probeNow)
        assertEquals(0L, retry.waitMs)
        val sent = onProbeResult(retry, LinkStatus.Connected, nowMs = 5_100L, queued = 1)
        assertTrue(sent.flush)
        assertEquals(LinkStatus.Connected, sent.shown)
        assertNull(linkBannerKind(sent.shown))
    }

    @Test
    fun reconnectingRetryIsOfferedAndTheLoudCopyIsNot() {
        val quiet = onProbeResult(LinkCycle(), LinkStatus.TailscaleOff, nowMs = 0L, queued = 1)
        assertTrue(bannerOffersRetry(quiet.shown))
        assertEquals(LinkBannerKind.Reconnecting, linkBannerKind(quiet.shown))
        assertTrue(bannerOffersRetry(LinkStatus.LaptopOffline))
        assertTrue(bannerOffersRetry(LinkStatus.TailscaleOff))
        assertFalse(bannerOffersRetry(LinkStatus.Connected))
        assertFalse(bannerOffersRetry(LinkStatus.Unpaired))
    }

    @Test
    fun oracleIsUsedOnlyWhenAPairingAlreadyExists() {
        assertEquals(laptop.baseUrl, hostAfterPrimaryProbe(laptop, listOf(oracle), primaryReachable = true).baseUrl)
        assertEquals(oracle.baseUrl, hostAfterPrimaryProbe(laptop, listOf(oracle), primaryReachable = false).baseUrl)
        assertEquals(laptop.baseUrl, hostAfterPrimaryProbe(laptop, emptyList(), primaryReachable = false).baseUrl)
        assertNull(fallbackHost(laptop, emptyList()))
        assertNull(fallbackHost(laptop, listOf(PairedHost(oracle.baseUrl, " "))))
        assertNull(fallbackHost(laptop, listOf(PairedHost(" ", "oracle"))))
        assertNull(fallbackHost(laptop, listOf(PairedHost(laptop.baseUrl.trimEnd('/'), "other"))))
        val picked = hostAfterPrimaryProbe(laptop, emptyList(), primaryReachable = false)
        assertEquals(laptop.baseUrl, picked.baseUrl)
    }

    @Test
    fun storedExtraPairingsIgnoreBlanksAndGarbage() {
        assertTrue(parseExtraPairings(null).isEmpty())
        assertTrue(parseExtraPairings("").isEmpty())
        assertTrue(parseExtraPairings("not-json").isEmpty())
        assertTrue(parseExtraPairings("""[{"baseUrl":"http://100.102.1.55:18791/","token":""}]""").isEmpty())
        val parsed = parseExtraPairings("""[{"baseUrl":"http://100.102.1.55:18791/","token":"oracle"}]""")
        assertEquals(1, parsed.size)
        assertEquals(oracle.baseUrl, parsed[0].baseUrl)
        assertEquals(oracle.baseUrl, fallbackHost(laptop, parsed)?.baseUrl)
    }

    @Test
    fun aBriefVpnGapDoesNotCountAsTailscaleOff() {
        assertEquals(LinkStatus.LaptopOffline, failureStatus(vpnCountsAsOn = true))
        assertEquals(LinkStatus.TailscaleOff, failureStatus(vpnCountsAsOn = false))
        val seen = rememberVpn(seenAtMs = null, transportUp = true, nowMs = 1_000L)
        assertEquals(1_000L, seen)
        assertTrue(vpnCountsAsOn(seen, transportUp = false, nowMs = 2_000L))
        assertFalse(vpnCountsAsOn(seen, transportUp = false, nowMs = 1_000L + 15_001L))
        assertFalse(vpnCountsAsOn(seenAtMs = null, transportUp = false, nowMs = 5_000L))
        assertTrue(vpnCountsAsOn(seenAtMs = null, transportUp = true, nowMs = 5_000L))
    }

    @Test
    fun networkCallbacksAreDebounced() {
        assertTrue(shouldReconnectForNetwork(0L, 10_000L))
        assertFalse(shouldReconnectForNetwork(10_000L, 10_400L))
        assertTrue(shouldReconnectForNetwork(10_000L, 10_750L))
    }
}
