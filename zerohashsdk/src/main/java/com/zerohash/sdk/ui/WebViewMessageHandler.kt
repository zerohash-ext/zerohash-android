package com.zerohash.sdk.ui

import android.util.Log
import android.webkit.WebView
import com.zerohash.sdk.internal.WalletReturn
import org.json.JSONObject
import com.zerohash.sdk.BuildConfig
import com.zerohash.sdk.CallbackHandler
import com.zerohash.sdk.oauth.OAuthCallbackUri

/**
 * JavaScript↔Kotlin communication bridge.
 *
 * One reception path: [WebViewActivity] registers this handler via
 * `WebViewCompat.addWebMessageListener` with [targetOrigin] as the only
 * allowed-origin rule. Origin filtering happens **per-frame** inside the WebView
 * runtime, so a cross-origin frame cannot reach [handleVerifiedMessage] even if
 * it tries to call `NativeAndroid.postMessage`.
 *
 * There is deliberately no `@JavascriptInterface` fallback for WebViews without
 * `WEB_MESSAGE_LISTENER`. `addJavascriptInterface` injects into *every* frame,
 * and the top-frame URL is the only thing the SDK could check from there — which
 * says nothing about the frame that actually called. Since this bridge drives
 * credential automation and the withdraw flow, [WebViewActivity] refuses the
 * session on such devices instead. Matches zerohash-ios, which validates
 * `frameInfo.securityOrigin` per message.
 *
 * The [allowedHost] drives both the inbound origin check and the outbound
 * `window.postMessage` target — it is set per-session from [Environment.webHost]
 * so sandbox sessions talk to `sdk-cdn.cert.zerohash.com` and production
 * sessions talk to `sdk-cdn.zerohash.com`.
 *
 * The bridge contract matches the zerohash mobile web app:
 * inbound (web→native) `page-ready`, `content-ready`, `content-timeout`, `navigate`, `close`,
 * `error`, `event`, `deposit`, `deposit-status`, `crypto-deposit`,
 * `crypto-withdrawal`, `fund-withdrawal`, `transaction-failed`;
 * outbound (native→web) `jwt`, `config`.
 */
