package com.zerohash.sdk.ui

import android.app.Activity
import com.zerohash.sdk.oauth.OAuthCallbackUri
import com.zerohash.sdk.oauth.OAuthHandler
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class WebViewOAuthManagerTest {

    private class RecordingDelegate : WebViewOAuthManager.Delegate {
        val failedSchemes = mutableListOf<String>()
        val errors = mutableListOf<String>()

        override fun onOAuthSuccess(connectionId: String?) = Unit
        override fun onOAuthCancel() = Unit
        override fun onOAuthError(error: String) {
            errors += error
        }

        override fun onExternalOpenFailed(scheme: String) {
            failedSchemes += scheme
        }
    }

    private val activity = Robolectric.buildActivity(Activity::class.java).create().get()
    private val recorder = RecordingDelegate()
    private val manager = WebViewOAuthManager(
        activity,
        OAuthHandler(activity, OAuthCallbackUri.buildForApp("com.partner.app"))
    ).apply { delegate = recorder }

    private val walletLink = "OKXWallet://main/wc?uri=wc%3Aabc"

    @Test
    fun `reports the scheme of a link no installed app can open`() {
        shadowOf(RuntimeEnvironment.getApplication()).checkActivities(true)

        manager.handleNavigation(walletLink, "external")

        assertEquals(listOf("okxwallet"), recorder.failedSchemes)
        assertTrue(recorder.errors.isEmpty())
    }

    @Test
    fun `reports nothing when an app opens the link`() {
        manager.handleNavigation(walletLink, "external")

        assertTrue(recorder.failedSchemes.isEmpty())
        assertTrue(recorder.errors.isEmpty())
        assertEquals(walletLink, shadowOf(activity).nextStartedActivity.dataString)
    }
}
