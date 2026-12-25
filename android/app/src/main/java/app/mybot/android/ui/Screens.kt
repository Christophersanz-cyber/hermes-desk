package app.mybot.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDrawerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.unit.IntOffset
import app.mybot.android.data.UNKNOWN_APPS_DETAIL
import app.mybot.android.data.UNKNOWN_APPS_TITLE
import app.mybot.android.data.UsageMeter
import app.mybot.android.data.updateBannerText
import app.mybot.android.DeskUiState
import org.json.JSONArray
import org.json.JSONObject
import app.mybot.android.data.Bot
import app.mybot.android.data.groupAsBot
import app.mybot.android.data.isGroupSlug
import app.mybot.android.data.PageSummary
import app.mybot.android.data.checklistCounts
import app.mybot.android.data.checklistItems
import app.mybot.android.data.sectionChecklistCount
import app.mybot.android.data.ChatMessage
import app.mybot.android.data.LinkBannerKind
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.formatAttachmentSize
import app.mybot.android.data.label
import app.mybot.android.data.backupBadgeLabel
import app.mybot.android.data.backupComputerNote
import app.mybot.android.data.headerStatusDetail
import app.mybot.android.data.chatLaptopOfflineBanner
import app.mybot.android.data.computerLabel
import app.mybot.android.data.homeLaptopOfflineBanner
import app.mybot.android.data.linkBannerKind
import kotlinx.coroutines.launch

private enum class Screen { Pair, Settings, Chat, Home, Pages, Page, ElevationCommand, ElevationDetail }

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
    onQuestion: (String, String) -> Unit = { _, _ -> },
    onClarify: (String, Map<String, String>) -> Unit = { _, _ -> },
    onSendDraft: (String, String, String, String, String) -> Unit = { _, _, _, _, _ -> },
    onDiscardDraft: (String) -> Unit = {},
    onOpenPage: (String) -> Unit = {},
    onClosePage: () -> Unit = {},
    onOpenBot: (String) -> Unit = {},
    onTalk: () -> Unit,
    onVoiceSpeed: (Float) -> Unit,
    onSpeakReplies: (Boolean) -> Unit,
    onForget: () -> Unit,
    onOpenModels: (Boolean) -> Unit = {},
    onPickModel: (String, String, String) -> Unit = { _, _, _ -> },
    onThemeColors: (String) -> Unit = {},
    onAttachFiles: () -> Unit = {},
    onTakePhoto: () -> Unit = {},
    onRemoveAttachment: (String) -> Unit = {},
    onCheckUpdates: () -> Unit = {},
    onApplyUpdate: () -> Unit = {},
    onDismissUnknownApps: () -> Unit = {},
    onOpenUnknownApps: () -> Unit = {},
    onRetry: () -> Unit = {},
    onCheckPage: (String, Boolean) -> Unit = { _, _ -> },
    onClearPage: () -> Unit = {},
    onOpenPageList: () -> Unit = {},
    onClosePageList: () -> Unit = {},
    onPairBackup: (scanned: String, host: String, code: String) -> Unit = { _, _, _ -> },
    onScanBackup: () -> Unit = {},
    onRemoveBackup: () -> Unit = {},
    onTextsEnabled: (Boolean) -> Unit = {},
    onAllowTexts: () -> Unit = {},
    onNotificationAccess: () -> Unit = {},
    onStopSpeech: () -> Unit = {},
    onElevationWorkspace: (Boolean) -> Unit = {},
    onOpenElevation: () -> Unit = {},
    onCloseElevation: () -> Unit = {},
    onRefreshElevation: () -> Unit = {},
    onElevationSearch: (String) -> Unit = {},
    onOpenElevationEngagement: (String) -> Unit = {},
    onCloseElevationEngagement: () -> Unit = {},
    onRunElevationHalo: () -> Unit = {},
    onReplyElevationQuestion: (String, String) -> Unit = { _, _ -> },
) {
    val screen = when {
        state.status == LinkStatus.Unpaired && state.bots.isEmpty() && state.selected == null && !state.showSettings && !state.showPageList -> Screen.Pair
        state.showSettings -> Screen.Settings
        state.showElevation && state.elevationEngagementId != null -> Screen.ElevationDetail
        state.showElevation -> Screen.ElevationCommand
        state.selected != null -> Screen.Chat
        state.openPage != null && state.selected == null -> Screen.Page
        state.showPageList && state.openPage == null -> Screen.Pages
        else -> Screen.Home
    }
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val scene = LocalPalette.current.scene
    Box(
        Modifier
            .fillMaxSize()
            .background(Ink)
            .then(if (scene.size >= 2) Modifier.background(Brush.verticalGradient(scene)) else Modifier)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        if (screen == Screen.Pair) {
            PairScreen(state, onPair, onScan, onApplyUpdate)
            return@Box
        }
        ModalNavigationDrawer(
            drawerState = drawer,
            gesturesEnabled = screen == Screen.Chat || drawer.isOpen,
            drawerContent = {
                ModalDrawerSheet(drawerContainerColor = Sidebar, drawerContentColor = Fg, modifier = Modifier.width(304.dp)) {
                    BotDrawer(
                        state = state,
                        onSelect = { bot ->
                            scope.launch { drawer.close() }
                            onSelect(bot)
                        },
                        onOpenSettings = {
                            scope.launch { drawer.close() }
                            onOpenSettings(true)
                        },
                        onHome = {
                            scope.launch { drawer.close() }
                            onSelect(null)
                        },
                        onOpenPages = {
                            scope.launch { drawer.close() }
                            onOpenPageList()
                        },
                        onOpenElevation = {
                            scope.launch { drawer.close() }
                            onOpenElevation()
                        },
                    )
                }
            },
        ) {
            if (drawer.isOpen) BackHandler { scope.launch { drawer.close() } }
            AnimatedContent(
                targetState = screen,
                transitionSpec = {
                    val forward = targetState.ordinal < initialState.ordinal
                    (fadeIn(tween(220)) + slideInHorizontally(tween(260)) { if (forward) it / 8 else -it / 8 }) togetherWith
                        (fadeOut(tween(160)) + slideOutHorizontally(tween(260)) { if (forward) -it / 8 else it / 8 })
                },
                label = "screen",
            ) { target ->
                when (target) {
                    Screen.Settings -> {
                        BackHandler { onOpenSettings(false) }
                        SettingsScreen(state, onOpenSettings, onVoiceSpeed, onSpeakReplies, onForget, onOpenTailscale, onThemeColors, onCheckUpdates, onApplyUpdate, onPairBackup, onScanBackup, onRemoveBackup, onTextsEnabled, onAllowTexts, onNotificationAccess, onElevationWorkspace)
                    }
                    Screen.ElevationCommand -> {
                        BackHandler { onCloseElevation() }
                        ElevationCommandScreen(
                            state = state,
                            data = state.elevationCommand,
                            loading = state.elevationLoading,
                            error = state.elevationError,
                            onBack = onCloseElevation,
                            onRefresh = onRefreshElevation,
                            onOpenEngagement = onOpenElevationEngagement,
                            search = state.elevationSearch,
                            onSearch = onElevationSearch,
                            questions = state.elevationQuestions,
                            onReply = onReplyElevationQuestion,
                        )
                    }
                    Screen.ElevationDetail -> {
                        BackHandler { onCloseElevationEngagement() }
                        ElevationDetailScreen(
                            detail = state.elevationDetail,
                            checklist = state.elevationChecklist,
                            documents = state.elevationDocuments,
                            approvals = state.elevationApprovals,
                            questions = state.elevationQuestions,
                            haloText = state.elevationHaloText,
                            haloLoading = state.elevationHaloLoading,
                            loading = state.elevationLoading,
                            error = state.elevationError,
                            onBack = onCloseElevationEngagement,
                            onRunHalo = onRunElevationHalo,
                            onReply = onReplyElevationQuestion,
                        )
                    }
                    Screen.Chat -> {
                        BackHandler { onSelect(null) }
                        ChatScreen(state, onSelect, onDraft, onSend, onStop, onApproval, onTalk, onOpenModels, onPickModel, onOpenDrawer = { scope.launch { drawer.open() } }, onQuestion = onQuestion, onClarify = onClarify, onSendDraft = onSendDraft, onDiscardDraft = onDiscardDraft, onOpenPage = onOpenPage, onClosePage = onClosePage, onOpenBot = onOpenBot, onAttachFiles = onAttachFiles, onTakePhoto = onTakePhoto, onRemoveAttachment = onRemoveAttachment, onApplyUpdate = onApplyUpdate, onRetry = onRetry, onCheckPage = onCheckPage, onClearPage = onClearPage, onStopSpeech = onStopSpeech)
                    }
                    Screen.Pages -> {
                        BackHandler { onClosePageList() }
                        PageListScreen(state.pageList, onOpenPage, onClosePageList)
                    }
                    Screen.Page -> {
                        val open = state.openPage
                        if (open != null) {
                            BackHandler { onClosePage() }
                            PageViewer(open, onClosePage, onCheckPage, onClearPage)
                        }
                    }
                    else -> BotListScreen(state, onSelect, onOpenSettings, onOpenTailscale, onApplyUpdate, onRetry, onOpenPage)
                }
            }
        }
        if (state.showUnknownApps) {
            AlertDialog(
                onDismissRequest = onDismissUnknownApps,
                title = { Text(UNKNOWN_APPS_TITLE, color = Fg, fontWeight = FontWeight.SemiBold) },
                text = { Text(UNKNOWN_APPS_DETAIL, color = Fg, fontSize = 15.sp, lineHeight = 22.sp) },
                confirmButton = {
                    TextButton(onClick = onOpenUnknownApps) { Text("Open settings", color = Fg, fontWeight = FontWeight.SemiBold) }
                },
                dismissButton = {
                    TextButton(onClick = onDismissUnknownApps) { Text("Not now", color = FgSoft, fontWeight = FontWeight.SemiBold) }
                },
                containerColor = Raised,
            )
        }
    }
}

// ---------------------------------------------------------------- shared bits

