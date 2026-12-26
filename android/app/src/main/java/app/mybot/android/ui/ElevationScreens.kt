package app.mybot.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.mybot.android.DeskUiState
import app.mybot.android.data.ElevationApprovalRow
import app.mybot.android.data.ElevationChecklistRow
import app.mybot.android.data.ElevationCommandCenter
import app.mybot.android.data.ElevationDocumentRow
import app.mybot.android.data.ElevationEngagementDetail
import app.mybot.android.data.ElevationEngagementRow
import app.mybot.android.data.ElevationQuestionThread
import app.mybot.android.data.LinkStatus

private enum class ElevationDetailTab { Overview, Checklist, Documents, Questions, Approvals, Halo }

@Composable
fun ElevationSettingsCard(
    state: DeskUiState,
    onWorkspaceEnabled: (Boolean) -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(Raised)
            .padding(16.dp),
    ) {
        Text("Elevation HFC", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 10.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Text("Show Elevation HFC workspace", color = Fg, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                Text("Off by default. Adds Command Center and engagement views on this phone.", color = FgSoft, fontSize = 13.sp, lineHeight = 18.sp)
            }
            Switch(
                checked = state.elevationWorkspaceEnabled,
                onCheckedChange = onWorkspaceEnabled,
                colors = SwitchDefaults.colors(checkedThumbColor = Accent, checkedTrackColor = Accent.copy(alpha = 0.35f)),
            )
        }
        Spacer(Modifier.height(10.dp))
        Text("Laptop workspace: ${if (state.elevationLaptopEnabled) "On" else "Off"}", color = Fg, fontSize = 14.sp, fontWeight = FontWeight.Medium)
        Text(state.elevationStatusDetail.ifBlank { "Pair with Elevate OS to see advisor connection status." }, color = FgSoft, fontSize = 13.sp, lineHeight = 18.sp)
    }
}

@Composable
fun ElevationCommandScreen(
    state: DeskUiState,
    data: ElevationCommandCenter?,
    loading: Boolean,
    error: String?,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onOpenEngagement: (String) -> Unit,
    search: String,
    onSearch: (String) -> Unit,
    questions: List<ElevationQuestionThread> = emptyList(),
    onReply: (String, String) -> Unit = { _, _ -> },
) {
    val replyDrafts = remember { mutableStateMapOf<String, String>() }
    val swipeGuard = remember { ElevationSwipeGuard() }
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Fg)
            }
            Column(Modifier.weight(1f)) {
                Text("Elevation HFC", color = Fg, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                Text("Command Center", color = FgSoft, fontSize = 13.sp)
            }
            IconButton(onClick = onRefresh) {
                Icon(Icons.Filled.Refresh, contentDescription = "Refresh", tint = FgSoft)
            }
        }
        if (state.status != LinkStatus.Connected) {
            Text("Connect to your laptop to load live engagements.", color = Warn, fontSize = 14.sp, modifier = Modifier.padding(bottom = 8.dp))
        }
        OutlinedTextField(
            value = search,
            onValueChange = onSearch,
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Filter engagements", color = FgSoft) },
            singleLine = true,
        )
        Spacer(Modifier.height(8.dp))
        when {
            loading -> BoxCenteredProgress()
            error != null -> Text(error, color = Danger, fontSize = 14.sp)
            data != null -> {
                ElevationKpiRow(data)
                Spacer(Modifier.height(12.dp))
                Text("Client questions", color = Fg, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                if (questions.isEmpty()) {
                    Text("No client questions waiting.", color = FgSoft, fontSize = 13.sp)
                } else {
                    questions.forEach { thread ->
                        QuestionThreadCard(
                            thread = thread,
                            draft = replyDrafts[thread.id].orEmpty(),
                            onDraft = { replyDrafts[thread.id] = it },
                            onReply = onReply,
                            swipeGuard = swipeGuard,
                        )
                        Spacer(Modifier.height(8.dp))
                    }
                }
                Spacer(Modifier.height(12.dp))
                Text("Engagements", color = Fg, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(data.engagements) { row ->
                        EngagementCard(row, onClick = { onOpenEngagement(row.id) })
                    }
                }
            }
        }
    }
}

@Composable
private fun BoxCenteredProgress() {
    Row(Modifier.fillMaxWidth().padding(24.dp), horizontalArrangement = Arrangement.Center) {
        CircularProgressIndicator(color = Accent)
    }
}