internal class WebViewMessageHandler(
    private val webView: WebView,
    jwt: String,
    private val environment: String,
    private val theme: String,
    private val appRedirectUrl: String? = null,
    /** The app-scoped OAuth callback URI (see [OAuthCallbackUri]). */
    private val oauthCallbackUri: String,
    private val callbackHandler: CallbackHandler,
    /** Trusted host for this session — derived from [Environment.webHost]. */
    private val allowedHost: String = "sdk-cdn.zerohash.com"
) {
    @Volatile private var jwt: String = jwt

    companion object {
        private const val TAG = "WebViewMessageHandler"
        const val INTERFACE_NAME = "NativeAndroid"
        private const val EVENT_CONTENT_TIMEOUT = "content-timeout"

        /** Wire role marking an inbound scraping-bridge request (`ZeroAuthRequest`). */
        private const val ROLE_HOST = "zeroauth-host"

        /**
         * Fallback constant kept for tests that don't supply an explicit
         * environment. Prefer [WebViewMessageHandler.targetOrigin] at runtime.
         */
        const val TARGET_ORIGIN = "https://sdk-cdn.zerohash.com"

        /** The outbound `config` message body. */
        internal fun configMessage(
            theme: String,
            appRedirectUrl: String?,
            oauthCallbackUri: String
        ): JSONObject = JSONObject().apply {
            put("theme", theme)
            appRedirectUrl?.let { put("appRedirectUrl", it) }
            put("oauthCallbackUri", oauthCallbackUri)
        }
    }

    /**
     * The exact postMessage target origin for this session.
     * Used both for outbound messages and as the WebMessageListener origin rule.
     */
    val targetOrigin: String get() = "https://$allowedHost"

    interface Delegate {
        fun onContentReady()
        fun onContentTimeout()
        fun onNavigate(url: String, mobileTarget: String?)
        fun onSessionClose()

        /**
         * A scraping-bridge request (`role:"zeroauth-host"`) arrived on this
         * channel. Routed to the activity, which owns the Activity + coroutine
         * scope the native platform flows need. [request] is the parsed
         * `ZeroAuthRequest` envelope.
         */
        fun onAutomationRequest(request: JSONObject)

        /**
         * The web app surfaced a terminal `error` (`{errorCode, reason}`).
         * Notification only — the web app owns what the user sees next, and it
         * routes to its error screen just *after* this fires. Distinct from
         * [onSessionClose], which tears the whole session down.
         */
        fun onTerminalError()
    }

    var delegate: Delegate? = null

    /**
     * Entry point for messages whose origin has already been verified by the
     * WebView framework (WebMessageListener with allowedOriginRules).
     */
    internal fun handleVerifiedMessage(message: String) {
        dispatchMessage(message)
    }

    private fun dispatchMessage(message: String) {
        try {
            val json = JSONObject(message)

            // Scraping-bridge requests share this channel but use a different
            // protocol: they carry role:"zeroauth-host" and an `operation`, not a
            // `type`. Route them to the bridge (matches iOS NativeIOSMessageHandler
            // dispatching by role).
            if (json.optString("role") == ROLE_HOST) {
                webView.post { delegate?.onAutomationRequest(json) }
                return
            }

            val type = json.optString("type")
            val data = json.optJSONObject("data")

            if (BuildConfig.DEBUG) Log.d(TAG, "Received message type: $type")

            when (type) {
                "page-ready" -> handlePageReady()
                "content-ready" -> handleContentReady()
                "content-timeout" -> handleContentTimeout(json)
                "navigate" -> handleNavigate(data)
                "close" -> handleClose()
                "error" -> handleError(data)
                "event" -> handleEvent(data)
                "deposit" -> handleDeposit(data)
                "deposit-status" -> handleDepositStatus(data)
                "crypto-deposit" -> handleCryptoDeposit(data)
                "crypto-withdrawal" -> handleCryptoWithdrawal(data)
                "fund-withdrawal" -> handleFundWithdrawal(data)
                "transaction-failed" -> handleTransactionFailed(data)
                else -> Log.w(TAG, "Unknown message type: $type")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to parse message", e)
        }
    }

    private fun handlePageReady() {
        // Config first: the web layer mounts the SDK on the JWT, and reads
        // appRedirectUrl and oauthCallbackUri only once, at mount.
        sendConfig()
        sendJWT()
    }

    private fun handleContentReady() {
        webView.post {
            delegate?.onContentReady()
        }
    }

    private fun handleContentTimeout(message: JSONObject) {
        val details = JSONObject(message.toString()).apply { remove("type") }
        webView.post {
            callbackHandler.handleEvent(EVENT_CONTENT_TIMEOUT, details)
            delegate?.onContentTimeout()
        }
    }

    private fun handleNavigate(data: JSONObject?) {
        val url = data?.optString("url") ?: return
        val mobileTarget = data.optString("mobileTarget")

        webView.post {
            delegate?.onNavigate(url, mobileTarget)
        }
    }

    private fun handleClose() {
        webView.post {
            callbackHandler.handleClose()
            delegate?.onSessionClose()
        }
    }

    /**
     * Fund error payloads carry `{ errorCode, reason }`; older/other flows use
     * `{ code, message }`. Read both so the typed error mapping works either way.
     */
    private fun handleError(data: JSONObject?) {
        val code = data?.optString("errorCode")?.takeIf { it.isNotBlank() }
            ?: data?.optString("code")?.takeIf { it.isNotBlank() }
        val message = data?.optString("reason")?.takeIf { it.isNotBlank() }
            ?: data?.optString("message")?.takeIf { it.isNotBlank() }
            ?: "Unknown error"

        webView.post {
            callbackHandler.handleError(code, message, data)
            delegate?.onTerminalError()
        }
    }

    private fun handleEvent(data: JSONObject?) {
        // The mobile bridge flattens events and carries the original type in
        // `eventType` (the `data` object spreads `...event.data`).
        val eventType = data?.optString("eventType")?.takeIf { it.isNotBlank() }
            ?: data?.optString("type")?.takeIf { it.isNotBlank() }
            ?: "unknown"

        webView.post {
            callbackHandler.handleEvent(eventType, data)
        }
    }

    private fun handleDeposit(data: JSONObject?) {
        webView.post {
            callbackHandler.handleDeposit(data)
        }
    }

    /**
     * Status of a deposit funded from an external source, posted as
     * `deposit-status`. Its own message type because [handleDeposit] already means
     * the deposit *completed* — a status there would report that the money arrived
     * while the deposit is still verifying, or has failed. Non-terminal: it can
     * arrive more than once per deposit.
     */
    private fun handleDepositStatus(data: JSONObject?) {
        webView.post {
            callbackHandler.handleDepositStatus(data)
        }
    }

    /**
     * Crypto Deposits completion, posted as `crypto-deposit`. Its own message
     * type rather than `deposit`, which already means Fund's completion here and
     * carries a different shape. On a deposit funded from a connected account
     * this follows the `deposit-status` messages; on a manual one it is the only
     * report.
     */
    private fun handleCryptoDeposit(data: JSONObject?) {
        webView.post {
            callbackHandler.handleCryptoDeposit(data)
        }
    }

    private fun handleCryptoWithdrawal(data: JSONObject?) {
        webView.post {
            callbackHandler.handleCryptoWithdrawal(data)
        }
    }

    private fun handleFundWithdrawal(data: JSONObject?) {
        webView.post {
            callbackHandler.handleFundWithdrawal(data)
        }
    }

    /**
     * Terminal *failed* transaction, posted as `transaction-failed`. Deliberately
     * not routed through [handleError]: this is the flow's own outcome and carries
     * the transaction's details, so it reaches `onFailed` rather than `onError`.
     */
    private fun handleTransactionFailed(data: JSONObject?) {
        webView.post {
            callbackHandler.handleTransactionFailed(data)
        }
    }

    private fun sendJWT() {
        val jwtMessage = JSONObject().apply {
            put("token", jwt)
            put("env", environment)
        }
        sendMessageToWeb("jwt", jwtMessage)
    }

    // Stored, not only sent: a later `page-ready` must send the new token.
    fun updateJwt(newJwt: String) {
        jwt = newJwt
        sendJWT()
    }

    private fun sendConfig() {
        sendMessageToWeb("config", configMessage(theme, appRedirectUrl, oauthCallbackUri))
    }

    fun sendOAuthSuccess(connectionId: String?) {
        val oauthMessage = JSONObject().apply {
            put("success", true)
            connectionId?.let { put("connectionId", it) }
        }
        // Web contract: the OAuth flow's `waitForConnectionId` listens for
        // `oauth-success` / `oauth-error` (matches connect-ios). The host relays
        // this into the iframe, where `data.connectionId` resolves the flow.
        sendMessageToWeb("oauth-success", oauthMessage)
    }

    /**
     * [AppRedirectActivity] hands the host's `appRedirectUrl` here when another app reopened
     * it. When the deposit page did so after a wallet broadcast, the URL carries the
     * transaction id; only a URL matching the configured redirect with a well-formed id
     * is passed on to the web SDK, which only picks its waiting screen from it.
     */
    fun handleWalletReturn(url: String?): Boolean {
        val txId = WalletReturn.transactionId(url, appRedirectUrl) ?: return false
        sendMessageToWeb("wallet-return", JSONObject().apply { put("txId", txId) })
        return true
    }

    fun sendOAuthError(error: String) {
        val oauthMessage = JSONObject().apply {
            put("success", false)
            put("error", error)
        }
        sendMessageToWeb("oauth-error", oauthMessage)
    }

    // Only the scheme goes back: a wallet link carries a WalletConnect pairing secret.
    fun sendExternalOpenFailed(scheme: String) {
        sendMessageToWeb("external-open-failed", JSONObject().apply { put("scheme", scheme) })
    }

    /**
     * Outbound message — uses exact [targetOrigin] (never wildcard).
     */
    private fun sendMessageToWeb(type: String, data: JSONObject) {
        val message = JSONObject().apply {
            put("type", type)
            put("data", data)
        }

        val script = "window.postMessage(${message}, '$targetOrigin');"

        webView.post {
            webView.evaluateJavascript(script) { result ->
                if (BuildConfig.DEBUG) Log.d(TAG, "Sent message type: $type, result: $result")
            }
        }
    }
}
