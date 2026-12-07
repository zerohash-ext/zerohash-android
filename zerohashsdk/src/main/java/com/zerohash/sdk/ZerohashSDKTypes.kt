package com.zerohash.sdk

import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Identifies the Zerohash app type rendered by the SDK.
 */
enum class ZerohashApp {
    FUND,
    CRYPTO_DEPOSITS,
    CRYPTO_WITHDRAWALS,
    FUND_WITHDRAWALS
}

/**
 * Theme configuration for the SDK UI.
 *
 * The embedded zerohash mobile web app expects the web theme vocabulary
 * `'auto' | 'light' | 'dark'`, so [SYSTEM] maps to `"auto"` (the web app reads
 * the OS preference for `auto`).
 */
enum class Theme {
    LIGHT,
    DARK,
    SYSTEM;

    fun toWebValue(): String = when (this) {
        LIGHT -> "light"
        DARK -> "dark"
        SYSTEM -> "auto"
    }
}

/**
 * Environment configuration (sandbox or production).
 */
enum class Environment {
    SANDBOX,
    PRODUCTION,

    /**
     * INTERNAL TESTING ONLY — zerohash's pre-release gating environment. Not for
     * partner use; the SDK rejects it in non-debuggable (release) builds.
     */
    GATING,

    /**
     * INTERNAL TESTING ONLY — zerohash's dev environment (AT-854). Like [GATING]
     * it lives behind the corporate VPN (private VPC), so it is only reachable
     * from an in-network device/emulator. Not for partner use; the SDK rejects it
     * in non-debuggable (release) builds.
     */
    DEV;

    /**
     * Native vocabulary forwarded to the web app via the `jwt` message
     * (`{ token, env }`). The mobile web app passes the internal envs through so
     * the Fund iframe resolves from the matching CDN host (see [webHost]) instead
     * of collapsing to cert; partner-facing envs keep the production/sandbox
     * vocabulary.
     */
    fun toWebValue(): String = when (this) {
        SANDBOX -> "sandbox"
        PRODUCTION -> "production"
        GATING -> "gating"
        DEV -> "dev"
    }

    /**
     * Host of the embedded zerohash mobile web app for this environment.
     *
     * Single source of truth shared by the session base-URL builders and the
     * WebView's trusted-origin check. This is the host the WebView loads —
     * the zerohash-branded mobile web app (the same build artifact is also
     * served from the legacy `sdk.connect.xyz` / `sdk.sandbox.connect.xyz`
     * hosts). Its `#fund` route internally embeds the Fund web component + iframe.
     *
     * NOTE: on mobile, external-source OAuth returns through the native bridge
     * (Custom Tabs -> connectsdk-oauth://<applicationId>), NOT the web popup path — so
     * that web origin allowlist does not gate this host. The real OAuth dependency is that
     * connection-service returns that callback URI, independent of the web host.
     */
    internal val webHost: String
        get() = when (this) {
            SANDBOX -> "sdk-cdn.cert.zerohash.com"
            PRODUCTION -> "sdk-cdn.zerohash.com"
            GATING -> "sdk-cdn.gating.0hash.com"
            DEV -> "sdk-cdn.dev.0hash.com"
        }

    /**
     * Internal-only environments point at zerohash's private, VPN-gated
     * infrastructure and must never run in a shipped partner app. Because Kotlin
     * enums cannot be conditionally compiled out like iOS's `#if DEBUG` case, the
     * SDK enforces this at runtime (see `ZerohashFundSession.present`), rejecting
     * these envs when the host app is not debuggable.
     */
    internal val isInternalOnly: Boolean
        get() = this == GATING || this == DEV
}

/**
 * Represents an active Zerohash session with lifecycle management.
 *
 * [_isActive] uses [AtomicBoolean] and [close] uses compareAndSet so that
 * concurrent calls to [close] are safe — the cleanup branch executes exactly
 * once regardless of how many threads call it simultaneously.
 */
class ZerohashSession internal constructor(
    val id: String = UUID.randomUUID().toString(),
    val app: ZerohashApp
) {
    private val _isActive = AtomicBoolean(true)
    private var onCloseCallback: (() -> Unit)? = null

    /**
     * Check if the session is currently active.
     */
    fun isActive(): Boolean = _isActive.get()

    /**
     * Close the session and trigger cleanup.
     *
     * Thread-safe: the callback is invoked at most once even if [close] is
     * called concurrently from multiple threads.
     */
    fun close() {
        if (_isActive.compareAndSet(true, false)) {
            onCloseCallback?.invoke()
        }
    }

    internal fun setOnCloseCallback(callback: () -> Unit) {
        onCloseCallback = callback
    }
}

/**
 * Comprehensive error types for the Zerohash SDK.
 *
 * The web codes mirror the Fund SDK `ErrorPayload.errorCode` values plus the
 * SDK-side errors raised natively (config/WebView/OAuth).
 */
