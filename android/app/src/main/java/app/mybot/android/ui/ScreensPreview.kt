package app.mybot.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import app.mybot.android.DeskUiState
import app.mybot.android.data.ActiveLink
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LinkStatus

private val sampleBots = listOf(
    Bot("my-bot", "My Bot", avatar = "M", pinned = true, preview = "You're talking to Claude Opus 5.5"),
    Bot("front-desk", "Front Desk", avatar = "F", pinned = true, preview = "No messages yet"),
    Bot("claude", "Claude", avatar = "C", pinned = true, preview = "Ready when you are"),
    Bot("imagine", "Your Imagination", avatar = "Y", needsLaptop = true, available = false),
)

// Previews only. None of this sample data is shown in the app.

@Preview(name = "Sign in", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewSignIn() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            SignInScreen(DeskUiState(cloudUrl = "https://"), AuthActions())
        }
    }
}

@Preview(name = "Pair", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewPair() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            PairScreen(DeskUiState(status = LinkStatus.Unpaired), onPair = { _, _, _ -> }, onScan = {})
        }
    }
}

@Preview(name = "Bots", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewBots() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            BotListScreen(
                DeskUiState(status = LinkStatus.Connected, bots = sampleBots),
                onSelect = {},
                onOpenSettings = {},
                onOpenTailscale = {},
            )
        }
    }
}

@Preview(name = "Chat", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewChat() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            ChatScreen(
                DeskUiState(
                    status = LinkStatus.Connected,
                    selected = sampleBots[0],
                    messages = listOf(
                        ChatMessage("1", "user", "What's on my calendar today?"),
                        ChatMessage(
                            "2",
                            "assistant",
                            "I can check that from your laptop once Calendar is connected. For now I can help with your bots and notes.",
                        ),
                    ),
                ),
                onSelect = {},
                onDraft = {},
                onSend = {},
                onTalk = {},
            )
        }
    }
}

@Preview(name = "Settings", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewSettings() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            SettingsScreen(
                DeskUiState(
                    status = LinkStatus.Connected,
                    version = "1.1.0",
                    desktopVersion = "0.10.0",
                    signedIn = true,
                    accountEmail = "you@example.com",
                    activeLink = ActiveLink.Cloud,
                    voiceSpeed = 1.0f,
                    speakReplies = true,
                ),
                onOpenSettings = {},
                onVoiceSpeed = {},
                onSpeakReplies = {},
                onForget = {},
                onOpenTailscale = {},
            )
        }
    }
}
