package app.mybot.android.ui

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val Ink = Color(0xFF121212)
val Sidebar = Color(0xFF0E0E0E)
val Elevated = Color(0xFF1F1F1F)
val Hover = Color(0xFF282828)
val Text = Color(0xFFFFFFFF)
val TextSoft = Color(0xFFE8E8E8)
val Accent = Color(0xFF4EA1FF)
val Danger = Color(0xFFFF6B6B)
val Good = Color(0xFF3DDC97)

private val scheme: ColorScheme = darkColorScheme(
    primary = Accent,
    onPrimary = Color.Black,
    background = Ink,
    onBackground = Text,
    surface = Elevated,
    onSurface = Text,
    surfaceVariant = Hover,
    onSurfaceVariant = TextSoft,
    error = Danger,
    onError = Color.White,
)

@Composable
fun MyBotTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = scheme,
        typography = MaterialTheme.typography.copy(
            bodyLarge = TextStyle(fontSize = 16.sp, fontFamily = FontFamily.SansSerif, fontWeight = FontWeight.Medium, lineHeight = 24.sp),
            bodyMedium = TextStyle(color = TextSoft, fontSize = 15.sp, fontFamily = FontFamily.SansSerif, lineHeight = 22.sp),
            titleLarge = TextStyle(color = Text, fontSize = 22.sp, fontWeight = FontWeight.SemiBold),
            titleMedium = TextStyle(color = Text, fontSize = 17.sp, fontWeight = FontWeight.SemiBold),
            labelLarge = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
        ),
        content = { CompositionLocalProvider(LocalContentColor provides Text, content = content) },
    )
}
