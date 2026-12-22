package app.mybot.android.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties

/** What the confirm card shows. The text is exactly what will be sent. */
data class SmsConfirmCard(val id: String, val name: String?, val number: String, val body: String)

/**
 * The hard gate for sending a text. The brain can only ask; nothing is sent until Send is tapped.
 * Tapping outside the card does nothing, so a stray touch cannot send or cancel it.
 */
@Composable
fun SmsConfirmDialog(card: SmsConfirmCard?, onSend: (String) -> Unit, onCancel: (String) -> Unit) {
    if (card == null) return
    AlertDialog(
        onDismissRequest = {},
        properties = DialogProperties(dismissOnClickOutside = false),
        title = { Text("Send this text?", color = Fg, fontWeight = FontWeight.SemiBold) },
        text = {
            Column {
                Text("To", color = FgSoft, fontSize = 12.sp)
                Text(card.name ?: "Not in your contacts", color = Fg, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                Text(card.number, color = Fg, fontSize = 15.sp)
                Spacer(Modifier.height(12.dp))
                Text("Message", color = FgSoft, fontSize = 12.sp)
                Text(card.body, color = Fg, fontSize = 15.sp, lineHeight = 22.sp)
                Spacer(Modifier.height(12.dp))
                Text("You can also approve this in Elevate OS on your computer.", color = FgSoft, fontSize = 13.sp)
            }
        },
        confirmButton = {
            TextButton(onClick = { onSend(card.id) }) { Text("Send", color = Fg, fontWeight = FontWeight.SemiBold) }
        },
        dismissButton = {
            TextButton(onClick = { onCancel(card.id) }) { Text("Cancel", color = FgSoft, fontWeight = FontWeight.SemiBold) }
        },
        containerColor = Raised,
    )
}
