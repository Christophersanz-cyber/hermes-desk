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
import app.mybot.android.data.backupBadgeLabel
import app.mybot.android.data.backupComputerNote
import app.mybot.android.data.headerStatusDetail
import app.mybot.android.data.chatLaptopOfflineBanner
import app.mybot.android.data.chooseComputer
import app.mybot.android.data.computerLabel
import app.mybot.android.data.encodeExtraPairings
import app.mybot.android.data.fallbackHost
import app.mybot.android.data.homeLaptopOfflineBanner
import app.mybot.android.data.hostAfterPrimaryProbe
import app.mybot.android.data.removeExtraPairing
import app.mybot.android.data.shouldClearStoredPairing
import app.mybot.android.data.storeExtraPairing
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

    @Test
    fun storingABackupLeavesTheLaptopAndReplacesThePreviousBackup() {
        val first = storeExtraPairing(emptyList(), laptop, oracle)
        assertEquals(listOf(oracle), first)
        val other = PairedHost("http://100.102.9.9:18791/", "other")
        val replaced = storeExtraPairing(first!!, laptop, other)
        assertEquals(listOf(other), replaced)
        assertNull(storeExtraPairing(first, laptop, PairedHost(laptop.baseUrl, "nope")))
        assertNull(storeExtraPairing(first, laptop, PairedHost("  ", "token")))
        assertNull(storeExtraPairing(first, laptop, PairedHost(oracle.baseUrl, "  ")))
        val again = storeExtraPairing(replaced!!, laptop, other)
        assertEquals(replaced, again)
    }

    @Test
    fun removingABackupDropsOnlyThatComputer() {
        val stored = encodeExtraPairings(listOf(oracle))
        val read = parseExtraPairings(stored)
        assertEquals(oracle.baseUrl, read.single().baseUrl)
        assertEquals(oracle.token, read.single().token)
        assertTrue(parseExtraPairings(encodeExtraPairings(removeExtraPairing(read, oracle.baseUrl))).isEmpty())
        assertEquals(read, removeExtraPairing(read, "http://100.102.9.9:18791/"))
        assertEquals(read, removeExtraPairing(read, " "))
        val laptopToken = "laptop"
        assertFalse(stored.contains(laptopToken))
    }

    @Test
    fun primaryDownSelectsTheBackupAndPrimaryUpStaysOnTheLaptop() {
        val down = chooseComputer(laptop, listOf(oracle), LinkStatus.LaptopOffline, LinkStatus.Connected)
        assertTrue(down.usingBackup)
        assertEquals(oracle.baseUrl, down.host.baseUrl)
        assertEquals(LinkStatus.Connected, down.status)
        assertEquals(true, down.backupReachable)

        val up = chooseComputer(laptop, listOf(oracle), LinkStatus.Connected, null)
        assertFalse(up.usingBackup)
        assertEquals(laptop.baseUrl, up.host.baseUrl)
        assertEquals(LinkStatus.Connected, up.status)
        assertNull(up.backupReachable)

        val neither = chooseComputer(laptop, listOf(oracle), LinkStatus.LaptopOffline, LinkStatus.LaptopOffline)
        assertFalse(neither.usingBackup)
        assertEquals(laptop.baseUrl, neither.host.baseUrl)
        assertEquals(LinkStatus.LaptopOffline, neither.status)
        assertEquals(false, neither.backupReachable)

        val noBackup = chooseComputer(laptop, emptyList(), LinkStatus.LaptopOffline, null)
        assertEquals(laptop.baseUrl, noBackup.host.baseUrl)
        assertFalse(noBackup.usingBackup)

        val rejected = chooseComputer(laptop, listOf(oracle), LinkStatus.Unpaired, LinkStatus.Connected)
        assertFalse(rejected.usingBackup)
        assertEquals(LinkStatus.Unpaired, rejected.status)
    }

    @Test
    fun aBackup401DoesNotClearTheLaptopPairing() {
        assertFalse(shouldClearStoredPairing(401, probingBackup = true))
        assertTrue(shouldClearStoredPairing(401, probingBackup = false))
        assertFalse(shouldClearStoredPairing(500, probingBackup = false))
        assertFalse(shouldClearStoredPairing(0, probingBackup = true))
    }

    @Test
    fun theStatusNoteNamesTheComputer() {
        assertEquals("mybot-node.taila78c8c.ts.net", computerLabel("http://mybot-node.taila78c8c.ts.net:18791/"))
        val note = backupComputerNote(true, oracle.baseUrl)
        assertTrue(note!!.contains("backup computer"))
        assertTrue(note.contains("100.102.1.55"))
        assertNull(backupComputerNote(false, oracle.baseUrl))
        assertTrue(chatLaptopOfflineBanner(false).startsWith("Laptop offline. Messages will wait"))
        assertTrue(chatLaptopOfflineBanner(true).contains("backup computer is not connected"))
        assertFalse(homeLaptopOfflineBanner(false).contains("backup"))
        assertTrue(homeLaptopOfflineBanner(true).contains("backup computer"))
    }

    @Test
    fun theHeaderShowsAShortBackupLabelAndTheFullLineOnTap() {
        assertEquals("Backup", backupBadgeLabel(true, oracle.baseUrl))
        assertNull(backupBadgeLabel(false, oracle.baseUrl))
        assertNull(backupBadgeLabel(true, ""))
        assertTrue(headerStatusDetail(LinkStatus.Connected, true, oracle.baseUrl).startsWith("On your backup computer"))
        assertEquals("Connected to your laptop.", headerStatusDetail(LinkStatus.Connected, false, oracle.baseUrl))
        assertEquals("Laptop offline.", headerStatusDetail(LinkStatus.LaptopOffline, false, ""))
    }
}
