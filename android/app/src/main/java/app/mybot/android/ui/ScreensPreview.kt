package app.mybot.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import app.mybot.android.DeskUiState
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatAttachment
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.PendingAttachment
import app.mybot.android.data.ChatModelChoice
import app.mybot.android.data.ChatModelGroup
import app.mybot.android.data.ChatModelOption
import app.mybot.android.data.ElevationApprovalRow
import app.mybot.android.data.ElevationChecklistRow
import app.mybot.android.data.ElevationCommandCenter
import app.mybot.android.data.ElevationDocumentRow
import app.mybot.android.data.ElevationEngagementDetail
import app.mybot.android.data.ElevationEngagementRow
import app.mybot.android.data.ElevationKpis
import app.mybot.android.data.ElevationQuestionMessage
import app.mybot.android.data.ElevationQuestionThread
import app.mybot.android.data.LinkStatus

internal val sampleBots = listOf(
    Bot("my-bot", "Elevate OS", pinned = true, preview = "Here's your plan for tomorrow…"),
    Bot("front-desk", "Front Desk", pinned = true, preview = "2 new patient requests", unread = 2),
    Bot("mail", "Mail", pinned = true, preview = "Drafted a reply to Dr. Patel", unread = 1),
    Bot("grok", "Research", preview = "Summary of the CMS rule change"),
)

internal val sampleModels = listOf(
    ChatModelGroup("claude", "Claude", true, listOf(ChatModelOption("claude-opus-4-6", "Claude Opus 4.6"), ChatModelOption("claude-sonnet-4-6", "Claude Sonnet 4.6"))),
    ChatModelGroup("chatgpt", "ChatGPT", true, listOf(ChatModelOption("gpt-5", "GPT-5"))),
    ChatModelGroup("grok", "Grok", true, listOf(ChatModelOption("grok-4", "Grok 4"))),
)

internal val sampleChat = DeskUiState(
    status = LinkStatus.Connected,
    bots = sampleBots,
    selected = sampleBots[0],
    accountName = "Christopher Sanz",
    messages = listOf(
        ChatMessage("1", "user", "What's on my plate tomorrow?"),
        ChatMessage(
            "2",
            "assistant",
            "Here's your **Monday**:\n\n- 9:00 Front desk huddle\n- 11:30 Call with *Dr. Patel* about billing\n- 3:00 Review the `Q4 claims` report\n\nWant me to draft the agenda for the huddle?",
        ),
        ChatMessage("3", "user", "Yes, keep it short."),
        ChatMessage("4", "assistant", "### Huddle agenda\n1. Yesterday's no-shows\n2. Insurance verifications due\n3. Open patient messages\n\n> I'll send it to Front Desk once you approve."),
    ),
    modelLabel = "Claude Opus 4.6",
    modelChoice = ChatModelChoice(mode = "manual", provider = "claude", model = "claude-opus-4-6"),
    modelGroups = sampleModels,
)

@Composable
private fun Frame(dark: Boolean = true, colors: ThemeColors = ThemeColors.MyBot, content: @Composable () -> Unit) {
    MyBotTheme(darkTheme = dark, colors = colors) { Box(Modifier.fillMaxSize().background(Ink)) { content() } }
}

