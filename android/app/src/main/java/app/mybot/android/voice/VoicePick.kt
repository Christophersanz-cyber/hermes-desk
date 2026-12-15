package app.mybot.android.voice

/** What the ranking needs to know about one device voice (a plain copy of android.speech.tts.Voice). */
data class VoiceChoice(
    val name: String,
    val languageTag: String,
    val quality: Int,
    val networkRequired: Boolean,
    val notInstalled: Boolean,
    val latency: Int = 0,
    val features: Set<String> = emptySet(),
)

private val naturalHints = listOf("neural", "network", "wavenet", "enhanced", "premium", "studio", "natural")

private fun lang(tag: String) = tag.replace('_', '-').substringBefore('-').lowercase()
private fun country(tag: String) = tag.replace('_', '-').split('-').getOrNull(1)?.uppercase().orEmpty()

/** Higher is better. */
fun voiceScore(voice: VoiceChoice, localeTag: String): Int {
    var score = voice.quality.coerceIn(0, 600) // QUALITY_VERY_HIGH 500, HIGH 400, NORMAL 300, LOW 200, VERY_LOW 100
    val label = (voice.name + " " + voice.features.joinToString(" ")).lowercase()
    if (naturalHints.any { it in label }) score += 150
    val wanted = country(localeTag)
    if (wanted.isNotEmpty() && country(voice.languageTag) == wanted) score += 120
    // Slightly prefer a voice that works without a connection, and a quick one.
    if (voice.networkRequired) score -= 5
    score -= (voice.latency / 100).coerceIn(0, 20)
    return score
}

/** The best installed voice for the phone's language, or null so the caller keeps the engine default. */
fun pickBestVoice(voices: List<VoiceChoice>, localeTag: String): VoiceChoice? {
    val language = lang(localeTag)
    return voices
        .filter { !it.notInstalled && "notInstalled" !in it.features && lang(it.languageTag) == language }
        .maxWithOrNull(compareBy<VoiceChoice> { voiceScore(it, localeTag) }.thenBy { it.name.length }.thenByDescending { it.name })
}
