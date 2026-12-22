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

/**
 * One palette per system theme. Dark is the primary look; light follows the phone setting.
 * Two colour sets: "Elevate OS" (default, periwinkle accent) and "Match desktop", whose values
 * come from the desk app's src/renderer/theme.css so the phone and laptop match.
 */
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
    val link: Color,
    val userBubble: Color,
    val danger: Color,
    val good: Color,
    val warn: Color,
    /** A background gradient (top to bottom) for colour sets with one; empty means a flat [ink]. */
    val scene: List<Color> = emptyList(),
)

val DeskDarkPalette = Palette(
    dark = true,
    ink = Color(0xFF121212),
    sidebar = Color(0xFF0E0E0E),
    raised = Color(0xFF1F1F1F),
    elevated = Color(0xFF242424),
    hover = Color(0xFF282828),
    line = Color(0xFF2B2B2B),
    fg = Color(0xFFF5F5F5),
    fgSoft = Color(0xFFACACAC),
    fgFaint = Color(0xFFA6A6A6),
    accent = Color(0xFF116DD2),
    onAccent = Color(0xFFF5F5F5),
    link = Color(0xFF8EB6FF),
    userBubble = Color(0xFF3C3C3C),
    danger = Color(0xFFFF6463),
    good = Color(0xFF00BA69),
    warn = Color(0xFFFFC857),
)

val DeskLightPalette = Palette(
    dark = false,
    ink = Color(0xFFF7F7F7),
    sidebar = Color(0xFFECECEC),
    raised = Color(0xFFFFFFFF),
    elevated = Color(0xFFE8E8E8),
    hover = Color(0xFFE4E4E4),
    line = Color(0xFFCFCFCF),
    fg = Color(0xFF161616),
    fgSoft = Color(0xFF3A3A3A),
    fgFaint = Color(0xFF5C5C5C),
    accent = Color(0xFF116DD2),
    onAccent = Color(0xFFF5F5F5),
    link = Color(0xFF0B4F9E),
    userBubble = Color(0xFFD7D7D7),
    danger = Color(0xFF9F1239),
    good = Color(0xFF166534),
    warn = Color(0xFFB45309),
)

/** The phone's own look and the default. */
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
    fgFaint = Color(0xFF9C9CA6),
    accent = Color(0xFF7C9CFF),
    onAccent = Color(0xFF0B0B0C),
    link = Color(0xFF7C9CFF),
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
    fgFaint = Color(0xFF5E5E68),
    accent = Color(0xFF3D63F5),
    onAccent = Color(0xFFFFFFFF),
    link = Color(0xFF3D63F5),
    userBubble = Color(0xFFF0F0F2),
    danger = Color(0xFFDC2626),
    good = Color(0xFF059669),
    warn = Color(0xFFD97706),
)

/** Cortana: navy and halo blue, the same values as the laptop's src/shared/theme-colors.ts. */
val CortanaDarkPalette = Palette(
    dark = true,
    ink = Color(0xFF0A1730),
    sidebar = Color(0xFF081429),
    raised = Color(0xFF112A52),
    elevated = Color(0xFF173563),
    hover = Color(0xFF1B3B6C),
    line = Color(0xFF2E5A94),
    fg = Color(0xFFF4F8FF),
    fgSoft = Color(0xFFC9D8F2),
    fgFaint = Color(0xFFADC2E2),
    accent = Color(0xFF3DA5FF),
    onAccent = Color(0xFF031025),
    link = Color(0xFF7DC4FF),
    userBubble = Color(0xFF1C3F73),
    danger = Color(0xFFFF8A8A),
    good = Color(0xFF34F5A5),
    warn = Color(0xFFFFC857),
    scene = listOf(Color(0xFF0F2547), Color(0xFF0A1730), Color(0xFF050B1A)),
)

val CortanaLightPalette = Palette(
    dark = false,
    ink = Color(0xFFF3F8FF),
    sidebar = Color(0xFFDFECFC),
    raised = Color(0xFFFFFFFF),
    elevated = Color(0xFFE3EEFC),
    hover = Color(0xFFD3E4FA),
    line = Color(0xFF8FB3DE),
    fg = Color(0xFF0A1730),
    fgSoft = Color(0xFF24406A),
    fgFaint = Color(0xFF3A5680),
    accent = Color(0xFF0B63C7),
    onAccent = Color(0xFFFFFFFF),
    link = Color(0xFF0A58B5),
    userBubble = Color(0xFFD6E8FF),
    danger = Color(0xFFB42318),
    good = Color(0xFF067A4F),
    warn = Color(0xFF8A5A00),
    scene = listOf(Color(0xFFDCEBFD), Color(0xFFF3F8FF), Color(0xFFE2EEFC)),
)

/** Colour sets the user can pick in Settings. Stored by [id]. */
enum class ThemeColors(val id: String, val label: String) {
    MyBot("mybot", "Elevate OS"),
    Desktop("desktop", "Match desktop"),
    Cortana("cortana", "Cortana");

    companion object {
        fun from(id: String?): ThemeColors = entries.firstOrNull { it.id == id } ?: Cortana
    }
}

fun paletteFor(colors: ThemeColors, dark: Boolean): Palette = when (colors) {
    ThemeColors.MyBot -> if (dark) DarkPalette else LightPalette
    ThemeColors.Desktop -> if (dark) DeskDarkPalette else DeskLightPalette
    ThemeColors.Cortana -> if (dark) CortanaDarkPalette else CortanaLightPalette
}

/** One line under each colour set in Settings. */
fun themeHint(colors: ThemeColors): String = when (colors) {
    ThemeColors.MyBot -> "Periwinkle accent, deep black"
    ThemeColors.Desktop -> "Same colours as Elevate OS on the laptop"
    ThemeColors.Cortana -> "Navy glass with a blue halo"
}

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
val Link: Color @Composable @ReadOnlyComposable get() = LocalPalette.current.link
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
fun MyBotTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    colors: ThemeColors = ThemeColors.MyBot,
    content: @Composable () -> Unit,
) {
    val palette = paletteFor(colors, darkTheme)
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