@Composable
fun StatusPill(status: LinkStatus, modifier: Modifier = Modifier) {
    val color = statusColor(status)
    Row(
        modifier
            .clip(CircleShape)
            .background(Raised)
            .border(1.dp, Line, CircleShape)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(6.dp))
        Text(status.label(), color = FgSoft, fontSize = 12.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun statusColor(status: LinkStatus): Color = when (status) {
    LinkStatus.Connected -> Good
    LinkStatus.Reconnecting -> Warn
    LinkStatus.Unpaired -> FgFaint
    else -> Danger
}

private val avatarTints = listOf(
    0xFF6E8BFF, 0xFF9B7BFF, 0xFFE17BB8, 0xFFFF8A65, 0xFFE0B04E, 0xFF5CC48B, 0xFF4FB8D6, 0xFF8892A6,
)

private val hexColor = Regex("^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")

@Composable
fun Avatar(bot: Bot, size: Dp = 40.dp) {
    val raw = bot.avatar.trim()
    if (bot.slug == "my-bot" && (raw.isBlank() || raw == "M" || raw.equals("halo", ignoreCase = true))) {
        Box(Modifier.size(size))
        return
    }
    val tint = if (hexColor.matches(raw)) {
        val hex = raw.removePrefix("#")
        Color(if (hex.length == 6) (0xFF000000 or hex.toLong(16)) else hex.toLong(16))
    } else {
        Color(avatarTints[Math.floorMod(bot.slug.hashCode(), avatarTints.size)])
    }
    val glyph = when {
        raw.isBlank() || hexColor.matches(raw) || raw.startsWith("data:") -> bot.displayName.take(1)
        else -> raw.take(2)
    }.uppercase().ifBlank { "?" }
    Box(
        Modifier
            .size(size)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(tint, tint.copy(alpha = 0.55f)))),
        contentAlignment = Alignment.Center,
    ) {
        Text(glyph, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = (size.value * 0.4f).sp)
    }
}

@Composable
private fun UnreadDot(count: Int) {
    if (count <= 0) return
    if (count == 1) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(Accent).semantics { contentDescription = "1 unread" })
    } else {
        Box(
            Modifier.clip(CircleShape).background(Accent).padding(horizontal = 7.dp, vertical = 2.dp).semantics { contentDescription = "$count unread" },
            contentAlignment = Alignment.Center,
        ) {
            Text(if (count > 99) "99+" else count.toString(), color = OnAccent, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun BotRow(bot: Bot, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(if (selected) Elevated else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BotRing(bot, 44.dp)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(
                bot.displayName,
                color = Fg,
                fontSize = 16.sp,
                fontWeight = if (bot.unread > 0) FontWeight.Bold else FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val preview = bot.preview.ifBlank { bot.title }.ifBlank { "Start a conversation" }
            Text(
                preview,
                color = if (bot.unread > 0) Fg.copy(alpha = 0.85f) else FgSoft,
                fontSize = 14.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(Modifier.width(8.dp))
        UnreadDot(bot.unread)
    }
}

@Composable
private fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(text.uppercase(), color = FgFaint, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.8.sp, modifier = modifier)
}

@Composable
private fun Banner(text: String, tone: Color? = null, action: (@Composable () -> Unit)? = null) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Raised)
            .border(1.dp, Line, RoundedCornerShape(16.dp))
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(tone ?: Warn))
        Spacer(Modifier.width(10.dp))
        Text(text, color = Fg, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f))
        if (action != null) {
            Spacer(Modifier.width(8.dp))
            action()
        }
    }
}

@Composable
private fun RetryAction(onRetry: () -> Unit) {
    TextButton(
        onClick = onRetry,
        modifier = Modifier.semantics { contentDescription = "Retry" },
        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
    ) {
        Text("Retry", color = Fg, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun UpdateBanner(state: DeskUiState, onApply: () -> Unit) {
    val text = updateBannerText(state.updatePhase, state.updatePercent) ?: return
    Banner(text, tone = Accent) {
        if (state.updatePhase != "downloading") {
            TextButton(
                onClick = onApply,
                modifier = Modifier.semantics { contentDescription = if (state.updatePhase == "ready") "Install update" else "Update available" },
            ) {
                Text(if (state.updatePhase == "ready") "Install" else "Update", color = Fg, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun PillButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null, primary: Boolean = true, enabled: Boolean = true) {
    Button(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(52.dp),
        shape = CircleShape,
        colors = ButtonDefaults.buttonColors(containerColor = if (primary) Fg else Elevated, contentColor = if (primary) Ink else Fg, disabledContainerColor = Hover, disabledContentColor = FgSoft),
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
    }
}

// ---------------------------------------------------------------- pairing

@Composable
fun PairScreen(
    state: DeskUiState,
    onPair: (String, String, String) -> Unit,
    onScan: () -> Unit,
    onApplyUpdate: () -> Unit = {},
) {
    var host by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 24.dp).verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        UpdateBanner(state, onApplyUpdate)
        Spacer(Modifier.height(56.dp))
        AppMark(72.dp)
        Spacer(Modifier.height(20.dp))
        Text("Elevate OS", color = Fg, fontSize = 30.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(
            "Pair once with your laptop over Tailscale. After that the app reconnects on its own, wherever you are.",
            color = FgSoft,
            fontSize = 15.sp,
            lineHeight = 22.sp,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(16.dp))
        StatusPill(state.status)
        Spacer(Modifier.height(32.dp))
        PillButton("Scan QR code", onScan, Modifier.fillMaxWidth(), icon = Icons.Filled.QrCodeScanner)
        Spacer(Modifier.height(24.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f).height(1.dp).background(Line))
            Text("or type it in", color = FgFaint, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 12.dp))
            Box(Modifier.weight(1f).height(1.dp).background(Line))
        }
        Spacer(Modifier.height(8.dp))
        Text("Find these in Settings → Mobile on the laptop.", color = FgSoft, fontSize = 13.sp)
        Spacer(Modifier.height(16.dp))
        Field(value = host, onValueChange = { host = it }, label = "Laptop address", hint = "elevation-hfc.tailnet.ts.net:18791")
        Spacer(Modifier.height(12.dp))
        Field(value = code, onValueChange = { code = it }, label = "Short code", hint = "K7P3-QD2M", caps = true)
        Spacer(Modifier.height(20.dp))
        PillButton("Pair", { onPair("", host, code) }, Modifier.fillMaxWidth(), primary = false)
        state.notice?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, color = Danger, fontSize = 14.sp, textAlign = TextAlign.Center)
        }
        Spacer(Modifier.height(32.dp))
    }
}

/** Elevate OS at the top of the list and the drawer: its halo and the live status (Idle, Listening, Thinking, Speaking). */
@Composable
fun BrandRow(state: DeskUiState, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val live = chatHaloState(state)
    val label = live.label.replaceFirstChar { it.uppercase() }
    val me = state.bots.firstOrNull { it.slug == "my-bot" }
    Row(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 6.dp)
            .semantics { contentDescription = "Elevate OS, $label" }
            .testTag("brand-row"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Halo(if (me != null) botColor(me) else MainBotColor, 40.dp, state = live, level = state.speechLevel)
        Spacer(Modifier.width(12.dp))
        Column {
            Text("Elevate OS", color = Fg, fontSize = 19.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Text(
                label,
                color = if (live == HaloState.Idle) FgSoft else Fg,
                fontSize = 13.sp,
                fontWeight = if (live == HaloState.Idle) FontWeight.Normal else FontWeight.SemiBold,
                modifier = Modifier.testTag("brand-status"),
            )
        }
    }
}

@Composable
fun AppMark(size: Dp) {
    Box(
        Modifier
            .size(size)
            .clip(RoundedCornerShape(size * 0.3f))
            .background(Brush.linearGradient(listOf(Accent, Accent.copy(alpha = 0.45f)))),
        contentAlignment = Alignment.Center,
    ) {
        Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = Color.White, modifier = Modifier.size(size * 0.45f))
    }
}

// ---------------------------------------------------------------- home / drawer

private fun greeting(hour: Int): String = when (hour) {
    in 5..11 -> "Good morning"
    in 12..16 -> "Good afternoon"
    else -> "Good evening"
}

@Composable
fun BotListScreen(
    state: DeskUiState,
    onSelect: (Bot) -> Unit,
    onOpenSettings: (Boolean) -> Unit,
    onOpenTailscale: () -> Unit,
    onApplyUpdate: () -> Unit = {},
    onRetry: () -> Unit = {},
    onOpenPage: (String) -> Unit = {},
) {
    val hour = remember { java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY) }
    val pinned = state.bots.filter { it.pinned }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item(key = "top") {
            Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 8.dp, top = 8.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                BrandRow(state, Modifier.weight(1f)) { state.bots.firstOrNull { it.slug == "my-bot" }?.let(onSelect) }
                StatusPill(state.status)
                IconButton(onClick = { onOpenSettings(true) }, modifier = Modifier.semantics { contentDescription = "Settings" }) {
                    Icon(Icons.Filled.Settings, contentDescription = "Settings", tint = FgSoft, modifier = Modifier.size(22.dp))
                }
            }
        }
        item(key = "hello") {
            val name = state.accountName.trim().substringBefore(' ')
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                Text(if (name.isNotBlank()) "${greeting(hour)}, $name" else greeting(hour), color = Fg, fontSize = 28.sp, fontWeight = FontWeight.SemiBold, lineHeight = 34.sp)
                Text("Which bot do you want to talk to?", color = FgSoft, fontSize = 15.sp, modifier = Modifier.padding(top = 4.dp))
            }
        }
        item(key = "update") { UpdateBanner(state, onApplyUpdate) }
        when (linkBannerKind(state.status)) {
            LinkBannerKind.TailscaleOff -> item(key = "ts") {
                Banner("Tailscale is off. Turn it on so this phone can reach your laptop.", tone = Danger) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        RetryAction(onRetry)
                        TextButton(onClick = onOpenTailscale) { Text("Open", color = Accent, fontWeight = FontWeight.SemiBold) }
                    }
                }
            }
            LinkBannerKind.LaptopOffline -> item(key = "off") {
                Banner(homeLaptopOfflineBanner(state.backupUrl.isNotBlank() && !state.usingBackup)) {
                    RetryAction(onRetry)
                }
            }
            LinkBannerKind.Reconnecting -> item(key = "off") {
                Banner("Reconnecting…") { RetryAction(onRetry) }
            }
            null -> Unit
        }
        backupComputerNote(state.usingBackup, state.backupUrl)?.let { note ->
            item(key = "computer") { Banner(note, tone = Good) }
        }
        state.notice?.let { notice -> item(key = "notice") { Banner(notice, tone = Danger) } }
        if (pinned.isNotEmpty()) {
            item(key = "pinned") {
                SectionLabel("Pinned", Modifier.padding(start = 20.dp, top = 8.dp, bottom = 10.dp))
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    pinned.forEach { bot -> Pin(bot) { onSelect(bot) } }
                }
            }
        }
        if (state.pageList.isNotEmpty()) {
            item(key = "pages-label") { SectionLabel("Pages", Modifier.padding(start = 20.dp, top = 18.dp, bottom = 6.dp)) }
            items(state.pageList, key = { "page-${it.id}" }) { page ->
                PageListRow(page) { onOpenPage(page.id) }
            }
        }
        item(key = "chats") { SectionLabel("Bots", Modifier.padding(start = 20.dp, top = 18.dp, bottom = 6.dp)) }
        // Elevate OS sits at the top (BrandRow), so the Bots list holds the other bots.
        items(state.bots.filter { it.slug != "my-bot" }, key = { it.slug }) { bot -> BotRow(bot, selected = false) { onSelect(bot) } }
        if (state.groups.isNotEmpty()) {
            item(key = "groups-label") { SectionLabel("Groups", Modifier.padding(start = 20.dp, top = 18.dp, bottom = 6.dp).testTag("groups-label")) }
            items(state.groups, key = { "group-row-${it.id}" }) { group ->
                val asBot = groupAsBot(group)
                BotRow(asBot, selected = false) { onSelect(asBot) }
            }
        }
        if (state.bots.isEmpty() && state.status == LinkStatus.Connected) item(key = "empty") {
            Text("No bots were found on the laptop yet.", color = FgSoft, modifier = Modifier.padding(20.dp))
        }
    }
}

