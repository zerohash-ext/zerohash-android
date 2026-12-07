package com.zerohash.sdk.internal

import com.zerohash.sdk.GenericEvent
import com.zerohash.sdk.ZerohashError
import com.zerohash.sdk.ZerohashSDK
import com.zerohash.sdk.fund.FundCallbacks
import com.zerohash.sdk.fund.FundCompletedEvent
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AppRedirectTest {

    @Test
    fun `tells an https App Link from every other link`() {
        assertTrue(AppRedirect.isAppLink("https://partner.example/wallet-return"))
        assertTrue(AppRedirect.isAppLink("HTTPS://partner.example/wallet-return"))
        assertFalse(AppRedirect.isAppLink("partnerapp://wallet-return"))
        assertFalse(AppRedirect.isAppLink("http://partner.example/wallet-return"))
        assertFalse(AppRedirect.isAppLink("wallet-return"))
        assertFalse(AppRedirect.isAppLink("partner app://wallet return"))
    }

    @Test
    fun `allows an https App Link`() {
        AppRedirect.requireAppLink("https://partner.example/wallet-return")
    }

    @Test
    fun `allows no url`() {
        AppRedirect.requireAppLink(null)
    }

    @Test(expected = IllegalArgumentException::class)
    fun `refuses a custom scheme`() {
        AppRedirect.requireAppLink("partnerapp://wallet-return")
    }

    @Test(expected = IllegalArgumentException::class)
    fun `refuses a relative url`() {
        AppRedirect.requireAppLink("wallet-return")
    }

    @Test(expected = IllegalArgumentException::class)
    fun `configure throws on a custom scheme`() {
        ZerohashSDK.configureFund(
            jwt = "test-jwt",
            callbacks = object : FundCallbacks {
                override fun onClose() {}
                override fun onError(error: ZerohashError) {}
                override fun onCompleted(event: FundCompletedEvent) {}
                override fun onEvent(event: GenericEvent) {}
            },
            appRedirectUrl = "partnerapp://wallet-return"
        )
    }
}