sealed class ZerohashError : Exception() {
    data class NetworkError(override val message: String) : ZerohashError()
    data class AuthenticationError(override val message: String) : ZerohashError()
    data class ValidationError(override val message: String) : ZerohashError()
    data class NotFoundError(override val message: String) : ZerohashError()
    data class ServerError(override val message: String) : ZerohashError()
    data class ClientError(override val message: String) : ZerohashError()
    data class ConfigurationError(override val message: String) : ZerohashError()
    data class WebViewError(override val message: String) : ZerohashError()
    data class OAuthError(override val message: String) : ZerohashError()
    data class UnknownError(override val message: String) : ZerohashError()

    companion object {
        /**
         * Convert Fund web error codes ([ErrorPayload.errorCode]) to typed errors.
         *
         * `webview_unsupported` is the exception: it originates natively, not from
         * the web app, when the device's WebView cannot enforce the bridge's
         * per-frame origin check. Kept here so hosts get one typed error surface.
         */
        fun fromWebError(code: String?, message: String): ZerohashError {
            return when (code) {
                "network_error" -> NetworkError(message)
                "auth_error" -> AuthenticationError(message)
                "validation_error" -> ValidationError(message)
                "not_found_error" -> NotFoundError(message)
                "server_error" -> ServerError(message)
                "client_error" -> ClientError(message)
                "config_error" -> ConfigurationError(message)
                "oauth_error" -> OAuthError(message)
                "webview_unsupported" -> WebViewError(message)
                else -> UnknownError(message)
            }
        }
    }
}

/**
 * Base callback interface for all Zerohash apps.
 *
 * Names match the zerohash web SDK's callback contract so a partner integrating
 * on web and native writes the same handlers.
 */
interface AppCallbacks {
    /**
     * Called when the session is closed by user or programmatically.
     */
    fun onClose()

    /**
     * Called when an SDK or request error occurs (network, auth, validation,
     * config). A flow's own terminal failure is *not* an error — it arrives on
     * the flow's `onFailed` with the transaction's details instead.
     */
    fun onError(error: ZerohashError)

    /**
     * Called once the flow has finished loading and is ready — the point at
     * which the loading indicator gives way to the flow's first screen.
     *
     * Default no-op so existing hosts need not implement it.
     */
    fun onLoaded() {}

    /**
     * Called for generic events from the web application.
     */
    fun onEvent(event: GenericEvent)
}

/**
 * Internal protocol for handling callbacks with raw data.
 */
internal interface CallbackHandler {
    fun handleClose()
    fun handleError(code: String?, message: String, data: JSONObject?)
    fun handleEvent(type: String, data: JSONObject?)
    fun handleLoaded() {}
    fun handleDeposit(data: JSONObject?) {}

    /**
     * Status of a deposit funded from an external source, posted as
     * `deposit-status`. Separate from [handleDeposit], which means the deposit
     * completed. Default no-op so flows without an external-source path (crypto
     * withdrawals) need not implement it.
     */
    fun handleDepositStatus(data: JSONObject?) {}

    /**
     * Crypto Deposits completion, posted by the mobile web app as a
     * `crypto-deposit` message. Its own channel rather than [handleDeposit]:
     * that one already means Fund's completion and carries a different shape
     * (`transactionId`/`fundId` rather than `depositId`/`network`). Default no-op
     * so the other flows need not implement it.
     */
    fun handleCryptoDeposit(data: JSONObject?) {}

    /**
     * Crypto Withdrawals completion, posted by the mobile web app as a
     * `crypto-withdrawal` message. Default no-op so deposit-only flows (Fund)
     * need not implement it.
     */
    fun handleCryptoWithdrawal(data: JSONObject?) {}

    /**
     * Terminal *failed* transaction, posted as `transaction-failed`. Emitted by
     * Fund, Crypto Withdrawals and Crypto Deposits — a session runs one flow, and
     * the payload is that flow's failure data. Fund Withdrawals has no such
     * message.
     */
    fun handleTransactionFailed(data: JSONObject?) {}

    /**
     * Fund Withdrawals completion, posted by the mobile web app as a
     * `fund-withdrawal` message. A separate channel from `crypto-withdrawal`
     * because the payload shape differs (a resolved `externalAccountId` rather
     * than a `withdrawalRequestId`). Default no-op so the other flows need not
     * implement it.
     */
    fun handleFundWithdrawal(data: JSONObject?) {}
}

/**
 * Generic event wrapper with convenience accessors.
 */
data class GenericEvent(
    val type: String,
    val data: JSONObject?
) {
    fun getString(key: String): String? = data?.optString(key)
    fun getInt(key: String): Int? = data?.optInt(key)
    fun getBool(key: String): Boolean? = data?.optBoolean(key)
    fun getObject(key: String): JSONObject? = data?.optJSONObject(key)
    fun getDouble(key: String): Double? = data?.optDouble(key)
}

