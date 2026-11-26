package app.mybot.android

import app.mybot.android.data.ActiveLink
import app.mybot.android.data.AuthCallback
import app.mybot.android.data.CloudSession
import app.mybot.android.data.LinkStatus
import app.mybot.android.data.Pkce
import app.mybot.android.data.chooseLink
import app.mybot.android.data.connectorLabel
import app.mybot.android.data.googleAuthorizeUrl
import app.mybot.android.data.label
import app.mybot.android.data.needsRefresh
import app.mybot.android.data.normalizeCloudUrl
import app.mybot.android.data.parseAuthCallback
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CloudTest {
    @Test
    fun pkceMatchesRfc7636Example() {
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuEwR4KTFXOM", Pkce.challenge("dBjftJeZ4CVP-mJ92IGhSRoKUIPzKXJG3fDM5j3zsoE"))
    }

    @Test
    fun pkceVerifierIsUrlSafeAndLongEnough() {
        val verifier = Pkce.verifier()
        assertTrue(verifier.length in 43..128)
        assertTrue(verifier.all { it.isLetterOrDigit() || it == '-' || it == '_' })
    }

    @Test
    fun googleUrlUsesPkceAndTheAppRedirect() {
        val url = googleAuthorizeUrl("https://abc.supabase.co/", "CHALLENGE")
        assertTrue(url.startsWith("https://abc.supabase.co/auth/v1/authorize?provider=google"))
        assertTrue(url.contains("redirect_to=app.mybot.android%3A%2F%2Fauth-callback"))
        assertTrue(url.contains("code_challenge=CHALLENGE"))
        assertTrue(url.contains("code_challenge_method=s256"))
    }

    @Test
    fun readsTheAuthCallback() {
        assertEquals(AuthCallback.Code("abc123"), parseAuthCallback("app.mybot.android://auth-callback?code=abc123"))
        assertTrue(parseAuthCallback("app.mybot.android://auth-callback?error=access_denied&error_description=User%20said%20no") is AuthCallback.Failed)
        assertNull(parseAuthCallback("https://evil.example/auth-callback?code=abc"))
        assertNull(parseAuthCallback(null))
    }

    @Test
    fun cloudIsTriedFirstThenTailscale() {
        assertEquals(ActiveLink.Cloud, chooseLink(signedIn = true, cloudReachable = true, paired = true, companionReachable = true))
        assertEquals(ActiveLink.Tailscale, chooseLink(signedIn = true, cloudReachable = false, paired = true, companionReachable = true))
        assertEquals(ActiveLink.Tailscale, chooseLink(signedIn = false, cloudReachable = false, paired = true, companionReachable = true))
        assertEquals(ActiveLink.None, chooseLink(signedIn = true, cloudReachable = false, paired = false, companionReachable = false))
        assertEquals("Cloud", ActiveLink.Cloud.label())
        assertEquals("Laptop (Tailscale)", ActiveLink.Tailscale.label())
    }

    @Test
    fun cloudAddressMustBeHttps() {
        assertEquals("https://mybot.example.com", normalizeCloudUrl("https://MyBot.example.com/path"))
        assertEquals("https://mybot.example.com", normalizeCloudUrl("mybot.example.com"))
        assertNull(normalizeCloudUrl("http://mybot.example.com"))
        assertNull(normalizeCloudUrl(""))
    }

    @Test
    fun refreshesInTheLastMinute() {
        val session = CloudSession("a", "r", expiresAtMs = 1_000_000L, email = "")
        assertTrue(needsRefresh(session, 950_000L))
        assertFalse(needsRefresh(session, 900_000L))
    }

    @Test
    fun linkLabelsAreOnlyConnectedOrNotConnected() {
        val labels = LinkStatus.values().map { it.label() }.toSet() + setOf(connectorLabel(true), connectorLabel(false))
        assertEquals(setOf("Connected", "Not connected"), labels)
    }

    @Test
    fun appVersionIsOneOneZero() {
        assertEquals("1.1.0", APP_VERSION_NAME)
    }
}