@Composable
private fun Pin(bot: Bot, onClick: () -> Unit) {
    Column(
        Modifier.width(76.dp).clip(RoundedCornerShape(16.dp)).clickable(onClick = onClick).padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box {
            BotRing(bot, 56.dp)
            if (bot.unread > 0) Box(Modifier.align(Alignment.TopEnd).size(14.dp).clip(CircleShape).background(Ink).padding(2.dp).clip(CircleShape).background(Accent))
        }
        Spacer(Modifier.height(6.dp))
        Text(bot.displayName, color = Fg, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun BotDrawer(state: DeskUiState, onSelect: (Bot) -> Unit, onOpenSettings: () -> Unit, onHome: () -> Unit = {}, onOpenPages: () -> Unit = {}, onOpenElevation: () -> Unit = {}) {
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 16.dp, top = 20.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            BrandRow(state, Modifier.weight(1f)) { state.bots.firstOrNull { it.slug == "my-bot" }?.let(onSelect) }
            StatusPill(state.status)
        }
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp)
                .clip(RoundedCornerShape(16.dp))
                .clickable(onClick = onHome)
                .padding(horizontal = 12.dp, vertical = 12.dp)
                .semantics { contentDescription = "All chats" },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Home, contentDescription = null, tint = FgSoft, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(14.dp))
            Text("All chats", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.Medium)
        }
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp)
                .clip(RoundedCornerShape(16.dp))
                .clickable(onClick = onOpenPages)
                .padding(horizontal = 12.dp, vertical = 12.dp)
                .semantics { contentDescription = "Pages" }
                .testTag("drawer-pages"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Check, contentDescription = null, tint = FgSoft, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(14.dp))
            Text("Pages", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.Medium)
        }
        if (state.elevationWorkspaceEnabled) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(onClick = onOpenElevation)
                    .padding(horizontal = 12.dp, vertical = 12.dp)
                    .semantics { contentDescription = "Elevation HFC" },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = Accent, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(14.dp))
                Column {
                    Text("Elevation HFC", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    Text("Command Center", color = FgSoft, fontSize = 12.sp)
                }
            }
        }
        SectionLabel("Bots", Modifier.padding(start = 20.dp, top = 8.dp, bottom = 6.dp))
        LazyColumn(Modifier.weight(1f)) {
            items(state.bots.filter { it.slug != "my-bot" }, key = { it.slug }) { bot ->
                BotRow(bot, selected = bot.slug == state.selected?.slug) { onSelect(bot) }
            }
            if (state.groups.isNotEmpty()) {
                item(key = "groups-label") { SectionLabel("Groups", Modifier.padding(start = 20.dp, top = 14.dp, bottom = 6.dp).testTag("drawer-groups-label")) }
                items(state.groups, key = { "group-row-${it.id}" }) { group ->
                    val asBot = groupAsBot(group)
                    BotRow(asBot, selected = asBot.slug == state.selected?.slug) { onSelect(asBot) }
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Line))
        Row(
            Modifier.fillMaxWidth().clickable(onClick = onOpenSettings).padding(horizontal = 20.dp, vertical = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Settings, contentDescription = null, tint = FgSoft, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(14.dp))
            Text("Settings", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            if (state.accountName.isNotBlank()) Text(state.accountName, color = FgFaint, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

// ---------------------------------------------------------------- chat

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
    onOpenDrawer: (() -> Unit)? = null,
    onQuestion: (String, String) -> Unit = { _, _ -> },
    onClarify: (String, Map<String, String>) -> Unit = { _, _ -> },
    onSendDraft: (String, String, String, String, String) -> Unit = { _, _, _, _, _ -> },
    onDiscardDraft: (String) -> Unit = {},
    onOpenPage: (String) -> Unit = {},
    onClosePage: () -> Unit = {},
    onOpenBot: (String) -> Unit = {},
    onAttachFiles: () -> Unit = {},
    onTakePhoto: () -> Unit = {},
    onRemoveAttachment: (String) -> Unit = {},
    onApplyUpdate: () -> Unit = {},
    onRetry: () -> Unit = {},
    onCheckPage: (String, Boolean) -> Unit = { _, _ -> },
    onClearPage: () -> Unit = {},
    onStopSpeech: () -> Unit = {},
) {
    val bot = state.selected ?: return
    // A new list state per bot. Reusing one across bots carried the old scroll position over.
        key(bot.slug) {
        ChatBody(bot, state, onSelect, onDraft, onSend, onStop, onApproval, onTalk, onOpenModels, onPickModel, onOpenDrawer, onQuestion, onClarify, onSendDraft, onDiscardDraft, onOpenPage, onClosePage, onOpenBot, onAttachFiles, onTakePhoto, onRemoveAttachment, onApplyUpdate, onRetry, onCheckPage, onClearPage, onStopSpeech)
    }
}

@Composable
private fun ChatBody(
    bot: Bot,
    state: DeskUiState,
    onSelect: (Bot?) -> Unit,
    onDraft: (String) -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
    onApproval: (String, String) -> Unit,
    onTalk: () -> Unit,
    onOpenModels: (Boolean) -> Unit,
    onPickModel: (String, String, String) -> Unit,
    onOpenDrawer: (() -> Unit)?,
    onQuestion: (String, String) -> Unit,
    onClarify: (String, Map<String, String>) -> Unit,
    onSendDraft: (String, String, String, String, String) -> Unit,
    onDiscardDraft: (String) -> Unit,
    onOpenPage: (String) -> Unit,
    onClosePage: () -> Unit,
    onOpenBot: (String) -> Unit = {},
    onAttachFiles: () -> Unit = {},
    onTakePhoto: () -> Unit = {},
    onRemoveAttachment: (String) -> Unit = {},
    onApplyUpdate: () -> Unit = {},
    onRetry: () -> Unit = {},
    onCheckPage: (String, Boolean) -> Unit = { _, _ -> },
    onClearPage: () -> Unit = {},
    onStopSpeech: () -> Unit = {},
) {
    val rows = remember(state.messages, state.streaming, state.sending, state.activity, state.remote, state.workStart) {
        chatRows(
            state.messages,
            state.streaming,
            state.sending,
            activity = if (state.sending) state.activity else state.remote.text,
            remoteBusy = state.remote.busy,
            startedAt = if (state.sending) state.workStart else state.remote.startedAt,
        )
    }
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val tint = botColor(bot)
    var stick by remember { mutableStateOf(true) }
    var fresh by remember { mutableStateOf(0) }
    val seenCount = remember { intArrayOf(-1) }
    // Only the user's own scrolling decides whether the chat follows new messages.
    LaunchedEffect(listState) {
        snapshotFlow { listState.isScrollInProgress }.collect { scrolling ->
            if (!scrolling) {
                val atLatest = isAtLatest(listState.firstVisibleItemIndex, listState.firstVisibleItemScrollOffset)
                stick = atLatest
                if (atLatest) fresh = 0
            }
        }
    }
    val newestKey = rows.firstOrNull()?.key
    LaunchedEffect(newestKey, rows.size) {
        val previous = seenCount[0]
        val grew = previous >= 0 && rows.size > previous
        if (stick && rows.isNotEmpty()) {
            listState.scrollToItem(0)
            fresh = 0
        } else if (!stick && grew) {
            fresh += rows.size - previous
        }
        seenCount[0] = rows.size
    }
    if (state.openPage != null) BackHandler { onClosePage() }
    Column(Modifier.fillMaxSize()) {
        ChatTopBar(bot, state, onSelect, onOpenModels, onOpenDrawer, onStopSpeech)
        UpdateBanner(state, onApplyUpdate)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (state.openPage != null) {
                PageViewer(state.openPage, onClosePage, onCheckPage, onClearPage)
            } else if (rows.isEmpty()) {
                EmptyChat(bot, chatHaloState(state), state.speechLevel)
            } else {
                LazyColumn(
                    Modifier.fillMaxSize().testTag("chat-list"),
                    state = listState,
                    reverseLayout = true,
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.Bottom),
                ) {
                    items(rows, key = { it.key }, contentType = { it::class }) { row ->
                        Box(Modifier.animateItem(fadeInSpec = tween(220), fadeOutSpec = null)) {
                            when (row) {
                                is ChatRow.Message -> MessageRow(row.message, onApproval, onQuestion, onClarify, onSendDraft, onDiscardDraft, onOpenPage, onOpenBot, tint = tint)
                                is ChatRow.Streaming -> AssistantText(row.text, showActions = false, tint = tint)
                                is ChatRow.Live -> ShimmerStatus(row.text, startedAt = row.startedAt)
                                is ChatRow.Steps -> StepsLine(row)
                            }
                        }
                    }
                }
            }
            val showJump = state.openPage == null && !stick && rows.isNotEmpty()
            androidx.compose.animation.AnimatedVisibility(
                visible = showJump,
                enter = fadeIn() + scaleIn(),
                exit = fadeOut() + scaleOut(),
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp),
            ) {
                Box(contentAlignment = Alignment.TopEnd) {
                    Box(
                        Modifier
                            .padding(top = 8.dp, end = 4.dp)
                            .size(48.dp)
                            .shadow(8.dp, CircleShape)
                            .clip(CircleShape)
                            .background(Fg)
                            .border(2.dp, Fg, CircleShape)
                            .clickable {
                                stick = true
                                fresh = 0
                                scope.launch { listState.animateScrollToItem(0) }
                            }
                            .semantics { contentDescription = "Jump to latest" },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Filled.ArrowDownward, contentDescription = null, tint = Ink, modifier = Modifier.size(26.dp))
                    }
                    if (fresh > 0) {
                        Box(
                            Modifier
                                .align(Alignment.TopEnd)
                                .heightIn(min = 22.dp)
                                .widthIn(min = 22.dp)
                                .clip(CircleShape)
                                .background(Accent)
                                .border(2.dp, Ink, CircleShape)
                                .padding(horizontal = 5.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(if (fresh > 9) "9+" else "$fresh", color = OnAccent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
        if (state.approvalId.isNotBlank() && state.messages.none { it.id == state.approvalId && it.approvalState == "pending" }) {
            ApprovalCard(state.approvalText, "pending", { onApproval(state.approvalId, "once") }, { onApproval(state.approvalId, "deny") }, Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        }
        when (linkBannerKind(state.status)) {
            LinkBannerKind.TailscaleOff -> Banner("Tailscale is off. Messages will wait and send when the laptop is reachable.", tone = Danger) {
                RetryAction(onRetry)
            }
            LinkBannerKind.LaptopOffline -> Banner(chatLaptopOfflineBanner(state.backupUrl.isNotBlank() && !state.usingBackup)) {
                RetryAction(onRetry)
            }
            LinkBannerKind.Reconnecting -> Banner("Reconnecting…") { RetryAction(onRetry) }
            null -> Unit
        }
        // Which computer answers is in the header now (a "Backup" label beside the dot).
        state.notice?.let { Banner(it, tone = Danger) }
        if (state.speaking && state.openPage == null) {
            // The big halo is the stop control while the bot talks. No label, no button.
            Box(Modifier.fillMaxWidth().padding(vertical = 22.dp), contentAlignment = Alignment.Center) {
                Halo(
                    botColor(bot), 64.dp, state = HaloState.Speaking, level = state.speechLevel,
                    tag = "halo-stop", description = "Stop speaking", onClick = onStopSpeech,
                )
            }
        }
        if (state.openPage == null) {
            Composer(bot, state, onDraft, onSend, onStop, onTalk, onAttachFiles, onTakePhoto, onRemoveAttachment)
        }
    }
    if (state.showModelPicker) ModelSheet(state, onPickModel, onDismiss = { onOpenModels(false) })
}

@Composable
private fun ChatTopBar(bot: Bot, state: DeskUiState, onSelect: (Bot?) -> Unit, onOpenModels: (Boolean) -> Unit, onOpenDrawer: (() -> Unit)?, onStopSpeech: () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().height(60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (onOpenDrawer != null) {
            IconButton(onClick = onOpenDrawer) { Icon(Icons.Filled.Menu, contentDescription = "Chats", tint = Fg, modifier = Modifier.size(24.dp)) }
        } else {
            IconButton(onClick = { onSelect(null) }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Fg, modifier = Modifier.size(24.dp)) }
        }
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            // Tapping the halo stops speech, but only while the bot is really speaking.
            if (state.speaking) {
                Halo(botColor(bot), 32.dp, state = chatHaloState(state), level = state.speechLevel, tag = "halo-stop-top", description = "Stop speaking", onClick = onStopSpeech)
            } else {
                Halo(botColor(bot), 32.dp, state = chatHaloState(state))
            }
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f, fill = false).widthIn(max = 140.dp)) {
                Text(bot.displayName, color = Fg, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (bot.title.isNotBlank()) {
                    Text(bot.title, color = FgSoft, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("chat-subtitle"))
                }
            }
            Spacer(Modifier.width(8.dp))
            if (!isGroupSlug(bot.slug)) BrainChip(state.modelLabel.ifBlank { "Auto" }) { onOpenModels(!state.showModelPicker) }
        }
        HeaderStatus(state)
    }
}

/**
 * The status dot at the right of the chat header. While the backup computer answers, a small
 * "Backup" label sits beside it. Tapping shows the full line, which used to be a card above the
 * message box.
 */
@Composable
private fun HeaderStatus(state: DeskUiState) {
    var open by remember { mutableStateOf(false) }
    val badge = backupBadgeLabel(state.usingBackup, state.backupUrl)
    val detail = headerStatusDetail(state.status, state.usingBackup, state.backupUrl)
    Box {
        Row(
            Modifier
                .heightIn(min = 48.dp)
                .widthIn(min = 48.dp)
                .clip(CircleShape)
                .clickable { open = true }
                .padding(horizontal = if (badge != null) 10.dp else 0.dp)
                .testTag("header-status")
                .semantics { contentDescription = detail },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Box(Modifier.size(9.dp).clip(CircleShape).background(statusColor(state.status)))
            if (badge != null) {
                Spacer(Modifier.width(6.dp))
                Text(badge, color = FgSoft, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            Text(
                detail,
                color = Fg,
                fontSize = 14.sp,
                lineHeight = 20.sp,
                modifier = Modifier.widthIn(max = 280.dp).padding(horizontal = 16.dp, vertical = 10.dp).testTag("header-status-detail"),
            )
        }
    }
}

@Composable
private fun BrainChip(label: String, onClick: () -> Unit) {
    Row(
        Modifier
            .clip(CircleShape)
            .background(Raised)
            .border(1.dp, Line, CircleShape)
            .clickable(onClick = onClick)
            .semantics { contentDescription = "Model" }
            .padding(start = 9.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = Accent, modifier = Modifier.size(13.dp))
        Spacer(Modifier.width(5.dp))
        Text(label, color = Fg, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 110.dp))
        Icon(Icons.Filled.ExpandMore, contentDescription = null, tint = FgSoft, modifier = Modifier.size(16.dp))
    }
}

/** The halo's motion for the open chat: listening, a reply streaming in, or waiting for one. */
fun chatHaloState(state: DeskUiState): HaloState =
    haloStateFor(listening = state.listening, speaking = state.speaking, sending = state.sending || state.remote.busy, streaming = state.streaming)

@Composable
private fun EmptyChat(bot: Bot, haloState: HaloState = HaloState.Idle, level: Float = 0f) {
    Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Halo(botColor(bot), 120.dp, state = haloState, level = level)
        Spacer(Modifier.height(24.dp))
        Text(bot.displayName, color = Fg, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(4.dp))
        Text("What can I help with?", color = Fg, fontSize = 16.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text("Chats sync with Elevate OS on your laptop.", color = FgSoft, fontSize = 14.sp, textAlign = TextAlign.Center)
    }
}

@Composable
private fun MessageRow(
    message: ChatMessage,
    onApproval: (String, String) -> Unit,
    onQuestion: (String, String) -> Unit = { _, _ -> },
    onClarify: (String, Map<String, String>) -> Unit = { _, _ -> },
    onSendDraft: (String, String, String, String, String) -> Unit = { _, _, _, _, _ -> },
    onDiscardDraft: (String) -> Unit = {},
    onOpenPage: (String) -> Unit = {},
    onOpenBot: (String) -> Unit = {},
    tint: Color? = null,
) {
    when (message.role) {
        "user" -> UserBubble(message)
        "approval" -> ApprovalCard(
            message.text,
            message.approvalState ?: "pending",
            { onApproval(message.id, "once") },
            { onApproval(message.id, "deny") },
        )
        "tool" -> ToolLine(message.text)
        "status" -> if (message.fallback) FallbackNote(message.text)
            else Text(message.text, color = Danger, fontSize = 14.sp, modifier = Modifier.fillMaxWidth())
        else -> Column(Modifier.fillMaxWidth()) {
            // In a group, each reply wears its writer's colour and name (the same look as the laptop).
            val speaker = message.speaker
            val replyTint = if (speaker != null) botColor(speaker.slug, speaker.color) else tint
            if (speaker != null) {
                Row(Modifier.padding(start = 4.dp, bottom = 4.dp).testTag("speaker-label"), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(replyTint ?: Accent))
                    Spacer(Modifier.width(6.dp))
                    Text(speaker.displayName, color = Fg, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (message.clarify?.state != "pending" && message.text.isNotBlank()) AssistantText(message.text, tint = replyTint)
            ReplyAttachments(message.id, message.attachments)
            message.page?.let { PageCard(it.title) { onOpenPage(it.id) } }
            message.bot?.let { NewBotCard(it.displayName) { onOpenBot(it.slug) } }
            message.clarify?.let { if (it.state == "pending") ClarifyCard(message.id, it, onClarify) }
            message.question?.let { if (message.clarify == null && it.options.isNotEmpty()) QuestionOptions(message.id, it, onQuestion) }
            message.draft?.let { DraftCard(message.id, it, onSendDraft, onDiscardDraft) }
            WorkedStamp(message.worked)
        }
    }
}

/** "Worked for 34s" under a finished reply, from the timestamps the laptop saved with it. */
@Composable
fun WorkedStamp(worked: app.mybot.android.data.WorkedSpan?) {
    val label = app.mybot.android.data.workedLabel(worked) ?: return
    Text(label, color = FgFaint, fontSize = 12.sp, modifier = Modifier.padding(top = 2.dp).testTag("worked-stamp"))
}

/** A ticking m:ss counter from the real start the laptop reported; nothing until it is known. */
@Composable
fun ElapsedTimer(startedAt: String?, nowMs: Long? = null) {
    if (startedAt.isNullOrBlank()) return
    var now by remember(startedAt) { mutableStateOf(nowMs ?: System.currentTimeMillis()) }
    if (nowMs == null) {
        LaunchedEffect(startedAt) {
            while (true) {
                now = System.currentTimeMillis()
                kotlinx.coroutines.delay(1_000)
            }
        }
    }
    val ms = app.mybot.android.data.spanMs(startedAt, nowMs ?: now) ?: return
    val label = app.mybot.android.data.formatElapsed(ms)
    Text(
        label,
        color = FgFaint,
        fontSize = 12.sp,
        style = androidx.compose.ui.text.TextStyle(fontFeatureSettings = "tnum"),
        modifier = Modifier.testTag("live-elapsed").semantics { contentDescription = "Working for $label" },
    )
}

@Composable
private fun UserBubble(message: ChatMessage) {
    val showText = message.text.isNotBlank() && !(message.text == "(attachment)" && message.attachments.isNotEmpty())
    if (!showText && message.attachments.isEmpty()) return
    val palette = LocalPalette.current
    val shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomStart = 20.dp, bottomEnd = 6.dp)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        Column(
            Modifier
                .widthIn(max = 300.dp)
                .clip(shape)
                .background(userBubbleFill(palette))
                .border(1.dp, userBubbleEdge(palette), shape)
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (showText) {
                Text(message.text, color = Fg, fontSize = 16.sp, lineHeight = 23.sp)
            }
            message.attachments.forEach { file -> AttachmentChip(file.name, file.bytes) }
        }
    }
}

@Composable
private fun AttachmentChip(name: String, bytes: Long, onRemove: (() -> Unit)? = null) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(Elevated)
            .border(1.dp, Line, RoundedCornerShape(14.dp))
            .padding(start = 12.dp, end = if (onRemove == null) 12.dp else 4.dp, top = 6.dp, bottom = 6.dp)
            .testTag("attachment-chip")
            .semantics { contentDescription = "$name, ${formatAttachmentSize(bytes)}" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(name, color = Fg, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(formatAttachmentSize(bytes), color = FgSoft, fontSize = 12.sp)
        }
        if (onRemove != null) {
            IconButton(onClick = onRemove, modifier = Modifier.size(36.dp)) {
                Icon(Icons.Filled.Close, contentDescription = "Remove $name", tint = Fg, modifier = Modifier.size(18.dp))
            }
        }
    }
}

@Composable
private fun AssistantText(text: String, showActions: Boolean = true, tint: Color? = null) {
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        if (tint != null) {
            // The reply sits in a bubble tinted with the bot's colour (same mix as the laptop).
            val palette = LocalPalette.current
            val edge = botBubbleEdge(tint, palette)
            val shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomEnd = 20.dp, bottomStart = 6.dp)
            Box(
                Modifier
                    .clip(shape)
                    .background(botBubbleFill(tint, palette))
                    .drawBehind { drawRect(edge, topLeft = Offset.Zero, size = Size(3.dp.toPx(), size.height)) }
                    .border(1.dp, edge, shape)
                    .padding(start = 16.dp, end = 14.dp, top = 10.dp, bottom = 10.dp)
                    .testTag("bot-bubble"),
            ) {
                MarkdownText(text, linkColor = mixColor(palette.link, palette.fg, 0.7f))
            }
        } else {
            MarkdownText(text)
        }
        if (showActions && text.isNotBlank()) {
            Spacer(Modifier.height(6.dp))
            Row {
                Box(
                    Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .clickable {
                            clipboard.setText(AnnotatedString(text))
                            copied = true
                        }
                        .semantics { contentDescription = "Copy reply" },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(if (copied) Icons.Filled.Check else Icons.Filled.ContentCopy, contentDescription = null, tint = FgFaint, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

/**
 * A run of tool steps as one quiet line ("Working on terminal." while it runs, "Used
 * image_generate, vision_analyze and terminal" after). Tap to list every step.
 */
@Composable
private fun StepsLine(row: ChatRow.Steps) {
    var expanded by remember { mutableStateOf(false) }
    val label = stepsLabel(row.names, row.active)
    val unique = row.names.distinct()
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .clickable(enabled = unique.size > 1) { expanded = !expanded }
            .padding(vertical = 4.dp)
            .testTag("steps-line")
            .semantics { contentDescription = label },
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Build, contentDescription = null, tint = FgFaint, modifier = Modifier.size(13.dp))
            Spacer(Modifier.width(8.dp))
            Text(label, color = FgSoft, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (unique.size > 1) {
                Icon(Icons.Filled.ExpandMore, contentDescription = null, tint = FgFaint, modifier = Modifier.size(16.dp).alpha(if (expanded) 0.5f else 1f))
            }
        }
        if (expanded) {
            unique.forEach { name ->
                Text(name, color = FgSoft, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 21.dp, top = 4.dp))
            }
        }
    }
}

@Composable
private fun ToolLine(text: String) {
    Row(
        Modifier.clip(CircleShape).background(Raised).padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.Build, contentDescription = null, tint = FgFaint, modifier = Modifier.size(13.dp))
        Spacer(Modifier.width(6.dp))
        Text(text.ifBlank { "Used a tool" }, color = FgSoft, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * The live status line: the latest step the brain really reported (or "Thinking…"), with a light
 * sweep moving left to right across the text. Colours follow the theme (Elevate OS or Match desktop).
 * With animations turned off on the phone, the text is drawn plain.
 */
@Composable
fun ShimmerStatus(text: String, modifier: Modifier = Modifier, startedAt: String? = null) {
    Row(modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        ShimmerText(text, Modifier.weight(1f, fill = false))
        if (!startedAt.isNullOrBlank()) {
            Spacer(Modifier.width(10.dp))
            ElapsedTimer(startedAt)
        }
    }
}

@Composable
private fun ShimmerText(text: String, modifier: Modifier = Modifier) {
    val base = FgSoft
    val shine = Fg
    val context = androidx.compose.ui.platform.LocalContext.current
    val animate = remember(context) { shimmerAnimates(context) }
    val transition = rememberInfiniteTransition(label = "shimmer")
    val progress by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1_800, easing = androidx.compose.animation.core.LinearEasing), RepeatMode.Restart),
        label = "sweep",
    )
    var width by remember { mutableStateOf(0f) }
    val style = if (animate && width > 0f) {
        val band = width * 0.35f
        val x = -band + (width + band * 2) * progress
        androidx.compose.ui.text.TextStyle(
            brush = androidx.compose.ui.graphics.Brush.linearGradient(
                colorStops = arrayOf(0f to base, 0.5f to shine, 1f to base),
                start = androidx.compose.ui.geometry.Offset(x - band, 0f),
                end = androidx.compose.ui.geometry.Offset(x + band, 0f),
                tileMode = androidx.compose.ui.graphics.TileMode.Clamp,
            ),
        )
    } else androidx.compose.ui.text.TextStyle(color = base)
    Text(
        text,
        style = style,
        fontSize = 14.sp,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier
            .testTag("live-status")
            .semantics { contentDescription = text }
            .onSizeChanged { width = it.width.toFloat() },
    )
}

/** False when the phone's "Remove animations" (animator scale 0) is on. */
fun shimmerAnimates(context: android.content.Context): Boolean = runCatching {
    android.provider.Settings.Global.getFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
}.getOrDefault(true)

@Composable
private fun PageCard(title: String, onOpen: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(18.dp)).padding(14.dp).testTag("page-card"),
    ) {
        Text("Page", color = FgSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        Text(title, color = Fg, fontSize = 15.sp)
        Spacer(Modifier.height(10.dp))
        Button(onClick = onOpen, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = Fg, contentColor = Ink)) { Text("Open", fontWeight = FontWeight.SemiBold) }
    }
}

/** A bot Elevate OS just created from this chat. */
@Composable
private fun NewBotCard(name: String, onOpen: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(18.dp)).padding(14.dp).testTag("new-bot-card"),
    ) {
        Text("New bot", color = FgSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        Text(name, color = Fg, fontSize = 15.sp)
        Spacer(Modifier.height(10.dp))
        Button(onClick = onOpen, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = Fg, contentColor = Ink)) { Text("Open bot", fontWeight = FontWeight.SemiBold) }
    }
}

