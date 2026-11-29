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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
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
            .background(Ink)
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
        LinkStatus.Reconnecting -> Color(0xFFFFC857)
        LinkStatus.Unpaired -> TextSoft
        else -> Danger
    }
    Row(
        modifier
            .clip(RoundedCornerShape(999.dp))
            .background(Elevated)
            .border(1.dp, color.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(8.dp))
        Text(status.label(), color = Text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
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
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text("My Bot", color = Text, fontSize = 28.sp, fontWeight = FontWeight.SemiBold)
        Text("Pair once with your laptop over Tailscale. After that, the app reconnects on its own, even if you are not nearby.", color = TextSoft, fontSize = 16.sp)
        StatusPill(state.status)
        Button(onClick = onScan, colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.Black), modifier = Modifier.fillMaxWidth().height(52.dp)) {
            Text("Scan QR code", fontWeight = FontWeight.SemiBold)
        }
        Text("Or type the address and short code from Settings, Mobile on the laptop.", color = Text, fontSize = 15.sp)
        Field(value = host, onValueChange = { host = it }, label = "Laptop address", hint = "elevation-hfc.tailnet.ts.net:18791")
        Field(value = code, onValueChange = { code = it }, label = "Short code", hint = "K7P3-QD2M")
        Button(
            onClick = { onPair("", host, code) },
            colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color.Black),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) { Text("Pair", fontWeight = FontWeight.SemiBold) }
        state.notice?.let { Text(it, color = Danger, fontSize = 15.sp) }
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
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("My Bot", color = Text, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            StatusPill(state.status)
            IconButton(onClick = { onOpenSettings(true) }, modifier = Modifier.semantics { contentDescription = "Settings" }) {
                Icon(Icons.Filled.Settings, contentDescription = "Settings", tint = Text, modifier = Modifier.size(24.dp))
            }
        }
        if (state.status == LinkStatus.TailscaleOff) {
            Banner("Tailscale is off. Turn it on so this phone can reach your laptop.") {
                Button(onClick = onOpenTailscale, colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.Black)) { Text("Open Tailscale") }
            }
        }
        if (state.status == LinkStatus.LaptopOffline || state.status == LinkStatus.Reconnecting) {
            Banner("Your laptop is not reachable right now. Messages you send will wait and go out when it is back.")
        }
        state.notice?.let { Banner(it) }
        val pinned = state.bots.filter { it.pinned }
        if (pinned.isNotEmpty()) {
            Text("Pinned", color = Text, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                pinned.forEach { bot -> Pin(bot) { onSelect(bot) } }
            }
        }
        Text("Bots", color = Text, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 20.dp, top = 16.dp, end = 20.dp, bottom = 8.dp))
        LazyColumn {
            items(state.bots, key = { it.slug }) { bot ->
                Row(
                    Modifier.fillMaxWidth().clickable { onSelect(bot) }.padding(horizontal = 20.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(bot)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(bot.displayName, color = Text, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                        if (bot.preview.isNotBlank()) Text(bot.preview, color = TextSoft, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (bot.unread > 0) {
                        Box(Modifier.size(22.dp).clip(CircleShape).background(Accent), contentAlignment = Alignment.Center) {
                            Text(bot.unread.toString(), color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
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
    val listState = rememberLazyListState()
    LaunchedEffect(state.messages.size, state.streaming) {
        val last = state.messages.size + if (state.streaming.isNotBlank()) 1 else 0
        if (last > 0) listState.animateScrollToItem(last)
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onSelect(null) }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Text, modifier = Modifier.size(24.dp)) }
            Avatar(bot)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(bot.displayName, color = Text, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                TextButton(
                    onClick = { onOpenModels(!state.showModelPicker) },
                    modifier = Modifier.semantics { contentDescription = "Model" },
                    contentPadding = PaddingValues(0.dp),
                ) {
                    Text(state.modelLabel.ifBlank { "Auto" }, color = Accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            StatusPill(state.status)
        }
        if (state.showModelPicker) {
            ModelSheet(state, onPickModel)
        }
        LazyColumn(Modifier.weight(1f), state = listState, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(state.messages, key = { it.id }) { message -> Bubble(message, onApproval) }
            if (state.streaming.isNotBlank()) item { Bubble(ChatMessage("stream", "assistant", state.streaming), onApproval) }
        }
        if (state.approvalId.isNotBlank() && state.messages.none { it.id == state.approvalId && it.approvalState == "pending" }) {
            ApprovalBar(state.approvalText, { onApproval(state.approvalId, "once") }, { onApproval(state.approvalId, "deny") })
        }
        state.notice?.let { Text(it, color = Danger, modifier = Modifier.padding(horizontal = 16.dp), fontSize = 14.sp) }
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.Bottom) {
            OutlinedTextField(
                value = state.draft,
                onValueChange = onDraft,
                modifier = Modifier.weight(1f),
                placeholder = { Text("Message ${bot.displayName}", color = TextSoft) },
                colors = fieldColors(),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { onSend() }),
            )
            Spacer(Modifier.width(8.dp))
            IconButton(onClick = onTalk, modifier = Modifier.size(48.dp).clip(CircleShape).background(if (state.listening) Danger else Elevated)) {
                Icon(if (state.listening) Icons.Filled.Stop else Icons.Filled.Mic, contentDescription = if (state.listening) "Stop talking" else "Tap to talk", tint = Text, modifier = Modifier.size(24.dp))
            }
            if (state.sending) {
                IconButton(onClick = onStop, modifier = Modifier.size(48.dp).clip(CircleShape).background(Danger)) {
                    Icon(Icons.Filled.Stop, contentDescription = "Stop", tint = Text, modifier = Modifier.size(24.dp))
                }
            } else {
                IconButton(onClick = onSend, modifier = Modifier.size(48.dp).clip(CircleShape).background(Accent)) {
                    Icon(Icons.Filled.Send, contentDescription = "Send", tint = Color.Black, modifier = Modifier.size(24.dp))
                }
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
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onOpenSettings(false) }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Text, modifier = Modifier.size(24.dp)) }
            Text("Settings", color = Text, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(12.dp))
        StatusPill(state.status)
        Spacer(Modifier.height(20.dp))
        Label("Voice speed")
        Text("${"%.1f".format(state.voiceSpeed)}×", color = Text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Slider(
            value = state.voiceSpeed,
            onValueChange = onVoiceSpeed,
            valueRange = 0.6f..1.6f,
            colors = SliderDefaults.colors(thumbColor = Accent, activeTrackColor = Accent),
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Speak replies", color = Text, fontSize = 16.sp, modifier = Modifier.weight(1f))
            Switch(checked = state.speakReplies, onCheckedChange = onSpeakReplies, colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = Accent))
        }
        Spacer(Modifier.height(20.dp))
        Label("App")
        Text("My Bot ${state.version}", color = Text, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        if (state.desktopVersion.isNotBlank()) Text("Laptop ${state.desktopVersion}", color = TextSoft, fontSize = 15.sp)
        Spacer(Modifier.height(20.dp))
        Button(onClick = onOpenTailscale, colors = ButtonDefaults.buttonColors(containerColor = Elevated, contentColor = Text), modifier = Modifier.fillMaxWidth()) { Text("Open Tailscale") }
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
            .clip(RoundedCornerShape(12.dp))
            .background(Elevated)
            .padding(vertical = 6.dp),
    ) {
        TextButton(
            onClick = { onPickModel("auto", choice.provider, choice.model) },
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Auto", color = if (choice.mode == "auto") Accent else Text, fontWeight = FontWeight.SemiBold, modifier = Modifier.fillMaxWidth())
        }
        state.modelGroups.filter { it.connected }.forEach { group ->
            Text(group.label, color = TextSoft, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
            group.models.forEach { model ->
                val selected = choice.mode == "manual" && choice.provider == group.id && choice.model == model.id
                TextButton(
                    onClick = { onPickModel("manual", group.id, model.id) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(model.label, color = if (selected) Accent else Text, modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
private fun Label(text: String) {
    Text(text, color = TextSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 6.dp))
}

@Composable
private fun Banner(text: String, action: (@Composable () -> Unit)? = null) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).clip(RoundedCornerShape(12.dp)).background(Elevated).padding(14.dp)) {
        Text(text, color = Text, fontSize = 15.sp)
        if (action != null) {
            Spacer(Modifier.height(8.dp))
            action()
        }
    }
}

@Composable
private fun Pin(bot: Bot, onClick: () -> Unit) {
    Column(Modifier.width(76.dp).clickable(onClick = onClick), horizontalAlignment = Alignment.CenterHorizontally) {
        Avatar(bot, large = true)
        Spacer(Modifier.height(6.dp))
        Text(bot.displayName, color = Text, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Avatar(bot: Bot, large: Boolean = false) {
    val size = if (large) 56.dp else 36.dp
    val letter = bot.avatar.ifBlank { bot.displayName.take(1) }.uppercase()
    Box(Modifier.size(size).clip(CircleShape).background(Hover), contentAlignment = Alignment.Center) {
        Text(letter.take(2), color = Text, fontWeight = FontWeight.SemiBold, fontSize = if (large) 20.sp else 14.sp)
    }
}

@Composable
private fun ApprovalBar(text: String, onOnce: () -> Unit, onDeny: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).clip(RoundedCornerShape(12.dp)).background(Elevated).padding(12.dp)) {
        Text(text, color = Text, fontSize = 15.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = onOnce, colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.Black)) { Text("Once") }
            TextButton(onClick = onDeny) { Text("Deny", color = Danger) }
        }
    }
}

@Composable
private fun Bubble(message: ChatMessage, onApproval: (String, String) -> Unit) {
    val mine = message.role == "user"
    val pending = message.role == "approval" && message.approvalState == "pending"
    Row(Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) {
        Column(
            Modifier.fillMaxWidth(0.86f).clip(RoundedCornerShape(16.dp)).background(if (mine) Hover else Elevated).padding(12.dp),
        ) {
            Text(message.text, color = Text, fontSize = 16.sp)
            if (pending) {
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { onApproval(message.id, "once") }, colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color.Black)) { Text("Once") }
                    TextButton(onClick = { onApproval(message.id, "deny") }) { Text("Deny", color = Danger) }
                }
            }
        }
    }
}

@Composable
private fun Field(value: String, onValueChange: (String) -> Unit, label: String, hint: String) {
    OutlinedTextField(value, onValueChange, modifier = Modifier.fillMaxWidth(), label = { Text(label) }, placeholder = { Text(hint) }, colors = fieldColors(), singleLine = true)
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Text,
    unfocusedTextColor = Text,
    focusedBorderColor = Accent,
    unfocusedBorderColor = TextSoft,
    focusedLabelColor = Text,
    unfocusedLabelColor = TextSoft,
    cursorColor = Accent,
    focusedPlaceholderColor = TextSoft,
    unfocusedPlaceholderColor = TextSoft,
)
