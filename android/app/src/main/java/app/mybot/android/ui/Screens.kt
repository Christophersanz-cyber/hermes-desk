package app.mybot.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.mybot.android.DeskUiState
import app.mybot.android.data.Bot
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.label

private val Pill = RoundedCornerShape(999.dp)
private val BubbleShape = RoundedCornerShape(16.dp)
private val CardShape = RoundedCornerShape(12.dp)

@Composable
fun DeskRoot(
    state: DeskUiState,
    onPair: (scanned: String, host: String, code: String) -> Unit,
    onScan: () -> Unit,
    onOpenTailscale: () -> Unit,
    onSelect: (Bot?) -> Unit,
    onOpenSettings: (Boolean) -> Unit,
    onDraft: (String) -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
    onApproval: (String, String) -> Unit,
    onTalk: () -> Unit,
    onVoiceSpeed: (Float) -> Unit,
    onSpeakReplies: (Boolean) -> Unit,
    onForget: () -> Unit,
    onOpenModels: (Boolean) -> Unit = {},
    onPickModel: (String, String, String) -> Unit = { _, _, _ -> },
) {
    Box(
        Modifier
            .fillMaxSize()
            .background(Chat)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        when {
            state.status == LinkStatus.Unpaired && state.bots.isEmpty() && state.selected == null && !state.showSettings ->
                PairScreen(state, onPair, onScan)
            state.showSettings -> {
                BackHandler { onOpenSettings(false) }
                SettingsScreen(state, onOpenSettings, onVoiceSpeed, onSpeakReplies, onForget, onOpenTailscale)
            }
            state.selected != null -> {
                BackHandler { onSelect(null) }
                ChatScreen(state, onSelect, onDraft, onSend, onStop, onApproval, onTalk, onOpenModels, onPickModel)
            }
            else -> BotListScreen(state, onSelect, onOpenSettings, onOpenTailscale)
        }
    }
}