@Composable
private fun QuestionOptions(id: String, question: app.mybot.android.data.QuestionPrompt, onPick: (String, String) -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(18.dp)).padding(14.dp).testTag("question-card"),
    ) {
        Text(question.prompt, color = Fg, fontSize = 15.sp)
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            question.options.forEach { option ->
                val picked = question.picked == option
                Button(
                    onClick = { if (question.picked.isBlank()) onPick(id, option) },
                    enabled = question.picked.isBlank(),
                    shape = CircleShape,
                    colors = ButtonDefaults.buttonColors(containerColor = if (picked) Fg else Raised, contentColor = if (picked) Ink else Fg),
                ) { Text(option, fontWeight = FontWeight.SemiBold) }
            }
        }
    }
}

@Composable
private fun ClarifyCard(id: String, clarify: app.mybot.android.data.ClarifyState, onSend: (String, Map<String, String>) -> Unit) {
    val drafts = remember(id) { mutableStateOf(clarify.questions.associate { it.qid to "" }.toMutableMap()) }
    val questions = clarify.questions.ifEmpty { listOf(app.mybot.android.data.ClarifyQuestion("q0", "Hermes has a question.")) }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(18.dp)).padding(14.dp).testTag("clarify-card"),
    ) {
        questions.forEach { item ->
            Text(item.question, color = Fg, fontSize = 15.sp)
            if (item.choices.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    item.choices.forEach { choice ->
                        OutlinedButton(onClick = { drafts.value = drafts.value.toMutableMap().also { it[item.qid] = choice } }, shape = CircleShape) { Text(choice) }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            BasicTextField(
                value = drafts.value[item.qid].orEmpty(),
                onValueChange = { next -> drafts.value = drafts.value.toMutableMap().also { it[item.qid] = next } },
                textStyle = TextStyle(color = Fg, fontSize = 16.sp),
                modifier = Modifier.fillMaxWidth().border(1.dp, Line, RoundedCornerShape(12.dp)).padding(10.dp).semantics { contentDescription = "Answer: ${item.question}" },
            )
            Spacer(Modifier.height(10.dp))
        }
        Button(
            onClick = { onSend(id, drafts.value.filterValues { it.isNotBlank() }) },
            shape = CircleShape,
            colors = ButtonDefaults.buttonColors(containerColor = Fg, contentColor = Ink),
        ) { Text("Send answer", fontWeight = FontWeight.SemiBold) }
    }
}

@Composable
private fun DraftCard(
    id: String,
    draft: app.mybot.android.data.OutgoingDraft,
    onSend: (String, String, String, String, String) -> Unit,
    onDiscard: (String) -> Unit,
) {
    if (draft.state != "pending") {
        Text(if (draft.state == "sent") "Sent" else "Discarded", color = FgSoft, fontSize = 13.sp)
        return
    }
    var recipients by remember(id) { mutableStateOf(draft.recipients) }
    var subject by remember(id) { mutableStateOf(draft.subject) }
    var body by remember(id) { mutableStateOf(draft.body) }
    var from by remember(id) { mutableStateOf(draft.from) }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(18.dp)).padding(14.dp).testTag("draft-card"),
    ) {
        Text("Draft", color = FgSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(8.dp))
        if (draft.channel == "resend" || from.isNotBlank()) {
            Text("From", color = FgSoft, fontSize = 12.sp)
            BasicTextField(value = from, onValueChange = { from = it }, textStyle = TextStyle(color = Fg, fontSize = 15.sp), modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).semantics { contentDescription = "Draft from" })
        }
        Text("To", color = FgSoft, fontSize = 12.sp)
        BasicTextField(value = recipients, onValueChange = { recipients = it }, textStyle = TextStyle(color = Fg, fontSize = 15.sp), modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).semantics { contentDescription = "Draft recipients" })
        Text("Subject", color = FgSoft, fontSize = 12.sp)
        BasicTextField(value = subject, onValueChange = { subject = it }, textStyle = TextStyle(color = Fg, fontSize = 15.sp), modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp).semantics { contentDescription = "Draft subject" })
        Text("Message", color = FgSoft, fontSize = 12.sp)
        BasicTextField(value = body, onValueChange = { body = it }, textStyle = TextStyle(color = Fg, fontSize = 15.sp), modifier = Modifier.fillMaxWidth().height(96.dp).semantics { contentDescription = "Draft message" })
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { onSend(id, recipients, subject, body, from) }, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = Fg, contentColor = Ink)) { Text("Send", fontWeight = FontWeight.SemiBold) }
            OutlinedButton(onClick = { onDiscard(id) }, shape = CircleShape) { Text("Discard") }
        }
    }
}

