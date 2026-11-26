package app.mybot.android.data

data class Bot(
    val slug: String,
    val displayName: String,
    val title: String = "",
    val avatar: String = "",
    val pinned: Boolean = false,
    val preview: String = "",
    val protected: Boolean = false,
    val unread: Int = 0,
)

data class ChatMessage(
    val id: String,
    val role: String,
    val text: String,
    val createdAt: String = "",
    val approvalState: String? = null,
)

data class QueuedMessage(
    val id: String,
    val slug: String,
    val text: String,
    val createdAt: Long,
)

enum class LinkStatus {
    Connected,
    Reconnecting,
    LaptopOffline,
    TailscaleOff,
    Unpaired,
}

fun LinkStatus.label(): String = when (this) {
    LinkStatus.Connected -> "Connected"
    LinkStatus.Reconnecting -> "Reconnecting"
    LinkStatus.LaptopOffline -> "Laptop offline"
    LinkStatus.TailscaleOff -> "Tailscale off"
    LinkStatus.Unpaired -> "Not paired"
}