@Composable
private fun ElevationKpiRow(data: ElevationCommandCenter) {
    val k = data.kpis
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        KpiTile("Active", "${k.activeEngagements}", k.note)
        KpiTile("Pipeline", moneyShort(k.pipelineValue), "Live from laptop")
        KpiTile("Uploads", "${k.newPortalUploads}", "Portal")
        KpiTile("Approvals", "${k.awaitingApproval}", "Queued")
    }
}

private fun moneyShort(value: Double): String = when {
    value >= 1_000_000 -> String.format("$%.1fM", value / 1_000_000)
    value >= 1_000 -> String.format("$%.0fK", value / 1_000)
    else -> String.format("$%.0f", value)
}

@Composable
private fun KpiTile(title: String, value: String, note: String) {
    Column(
        Modifier
            .clip(RoundedCornerShape(12.dp))
            .background(Raised)
            .padding(horizontal = 14.dp, vertical = 12.dp),
    ) {
        Text(title, color = FgSoft, fontSize = 12.sp)
        Text(value, color = Fg, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(note, color = FgFaint, fontSize = 11.sp)
    }
}

@Composable
private fun EngagementCard(row: ElevationEngagementRow, onClick: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Elevated)
            .clickable(onClick = onClick)
            .padding(14.dp),
    ) {
        Text(row.name, color = Fg, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        Text("${row.stage} · ${row.value}", color = FgSoft, fontSize = 13.sp)
        Text(row.nextStep, color = FgFaint, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
    }
}

@Composable
fun ElevationDetailScreen(
    detail: ElevationEngagementDetail?,
    checklist: List<ElevationChecklistRow>,
    documents: List<ElevationDocumentRow>,
    approvals: List<ElevationApprovalRow>,
    questions: List<ElevationQuestionThread> = emptyList(),
    haloText: String,
    haloLoading: Boolean,
    loading: Boolean,
    error: String?,
    onBack: () -> Unit,
    onRunHalo: () -> Unit,
    onReply: (String, String) -> Unit = { _, _ -> },
    initialSection: String = ElevationDetailTab.Overview.name,
) {
    var tabName by rememberSaveable { mutableStateOf(initialSection) }
    val tab = ElevationDetailTab.entries.firstOrNull { it.name == tabName } ?: ElevationDetailTab.Overview
    val replyDrafts = remember { mutableStateMapOf<String, String>() }
    val swipeGuard = remember { ElevationSwipeGuard() }
    fun openSection(next: ElevationDetailTab) {
        tabName = next.name
    }
    fun stepSection(nav: ElevationSwipeNav) {
        val index = ElevationDetailTab.entries.indexOf(tab)
        val next = elevationSectionStep(index, ElevationDetailTab.entries.size, nav)
        openSection(ElevationDetailTab.entries[next])
    }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Fg) }
            Column(Modifier.weight(1f)) {
                Text(detail?.name ?: "Engagement", color = Fg, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                Text(detail?.stage ?: "", color = FgSoft, fontSize = 13.sp)
            }
        }
        Row(
            Modifier
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp)
                .testTag("elevation-section-tabs"),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            for (item in ElevationDetailTab.entries) {
                val on = tab == item
                Text(
                    item.name,
                    color = if (on) Accent else FgSoft,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                    fontSize = 13.sp,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (on) Accent.copy(alpha = 0.15f) else Raised)
                        .clickable { openSection(item) }
                        .semantics {
                            contentDescription = "Elevation section ${item.name}"
                            selected = on
                        }
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                        .testTag("elevation-tab-${item.name}"),
                )
            }
        }
        Column(
            Modifier
                .fillMaxSize()
                .onGloballyPositioned { swipeGuard.container = it }
                .elevationSectionSwipe(enabled = !loading && error == null && detail != null, sectionKey = tabName, guard = swipeGuard, onSwipe = ::stepSection)
                .verticalScroll(rememberScrollState())
                .padding(16.dp)
                .testTag("elevation-section-body"),
        ) {
            when {
                loading -> BoxCenteredProgress()
                error != null -> Text(error, color = Danger)
                detail == null -> Text("Engagement not found.", color = FgSoft)
                tab == ElevationDetailTab.Overview -> {
                    Text(detail.summary.ifBlank { "No summary yet." }, color = Fg, fontSize = 15.sp, lineHeight = 22.sp)
                    Spacer(Modifier.height(8.dp))
                    Text("Client · ${detail.clientName}", color = FgSoft, fontSize = 14.sp)
                    Text("Value · ${detail.value}", color = FgSoft, fontSize = 14.sp)
                    Text("Closing · ${detail.closingLine}", color = FgSoft, fontSize = 14.sp)
                    Text("Next · ${detail.nextStep}", color = FgSoft, fontSize = 14.sp)
                }
                tab == ElevationDetailTab.Checklist -> {
                    if (checklist.isEmpty()) Text("No checklist items.", color = FgSoft)
                    checklist.forEach { item ->
                        Text("${item.title} · ${item.status}", color = Fg, fontSize = 14.sp, modifier = Modifier.padding(vertical = 4.dp))
                        Text(item.group, color = FgFaint, fontSize = 12.sp)
                    }
                }
                tab == ElevationDetailTab.Documents -> {
                    if (documents.isEmpty()) Text("No documents.", color = FgSoft)
                    documents.forEach { doc ->
                        Text(doc.name, color = Fg, fontWeight = FontWeight.Medium)
                        Text("${doc.folder} · ${doc.sizeLabel}", color = FgSoft, fontSize = 12.sp, modifier = Modifier.padding(bottom = 8.dp))
                    }
                }
                tab == ElevationDetailTab.Questions -> {
                    if (questions.isEmpty()) Text("No client questions for this deal.", color = FgSoft)
                    questions.forEach { thread ->
                        QuestionThreadCard(
                            thread = thread,
                            draft = replyDrafts[thread.id].orEmpty(),
                            onDraft = { replyDrafts[thread.id] = it },
                            onReply = onReply,
                            swipeGuard = swipeGuard,
                        )
                        Spacer(Modifier.height(8.dp))
                    }
                }
                tab == ElevationDetailTab.Approvals -> {
                    if (approvals.isEmpty()) Text("No approval gates.", color = FgSoft)
                    approvals.forEach { gate ->
                        Text(gate.gateName, color = Fg, fontWeight = FontWeight.Medium)
                        Text("${gate.stageName} · ${gate.status}", color = FgSoft, fontSize = 12.sp, modifier = Modifier.padding(bottom = 8.dp))
                    }
                }
                tab == ElevationDetailTab.Halo -> {
                    Text("Halo AI runs on your paired laptop and returns a draft here.", color = FgSoft, fontSize = 13.sp)
                    Spacer(Modifier.height(8.dp))
                    TextButton(onClick = onRunHalo, enabled = !haloLoading) {
                        Text(if (haloLoading) "Halo is thinking…" else "Run SDE / EBITDA review", color = Accent)
                    }
                    if (haloText.isNotBlank()) {
                        Text(haloText, color = Fg, fontSize = 14.sp, lineHeight = 21.sp, modifier = Modifier.padding(top = 8.dp))
                    }
                }
            }
        }
    }
}