@Composable
private fun PageListScreen(pages: List<PageSummary>, onOpen: (String) -> Unit, onClose: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Ink)) {
        TextButton(onClick = onClose) { Text("Back", color = Fg) }
        Text("Pages", color = Fg, fontSize = 28.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
        LazyColumn(Modifier.fillMaxSize()) {
            items(pages, key = { it.id }) { page -> PageListRow(page) { onOpen(page.id) } }
            if (pages.isEmpty()) {
                item { Text("No pages yet. Ask for a checklist and it will show up here.", color = FgSoft, modifier = Modifier.padding(20.dp)) }
            }
        }
    }
}

@Composable
private fun PageListRow(page: PageSummary, onOpen: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = 20.dp, vertical = 14.dp).testTag("page-row-${page.id}"),
    ) {
        Text(page.title.ifBlank { "Page" }, color = Fg, fontSize = 16.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun PageViewer(
    page: app.mybot.android.data.PageView,
    onClose: () -> Unit,
    onCheck: (String, Boolean) -> Unit = { _, _ -> },
    onClear: () -> Unit = {},
) {
    var confirmClear by remember { mutableStateOf(false) }
    val counts = checklistCounts(page)
    Column(
        Modifier.fillMaxSize().background(Sidebar).padding(horizontal = 20.dp, vertical = 8.dp).verticalScroll(rememberScrollState()).testTag("page-view"),
    ) {
        TextButton(onClick = onClose) { Text("Back to chat") }
        Text("PAGE", color = FgSoft, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
        Spacer(Modifier.height(6.dp))
        Text(page.title, color = Fg, fontSize = 28.sp, fontWeight = FontWeight.SemiBold)
        if (counts.second > 0) {
            Spacer(Modifier.height(12.dp))
            Text("${counts.first} of ${counts.second} done", color = Fg, fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("page-progress"))
            Spacer(Modifier.height(8.dp))
            LinearProgressIndicator(
                progress = { counts.first.toFloat() / counts.second.coerceAtLeast(1) },
                modifier = Modifier.fillMaxWidth().height(8.dp),
                color = Accent,
                trackColor = Hover,
                strokeCap = StrokeCap.Round,
                gapSize = 0.dp,
                drawStopIndicator = {},
            )
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = { confirmClear = true }) { Text("Clear ticks", color = Fg) }
        }
        Spacer(Modifier.height(16.dp))
        if (confirmClear) {
            AlertDialog(
                onDismissRequest = { confirmClear = false },
                title = { Text("Clear all ticks?", color = Fg, fontWeight = FontWeight.SemiBold) },
                text = { Text("Every item on this page goes back to unchecked.", color = Fg) },
                confirmButton = { TextButton(onClick = { confirmClear = false; onClear() }) { Text("Clear", color = Danger, fontWeight = FontWeight.SemiBold) } },
                dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Cancel", color = Fg) } },
            )
        }
        if (page.sections.isEmpty()) {
            AssistantText(page.body, showActions = false)
        } else {
            page.sections.forEach { section ->
                when (section.optString("type")) {
                    "table" -> {
                        val columns = section.optJSONArray("columns")
                        val rows = section.optJSONArray("rows")
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(16.dp)).padding(16.dp)) {
                            Text(section.optString("caption").ifBlank { "Table" }, color = FgSoft, fontSize = 13.sp)
                            if (columns != null) {
                                Row { (0 until columns.length()).forEach { Text(columns.optString(it), color = Fg, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(4.dp)) } }
                            }
                            if (rows != null) {
                                (0 until rows.length()).forEach { r ->
                                    val row = rows.optJSONArray(r)
                                    Row { (0 until (row?.length() ?: 0)).forEach { c -> Text(row!!.optString(c), color = Fg, modifier = Modifier.padding(4.dp)) } }
                                }
                            }
                        }
                    }
                    "chart" -> Text(section.optString("title").ifBlank { "Chart" } + ": " + (section.optJSONArray("labels")?.let { (0 until it.length()).joinToString { i -> it.optString(i) } } ?: ""), color = Fg)
                    "checklist" -> {
                        val group = sectionChecklistCount(section)
                        if (section.optString("title").isNotBlank() || group.second > 0) {
                            Text(
                                section.optString("title").ifBlank { "Checklist" } + "  ${group.first} of ${group.second}",
                                color = Fg,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        checklistItems(section).forEach { (id, text, done) ->
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 48.dp)
                                    .clickable { onCheck(id, !done) }
                                    .testTag("page-check-$id")
                                    .semantics { contentDescription = text },
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = done,
                                    onCheckedChange = { onCheck(id, it) },
                                    colors = CheckboxDefaults.colors(checkedColor = Accent, uncheckedColor = Fg, checkmarkColor = Ink),
                                )
                                Text(
                                    text,
                                    color = Fg,
                                    fontSize = 16.sp,
                                    textDecoration = if (done) TextDecoration.LineThrough else null,
                                )
                            }
                        }
                    }
                    "callout" -> Text(
                        section.optString("body"),
                        color = Fg,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(16.dp)).padding(16.dp),
                    )
                    "stat" -> {
                        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Raised).border(1.dp, Line, RoundedCornerShape(16.dp)).padding(16.dp)) {
                            Text(section.optString("value"), color = Fg, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
                            Text(section.optString("label"), color = FgSoft, fontSize = 13.sp)
                        }
                    }
                    else -> AssistantText(section.optString("body"), showActions = false)
                }
                Spacer(Modifier.height(12.dp))
            }
        }
    }
}

