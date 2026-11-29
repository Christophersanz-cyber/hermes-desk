package app.mybot.android.ui

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Tokens match src/renderer/theme.css (Grok Bot crops on the desk app).
val Ink = Color(0xFF121212)
val Sidebar = Color(0xFF0E0E0E)
val Chat = Color(0xFF121212)
val Elevated = Color(0xFF1F1F1F)
val Hover = Color(0xFF282828)
val Selected = Color(0xFF202020)
val Line = Color(0xFF2B2B2B)
val Text = Color(0xFFF5F5F5)
val TextSoft = Color(0xFFACACAC)
val TextFaint = Color(0xFF6E6E6E)
val Preview = Color(0xFF9E9E9E)
val Accent = Color(0xFF116DD2)
val AccentInk = Color(0xFFF5F5F5)
val Danger = Color(0xFFFF6463)
val Good = Color(0xFF00BA69)
val Warn = Color(0xFFFFC857)
val BubbleUser = Color(0xFF3C3C3C)
val BubbleBot = Color(0xFF1F1F1F)

private val scheme: ColorScheme = darkColorScheme(
    primary = Text,
    onPrimary = Ink,
    background = Ink,
    onBackground = Text,
    surface = Elevated,
    onSurface = Text,
    surfaceVariant = Hover,
    onSurfaceVariant = TextSoft,
    outline = Line,
    error = Danger,
    onError = Text,
)

@Composable
fun MyBotTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = scheme,
        typography = MaterialTheme.typography.copy(
            bodyLarge = TextStyle(
                color = Text,
                fontSize = 15.sp,
                lineHeight = 23.sp,
                fontFamily = FontFamily.SansSerif,
                fontWeight = FontWeight.Normal,
            ),
            bodyMedium = TextStyle(
                color = TextSoft,
                fontSize = 13.sp,
                lineHeight = 18.sp,
                fontFamily = FontFamily.SansSerif,
            ),
            titleLarge = TextStyle(color = Text, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.SansSerif),
            titleMedium = TextStyle(color = Text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.SansSerif),
            labelLarge = TextStyle(color = Text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.SansSerif),
        ),
        content = content,
    )
}
