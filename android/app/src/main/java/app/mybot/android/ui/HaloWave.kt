package app.mybot.android.ui

import androidx.compose.ui.graphics.Color

/** How the speaking halo looks for a speech level. Everything is 0..1 except the factors noted. */
data class WaveLook(
    /** Alpha of the soft bloom around the ring. */
    val bloomAlpha: Float,
    /** Alpha of the outgoing rings at their start. */
    val ringAlpha: Float,
    /** Ring thickness as a multiple of the halo's base ring. */
    val ringStroke: Float,
    /** How far the rings travel outward, as a fraction of the halo's radius. */
    val reach: Float,
    /** Scale of the halo itself. */
    val scale: Float,
)

fun waveLook(level: Float): WaveLook {
    val l = if (level.isNaN()) 0f else level.coerceIn(0f, 1f)
    return WaveLook(
        bloomAlpha = 0.55f + 0.45f * l,
        ringAlpha = 0.30f + 0.65f * l,
        ringStroke = 1f + 2.2f * l,
        reach = 0.28f + 0.42f * l,
        scale = 1f + 0.08f * l,
    )
}

/** Glow for the speaking halo: lighter and warmer than the bot colour, still readable on both themes. */
fun speakingGlow(color: Color, darkBackground: Boolean): Color =
    if (darkBackground) mixColor(mixColor(color, Color.White, 0.5f), Color(0xFFFFC86B), 0.3f)
    else mixColor(mixColor(color, Color(0xFFFF8A00), 0.35f), Color(0xFF3A1A00), 0.7f)