@Preview(name = "Pair", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewPair() = Frame { PairScreen(DeskUiState(status = LinkStatus.Unpaired), onPair = { _, _, _ -> }, onScan = {}) }

@Composable
private fun Bots(dark: Boolean) = Frame(dark) {
    BotListScreen(DeskUiState(status = LinkStatus.Connected, bots = sampleBots, accountName = "Christopher Sanz"), onSelect = {}, onOpenSettings = {}, onOpenTailscale = {})
}

@Preview(name = "Bots", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewBots() = Bots(true)

@Preview(name = "Bots light", showBackground = true, widthDp = 360, heightDp = 780)
@Composable
fun PreviewBotsLight() = Bots(false)

@Composable
private fun Chat(dark: Boolean, state: DeskUiState = sampleChat, colors: ThemeColors = ThemeColors.MyBot) = Frame(dark, colors) {
    ChatScreen(state, onSelect = {}, onDraft = {}, onSend = {}, onStop = {}, onApproval = { _, _ -> }, onTalk = {}, onOpenDrawer = {})
}

@Preview(name = "Chat", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChat() = Chat(true)

@Preview(name = "Chat light", showBackground = true, widthDp = 360, heightDp = 780)
@Composable
fun PreviewChatLight() = Chat(false)

@Preview(name = "Chat approval", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatApproval() = Chat(
    true,
    sampleChat.copy(
        messages = sampleChat.messages + ChatMessage("5", "approval", "Run `git pull` in C:\\Project\\hermes-desk?", approvalState = "pending"),
        draft = "Also check the build",
    ),
)

@Preview(name = "Empty chat", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatEmpty() = Chat(true, sampleChat.copy(selected = sampleBots[2], messages = emptyList(), modelLabel = "Auto"))

internal val sampleCalendarChat = sampleChat.copy(
    messages = listOf(
        ChatMessage("1", "user", "What's on my calendar for today"),
        ChatMessage("2", "tool", "Google Calendar"),
        ChatMessage(
            "3",
            "assistant",
            "Google Calendar for today (Saturday, December 26): 2 events.\n- 9:00 AM – 10:00 AM  Site walk\n- 2:30 PM – 3:00 PM  Budget review",
        ),
    ),
    sending = false,
    modelLabel = "Auto",
)

@Preview(name = "Calendar chat", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatCalendar() = Chat(true, sampleCalendarChat)

@Preview(name = "Drawer", showBackground = true, widthDp = 304, heightDp = 780, backgroundColor = 0xFF111113)
@Composable
fun PreviewDrawer() = MyBotTheme(darkTheme = true) {
    Box(Modifier.width(304.dp).fillMaxSize().background(Sidebar)) { BotDrawer(sampleChat, onSelect = {}, onOpenSettings = {}) }
}

@Preview(name = "Brain picker", showBackground = true, widthDp = 360, heightDp = 520, backgroundColor = 0xFF111113)
@Composable
fun PreviewModelSheet() = MyBotTheme(darkTheme = true) {
    Box(Modifier.fillMaxSize().background(Sidebar)) { ModelSheetContent(sampleChat) { _, _, _ -> } }
}

@Preview(name = "Settings", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewSettings() = Frame {
    SettingsScreen(
        DeskUiState(status = LinkStatus.Connected, version = "1.0.3", desktopVersion = "0.9.9", voiceSpeed = 1.0f, speakReplies = true, accountName = "Christopher Sanz"),
        onOpenSettings = {},
        onVoiceSpeed = {},
        onSpeakReplies = {},
        onForget = {},
        onOpenTailscale = {},
    )
}

@Preview(name = "Chat offline", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatOffline() = Chat(true, sampleChat.copy(status = LinkStatus.LaptopOffline, queued = 1, draft = "Remind me at 5"))

@Preview(name = "Chat, match desktop", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewChatDesktop() = Chat(true, colors = ThemeColors.Desktop)

@Preview(name = "Chat light, match desktop", showBackground = true, widthDp = 360, heightDp = 780)
@Composable
fun PreviewChatDesktopLight() = Chat(false, colors = ThemeColors.Desktop)

@Preview(name = "Bots, match desktop", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewBotsDesktop() = Frame(true, ThemeColors.Desktop) {
    BotListScreen(DeskUiState(status = LinkStatus.Connected, bots = sampleBots, accountName = "Christopher Sanz"), onSelect = {}, onOpenSettings = {}, onOpenTailscale = {})
}

private fun updateSettings(phase: String, detail: String, latest: String = "", percent: Int? = null) = DeskUiState(
    status = LinkStatus.Connected,
    version = "1.0.14",
    desktopVersion = "0.12.1",
    voiceSpeed = 1.0f,
    speakReplies = true,
    accountName = "Christopher Sanz",
    updatePhase = phase,
    updateDetail = detail,
    updateLatest = latest,
    updatePercent = percent,
    updateNotes = if (phase == "available" || phase == "downloading") "Installs the newest phone release." else "",
)

@Preview(name = "Settings version", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewSettingsVersion() = Frame {
    SettingsScreen(updateSettings("idle", ""), onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {})
}

@Preview(name = "Settings up to date", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewSettingsCurrent() = Frame {
    SettingsScreen(updateSettings("current", "You're up to date."), onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {})
}

@Preview(name = "Settings update available", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewSettingsAvailable() = Frame {
    SettingsScreen(updateSettings("available", "Update available.", latest = "1.0.12"), onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {})
}

@Preview(name = "Settings downloading", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewSettingsDownloading() = Frame {
    SettingsScreen(updateSettings("downloading", "Downloading 42%.", latest = "1.0.12", percent = 42), onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {})
}

@Preview(name = "Settings, match desktop", showBackground = true, widthDp = 360, heightDp = 900, backgroundColor = 0xFF121212)
@Composable
fun PreviewSettingsDesktop() = Frame(true, ThemeColors.Desktop) {
    SettingsScreen(
        DeskUiState(status = LinkStatus.Connected, version = "1.0.3", desktopVersion = "0.9.9", themeColors = "desktop", accountName = "Christopher Sanz"),
        onOpenSettings = {}, onVoiceSpeed = {}, onSpeakReplies = {}, onForget = {}, onOpenTailscale = {},
    )
}

internal val sampleMeter = app.mybot.android.data.UsageMeter(
    brain = "claude",
    state = "ok",
    percent = 62,
    lines = listOf("Claude", "5-hour: 62% used · resets 3:40 PM", "Weekly: 18% used · resets Wed 9:00 AM", "Updated just now · Claude Code"),
)

internal val sampleFallbackChat = sampleChat.copy(
    messages = listOf(
        ChatMessage("1", "user", "Draft the reply to Dr. Patel about the billing codes."),
        ChatMessage("2", "status", "Claude hit its 5-hour limit, resets 3:40 PM. Switched to ChatGPT.", fallback = true),
        ChatMessage("3", "assistant", "Here's a short reply:\n\n> Dr. Patel, thanks for flagging the codes. We corrected them and resubmitted today."),
    ),
    modelLabel = "Claude",
    meter = app.mybot.android.data.UsageMeter(
        brain = "claude",
        state = "limited",
        percent = 100,
        lines = listOf("Claude", "5-hour: 100% used · resets 3:40 PM", "Weekly: 41% used · resets Wed 9:00 AM", "Updated just now · Claude Code"),
    ),
)

@Preview(name = "Chat fallback", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatFallback() = Chat(true, sampleFallbackChat)

@Preview(name = "Chat meter", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatMeter() = Chat(true, sampleChat.copy(meter = sampleMeter))

/** The tap tooltip, drawn in place (a Popup is its own window and does not show in a view snapshot). */
@Preview(name = "Usage tooltip", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewUsageTip() = Frame {
    androidx.compose.foundation.layout.Box(Modifier.fillMaxSize()) {
        Chat(true, sampleChat.copy(meter = sampleMeter))
        androidx.compose.foundation.layout.Column(
            Modifier.align(androidx.compose.ui.Alignment.BottomStart).androidx_padding(),
        ) {
            UsageTip(sampleMeter.lines)
        }
    }
}

@Preview(name = "Usage rings", showBackground = true, widthDp = 360, heightDp = 120, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewUsageRings() = Frame {
    androidx.compose.foundation.layout.Row(Modifier.androidx_padding()) {
        listOf(
            app.mybot.android.data.UsageMeter(state = "ok", percent = 35),
            app.mybot.android.data.UsageMeter(state = "warning", percent = 86),
            app.mybot.android.data.UsageMeter(state = "limited", percent = 100),
            app.mybot.android.data.UsageMeter(state = "unknown"),
            app.mybot.android.data.UsageMeter(state = "local"),
        ).forEach { meter ->
            UsageRing(meter, 32.dp)
            androidx.compose.foundation.layout.Spacer(Modifier.width(16.dp))
        }
    }
}

private fun Modifier.androidx_padding(): Modifier = this.padding(start = 24.dp, end = 24.dp, top = 24.dp, bottom = 96.dp)

internal val sampleWorking = sampleChat.copy(
    messages = sampleChat.messages + ChatMessage("6", "user", "Did the Harbor Dental invoice come in?"),
    sending = true,
    activity = "Searching mail for “Harbor Dental invoice”…",
)

@Preview(name = "Live status line", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatWorking() = Chat(true, sampleWorking)

@Preview(name = "Live status line, light", showBackground = true, widthDp = 360, heightDp = 780)
@Composable
fun PreviewChatWorkingLight() = Chat(false, sampleWorking)

@Preview(name = "Live status line, match desktop", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewChatWorkingDesktop() = Chat(true, sampleWorking, colors = ThemeColors.Desktop)

@Preview(name = "Thinking, no step yet", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatThinking() = Chat(true, sampleWorking.copy(activity = ""))

private fun speakingChat(level: Float) = sampleChat.copy(speaking = true, speechLevel = level)

@Preview(name = "Speaking, quiet", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatSpeakingLow() = Chat(true, speakingChat(0.15f))

@Preview(name = "Speaking, mid", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatSpeakingMid() = Chat(true, speakingChat(0.55f))

@Preview(name = "Speaking, loud", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatSpeakingHigh() = Chat(true, speakingChat(1f))

@Preview(name = "Speaking, light", showBackground = true, widthDp = 360, heightDp = 780)
@Composable
fun PreviewChatSpeakingLight() = Chat(false, speakingChat(0.7f))

@Preview(name = "Listening", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatListening() = Chat(true, sampleChat.copy(listening = true))

@Preview(name = "Thinking (voice)", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatThinkingVoice() = Chat(true, sampleChat.copy(sending = true))

private fun isoAgo(seconds: Long): String = java.time.Instant.now().minusSeconds(seconds).toString()

internal val sampleTimer = sampleWorking.copy(
    workStart = isoAgo(34),
    messages = sampleWorking.messages.dropLast(1) +
        ChatMessage("7", "user", "Summarize yesterday's no-shows.") +
        ChatMessage(
            "8",
            "assistant",
            "Three no-shows yesterday: two rescheduled for Thursday, one left a voicemail.",
            worked = app.mybot.android.data.WorkedSpan("2026-11-29T17:00:00.000Z", "2026-11-29T17:01:12.000Z"),
        ) +
        ChatMessage("6", "user", "Did the Harbor Dental invoice come in?"),
)

@Preview(name = "Thinking timer", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatTimer() = Chat(true, sampleTimer)

@Preview(name = "Thinking timer, light", showBackground = true, widthDp = 360, heightDp = 780)
@Composable
fun PreviewChatTimerLight() = Chat(false, sampleTimer)

@Preview(name = "Thinking timer, match desktop", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF121212)
@Composable
fun PreviewChatTimerDesktop() = Chat(true, sampleTimer, colors = ThemeColors.Desktop)

@Preview(name = "Worked for stamp", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewChatWorked() = Chat(true, sampleTimer.copy(sending = false, activity = "", workStart = "", messages = sampleTimer.messages.dropLast(1)))

private val fakePending = listOf(
    PendingAttachment("a", "FAKE-invoice.pdf", 18432, ""),
    PendingAttachment("b", "FAKE-referral.docx", 22016, ""),
)

internal val sampleAttachComposer = sampleChat.copy(
    messages = emptyList(),
    draft = "Please review these FAKE documents.",
    pending = fakePending,
)

internal val sampleAttachSent = sampleChat.copy(
    draft = "",
    pending = emptyList(),
    messages = listOf(
        ChatMessage(
            "1",
            "user",
            "Please review the attached FAKE invoice.",
            attachments = listOf(ChatAttachment("FAKE-invoice.pdf", 18432), ChatAttachment("FAKE-referral.docx", 22016)),
        ),
        ChatMessage(
            "2",
            "assistant",
            "The FAKE invoice for Northwind Clinic shows a total due of 42 dollars. Dr. Patel's FAKE referral says to follow up in two weeks. Neither document is a real bill or chart.",
        ),
    ),
)

@Preview(name = "Attach composer", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewAttachComposer() = Chat(true, sampleAttachComposer)

@Preview(name = "Attach sent", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewAttachSent() = Chat(true, sampleAttachSent)

@Preview(name = "Backup unpaired", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewBackupUnpaired() = Frame {
    BackupComputerCard(
        DeskUiState(status = LinkStatus.Connected, laptopStatus = LinkStatus.Connected, version = "1.0.18"),
        onPairBackup = { _, _, _ -> },
        onScanBackup = {},
        onRemoveBackup = {},
    )
}

@Preview(name = "Backup paired", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewBackupPaired() = Frame {
    BackupComputerCard(
        DeskUiState(
            status = LinkStatus.Connected,
            laptopStatus = LinkStatus.LaptopOffline,
            version = "1.0.18",
            backupUrl = "http://mybot-node.taila78c8c.ts.net:18791/",
            backupReachable = true,
            usingBackup = true,
        ),
        onPairBackup = { _, _, _ -> },
        onScanBackup = {},
        onRemoveBackup = {},
    )
}

private val sampleElevationDetail = ElevationEngagementDetail(
    id = "deal-1",
    name = "Example Engagement",
    stage = "Diligence",
    value = "$1.2M",
    summary = "Sample sell-side file for the phone workspace.",
    clientName = "Sample Client",
    closingLine = "Target close next quarter",
    nextStep = "Collect remaining files",
)

private val sampleElevationQuestions = listOf(
    ElevationQuestionThread(
        id = "q-1",
        dealId = "deal-1",
        businessName = "Example Engagement",
        contactName = "Sample Client",
        clientEmail = "client@example.test",
        needsReply = true,
        messages = listOf(ElevationQuestionMessage("m-1", "client", "Can you confirm the timeline?", "Sample Client")),
    ),
)

@Preview(name = "Elevation command", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewElevationCommand() = Frame {
    ElevationCommandScreen(
        state = DeskUiState(status = LinkStatus.Connected, elevationWorkspaceEnabled = true),
        data = ElevationCommandCenter(
            kpis = ElevationKpis(2, 1_200_000.0, 1, 1, "Live from laptop"),
            engagements = listOf(ElevationEngagementRow("deal-1", "Example Engagement", "Diligence", "$1.2M", "Collect remaining files")),
        ),
        loading = false,
        error = null,
        onBack = {},
        onRefresh = {},
        onOpenEngagement = {},
        search = "",
        onSearch = {},
        questions = sampleElevationQuestions,
    )
}

@Composable
private fun PreviewElevationDetail(section: String) = Frame {
    ElevationDetailScreen(
        detail = sampleElevationDetail,
        checklist = listOf(ElevationChecklistRow("c-1", "Tax returns", "Financials", "Needed")),
        documents = listOf(ElevationDocumentRow("d-1", "overview.pdf", "Deal", "120 KB")),
        approvals = listOf(ElevationApprovalRow("a-1", "NDA", "Intake", "Waiting")),
        questions = sampleElevationQuestions,
        haloText = "",
        haloLoading = false,
        loading = false,
        error = null,
        onBack = {},
        onRunHalo = {},
        initialSection = section,
    )
}

@Preview(name = "Elevation overview", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewElevationOverview() = PreviewElevationDetail("Overview")

@Preview(name = "Elevation checklist", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewElevationChecklist() = PreviewElevationDetail("Checklist")

@Preview(name = "Elevation questions", showBackground = true, widthDp = 360, heightDp = 780, backgroundColor = 0xFF0B0B0C)
@Composable
fun PreviewElevationQuestions() = PreviewElevationDetail("Questions")