@Composable
fun StatusPill(status: LinkStatus, modifier: Modifier = Modifier) {
    val color = when (status) {
        LinkStatus.Connected -> Good
        LinkStatus.Reconnecting -> Warn
        LinkStatus.Unpaired -> TextFaint
        else -> Danger
    }
    Row(
        modifier.padding(horizontal = 4.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(6.dp))
        Text(status.label(), color = TextSoft, fontSize = 12.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
fun PairScreen(
    state: DeskUiState,
    onPair: (String, String, String) -> Unit,
    onScan: () -> Unit,
) {
    var host by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(24.dp))
        Text("My Bot", color = Text, fontSize = 28.sp, fontWeight = FontWeight.SemiBold)
        Text(
            "Pair once with your laptop over Tailscale. After that, the app reconnects on its own.",
            color = TextSoft,
            fontSize = 15.sp,
            lineHeight = 23.sp,
            modifier = Modifier.fillMaxWidth(),
        )
        StatusPill(state.status)
        PrimaryButton("Scan QR code", onClick = onScan)
        Text("Or type the address and short code from Settings, Mobile on the laptop.", color = TextSoft, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.fillMaxWidth())
        Field(value = host, onValueChange = { host = it }, label = "Laptop address", hint = "elevation-hfc.tailnet.ts.net:18791")
        Field(value = code, onValueChange = { code = it }, label = "Short code", hint = "K7P3-QD2M")
        PrimaryButton("Pair") { onPair("", host, code) }
        state.notice?.let { Text(it, color = Danger, fontSize = 15.sp, modifier = Modifier.fillMaxWidth()) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BotListScreen(
    state: DeskUiState,
    onSelect: (Bot) -> Unit,
    onOpenSettings: (Boolean) -> Unit,
    onOpenTailscale: () -> Unit,
) {
    Column(Modifier.fillMaxSize().background(Chat)) {
        Row(
            Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("My Bot", color = Text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).padding(start = 8.dp))
            StatusPill(state.status)
            QuietIcon({ onOpenSettings(true) }, "Settings") {
                Icon(Icons.Filled.Settings, contentDescription = "Settings", tint = Text, modifier = Modifier.size(20.dp))
            }
        }
        if (state.status == LinkStatus.TailscaleOff) {
            Banner("Tailscale is off. Turn it on so this phone can reach your laptop.") {
                PrimaryButton("Open Tailscale", compact = true, onClick = onOpenTailscale)
            }
        }
        if (state.status == LinkStatus.LaptopOffline || state.status == LinkStatus.Reconnecting) {
            Banner("Your laptop is not reachable right now. Messages you send will wait and go out when it is back.")
        }
        state.notice?.let { Banner(it) }
        val pinned = state.bots.filter { it.pinned }
        if (pinned.isNotEmpty()) {
            SectionLabel("Pinned")
            FlowRow(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                pinned.forEach { bot -> Pin(bot) { onSelect(bot) } }
            }
        }
        SectionLabel("Bots")
        if (state.bots.isEmpty()) {
            Text("No Hermes profiles were found on the laptop.", color = TextSoft, fontSize = 15.sp, modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp))
        }
        LazyColumn {
            items(state.bots, key = { it.slug }) { bot ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .height(58.dp)
                        .clickable { onSelect(bot) }
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(bot)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(bot.displayName, color = Text, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (bot.preview.isNotBlank()) {
                            Text(bot.preview, color = Preview, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    if (bot.unread > 0) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(Accent))
                    }
                }
            }
        }
    }
}

@Composable
fun ChatScreen(
    state: DeskUiState,
    onSelect: (Bot?) -> Unit,
    onDraft: (String) -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
    onApproval: (String, String) -> Unit,
    onTalk: () -> Unit,
    onOpenModels: (Boolean) -> Unit = {},
    onPickModel: (String, String, String) -> Unit = { _, _, _ -> },
) {
    val bot = state.selected ?: return
    val listState = remember(bot.slug) { LazyListState() }
    FollowLatestMessages(bot.slug, state.messages.size, state.streaming, listState)
    Column(Modifier.fillMaxSize().background(Chat)) {
        Row(
            Modifier.fillMaxWidth().height(52.dp).padding(end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            QuietIcon({ onSelect(null) }, "Back") {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Text, modifier = Modifier.size(22.dp))
            }
            Avatar(bot)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(bot.displayName, color = Text, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    state.modelLabel.ifBlank { "Auto" },
                    color = Text,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .padding(top = 4.dp)
                        .clip(Pill)
                        .border(1.dp, Text, Pill)
                        .clickable { onOpenModels(!state.showModelPicker) }
                        .semantics { contentDescription = "Model" }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
            StatusPill(state.status)
        }
        if (state.showModelPicker) {
            ModelSheet(state, onPickModel)
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                state = listState,
                reverseLayout = true,
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                if (state.streaming.isNotBlank()) {
                    item(key = "stream") { Bubble(ChatMessage("stream", "assistant", state.streaming), onApproval) }
                }
                items(state.messages.asReversed(), key = { it.id }) { message -> Bubble(message, onApproval) }
            }
            if (state.messages.isEmpty() && state.streaming.isBlank()) {
                EmptyThread(bot)
            }
        }
        if (state.approvalId.isNotBlank() && state.messages.none { it.id == state.approvalId && it.approvalState == "pending" }) {
            ApprovalBar(state.approvalText, { onApproval(state.approvalId, "once") }, { onApproval(state.approvalId, "deny") })
        }
        state.notice?.let { Text(it, color = Danger, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp), fontSize = 13.sp) }
        Composer(
            draft = state.draft,
            placeholder = "Message ${bot.displayName}",
            listening = state.listening,
            sending = state.sending,
            onDraft = onDraft,
            onSend = onSend,
            onStop = onStop,
            onTalk = onTalk,
        )
    }
}

@Composable
private fun FollowLatestMessages(slug: String, messageCount: Int, streaming: String, listState: LazyListState) {
    var seenSlug by remember { mutableStateOf<String?>(null) }
    val loaded = messageCount > 0 || streaming.isNotBlank()
    val streamingOn = streaming.isNotBlank()
    LaunchedEffect(slug, messageCount, streamingOn) {
        val jump = shouldScrollToLatest(seenSlug, slug, loaded)
        val near = isNearLatest(listState.firstVisibleItemIndex)
        val pin = shouldPinToLatest(sameVisit = seenSlug == slug, nearBottom = near, loaded = loaded)
        if (!jump && !pin) return@LaunchedEffect
        val index = latestMessageIndex(messageCount, streamingOn)
        if (index < 0) return@LaunchedEffect
        listState.scrollToItem(index)
        if (jump) seenSlug = slug
    }
}

@Composable
private fun EmptyThread(bot: Bot) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Avatar(bot, large = true)
        Spacer(Modifier.height(12.dp))
        Text(bot.displayName, color = Text, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        Text("What can I help with?", color = TextSoft, fontSize = 15.sp)
    }
}

