package com.zerohash.sdk.internal

import java.net.URI
import java.net.URISyntaxException

/**
 * Validation for the partner app link that brings the user back from another
 * app, such as a wallet after a WalletConnect approval.
 */
internal object AppRedirect {
    /** The URL as a [URI] when it is absolute, else null. */
    fun parse(url: String): URI? = try {
        URI(url).takeIf { !it.scheme.isNullOrEmpty() }
    } catch (e: URISyntaxException) {
        null
    }

    /** An https App Link is the one kind of link every wallet browser reopens the host app with. */
    fun isAppLink(url: String): Boolean = parse(url)?.scheme.equals("https", ignoreCase = true)

    /**
     * @throws IllegalArgumentException when [url] is set but is not an https App Link.
     * A custom scheme is refused: some wallet in-app browsers cannot reopen the host app with one.
     */
    fun requireAppLink(url: String?) {
        require(url == null || isAppLink(url)) {
            "appRedirectUrl must be an App Link (https): $url"
        }
    }
}