/**
 * Status of a deposit funded from a connected external account — the shared
 * "auth as a feature" integrations path. Delivered to
 * [com.zerohash.sdk.fund.FundCallbacks.onDeposit] and
 * [com.zerohash.sdk.cryptodeposits.CryptoDepositsCallbacks.onDeposit].
 *
 * One type serves both because the payload is built by the shared web hook
 * (`useHandleDepositStatus`), not by the host SDK, so it is identical whichever
 * flow the session is running. It arrives on the `deposit-status` bridge message
 * in both cases.
 *
 * A different shape from a flow's completion event: this path reports a *status*,
 * so it carries the status value, its human-readable detail, and the
 * account-matching validation. `status` arrives as an object
 * (`{ value, details, occurredAt }`) and there is no flat `success` field, so both
 * are derived from `status.value` — matching how connect-android and connect-ios
 * parse the same payload.
 */
data class IntegrationsDepositEvent(
    val depositId: String?,
    /** Status value, e.g. `PROCESSED`, `FAILED`, `PENDING`. */
    val status: String?,
    /** Human-readable detail for the status. */
    val statusDetails: String?,
    /** When the status occurred (ISO 8601). */
    val statusOccurredAt: String?,
    /**
     * True once the deposit is processed **and** account matching is not holding
     * it back. False while pending, verifying or failed.
     */
    val success: Boolean,
    val assetId: String?,
    val networkId: String?,
    val amount: String?,
    /** Account-matching validation status, e.g. `PENDING`, `VALID`, `INVALID`, `ERROR`. */
    val accountMatchingStatus: String?,
    /**
     * Why account matching failed. On a name mismatch this is the only explanation
     * available anywhere in the stack, so prefer it over reporting a bare id.
     */
    val accountMatchingReason: String?,
    val rawData: JSONObject?,
    /**
     * Fund the deposit was credited to: the same `fundId` as Fund's
     * [com.zerohash.sdk.fund.FundCompletedEvent] and the Fund webhook's `fund_id`.
     * Set only for a Fund deposit, and only once the deposit is matched on-chain.
     */
    val fundId: String? = null,
    /**
     * Backend transaction id: the same `transactionId` as Fund's
     * [com.zerohash.sdk.fund.FundCompletedEvent] and the Fund webhook's
     * `transaction_id`. Set only for a Fund deposit, once it is processed, so it can
     * be absent while [fundId] is set. Not always the chain hash: on UTXO chains it
     * carries the output index (`<hash>-<vout>`).
     */
    val transactionId: String? = null
) {
    companion object {
        private fun JSONObject.optStringOrNull(key: String): String? =
            if (has(key) && !isNull(key)) getString(key) else null

        /**
         * The one status the shared integrations flow treats as success. Unlike
         * Auth — which also accepts CONFIRMED, gated on a profile flag that never
         * reaches the bridge — `useHandleDepositStatus` in `integrations-flow`
         * shows the success screen only at PROCESSED, so CONFIRMED is still in
         * flight here.
         */
        private const val SUCCESS_STATUS = "processed"

        /**
         * Account-matching states the web flow routes away from success before it
         * ever looks at the status: PENDING shows the verifying screen, INVALID
         * and ERROR show the failed screen. Absent, VALID, or any value we don't
         * know yet falls through to the status check, exactly as the web hook
         * does.
         */
        private val NON_SUCCESS_MATCHING_STATUSES = setOf("pending", "invalid", "error")

        fun fromJSON(data: JSONObject?): IntegrationsDepositEvent {
            val status = data?.optJSONObject("status")
            val statusValue = status?.optStringOrNull("value")
            val validation = data?.optJSONObject("accountMatchingValidation")
            val matchingStatus = validation?.optStringOrNull("status")
            return IntegrationsDepositEvent(
                depositId = data?.optStringOrNull("depositId"),
                status = statusValue,
                statusDetails = status?.optStringOrNull("details"),
                statusOccurredAt = status?.optStringOrNull("occurredAt"),
                success = statusValue?.lowercase() == SUCCESS_STATUS &&
                    matchingStatus?.lowercase() !in NON_SUCCESS_MATCHING_STATUSES,
                assetId = data?.optStringOrNull("assetId"),
                networkId = data?.optStringOrNull("networkId"),
                amount = data?.optStringOrNull("amount"),
                accountMatchingStatus = matchingStatus,
                accountMatchingReason = validation?.optStringOrNull("reason"),
                rawData = data,
                fundId = data?.optStringOrNull("fundId"),
                transactionId = data?.optStringOrNull("transactionId")
            )
        }
    }
}
