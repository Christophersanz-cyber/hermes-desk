package app.mybot.android.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.mybot.android.data.Bot

/*
 * Bot colours and the halo. The colour rule matches the laptop (src/shared/bot-color.ts) and the
 * phone web app (mobile/app.js): the laptop's "color" when it sent one, else a stable default.
 */

val MainBotColor = Color(0xFF3DA5FF)
val BotColorPalette = listOf(
    Color(0xFF2DD4BF), Color(0xFFA78BFA), Color(0xFFFBBF24), Color(0xFFF472B6), Color(0xFF34D399), Color(0xFFFB923C),
)

private val botHex = Regex("^#?([0-9a-fA-F]{6})$")
private val mainSlugs = setOf("my-bot", "hermes", "default")

/** Same numbers as botColorHash in src/shared/bot-color.ts (slugs are plain ASCII). */
fun botColorHash(text: String): Int {
    var hash = 0
    for (ch in text.lowercase()) hash = (hash * 31 + ch.code) % 1_000_003
    return hash
}

fun defaultBotColor(slug: String): Color {
    val key = slug.trim().lowercase()
    if (key.isEmpty() || key in mainSlugs) return MainBotColor
    return BotColorPalette[botColorHash(key) % BotColorPalette.size]
}

/** A saved "#RRGGBB" when valid, otherwise the default for this slug. */
fun botColor(slug: String, saved: String?): Color {
    val match = botHex.find(saved?.trim().orEmpty()) ?: return defaultBotColor(slug)
    return Color(0xFF000000 or match.groupValues[1].toLong(16))
}

fun botColor(bot: Bot): Color = botColor(bot.slug, bot.color)

/** CSS color-mix(in srgb, a weight, b): a plain per-channel mix, the same as the laptop. */
fun mixColor(a: Color, b: Color, weight: Float): Color = Color(
    red = a.red * weight + b.red * (1f - weight),
    green = a.green * weight + b.green * (1f - weight),
    blue = a.blue * weight + b.blue * (1f - weight),
    alpha = 1f,
)

/** Bot reply bubble: 16% bot colour over the chat, edge 70% bot colour with the text colour. */
fun botBubbleFill(tint: Color, palette: Palette): Color = mixColor(tint, palette.ink, 0.16f)
fun botBubbleEdge(tint: Color, palette: Palette): Color = mixColor(tint, palette.fg, 0.7f)
/** Your bubble: a neutral tint of the text colour with a visible edge. */
fun userBubbleFill(palette: Palette): Color = mixColor(palette.fg, palette.ink, 0.10f)
fun userBubbleEdge(palette: Palette): Color = mixColor(palette.fg, palette.ink, 0.42f)

enum class HaloState(val label: String) { Idle("idle"), Listening("listening"), Thinking("thinking"), Speaking("speaking") }

/** Listening wins, then speaking (talking or text streaming in), then thinking (waiting for a reply). */
fun haloStateFor(listening: Boolean, speaking: Boolean, sending: Boolean, streaming: String): HaloState = when {
    listening -> HaloState.Listening
    speaking || streaming.isNotBlank() -> HaloState.Speaking
    sending -> HaloState.Thinking
    else -> HaloState.Idle
}

/**
 * The halo: a twin ring with a light sweep. Only rotation, scale and alpha animate, all through
 * graphicsLayer. With the phone's animations turned off it is drawn still.
 */
