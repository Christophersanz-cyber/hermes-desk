package app.mybot.android.data

/**
 * Recreate an encrypted preference file once when the Android Keystore key
 * behind it was wiped or invalidated. A second failure is returned to the caller.
 */
fun <T> openOrRecover(create: () -> T, recover: () -> Unit): T {
    return try {
        create()
    } catch (_: Exception) {
        recover()
        create()
    }
}
