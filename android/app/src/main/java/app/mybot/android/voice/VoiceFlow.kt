package app.mybot.android.voice

/**
 * When the voice must go quiet. Kept apart from the view model so the rules can be tested with a
 * fake speech engine: every way of leaving, interrupting or talking over the bot stops speech first.
 */
class VoiceFlow(private val engine: () -> SpeechEngine) {
    /** The halo was tapped while the bot spoke: just stop, do not listen. */
    fun onHaloTap() = engine().stop()

    /** A chat was left or another one opened. */
    fun onLeaveChat() = engine().stop()

    fun onBackground() = engine().stop()

    /** A page or the page list opened. */
    fun onOpenPage() = engine().stop()

    fun onSettings(open: Boolean) {
        if (open) engine().stop()
    }

    /** A new message is going out. */
    fun onSend() = engine().stop()

    /** The mic: stop the voice first (so it does not hear itself), then toggle listening. */
    fun onMicTap(listening: Boolean, toggleListening: () -> Unit) {
        if (!listening) engine().stop()
        toggleListening()
    }
}
