package app.mybot.android.sms

import android.app.Notification
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Fills the in-memory list of recent texts that recentMessages reads. It sees every notification
 * Android shows, keeps only the default SMS app and Google Messages (see [captureNotification]),
 * and writes nothing to disk.
 */
class SmsNotificationListener : NotificationListenerService() {
    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val posted = sbn ?: return
        val notification = posted.notification ?: return
        if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        val extras = notification.extras ?: return
        val defaultSms = runCatching { Telephony.Sms.getDefaultSmsPackage(this) }.getOrNull()
        captureNotification(
            ring = SmsRuntime.ring,
            packageName = posted.packageName.orEmpty(),
            defaultSmsPackage = defaultSms,
            title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
            text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
            bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString(),
            postedAt = posted.postTime,
        )
    }
}