@Composable
private fun ApprovalCard(text: String, approvalState: String, onOnce: () -> Unit, onDeny: () -> Unit, modifier: Modifier = Modifier) {
    val pending = approvalState == "pending"
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Raised)
            .border(1.dp, if (pending) Warn.copy(alpha = 0.6f) else Line, RoundedCornerShape(18.dp))
            .padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Shield, contentDescription = null, tint = if (pending) Warn else FgFaint, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Text(
                when (approvalState) { "pending" -> "Needs your OK"; "once" -> "Allowed once"; else -> "Denied" },
                color = if (pending) Warn else FgSoft,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(text, color = Fg, fontSize = 15.sp, lineHeight = 22.sp)
        if (pending) {
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = onOnce, shape = CircleShape, colors = ButtonDefaults.buttonColors(containerColor = Fg, contentColor = Ink)) { Text("Once", fontWeight = FontWeight.SemiBold) }
                OutlinedButton(onClick = onDeny, shape = CircleShape) { Text("Deny", color = Danger, fontWeight = FontWeight.SemiBold) }
            }
        }
    }
}

@Composable
private fun Composer(
    bot: Bot,
    state: DeskUiState,
    onDraft: (String) -> Unit,
    onSend: () -> Unit,
    onStop: () -> Unit,
    onTalk: () -> Unit,
    onAttachFiles: () -> Unit,
    onTakePhoto: () -> Unit,
    onRemoveAttachment: (String) -> Unit,
) {
    val canSend = state.draft.isNotBlank() || state.pending.isNotEmpty()
    var attachMenu by remember { mutableStateOf(false) }
    Column(
        Modifier
            .fillMaxWidth()
            .padding(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 10.dp)
            .clip(RoundedCornerShape(28.dp))
            .background(Raised)
            .border(1.dp, Line, RoundedCornerShape(28.dp))
            .padding(start = 18.dp, end = 8.dp, top = 6.dp, bottom = 8.dp),
    ) {
        if (state.pending.isNotEmpty()) {
            Column(Modifier.fillMaxWidth().padding(top = 8.dp, end = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                state.pending.forEach { file ->
                    AttachmentChip(file.name, file.bytes) { onRemoveAttachment(file.id) }
                }
            }
        }
        BasicTextField(
            value = state.draft,
            onValueChange = onDraft,
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 4.dp, end = 10.dp).semantics { contentDescription = "Message" },
            textStyle = TextStyle(color = Fg, fontSize = 16.sp, lineHeight = 23.sp),
            cursorBrush = SolidColor(Accent),
            maxLines = 6,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send, capitalization = KeyboardCapitalization.Sentences),
            keyboardActions = KeyboardActions(onSend = { onSend() }),
            decorationBox = { inner ->
                Box {
                    if (state.draft.isEmpty()) Text(if (state.listening) "Listening…" else "Message ${bot.displayName}", color = FgFaint, fontSize = 16.sp)
                    inner()
                }
            },
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            if (!bot.protected) {
                Box {
                    IconButton(
                        onClick = { attachMenu = true },
                        modifier = Modifier.size(40.dp).testTag("attach-file"),
                    ) {
                        Icon(Icons.Filled.AttachFile, contentDescription = "Attach a file", tint = FgSoft, modifier = Modifier.size(22.dp))
                    }
                    DropdownMenu(expanded = attachMenu, onDismissRequest = { attachMenu = false }, containerColor = Elevated) {
                        DropdownMenuItem(
                            text = { Text("Choose files", color = Fg) },
                            onClick = { attachMenu = false; onAttachFiles() },
                        )
                        DropdownMenuItem(
                            text = { Text("Take a photo", color = Fg) },
                            onClick = { attachMenu = false; onTakePhoto() },
                        )
                    }
                }
            }
            UsageMeterButton(state.meter)
            if (state.queued > 0) Text("${state.queued} waiting to send", color = FgFaint, fontSize = 12.sp)
            Spacer(Modifier.weight(1f))
            IconButton(
                onClick = onTalk,
                modifier = Modifier.size(40.dp).clip(CircleShape).background(if (state.listening) Danger else Color.Transparent),
            ) {
                Icon(
                    if (state.listening) Icons.Filled.Stop else Icons.Filled.Mic,
                    contentDescription = if (state.listening) "Stop talking" else "Tap to talk",
                    tint = if (state.listening) Color.White else FgSoft,
                    modifier = Modifier.size(22.dp),
                )
            }
            Spacer(Modifier.width(6.dp))
            if (state.sending) {
                IconButton(onClick = onStop, modifier = Modifier.size(40.dp).clip(CircleShape).background(Fg)) {
                    Icon(Icons.Filled.Stop, contentDescription = "Stop", tint = Ink, modifier = Modifier.size(20.dp))
                }
            } else {
                IconButton(
                    onClick = onSend,
                    enabled = canSend,
                    modifier = Modifier.size(40.dp).clip(CircleShape).background(if (canSend) Fg else Hover),
                ) {
                    Icon(Icons.Filled.ArrowUpward, contentDescription = "Send", tint = if (canSend) Ink else FgFaint, modifier = Modifier.size(20.dp))
                }
            }
        }
    }
}

