package app.mybot.android.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import app.mybot.android.data.ChatAttachment
import app.mybot.android.data.formatAttachmentSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * How the chat reaches files a bot attached to a reply. The activity supplies the real one
 * (download from the computer, then open or share through FileProvider). Previews and tests get
 * the default, which loads nothing.
 */
interface ReplyFileActions {
    suspend fun load(messageId: String, index: Int): ByteArray?
    fun open(messageId: String, index: Int, name: String, share: Boolean)
}

private object NoReplyFiles : ReplyFileActions {
    override suspend fun load(messageId: String, index: Int): ByteArray? = null
    override fun open(messageId: String, index: Int, name: String, share: Boolean) = Unit
}

val LocalReplyFiles = staticCompositionLocalOf<ReplyFileActions> { NoReplyFiles }

/** Decodes at most about [maxSide] pixels on the long side, so a large image cannot exhaust memory. */
fun decodeScaled(bytes: ByteArray, maxSide: Int): ImageBitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.asImageBitmap()
}

private sealed interface Loaded {
    data object Loading : Loaded
    data object Failed : Loaded
    data class Ready(val image: ImageBitmap) : Loaded
}

@Composable
private fun rememberReplyImage(messageId: String, index: Int, maxSide: Int): Loaded {
    val files = LocalReplyFiles.current
    val state by produceState<Loaded>(Loaded.Loading, messageId, index, maxSide, files) {
        val bytes = files.load(messageId, index)
        val image = if (bytes == null) null else withContext(Dispatchers.Default) { runCatching { decodeScaled(bytes, maxSide) }.getOrNull() }
        value = if (image == null) Loaded.Failed else Loaded.Ready(image)
    }
    return state
}

/** Files on a bot's reply: images inline (tap for full screen), other files as a tappable row. */
@Composable
fun ReplyAttachments(messageId: String, attachments: List<ChatAttachment>) {
    if (attachments.isEmpty()) return
    val files = LocalReplyFiles.current
    Column(Modifier.fillMaxWidth().padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        attachments.forEachIndexed { index, file ->
            when {
                file.served && file.image -> ReplyImage(messageId, index, file)
                file.served -> ReplyFileRow(file) { files.open(messageId, index, file.name, share = false) }
                else -> ReplyFileRow(file, onClick = null)
            }
        }
    }
}

@Composable
private fun ReplyImage(messageId: String, index: Int, file: ChatAttachment) {
    var viewing by remember { mutableStateOf(false) }
    val loaded = rememberReplyImage(messageId, index, maxSide = 1280)
    val shape = RoundedCornerShape(16.dp)
    Box(
        Modifier
            .widthIn(max = 320.dp)
            .heightIn(min = 120.dp, max = 420.dp)
            .clip(shape)
            .background(Elevated)
            .border(1.dp, Line, shape)
            .clickable(enabled = loaded is Loaded.Ready) { viewing = true }
            .testTag("reply-image")
            .semantics { contentDescription = "Image ${file.name}. Tap to view." },
        contentAlignment = Alignment.Center,
    ) {
        when (loaded) {
            is Loaded.Ready -> Image(loaded.image, contentDescription = null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxWidth())
            Loaded.Loading -> Text("Loading image…", color = FgSoft, fontSize = 13.sp, modifier = Modifier.padding(24.dp))
            Loaded.Failed -> Text("The image could not be loaded from your computer.", color = FgSoft, fontSize = 13.sp, modifier = Modifier.padding(20.dp))
        }
    }
    if (viewing && loaded is Loaded.Ready) {
        ImageViewer(messageId, index, file, onDismiss = { viewing = false })
    }
}

@Composable
private fun ImageViewer(messageId: String, index: Int, file: ChatAttachment, onDismiss: () -> Unit) {
    val files = LocalReplyFiles.current
    val full = rememberReplyImage(messageId, index, maxSide = 2560)
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(Color.Black).testTag("image-viewer")) {
            if (full is Loaded.Ready) {
                Image(full.image, contentDescription = file.name, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
            }
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = onDismiss) { Icon(Icons.Filled.Close, contentDescription = "Close", tint = Color.White) }
                Text(file.name, color = Color.White, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            }
            Row(
                Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                TextButton(onClick = { files.open(messageId, index, file.name, share = true) }) {
                    Icon(Icons.Filled.Share, contentDescription = null, tint = Color.White, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Share or save", color = Color.White, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun ReplyFileRow(file: ChatAttachment, onClick: (() -> Unit)?) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        Modifier
            .widthIn(max = 320.dp)
            .fillMaxWidth()
            .clip(shape)
            .background(Elevated)
            .border(1.dp, Line, shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .testTag("reply-file")
            .semantics { contentDescription = if (onClick != null) "${file.name}. Tap to open." else file.name },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Filled.Description, contentDescription = null, tint = FgSoft, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(file.name, color = Fg, fontSize = 14.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val detail = if (onClick != null) "${formatAttachmentSize(file.bytes)} · Tap to open" else formatAttachmentSize(file.bytes)
            Text(detail, color = FgSoft, fontSize = 12.sp)
        }
    }
}