@Composable
fun Halo(
    color: Color,
    size: Dp,
    modifier: Modifier = Modifier,
    state: HaloState = HaloState.Idle,
    level: Float = 0f,
    tag: String = "halo",
    description: String? = null,
    onClick: (() -> Unit)? = null,
    content: (@Composable () -> Unit)? = null,
) {
    val context = LocalContext.current
    val animate = remember(context) { shimmerAnimates(context) }
    val deep = mixColor(color, Color(0xFF0A2A8C), 0.55f)
    val light = mixColor(color, Color.White, 0.35f)
    val full = size >= 56.dp
    val small = size <= 30.dp
    val sweepMs = when (state) {
        HaloState.Thinking -> 1_200
        HaloState.Listening -> 9_000
        HaloState.Speaking -> 3_000 // not turned: the speaking halo draws no sweep
        HaloState.Idle -> 4_000
    }
    val speakingNow = state == HaloState.Speaking
    val pulseMs = when (state) {
        HaloState.Thinking -> 800
        else -> 2_000
    }
    val pulseTo = 1.035f
    val dark = Ink.luminance() < 0.5f
    val glow = remember(color, dark) { speakingGlow(color, dark) }
    val levelState = animateFloatAsState(level.coerceIn(0f, 1f), tween(90), label = "halo-level")
    val transition = rememberInfiniteTransition(label = "halo")
    val turn by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(sweepMs, easing = LinearEasing), RepeatMode.Restart),
        label = "halo-sweep",
    )
    val pulse by transition.animateFloat(
        initialValue = 1f,
        targetValue = pulseTo,
        animationSpec = infiniteRepeatable(tween(pulseMs), RepeatMode.Reverse),
        label = "halo-pulse",
    )
    val ripple by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2_400, easing = LinearEasing), RepeatMode.Restart),
        label = "halo-ripple",
    )
    val wave by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1_500, easing = LinearEasing), RepeatMode.Restart),
        label = "halo-wave",
    )
    val thickness = if (full) size * 0.017f else if (small) 2.4.dp else 2.6.dp
    val sweepThickness = if (full) thickness * 2.6f else thickness * 1.5f
    Box(
        modifier
            .size(size)
            .testTag(tag)
            .let { base ->
                if (onClick != null) base.clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick) else base
            }
            .semantics {
                stateDescription = state.label
                if (description != null) contentDescription = description
            }
            .graphicsLayer {
                val scale = when {
                    small -> 1f
                    speakingNow -> waveLook(levelState.value).scale
                    animate -> pulse
                    else -> 1f
                }
                scaleX = scale
                scaleY = scale
            },
        contentAlignment = Alignment.Center,
    ) {
        if (!small && !speakingNow) {
            // Bloom: a soft glow just outside the ring.
            Canvas(Modifier.fillMaxSize().graphicsLayer { alpha = if (speakingNow) waveLook(levelState.value).bloomAlpha else if (state == HaloState.Thinking) 0.95f else 0.75f }) {
                val radius = this.size.minDimension / 2f
                val bloom = if (speakingNow) glow else color
                drawCircle(
                    brush = Brush.radialGradient(
                        colorStops = arrayOf(0.62f to Color.Transparent, 0.8f to bloom.copy(alpha = if (speakingNow) 0.6f else 0.42f), 0.92f to bloom.copy(alpha = if (speakingNow) 0.2f else 0.12f), 1f to Color.Transparent),
                        center = center,
                        radius = radius * 1.3f,
                    ),
                    radius = radius * 1.3f,
                )
            }
        }
        if (state == HaloState.Listening) {
            for (index in 0 until 3) {
                Canvas(
                    Modifier.fillMaxSize().graphicsLayer {
                        val phase = if (animate) (ripple + index / 3f) % 1f else if (index == 0) 0.3f else 1f
                        val grow = 1f + 0.6f * phase
                        scaleX = grow
                        scaleY = grow
                        alpha = 0.7f * (1f - phase)
                    },
                ) {
                    drawCircle(light, radius = this.size.minDimension / 2f - 1.dp.toPx(), style = Stroke(1.5.dp.toPx()))
                }
            }
        }
        if (speakingNow) {
            // Sound-wave glow and rings, drawn straight onto one canvas (an alpha layer would clip them to the halo's box).
            Canvas(Modifier.fillMaxSize()) {
                val look = waveLook(levelState.value)
                val radius = this.size.minDimension / 2f
                val baseStroke = thickness.toPx()
                val bloomRadius = radius * (1.35f + 0.35f * look.reach)
                drawCircle(
                    brush = Brush.radialGradient(
                        colorStops = arrayOf(
                            0.5f to Color.Transparent,
                            0.68f to glow.copy(alpha = 0.55f * look.bloomAlpha),
                            0.85f to glow.copy(alpha = 0.18f * look.bloomAlpha),
                            1f to Color.Transparent,
                        ),
                        center = center,
                        radius = bloomRadius,
                    ),
                    radius = bloomRadius,
                )
                for (index in 0 until 3) {
                    val phase = if (animate) (wave + index / 3f) % 1f else 0.2f + 0.3f * index
                    val stroke = baseStroke * look.ringStroke * (1f - 0.45f * phase)
                    drawCircle(
                        color = glow.copy(alpha = (look.ringAlpha * (1f - phase)).coerceIn(0f, 1f)),
                        radius = (radius - baseStroke / 2f) * (1f + look.reach * phase),
                        style = Stroke(stroke),
                    )
                }
            }
        }
        // Outer ring: a still conic gradient in the bot's colour.
        Canvas(Modifier.fillMaxSize()) {
            val stroke = thickness.toPx()
            drawCircle(
                brush = Brush.sweepGradient(listOf(deep, light, color, deep, light, deep), center = center),
                radius = this.size.minDimension / 2f - stroke / 2f,
                style = Stroke(stroke),
            )
            if (full) {
                drawCircle(color = light.copy(alpha = 0.45f), radius = this.size.minDimension * 0.4f, style = Stroke((stroke * 0.4f).coerceAtLeast(1f)))
            }
        }
        // The light sweep, turned by graphicsLayer. Speaking has none: its motion is the wave.
        if (!speakingNow) Canvas(Modifier.fillMaxSize().graphicsLayer { rotationZ = if (animate) turn else 0f }) {
            val stroke = sweepThickness.toPx()
            drawCircle(
                brush = Brush.sweepGradient(
                    colorStops = arrayOf(0f to Color.Transparent, 0.55f to Color.Transparent, 0.8f to color.copy(alpha = 0.8f), 0.94f to light, 0.985f to Color.White, 1f to Color.Transparent),
                    center = center,
                ),
                radius = this.size.minDimension / 2f - stroke / 2f,
                style = Stroke(stroke),
            )
        }
        if (content != null) {
            Box(Modifier.size(size * 0.74f).clip(CircleShape), contentAlignment = Alignment.Center) { content() }
        }
    }
}

/** A bot's avatar inside its coloured ring (bot list, pins). */
@Composable
fun BotRing(bot: Bot, size: Dp, state: HaloState = HaloState.Idle) {
    Halo(botColor(bot), size, state = state) {
        Avatar(bot, size * 0.74f)
    }
}