@Composable
private fun QuestionThreadCard(
    thread: ElevationQuestionThread,
    draft: String,
    onDraft: (String) -> Unit,
    onReply: (String, String) -> Unit,
    swipeGuard: ElevationSwipeGuard,
) {
    val fieldKey = "reply-${thread.id}"
    DisposableEffect(fieldKey) {
        onDispose { swipeGuard.clearBlocked(fieldKey) }
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Elevated)
            .padding(14.dp),
    ) {
        Text(thread.businessName.ifBlank { "Engagement" }, color = Fg, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        Text(listOf(thread.contactName, thread.clientEmail).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Client" }, color = FgSoft, fontSize = 13.sp)
        if (thread.needsReply) Text("Awaiting reply", color = Warn, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
        thread.messages.forEach { message ->
            Text(if (message.role == "advisor") "Advisor" else message.authorName.ifBlank { "Client" }, color = FgSoft, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
            Text(message.body, color = Fg, fontSize = 14.sp, lineHeight = 20.sp)
        }
        OutlinedTextField(
            value = draft,
            onValueChange = onDraft,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp)
                .onGloballyPositioned { swipeGuard.setBlocked(fieldKey, it) }
                .testTag("elevation-reply-${thread.id}"),
            label = { Text("Reply to client", color = FgSoft) },
        )
        TextButton(
            onClick = {
                val text = draft.trim()
                if (text.isNotEmpty()) {
                    onReply(thread.dealId, text)
                    onDraft("")
                }
            },
            enabled = draft.isNotBlank(),
        ) { Text("Send reply", color = Accent) }
    }
}