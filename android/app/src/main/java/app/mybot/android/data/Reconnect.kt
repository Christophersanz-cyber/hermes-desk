package app.mybot.android.data

import org.json.JSONArray

/** Loud offline banners wait until a failure has lasted about this long. */
const val LINK_BANNER_SUSTAIN_MS = 5_000L

/** One miss stays on Reconnecting. The loud banner needs at least this many misses. */
const val LINK_BANNER_FAILURES = 2

/** Health poll while a session probe is succeeding. Matches the previous loop. */
const val CONNECTED_POLL_MS = 8_000L

/**
 * A VPN transport that disappears for a moment (common on Samsung after an app
 * switch) is not "Tailscale is off" if we saw it this recently.
 */
const val VPN_SEEN_GRACE_MS = 15_000L

/** Ignore a burst of network callbacks so a flap does not cancel a probe that just started. */
const val NETWORK_RECONNECT_GAP_MS = 750L

data class PairedHost(val baseUrl: String, val token: String)

data class ProbeOutcome(val status: LinkStatus, val atMs: Long)

data class LinkFailureWindow(
    val failures: Int = 0,
    val firstFailureAtMs: Long? = null,
    val latest: LinkStatus = LinkStatus.Reconnecting,
)

data class LinkCycle(
    val attempts: Int = 0,
    val window: LinkFailureWindow = LinkFailureWindow(),
    val shown: LinkStatus = LinkStatus.Reconnecting,
    /** The caller should probe without waiting out a backoff. */
    val probeNow: Boolean = false,
    /** A successful probe should send the offline queue. */
    val flush: Boolean = false,
    /** How long to wait before the next probe. Zero means immediately. */
    val waitMs: Long = 0L,
    /** Pull the open chat after this probe. Set on resume, network change, and Retry. */
    val refreshChat: Boolean = false,
)

data class FailureWait(val beforeBannerMs: Long, val afterBannerMs: Long)

enum class LinkBannerKind { Reconnecting, LaptopOffline, TailscaleOff }

fun recordProbe(window: LinkFailureWindow, outcome: ProbeOutcome): LinkFailureWindow {
    return when (outcome.status) {
        LinkStatus.Connected, LinkStatus.Unpaired -> LinkFailureWindow()
        else -> LinkFailureWindow(
            failures = window.failures + 1,
            firstFailureAtMs = window.firstFailureAtMs ?: outcome.atMs,
            latest = outcome.status,
        )
    }
}

/**
 * Tailscale-off and laptop-offline are sustained failures.
 * A single miss, or two misses closer together than [sustainMs], stays on Reconnecting.
 */
fun displayedLinkStatus(
    window: LinkFailureWindow,
    nowMs: Long,
    sustainMs: Long = LINK_BANNER_SUSTAIN_MS,
    failuresNeeded: Int = LINK_BANNER_FAILURES,
): LinkStatus {
    if (window.failures <= 0) return LinkStatus.Connected
    val started = window.firstFailureAtMs ?: nowMs
    val sustained = window.failures >= failuresNeeded && nowMs - started >= sustainMs
    if (!sustained) return LinkStatus.Reconnecting
    return when (window.latest) {
        LinkStatus.TailscaleOff -> LinkStatus.TailscaleOff
        LinkStatus.Unpaired -> LinkStatus.Unpaired
        LinkStatus.Connected -> LinkStatus.Connected
        else -> LinkStatus.LaptopOffline
    }
}

fun applyBannerTick(cycle: LinkCycle, nowMs: Long): LinkCycle {
    val shown = displayedLinkStatus(cycle.window, nowMs)
    return if (shown == cycle.shown) cycle else cycle.copy(shown = shown)
}

/** Milliseconds until the loud banner is allowed, or null when it is not pending. */
fun bannerDueInMs(
    window: LinkFailureWindow,
    nowMs: Long,
    sustainMs: Long = LINK_BANNER_SUSTAIN_MS,
    failuresNeeded: Int = LINK_BANNER_FAILURES,
): Long? {
    if (window.failures < failuresNeeded) return null
    val started = window.firstFailureAtMs ?: return null
    val remaining = started + sustainMs - nowMs
    return if (remaining > 0L) remaining else null
}

/**
 * Split a backoff so the banner can update at the sustain mark, then the probe
 * still waits out the rest of the backoff.
 */
fun failureWait(cycle: LinkCycle, nowMs: Long): FailureWait {
    val wait = cycle.waitMs.coerceAtLeast(0L)
    val due = bannerDueInMs(cycle.window, nowMs) ?: return FailureWait(wait, 0L)
    if (due >= wait) return FailureWait(wait, 0L)
    return FailureWait(due, wait - due)
}

/**
 * Resume, a network change, and Retry all throw away a backoff that started
 * while the app was away and probe immediately.
 */