/** In-chat note when the chat switched brains. */
@Composable
fun FallbackNote(text: String) {
    Row(
        Modifier
            .widthIn(max = 340.dp)
            .clip(RoundedCornerShape(14.dp))
            .border(1.dp, Line, RoundedCornerShape(14.dp))
            .background(Raised)
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .semantics { contentDescription = "Brain switched: $text" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("↪", color = FgSoft, fontSize = 14.sp)
        Spacer(Modifier.width(8.dp))
        Text(text, color = FgSoft, fontSize = 14.sp, lineHeight = 19.sp)
    }
}

/** Small plan-usage ring. Grey and dashed when usage is unknown; a dot for local brains. */
@Composable
fun UsageRing(meter: UsageMeter?, size: Dp = 20.dp) {
    val state = meter?.state ?: "unknown"
    val percent = meter?.percent
    val track = if (state == "unknown" || state == "offline") FgFaint else Line
    val fill = when (state) {
        "limited" -> Danger
        "warning" -> Warn
        else -> Fg
    }
    val dot = FgSoft
    Canvas(Modifier.size(size)) {
        val stroke = this.size.minDimension * 0.13f
        val inset = stroke / 2f + 1f
        val arcSize = Size(this.size.width - inset * 2, this.size.height - inset * 2)
        val dashed = state == "unknown" || state == "offline"
        drawArc(
            color = track,
            startAngle = 0f,
            sweepAngle = 360f,
            useCenter = false,
            topLeft = Offset(inset, inset),
            size = arcSize,
            style = Stroke(width = stroke, pathEffect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(stroke, stroke * 1.2f)) else null),
        )
        if (state == "local") {
            drawCircle(color = dot, radius = this.size.minDimension * 0.17f)
        } else if (percent != null && percent > 0) {
            drawArc(
                color = fill,
                startAngle = -90f,
                sweepAngle = 360f * percent.coerceIn(0, 100) / 100f,
                useCenter = false,
                topLeft = Offset(inset, inset),
                size = arcSize,
                style = Stroke(width = stroke, cap = StrokeCap.Round),
            )
        }
    }
}

@Composable
fun UsageMeterButton(meter: UsageMeter?, startOpen: Boolean = false) {
    var open by remember { mutableStateOf(startOpen) }
    val lines = meter?.lines ?: listOf("Usage unknown")
    Box {
        Box(
            Modifier
                .size(40.dp)
                .clip(CircleShape)
                .pointerInput(Unit) { detectTapGestures(onTap = { open = !open }, onLongPress = { open = true }) }
                .semantics { contentDescription = "Plan usage: " + lines.joinToString(". ") },
            contentAlignment = Alignment.Center,
        ) { UsageRing(meter) }
        if (open) {
            Popup(
                alignment = Alignment.BottomStart,
                offset = IntOffset(0, -140),
                onDismissRequest = { open = false },
                properties = PopupProperties(focusable = true),
            ) {
                UsageTip(lines)
            }
        }
    }
}

