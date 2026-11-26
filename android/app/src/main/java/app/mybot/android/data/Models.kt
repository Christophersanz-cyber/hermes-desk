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
    val needsLaptop: Boolean = false,
    val available: Boolean = true,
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

/** Link labels are only ever "Connected" or "Not connected". Banners explain the reason. */
fun LinkStatus.label(): String = if (this == LinkStatus.Connected) "Connected" else "Not connected"
