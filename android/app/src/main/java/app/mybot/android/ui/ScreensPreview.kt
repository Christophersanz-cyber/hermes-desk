package app.mybot.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import app.mybot.android.DeskUiState
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.ChatModelChoice
import app.mybot.android.data.ChatModelGroup
import app.mybot.android.data.ChatModelOption
import app.mybot.android.data.LinkStatus

private val sampleBots = listOf(
    Bot("my-bot", "My Bot", avatar = "M", pinned = true, preview = "You're talking to Claude Opus 4.6"),
    Bot("front-desk", "Front Desk", avatar = "F", pinned = true, preview = "No messages yet"),
    Bot("mail", "Mail", avatar = "M", preview = "Re: tomorrow's notes"),
    Bot("claude", "Claude", avatar = "C", pinned = true, preview = "Ready when you are"),
    Bot("grok", "Grok", avatar = "G"),
)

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
                    modelLabel = "Auto",
                    modelChoice = ChatModelChoice(mode = "auto", provider = "claude", model = "claude-opus-4-6"),
                    modelGroups = listOf(
                        ChatModelGroup("claude", "Claude", true, listOf(ChatModelOption("claude-opus-4-6", "Claude Opus 4.6"))),
                        ChatModelGroup("nous", "Nous", true, listOf(ChatModelOption("nous", "Nous"))),
                    ),
                ),
                onSelect = {},
                onDraft = {},
                onSend = {},
                onStop = {},
                onApproval = { _, _ -> },
                onTalk = {},
            )
        }
    }
}

@Preview(name = "Chat empty", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewChatEmpty() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            ChatScreen(
                DeskUiState(
                    status = LinkStatus.Connected,
                    selected = sampleBots[2],
                    messages = emptyList(),
                    modelLabel = "Auto",
                ),
                onSelect = {},
                onDraft = {},
                onSend = {},
                onStop = {},
                onApproval = { _, _ -> },
                onTalk = {},
            )
        }
    }
}

@Preview(name = "Offline", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewOffline() {
    MyBotTheme {
        Box(Modifier.fillMaxSize().background(Ink)) {
            BotListScreen(
                DeskUiState(status = LinkStatus.LaptopOffline, bots = sampleBots),
                onSelect = {},
                onOpenSettings = {},
                onOpenTailscale = {},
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
                    version = "1.0.3",
                    desktopVersion = "0.9.8",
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