@Composable
fun UsageTip(lines: List<String>) {
    Column(
        Modifier
            .widthIn(min = 200.dp, max = 300.dp)
            .clip(RoundedCornerShape(12.dp))
            .border(1.dp, Line, RoundedCornerShape(12.dp))
            .background(Raised)
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        lines.forEachIndexed { index, line ->
            Text(
                line,
                color = if (index == 0) Fg else FgSoft,
                fontSize = 13.sp,
                fontWeight = if (index == 0) FontWeight.SemiBold else FontWeight.Normal,
                lineHeight = 18.sp,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ModelSheet(state: DeskUiState, onPickModel: (String, String, String) -> Unit, onDismiss: () -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet, containerColor = Sidebar, contentColor = Fg) {
        ModelSheetContent(state, onPickModel)
    }
}

@Composable
fun ModelSheetContent(state: DeskUiState, onPickModel: (String, String, String) -> Unit) {
    val choice = state.modelChoice
    Column(Modifier.fillMaxWidth().padding(bottom = 24.dp).verticalScroll(rememberScrollState())) {
        Text("Choose a brain", color = Fg, fontSize = 18.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
        Text("Applies to this bot on the laptop too.", color = FgSoft, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 24.dp))
        Spacer(Modifier.height(12.dp))
        ModelOption("Auto", "Picks the best connected brain for each message", choice.mode == "auto") { onPickModel("auto", choice.provider, choice.model) }
        state.modelGroups.filter { it.connected }.forEach { group ->
            SectionLabel(group.label, Modifier.padding(start = 24.dp, top = 14.dp, bottom = 4.dp))
            group.models.forEach { model ->
                val selected = choice.mode == "manual" && choice.provider == group.id && choice.model == model.id
                ModelOption(model.label, null, selected) { onPickModel("manual", group.id, model.id) }
            }
        }
    }
}

@Composable
private fun ModelOption(title: String, detail: String?, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 2.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(if (selected) Elevated else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, color = Fg, fontSize = 15.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
            if (detail != null) Text(detail, color = FgSoft, fontSize = 13.sp)
        }
        if (selected) Icon(Icons.Filled.Check, contentDescription = "Selected", tint = Accent, modifier = Modifier.size(20.dp))
    }
}

// ---------------------------------------------------------------- settings

@Composable
fun SettingsScreen(
    state: DeskUiState,
    onOpenSettings: (Boolean) -> Unit,
    onVoiceSpeed: (Float) -> Unit,
    onSpeakReplies: (Boolean) -> Unit,
    onForget: () -> Unit,
    onOpenTailscale: () -> Unit,
    onThemeColors: (String) -> Unit = {},
    onCheckUpdates: () -> Unit = {},
    onApplyUpdate: () -> Unit = {},
    onPairBackup: (String, String, String) -> Unit = { _, _, _ -> },
    onScanBackup: () -> Unit = {},
    onRemoveBackup: () -> Unit = {},
    onTextsEnabled: (Boolean) -> Unit = {},
    onAllowTexts: () -> Unit = {},
    onNotificationAccess: () -> Unit = {},
    onElevationWorkspace: (Boolean) -> Unit = {},
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Row(Modifier.fillMaxWidth().height(60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { onOpenSettings(false) }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Fg, modifier = Modifier.size(24.dp)) }
            Text("Settings", color = Fg, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        }
        SettingsCard("Updates") {
            Text("Version ${state.version}", color = Fg, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            val detail = when {
                state.updateDetail.isNotBlank() -> state.updateDetail
                state.updatePhase == "idle" -> "Tap to check for a newer version."
                else -> ""
            }
            if (detail.isNotBlank()) Text(detail, color = FgSoft, fontSize = 14.sp, lineHeight = 20.sp)
            if (state.updateLatest.isNotBlank() && state.updatePhase != "current" && state.updatePhase != "idle") {
                Spacer(Modifier.height(6.dp))
                Text("Latest ${state.updateLatest}", color = Fg, fontSize = 14.sp, fontWeight = FontWeight.Medium)
            }
            if (state.updateNotes.isNotBlank()) {
                Spacer(Modifier.height(6.dp))
                Text("What's new: ${state.updateNotes}", color = Fg, fontSize = 14.sp, lineHeight = 20.sp)
            }
            if (state.updatePhase == "downloading") {
                Spacer(Modifier.height(12.dp))
                LinearProgressIndicator(
                    progress = { (state.updatePercent ?: 0).coerceIn(0, 100) / 100f },
                    modifier = Modifier.fillMaxWidth().height(6.dp).semantics { contentDescription = "Downloading" },
                    color = Accent,
                    trackColor = Hover,
                    strokeCap = StrokeCap.Round,
                    gapSize = 0.dp,
                    drawStopIndicator = {},
                )
            }
            Spacer(Modifier.height(14.dp))
            PillButton(
                text = if (state.updatePhase == "checking") "Checking…" else "Check for updates",
                onClick = onCheckUpdates,
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Check for updates" },
                primary = false,
                enabled = state.updatePhase != "checking" && state.updatePhase != "downloading",
            )
            if (state.updatePhase == "available" || state.updatePhase == "ready") {
                Spacer(Modifier.height(10.dp))
                PillButton(
                    text = if (state.updatePhase == "ready") "Install" else "Download",
                    onClick = onApplyUpdate,
                    modifier = Modifier.fillMaxWidth().semantics { contentDescription = if (state.updatePhase == "ready") "Install update" else "Download update" },
                )
            }
        }
        SettingsCard("Connection") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Laptop", color = Fg, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                StatusPill(state.laptopStatus ?: state.status)
            }
            backupComputerNote(state.usingBackup, state.backupUrl)?.let { note ->
                Spacer(Modifier.height(10.dp))
                Text(note, color = Fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, lineHeight = 21.sp)
            }
            Spacer(Modifier.height(12.dp))
            PillButton("Open Tailscale", onOpenTailscale, Modifier.fillMaxWidth(), primary = false)
        }
        BackupComputerCard(state, onPairBackup, onScanBackup, onRemoveBackup)
        TextsCard(state, onTextsEnabled, onAllowTexts, onNotificationAccess)
        SettingsCard("Theme colors") {
            val current = ThemeColors.from(state.themeColors)
            ThemeColors.entries.forEachIndexed { index, option ->
                if (index > 0) Spacer(Modifier.height(8.dp))
                ThemeOption(option, selected = option == current) { onThemeColors(option.id) }
            }
            Spacer(Modifier.height(8.dp))
            Text("Light or dark follows the phone setting.", color = FgFaint, fontSize = 12.sp)
        }
        SettingsCard("Voice") {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Voice speed", color = Fg, fontSize = 15.sp, modifier = Modifier.weight(1f))
                Text("${"%.1f".format(state.voiceSpeed)}×", color = FgSoft, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
            Slider(
                value = state.voiceSpeed,
                onValueChange = onVoiceSpeed,
                valueRange = 0.6f..1.6f,
                colors = SliderDefaults.colors(thumbColor = Fg, activeTrackColor = Accent, inactiveTrackColor = Hover),
            )
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Speak replies", color = Fg, fontSize = 15.sp)
                    Text("Read answers aloud after you talk", color = FgSoft, fontSize = 13.sp)
                }
                Switch(
                    checked = state.speakReplies,
                    onCheckedChange = onSpeakReplies,
                    colors = SwitchDefaults.colors(checkedThumbColor = OnAccent, checkedTrackColor = Accent, uncheckedTrackColor = Hover, uncheckedBorderColor = Line),
                )
            }
        }
        ElevationSettingsCard(state, onElevationWorkspace)
        SettingsCard("About") {
            Row { Text("Phone app", color = Fg, fontSize = 15.sp, modifier = Modifier.weight(1f)); Text(state.version, color = FgSoft, fontSize = 15.sp) }
            if (state.desktopVersion.isNotBlank()) {
                Spacer(Modifier.height(8.dp))
                Row { Text("Laptop", color = Fg, fontSize = 15.sp, modifier = Modifier.weight(1f)); Text(state.desktopVersion, color = FgSoft, fontSize = 15.sp) }
            }
            if (state.accountName.isNotBlank()) {
                Spacer(Modifier.height(8.dp))
                Row { Text("Account", color = Fg, fontSize = 15.sp, modifier = Modifier.weight(1f)); Text(state.accountName, color = FgSoft, fontSize = 15.sp) }
            }
        }
        TextButton(onClick = onForget, modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) { Text("Forget this laptop", color = Danger, fontWeight = FontWeight.SemiBold) }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun ThemeOption(option: ThemeColors, selected: Boolean, onClick: () -> Unit) {
    val dark = LocalPalette.current.dark
    val preview = paletteFor(option, dark)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .border(1.dp, if (selected) Accent else Line, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .semantics { contentDescription = "Theme colors ${option.label}" }
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // A tiny chat preview in that colour set: canvas, user bubble, accent, send button.
        Box(Modifier.size(width = 64.dp, height = 40.dp).clip(RoundedCornerShape(10.dp)).background(preview.ink).border(1.dp, preview.line, RoundedCornerShape(10.dp))) {
            Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(width = 26.dp, height = 10.dp).clip(CircleShape).background(preview.userBubble))
            Box(Modifier.align(Alignment.BottomStart).padding(6.dp).size(width = 20.dp, height = 8.dp).clip(CircleShape).background(preview.accent))
            Box(Modifier.align(Alignment.BottomEnd).padding(5.dp).size(12.dp).clip(CircleShape).background(preview.fg))
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(option.label + if (option == ThemeColors.Cortana) " (default)" else "", color = Fg, fontSize = 15.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
            Text(themeHint(option), color = FgSoft, fontSize = 13.sp)
        }
        if (selected) Icon(Icons.Filled.Check, contentDescription = "Selected", tint = Accent, modifier = Modifier.size(20.dp))
    }
}

/** Settings > Texts. The switch turns the tools on. Each permission is its own row and works alone. */
@Composable
fun TextsCard(
    state: DeskUiState,
    onTextsEnabled: (Boolean) -> Unit,
    onAllowTexts: () -> Unit,
    onNotificationAccess: () -> Unit,
) {
    val access = state.textAccess
    SettingsCard("Texts") {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Let Elevate OS use texts", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("Find contacts, read texts and send one when you tap Send", color = FgSoft, fontSize = 13.sp, lineHeight = 18.sp)
            }
            Switch(
                checked = state.textsOn,
                onCheckedChange = onTextsEnabled,
                modifier = Modifier.semantics { contentDescription = "Let Elevate OS use texts" },
                colors = SwitchDefaults.colors(checkedThumbColor = OnAccent, checkedTrackColor = Accent, uncheckedTrackColor = Hover, uncheckedBorderColor = Line),
            )
        }
        Spacer(Modifier.height(14.dp))
        TextAccessRow("Contacts", "Find a person's number by name", access.contacts)
        TextAccessRow("Read texts", "Look through the inbox", access.readSms)
        TextAccessRow("Send texts", "Only after you tap Send on a card", access.sendSms)
        TextAccessRow("Notification access", "See new texts as they arrive", access.notificationAccess)
        if (access.missingRuntime().isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            PillButton("Allow contacts and texts", onAllowTexts, Modifier.fillMaxWidth().semantics { contentDescription = "Allow contacts and texts" }, primary = false)
        }
        if (!access.notificationAccess) {
            Spacer(Modifier.height(10.dp))
            PillButton("Open notification access", onNotificationAccess, Modifier.fillMaxWidth().semantics { contentDescription = "Open notification access" }, primary = false)
        }
        Spacer(Modifier.height(10.dp))
        Text(
            "If Android says a setting is restricted, open Elevate OS in the phone's app info, tap the three dots and choose Allow restricted settings.",
            color = FgFaint,
            fontSize = 12.sp,
            lineHeight = 17.sp,
        )
    }
}

@Composable
private fun TextAccessRow(label: String, detail: String, granted: Boolean) {
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(if (granted) Good else Warn))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(label, color = Fg, fontSize = 15.sp)
            Text(detail, color = FgSoft, fontSize = 12.sp)
        }
        Text(if (granted) "Allowed" else "Off", color = if (granted) Fg else FgSoft, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun BackupComputerCard(
    state: DeskUiState,
    onPairBackup: (String, String, String) -> Unit,
    onScanBackup: () -> Unit,
    onRemoveBackup: () -> Unit,
) {
    var host by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    SettingsCard("Backup computer", loud = true) {
        if (state.backupUrl.isBlank()) {
            Text(
                "A second computer for when the laptop is off. The laptop pairing stays as it is.",
                color = Fg,
                fontSize = 15.sp,
                lineHeight = 21.sp,
                fontWeight = FontWeight.Medium,
            )
            Spacer(Modifier.height(14.dp))
            PillButton(
                "Scan QR code",
                onScanBackup,
                Modifier.fillMaxWidth().semantics { contentDescription = "Scan backup QR" },
                icon = Icons.Filled.QrCodeScanner,
            )
            Spacer(Modifier.height(16.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f).height(1.dp).background(Line))
                Text("or type it in", color = Fg, fontSize = 14.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(horizontal = 12.dp))
                Box(Modifier.weight(1f).height(1.dp).background(Line))
            }
            Spacer(Modifier.height(12.dp))
            Field(value = host, onValueChange = { host = it }, label = "Backup address", hint = "mybot-node.tailnet.ts.net:18791")
            Spacer(Modifier.height(12.dp))
            Field(value = code, onValueChange = { code = it }, label = "Short code", hint = "PD4K-AQLG", caps = true)
            Spacer(Modifier.height(8.dp))
            Text(
                "You can paste the http://host:18791/?pair=CODE line the server prints.",
                color = Fg,
                fontSize = 14.sp,
                lineHeight = 20.sp,
            )
            Spacer(Modifier.height(14.dp))
            PillButton(
                "Add backup",
                { onPairBackup("", host, code) },
                Modifier.fillMaxWidth().semantics { contentDescription = "Add backup" },
            )
        } else {
            Text("Backup address", color = Fg, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(4.dp))
            Text(computerLabel(state.backupUrl), color = Fg, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(12.dp))
            val up = state.backupReachable == true
            val label = when (state.backupReachable) {
                true -> "Connected"
                false -> "Not connected"
                null -> "Checking…"
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(12.dp).clip(CircleShape).background(if (up) Good else if (state.backupReachable == false) Danger else Warn))
                Spacer(Modifier.width(8.dp))
                Text(label, color = Fg, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            if (state.usingBackup) {
                Spacer(Modifier.height(10.dp))
                Text("This phone is using this computer.", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
            Spacer(Modifier.height(14.dp))
            PillButton(
                "Remove backup",
                onRemoveBackup,
                Modifier.fillMaxWidth().semantics { contentDescription = "Remove backup" },
            )
        }
        state.backupNotice?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, color = Danger, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, lineHeight = 21.sp)
        }
    }
}

@Composable
private fun SettingsCard(title: String, loud: Boolean = false, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        if (loud) {
            Text(
                title,
                color = Fg,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(start = 24.dp, top = 16.dp, bottom = 8.dp),
            )
        } else {
            SectionLabel(title, Modifier.padding(start = 24.dp, top = 16.dp, bottom = 8.dp))
        }
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(Raised)
                .border(1.dp, Line, RoundedCornerShape(20.dp))
                .padding(16.dp),
        ) { content() }
    }
}

@Composable
private fun Field(value: String, onValueChange: (String) -> Unit, label: String, hint: String, caps: Boolean = false) {
    OutlinedTextField(
        value,
        onValueChange,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(label) },
        placeholder = { Text(hint) },
        colors = fieldColors(),
        singleLine = true,
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = KeyboardOptions(capitalization = if (caps) KeyboardCapitalization.Characters else KeyboardCapitalization.None),
    )
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Fg,
    unfocusedTextColor = Fg,
    focusedBorderColor = Accent,
    unfocusedBorderColor = Line,
    focusedLabelColor = Accent,
    unfocusedLabelColor = FgSoft,
    cursorColor = Accent,
    focusedPlaceholderColor = FgFaint,
    unfocusedPlaceholderColor = FgFaint,
    focusedContainerColor = Raised,
    unfocusedContainerColor = Raised,
)
