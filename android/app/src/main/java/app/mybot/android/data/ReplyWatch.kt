package app.mybot.android.data

/** What a reply notification says. Tapping it opens [slug]. */
data class ReplyNote(val title: String, val body: String, val slug: String)

/** A short one-line preview of a reply for a notification. */
fun replyPreview(text: String, max: Int = 140): String {
    val clean = text.replace(Regex("[`*_#>]+"), "").replace(Regex("\\s+"), " ").trim()
    return if (clean.length <= max) clean else clean.take(max - 1).trimEnd() + "…"
}

/** True when the phone should keep watching a chat after the app leaves the screen. */
fun shouldWatchInBackground(sending: Boolean, remoteBusy: Boolean): Boolean = sending || remoteBusy

/**
 * The background watcher's decision after a poll: a notification only when the laptop has
 * finished, the app is not on screen, and the newest reply is not the one the phone already had.
 */
fun replyNote(
    slug: String,
    botName: String,
    live: LiveActivity,
    messages: List<ChatMessage>,
    knownId: String?,
    knownText: String?,
    foreground: Boolean,
): ReplyNote? {
    if (live.busy || foreground) return null
    val last = messages.lastOrNull { it.role == "assistant" && it.text.isNotBlank() } ?: return null
    if (!knownId.isNullOrBlank() && last.id == knownId) return null
    if (!knownText.isNullOrBlank() && last.text.trim() == knownText.trim()) return null
    val shown = botName.trim().let { if (it.isBlank() || it == "My Bot") "Elevate OS" else it }
    return ReplyNote("$shown replied", replyPreview(last.text), slug)
}

enum class ResumeAction { KeepStreaming, StopAndReload, Reload }

/**
 * Coming back to the app: if the phone still thinks it is sending but the laptop has finished,
 * the stream died in the background, so stop waiting and reload. Otherwise reload to catch up.
 */
fun resumeAction(sending: Boolean, live: LiveActivity): ResumeAction = when {
    sending && live.busy -> ResumeAction.KeepStreaming
    sending -> ResumeAction.StopAndReload
    else -> ResumeAction.Reload
}

/** Whether the app is on screen; MainActivity sets it in onStart/onStop. */
object AppVisibility {
    @Volatile var foreground: Boolean = false
}

/** What the background watcher is given when the app leaves the screen mid-reply. */
data class PendingWatch(val slug: String, val botName: String, val knownId: String?, val knownText: String?)