@Composable
private fun Composer(
    draft: String,
    placeholder: String,
    listening: Boolean,
    sending: Boolean,
    onDraft: (String) -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
    onTalk: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp, top = 4.dp)
            .heightIn(min = 47.dp)
            .clip(Pill)
            .background(Elevated)
            .border(1.dp, Line, Pill)
            .padding(start = 4.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(
            onClick = onTalk,
            modifier = Modifier
                .size(36.dp)
                .clip(CircleShape)
                .background(if (listening) Danger else Color.Transparent)
                .semantics { contentDescription = if (listening) "Stop talking" else "Tap to talk" },
        ) {
            Icon(
                if (listening) Icons.Filled.Stop else Icons.Filled.Mic,
                contentDescription = if (listening) "Stop talking" else "Tap to talk",
                tint = Text,
                modifier = Modifier.size(20.dp),
            )
        }
        BasicTextField(
            value = draft,
            onValueChange = onDraft,
            modifier = Modifier.weight(1f).padding(horizontal = 6.dp, vertical = 4.dp),
            textStyle = TextStyle(color = Text, fontSize = 15.sp, lineHeight = 22.sp),
            cursorBrush = SolidColor(Text),
            maxLines = 5,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onSend = { onSend() }),
            decorationBox = { inner ->
                Box {
                    if (draft.isEmpty()) Text(placeholder, color = TextFaint, fontSize = 15.sp)
                    inner()
                }
            },
        )
        if (sending) {
            IconButton(
                onClick = onStop,
                modifier = Modifier.size(32.dp).clip(CircleShape).background(Text).semantics { contentDescription = "Stop" },
            ) {
                Icon(Icons.Filled.Stop, contentDescription = "Stop", tint = Ink, modifier = Modifier.size(16.dp))
            }
        } else {
            IconButton(
                onClick = onSend,
                modifier = Modifier.size(32.dp).clip(CircleShape).background(Text).semantics { contentDescription = "Send" },
            ) {
                Icon(Icons.Filled.ArrowUpward, contentDescription = "Send", tint = Ink, modifier = Modifier.size(18.dp))
            }
        }
    }
}

@Composable
fun SettingsScreen(
    state: DeskUiState,
    onOpenSettings: (Boolean) -> Unit,
    onVoiceSpeed: (Float) -> Unit,
    onSpeakReplies: (Boolean) -> Unit,
    onForget: () -> Unit,
    onOpenTailscale: () -> Unit,
) {
    Column(Modifier.fillMaxSize().padding(horizontal = 20.dp)) {
        Row(Modifier.height(52.dp), verticalAlignment = Alignment.CenterVertically) {
            QuietIcon({ onOpenSettings(false) }, "Back") {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Text, modifier = Modifier.size(22.dp))
            }
            Text("Settings", color = Text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(8.dp))
        StatusPill(state.status)
        Spacer(Modifier.height(20.dp))
        Label("Voice speed")
        Text("${"%.1f".format(state.voiceSpeed)}×", color = Text, fontSize = 15.sp, fontWeight = FontWeight.Medium)
        Slider(
            value = state.voiceSpeed,
            onValueChange = onVoiceSpeed,
            valueRange = 0.6f..1.6f,
            colors = SliderDefaults.colors(thumbColor = Text, activeTrackColor = Text, inactiveTrackColor = Line),
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Speak replies", color = Text, fontSize = 15.sp, modifier = Modifier.weight(1f))
            Switch(
                checked = state.speakReplies,
                onCheckedChange = onSpeakReplies,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = Ink,
                    checkedTrackColor = Text,
                    uncheckedThumbColor = TextSoft,
                    uncheckedTrackColor = Hover,
                ),
            )
        }
        Spacer(Modifier.height(20.dp))
        Label("App")
        Text("My Bot ${state.version}", color = Text, fontSize = 15.sp, fontWeight = FontWeight.Medium)
        if (state.desktopVersion.isNotBlank()) Text("Laptop ${state.desktopVersion}", color = TextSoft, fontSize = 13.sp)
        Spacer(Modifier.height(20.dp))
        QuietButton("Open Tailscale", onOpenTailscale)
        Spacer(Modifier.height(8.dp))
        TextButton(onClick = onForget) { Text("Forget this laptop", color = Danger) }
    }
}

@Composable
private fun ModelSheet(state: DeskUiState, onPickModel: (String, String, String) -> Unit) {
    val choice = state.modelChoice
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(CardShape)
            .background(Ink)
            .border(1.dp, Text, CardShape)
            .padding(vertical = 8.dp, horizontal = 8.dp),
    ) {
        ModelRow("Auto", selected = choice.mode == "auto") { onPickModel("auto", choice.provider, choice.model) }
        state.modelGroups.filter { it.connected }.forEach { group ->
            Text(group.label, color = Text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
            group.models.forEach { model ->
                val selected = choice.mode == "manual" && choice.provider == group.id && choice.model == model.id
                ModelRow(model.label, selected) { onPickModel("manual", group.id, model.id) }
            }
        }
    }
}

