package com.zerohash.sdk.ui

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.util.Log
import com.zerohash.sdk.BuildConfig
import com.zerohash.sdk.oauth.OAuthHandler

/**
 * Manages external navigation and OAuth flows.
 *
 * Routes to:
 * - handleOAuthFlow(): Uses [OAuthHandler] for OAuth authentication
 * - openInExternalBrowser(): Opens external links in browser
 *
 * Security hardening:
 * - Only https (and optionally http) URL schemes are permitted when opening a
 *   URL in the external browser. Dangerous schemes such as javascript:, file://,
 *   content:// and intent:// are rejected.
 * - URLs are not logged in release builds.
 */
class WebViewOAuthManager(
    private val activity: Activity,
    private val oauthHandler: OAuthHandler
) {
    companion object {
        private const val TAG = "WebViewOAuthManager"

        /**
         * Returns true if [url] has a scheme [ExternalSchemePolicy] allows.
         *
         * Uses [java.net.URI] instead of [android.net.Uri] so this pure helper
         * can be called from JVM unit tests without Android framework stubs.
         */
        internal fun isAllowedUrl(url: String): Boolean {
            if (url.isBlank()) return false
            return try {
                ExternalSchemePolicy.isAllowed(java.net.URI(url).scheme)
            } catch (e: Exception) {
                false
            }
        }
    }

    interface Delegate {
        fun onOAuthSuccess(connectionId: String?)
        fun onOAuthError(error: String)
        fun onOAuthCancel()
        fun onExternalOpenFailed(scheme: String)
    }

    var delegate: Delegate? = null

    /**
     * Handle navigation based on mobile target.
     */
    fun handleNavigation(url: String, mobileTarget: String?) {
        when (mobileTarget) {
            "oauth" -> handleOAuthFlow(url)
            "external" -> openInExternalBrowser(url)
            else -> {
                Log.w(TAG, "Unknown mobileTarget: $mobileTarget")
                openInExternalBrowser(url)
            }
        }
    }

    private fun handleOAuthFlow(url: String) {
        if (BuildConfig.DEBUG) Log.d(TAG, "Starting OAuth flow")

        oauthHandler.startOAuthFlow(url, object : OAuthHandler.OAuthCallback {
            override fun onSuccess(connectionId: String?) {
                if (BuildConfig.DEBUG) Log.d(TAG, "OAuth success")
                delegate?.onOAuthSuccess(connectionId)
            }

            override fun onError(error: String) {
                Log.e(TAG, "OAuth error: $error")
                delegate?.onOAuthError(error)
            }

            override fun onCancel() {
                if (BuildConfig.DEBUG) Log.d(TAG, "OAuth cancelled")
                delegate?.onOAuthCancel()
            }
        })
    }

    /**
     * Open URL in external browser.
     *
     * Validates scheme against [ExternalSchemePolicy] before dispatching the intent.
     */
    private fun openInExternalBrowser(url: String) {
        if (!isAllowedUrl(url)) {
            Log.w(TAG, "Blocked navigation to URL with disallowed scheme")
            delegate?.onOAuthError("Navigation blocked: URL scheme not permitted")
            return
        }

        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            if (BuildConfig.DEBUG) Log.d(TAG, "Opened external URL")
        } catch (e: ActivityNotFoundException) {
            Log.e(TAG, "No installed app can open the external URL")
            delegate?.onExternalOpenFailed(java.net.URI(url).scheme.lowercase())
        } catch (e: Exception) {
            Log.e(TAG, "Failed to open external URL", e)
            delegate?.onOAuthError("Failed to open URL: ${e.message}")
        }
    }

    /**
     * Handle OAuth callback intent.
     */
    fun handleOAuthCallback(intent: Intent?): Boolean {
        return oauthHandler.handleCallback(intent)
    }

    /**
     * Whether an OAuth flow is awaiting its redirect callback. The host activity
     * uses this to detect a Custom Tab back-out on resume.
     */
    val hasPendingOAuth: Boolean
        get() = oauthHandler.hasPendingFlow

    /**
     * Signal that the user returned without completing OAuth (Custom Tab
     * dismissed). Fires the cancel path so the web SDK stops waiting.
     */
    fun cancelPendingOAuth() {
        oauthHandler.cancelPendingFlow()
    }
}