fun immediateProbe(cycle: LinkCycle, paired: Boolean): LinkCycle {
    if (!paired) return LinkCycle(shown = LinkStatus.Unpaired)
    val shown = if (cycle.shown == LinkStatus.Connected) LinkStatus.Connected else LinkStatus.Reconnecting
    return LinkCycle(
        attempts = 0,
        window = LinkFailureWindow(),
        shown = shown,
        probeNow = true,
        flush = false,
        waitMs = 0L,
        refreshChat = true,
    )
}

fun onResume(cycle: LinkCycle, paired: Boolean): LinkCycle = immediateProbe(cycle, paired)

fun onNetworkChange(cycle: LinkCycle, paired: Boolean): LinkCycle = immediateProbe(cycle, paired)

fun onRetry(cycle: LinkCycle, paired: Boolean): LinkCycle = immediateProbe(cycle, paired)

fun onProbeResult(cycle: LinkCycle, status: LinkStatus, nowMs: Long, queued: Int): LinkCycle {
    if (status == LinkStatus.Unpaired) return LinkCycle(shown = LinkStatus.Unpaired)
    if (status == LinkStatus.Connected) {
        return LinkCycle(
            shown = LinkStatus.Connected,
            flush = shouldFlushQueue(status, queued),
            waitMs = CONNECTED_POLL_MS,
            refreshChat = cycle.refreshChat,
        )
    }
    val window = recordProbe(cycle.window, ProbeOutcome(status, nowMs))
    return LinkCycle(
        attempts = cycle.attempts + 1,
        window = window,
        shown = displayedLinkStatus(window, nowMs),
        flush = false,
        waitMs = reconnectDelayMs(cycle.attempts),
        refreshChat = false,
    )
}

fun shouldFlushQueue(status: LinkStatus, queued: Int): Boolean =
    status == LinkStatus.Connected && queued > 0

fun linkBannerKind(status: LinkStatus): LinkBannerKind? = when (status) {
    LinkStatus.Reconnecting -> LinkBannerKind.Reconnecting
    LinkStatus.LaptopOffline -> LinkBannerKind.LaptopOffline
    LinkStatus.TailscaleOff -> LinkBannerKind.TailscaleOff
    else -> null
}

fun bannerOffersRetry(status: LinkStatus): Boolean = linkBannerKind(status) != null

fun shouldReconnectForNetwork(lastAtMs: Long, nowMs: Long, minGapMs: Long = NETWORK_RECONNECT_GAP_MS): Boolean {
    if (lastAtMs <= 0L) return true
    return nowMs - lastAtMs >= minGapMs
}

fun rememberVpn(seenAtMs: Long?, transportUp: Boolean, nowMs: Long): Long? =
    if (transportUp) nowMs else seenAtMs

fun vpnCountsAsOn(
    seenAtMs: Long?,
    transportUp: Boolean,
    nowMs: Long,
    graceMs: Long = VPN_SEEN_GRACE_MS,
): Boolean {
    if (transportUp) return true
    val seen = seenAtMs ?: return false
    return nowMs - seen in 0..graceMs
}

/** A failed probe. VPN up, or seen a moment ago, is "laptop offline", not "Tailscale is off". */
fun failureStatus(vpnCountsAsOn: Boolean): LinkStatus =
    if (vpnCountsAsOn) LinkStatus.LaptopOffline else LinkStatus.TailscaleOff

fun hostUrlKey(url: String): String = url.trim().trimEnd('/').lowercase()

/**
 * Another computer is used only when this phone already has a pairing for it.
 * Nothing here invents an address. A blank token, or the same host as the laptop, is not a pairing.
 */
fun fallbackHost(primary: PairedHost, extras: List<PairedHost>): PairedHost? {
    if (primary.baseUrl.isBlank() || primary.token.isBlank()) return null
    val primaryKey = hostUrlKey(primary.baseUrl)
    return extras.firstOrNull { extra ->
        extra.baseUrl.isNotBlank() &&
            extra.token.isNotBlank() &&
            hostUrlKey(extra.baseUrl) != primaryKey
    }
}

/** The laptop stays the target until it misses a probe and a stored pairing can take over. */
fun hostAfterPrimaryProbe(primary: PairedHost, extras: List<PairedHost>, primaryReachable: Boolean): PairedHost {
    if (primaryReachable) return primary
    return fallbackHost(primary, extras) ?: primary
}

/** Optional stored pairings. Missing or broken text means there is no fallback. */
fun parseExtraPairings(raw: String?): List<PairedHost> {
    val text = raw?.trim().orEmpty()
    if (text.isEmpty()) return emptyList()
    val array = runCatching { JSONArray(text) }.getOrNull() ?: return emptyList()
    return buildList {
        for (i in 0 until array.length()) {
            val obj = array.optJSONObject(i) ?: continue
            val base = obj.optString("baseUrl").trim()
            val token = obj.optString("token").trim()
            if (base.isNotEmpty() && token.isNotEmpty()) add(PairedHost(base, token))
        }
    }
}
