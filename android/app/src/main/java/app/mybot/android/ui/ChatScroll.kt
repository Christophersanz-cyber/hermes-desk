package app.mybot.android.ui

/**
 * Jump to the latest message when entering a bot (slug change) once history
 * has arrived. Same-visit follow is [shouldPinToLatest], so a reader who
 * scrolled up is not yanked back down.
 *
 * The chat list is reverseLayout with the latest row at index 0, matching
 * Grok / iMessage: opening a thread shows the bottom of the conversation.
 */
fun shouldScrollToLatest(previousSlug: String?, slug: String?, loaded: Boolean): Boolean {
    if (!loaded) return false
    if (slug.isNullOrBlank()) return false
    return previousSlug != slug
}

fun shouldPinToLatest(sameVisit: Boolean, nearBottom: Boolean, loaded: Boolean): Boolean {
    return sameVisit && nearBottom && loaded
}

/** Latest row index in a reverseLayout list (0), or -1 when the thread is empty. */
fun latestMessageIndex(messageCount: Int, streaming: Boolean): Int {
    val count = messageCount + if (streaming) 1 else 0
    return if (count > 0) 0 else -1
}

fun isNearLatest(firstVisibleIndex: Int, thresholdItems: Int = 1): Boolean {
    return firstVisibleIndex <= thresholdItems
}
