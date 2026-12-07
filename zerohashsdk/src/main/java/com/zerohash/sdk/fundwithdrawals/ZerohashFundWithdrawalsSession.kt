package com.zerohash.sdk.fundwithdrawals

import android.app.Activity
import android.content.Intent
import android.util.Log
import com.zerohash.sdk.BuildConfig
import com.zerohash.sdk.ZerohashAllowList
import com.zerohash.sdk.ZerohashApp
import com.zerohash.sdk.ZerohashError
import com.zerohash.sdk.ZerohashSession
import com.zerohash.sdk.Environment
import com.zerohash.sdk.Theme
import com.zerohash.sdk.internal.JwtValidator
import com.zerohash.sdk.internal.AppRedirect
import com.zerohash.sdk.internal.updateSessionJwt
import com.zerohash.sdk.ui.WebViewActivity

/**
 * Manages the lifecycle of a Fund Withdrawals session.
 *
 * Mirrors [com.zerohash.sdk.fund.ZerohashFundSession]: validates the JWT, then
 * launches [WebViewActivity] pointed at the `#fund-withdrawals` route. The
 * completion payload arrives over the bridge as a `fund-withdrawal` message.
 *
 * The payout destination is resolved from the JWT's `external_account_id`, so the
 * JWT must be minted with one — there is no destination picker in this flow.
 */
class ZerohashFundWithdrawalsSession internal constructor(
    private val jwt: String,
    private val environment: Environment,
    private val theme: Theme,
    private val allowList: ZerohashAllowList = ZerohashAllowList.DEFAULT,
    private val callbacks: FundWithdrawalsCallbacks,
    private val appRedirectUrl: String? = null
) {
    init {
        AppRedirect.requireAppLink(appRedirectUrl)
    }

    @Volatile private var session: ZerohashSession? = null
    private var hasPresented = false

    companion object {
        private const val TAG = "ZHFundWithdrawals"
        // Hash route served by the zerohash mobile web app (createHashRouter,
        // base "/mobile"). The route embeds the Fund Withdrawals web component
        // + iframe.
        private const val PATH = "/mobile/#fund-withdrawals"
    }

    /**
     * Present the Fund Withdrawals session.
     *
     * @param activity The activity to launch from
     * @return The created [ZerohashSession], or null if already presented or the
     *         JWT is invalid.
     */
    fun present(activity: Activity): ZerohashSession? {
        if (hasPresented) {
            Log.w(TAG, "Session already presented")
            return null
        }

        // Validate JWT structure and expiry before proceeding. Kept in step with
        // the Fund and Crypto Withdrawals sessions on purpose: a malformed or
        // expired token is reported as a ConfigurationError and no WebView is
        // launched, so the host gets the same contract on every flow.
        val validationResult = JwtValidator.validate(jwt)
        if (validationResult.isFailure) {
            val msg = validationResult.exceptionOrNull()?.message ?: "JWT validation failed"
            Log.e(TAG, "JWT validation failed: $msg")
            callbacks.onError(ZerohashError.ConfigurationError(msg))
            return null
        }

        hasPresented = true

        val newSession = ZerohashSession(app = ZerohashApp.FUND_WITHDRAWALS)
        session = newSession

        newSession.setOnCloseCallback {
            callbacks.onClose()
        }

        val callbackHandler = FundWithdrawalsCallbackHandler(callbacks)

        val url = "https://${environment.webHost}$PATH"

        val intent = Intent(activity, WebViewActivity::class.java).apply {
            putExtra(WebViewActivity.EXTRA_URL, url)
            putExtra(WebViewActivity.EXTRA_JWT, jwt)
            putExtra(WebViewActivity.EXTRA_ENVIRONMENT, environment.toWebValue())
            putExtra(WebViewActivity.EXTRA_THEME, theme.toWebValue())
            putExtra(WebViewActivity.EXTRA_APP_REDIRECT_URL, appRedirectUrl)
            putExtra(WebViewActivity.EXTRA_SESSION_ID, newSession.id)
            putExtra(WebViewActivity.EXTRA_WEB_HOST, environment.webHost)
            putStringArrayListExtra(
                WebViewActivity.EXTRA_ALLOW_HOSTS,
                ArrayList(allowList.hosts)
            )
        }

        WebViewActivity.setCallbackHandler(newSession.id, callbackHandler)

        try {
            if (BuildConfig.DEBUG) Log.d(TAG, "Starting WebViewActivity")
            activity.startActivity(intent)
        } catch (e: Exception) {
            // Remove stale handler on activity-start failure
            WebViewActivity.removeCallbackHandler(newSession.id)
            Log.e(TAG, "Failed to start WebViewActivity", e)
            callbacks.onError(
                ZerohashError.UnknownError("Failed to open Fund Withdrawals: ${e.message}")
            )
        }

        return newSession
    }

    /**
     * Gives the running flow a new JWT. Returns false if there is no active session or the JWT
     * is invalid, which also reaches the host as a [ZerohashError.ConfigurationError]. True means
     * the token was accepted: it reaches the page once the flow's screen is showing.
     */
    fun updateJwt(newJwt: String): Boolean =
        updateSessionJwt(session, newJwt, TAG, callbacks::onError)

    fun cancel() {
        session?.let { WebViewActivity.dismissSession(it.id) }
        session?.close()
        session = null
    }

    fun isActive(): Boolean = session?.isActive() ?: false
}
