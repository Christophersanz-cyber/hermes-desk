package app.mybot.android.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** One palette per system theme. Dark is the primary look; light follows the phone setting. */
@Immutable
data class Palette(
    val dark: Boolean,
    val ink: Color,
    val sidebar: Color,
    val raised: Color,
    val elevated: Color,
    val hover: Color,
    val line: Color,
    val fg: Color,
    val fgSoft: Color,
    val fgFaint: Color,
    val accent: Color,
    val onAccent: Color,
    val userBubble: Color,
    val danger: Color,
    val good: Color,
    val warn: Color,
)

val DarkPalette = Palette(
    dark = true,
    ink = Color(0xFF0B0B0C),
    sidebar = Color(0xFF111113),
    raised = Color(0xFF17171A),
    elevated = Color(0xFF1F1F23),
    hover = Color(0xFF2A2A2F),
    line = Color(0xFF26262B),
    fg = Color(0xFFF4F4F5),
    fgSoft = Color(0xFFA1A1AA),
    fgFaint = Color(0xFF71717A),
    accent = Color(0xFF7C9CFF),
    onAccent = Color(0xFF0B0B0C),
    userBubble = Color(0xFF232327),
    danger = Color(0xFFFF6B6B),
    good = Color(0xFF34D399),
    warn = Color(0xFFFBBF24),
)

val LightPalette = Palette(
    dark = false,
    ink = Color(0xFFFFFFFF),
    sidebar = Color(0xFFF7F7F8),
    raised = Color(0xFFF4F4F5),
    elevated = Color(0xFFECECEE),
    hover = Color(0xFFE4E4E7),
    line = Color(0xFFE4E4E7),
    fg = Color(0xFF0B0B0C),
    fgSoft = Color(0xFF52525B),
    fgFaint = Color(0xFF8A8A93),
    accent = Color(0xFF3D63F5),
    onAccent = Color(0xFFFFFFFF),
    userBubble = Color(0xFFF0F0F2),
    danger = Color(0xFFDC2626),
    good = Color(0xFF059669),
    warn = Color(0xFFD97706),
)

val LocalPalette = staticCompositionLocalOf { DarkPalette }

val Ink: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.ink
val Sidebar: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.sidebar
val Raised: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.raised
val Elevated: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.elevated
val Hover: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.hover
val Line: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.line
val Fg: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.fg
val FgSoft: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.fgSoft
val FgFaint: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.fgFaint
val Accent: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.accent
val OnAccent: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.onAccent
val UserBubble: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.userBubble
val Danger: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.danger
val Good: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.good
val Warn: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.warn

private fun schemeFor(p: Palette): ColorScheme {
    val base = if (p.dark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = p.accent,
        onPrimary = p.onAccent,
        secondary = p.accent,
        onSecondary = p.onAccent,
        background = p.ink,
        onBackground = p.fg,
        surface = p.ink,
        onSurface = p.fg,
        surfaceVariant = p.elevated,
        onSurfaceVariant = p.fgSoft,
        surfaceContainerLow = p.raised,
        surfaceContainer = p.raised,
        surfaceContainerHigh = p.elevated,
        surfaceContainerHighest = p.hover,
        outline = p.line,
        outlineVariant = p.line,
        error = p.danger,
        onError = Color.White,
    )
}

@Composable
fun MyBotTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val palette = if (darkTheme) DarkPalette else LightPalette
    val type = MaterialTheme.typography
    CompositionLocalProvider(LocalPalette provides palette) {
        MaterialTheme(
            colorScheme = schemeFor(palette),
            typography = type.copy(
                bodyLarge = TextStyle(fontSize = 16.sp, fontFamily = FontFamily.SansSerif, lineHeight = 24.sp),
                bodyMedium = TextStyle(fontSize = 15.sp, fontFamily = FontFamily.SansSerif, lineHeight = 22.sp),
                titleLarge = TextStyle(fontSize = 22.sp, fontWeight = FontWeight.SemiBold),
                titleMedium = TextStyle(fontSize = 17.sp, fontWeight = FontWeight.SemiBold),
                labelLarge = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
            ),
            content = content,
        )
    }
}
