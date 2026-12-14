package com.zerohash.sdk.ui

import android.app.Activity
import android.os.Looper
import android.webkit.WebView
import com.zerohash.sdk.CallbackHandler
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class WebViewMessageHandlerContentTimeoutTest {

    private class RecordingCallbackHandler : CallbackHandler {
        val events = mutableListOf<Pair<String, JSONObject?>>()
        override fun handleClose() = Unit
        override fun handleError(code: String?, message: String, data: JSONObject?) = Unit
        override fun handleEvent(type: String, data: JSONObject?) {
            events += type to data
        }
    }

    private class RecordingDelegate : WebViewMessageHandler.Delegate {
        var contentTimeoutCount = 0
        override fun onContentReady() = Unit
        override fun onContentTimeout() {
            contentTimeoutCount += 1
        }
        override fun onNavigate(url: String, mobileTarget: String?) = Unit
        override fun onSessionClose() = Unit
        override fun onAutomationRequest(request: JSONObject) = Unit
        override fun onTerminalError() = Unit
    }

    private val callbacks = RecordingCallbackHandler()
    private val delegate = RecordingDelegate()
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val webView = WebView(activity).also { activity.setContentView(it) }
    private val handler = WebViewMessageHandler(
        webView = webView,
        jwt = "a.b.c",
        environment = "sandbox",
        theme = "light",
        oauthCallbackUri = "connectsdk-oauth://com.partner.app",
        callbackHandler = callbacks
    ).apply { delegate = this@WebViewMessageHandlerContentTimeoutTest.delegate }

    @Test
    fun `content timeout reaches onEvent with its details and the delegate`() {
        handler.handleVerifiedMessage(
            """{"type":"content-timeout","component":"zerohash-crypto-withdrawals","timeout":5000,"timestamp":1}"""
        )
        shadowOf(Looper.getMainLooper()).idle()

        assertEquals(1, delegate.contentTimeoutCount)
        assertEquals(1, callbacks.events.size)
        val (type, data) = callbacks.events.single()
        assertEquals("content-timeout", type)
        assertEquals("zerohash-crypto-withdrawals", data?.getString("component"))
        assertEquals(5000, data?.getInt("timeout"))
        assertFalse(data?.has("type") ?: true)
    }
}