@Composable
private fun ModelRow(label: String, selected: Boolean, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) Ink else Text,
        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
        fontSize = 14.sp,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) Text else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 8.dp),
    )
}

@Composable
private fun Label(text: String) {
    Text(text, color = TextSoft, fontSize = 13.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(bottom = 6.dp))
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text.uppercase(),
        color = TextSoft,
        fontSize = 13.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 0.5.sp,
        modifier = Modifier.padding(start = 16.dp, top = 12.dp, end = 16.dp, bottom = 4.dp),
    )
}

@Composable
private fun Banner(text: String, action: (@Composable () -> Unit)? = null) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(CardShape)
            .background(Elevated)
            .padding(14.dp),
    ) {
        Text(text, color = Text, fontSize = 15.sp, lineHeight = 22.sp)
        if (action != null) {
            Spacer(Modifier.height(10.dp))
            action()
        }
    }
}

@Composable
private fun Pin(bot: Bot, onClick: () -> Unit) {
    Column(
        Modifier.width(88.dp).clip(CardShape).clickable(onClick = onClick).padding(vertical = 8.dp, horizontal = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Avatar(bot, large = true)
        Spacer(Modifier.height(6.dp))
        Text(bot.displayName, color = Text, fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Avatar(bot: Bot, large: Boolean = false) {
    val size = if (large) 60.dp else 32.dp
    val letter = bot.avatar.ifBlank { bot.displayName.take(1) }.uppercase()
    Box(Modifier.size(size).clip(CircleShape).background(Elevated), contentAlignment = Alignment.Center) {
        Text(letter.take(2), color = Text, fontWeight = FontWeight.SemiBold, fontSize = if (large) 22.sp else 14.sp)
    }
}

@Composable
private fun ApprovalBar(text: String, onOnce: () -> Unit, onDeny: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(CardShape)
            .background(Ink)
            .border(1.dp, Text, CardShape)
            .padding(12.dp),
    ) {
        Text(text, color = Text, fontSize = 15.sp, lineHeight = 23.sp)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton("Once", compact = true, onClick = onOnce)
            TextButton(onClick = onDeny) { Text("Deny", color = Danger) }
        }
    }
}

@Composable
private fun Bubble(message: ChatMessage, onApproval: (String, String) -> Unit) {
    val mine = message.role == "user"
    val pending = message.role == "approval" && message.approvalState == "pending"
    val notice = message.role == "status"
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Column(
            Modifier
                .fillMaxWidth(if (mine) 0.86f else 0.92f)
                .clip(BubbleShape)
                .background(
                    when {
                        mine -> BubbleUser
                        notice -> Ink
                        else -> BubbleBot
                    },
                )
                .then(if (notice) Modifier.border(1.dp, Text, BubbleShape) else Modifier)
                .padding(horizontal = 12.dp, vertical = 7.dp),
        ) {
            Text(message.text, color = if (notice) TextSoft else Text, fontSize = 15.sp, lineHeight = 23.sp)
            if (pending) {
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PrimaryButton("Once", compact = true, onClick = { onApproval(message.id, "once") })
                    TextButton(onClick = { onApproval(message.id, "deny") }) { Text("Deny", color = Danger) }
                }
            }
        }
    }
}

@Composable
private fun Field(value: String, onValueChange: (String) -> Unit, label: String, hint: String) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, color = TextSoft, fontSize = 13.sp, fontWeight = FontWeight.Medium)
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            textStyle = TextStyle(color = Text, fontSize = 15.sp),
            cursorBrush = SolidColor(Text),
            modifier = Modifier
                .fillMaxWidth()
                .height(44.dp)
                .clip(CardShape)
                .background(Elevated)
                .border(1.dp, Line, CardShape)
                .padding(horizontal = 12.dp, vertical = 12.dp),
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text(hint, color = TextFaint, fontSize = 15.sp)
                    inner()
                }
            },
        )
    }
}

@Composable
private fun PrimaryButton(label: String, compact: Boolean = false, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(containerColor = Text, contentColor = Ink),
        shape = Pill,
        modifier = if (compact) Modifier.height(36.dp) else Modifier.fillMaxWidth().height(44.dp),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 0.dp),
    ) {
        Text(label, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    }
}

@Composable
private fun QuietButton(label: String, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(containerColor = Elevated, contentColor = Text),
        shape = Pill,
        modifier = Modifier.fillMaxWidth().height(44.dp),
    ) {
        Text(label, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    }
}

@Composable
private fun QuietIcon(onClick: () -> Unit, label: String, content: @Composable () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(40.dp).semantics { contentDescription = label }) {
        content()
    }
}
