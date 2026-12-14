package com.zerohash.sdk.ui

import android.view.View
import android.view.ViewGroup
import android.widget.Button
import com.zerohash.sdk.internal.LoaderBrand
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class WebViewLoadingManagerTest {

    private val loadingManager = WebViewLoadingManager(
        context = RuntimeEnvironment.getApplication(),
        brand = LoaderBrand.ZEROHASH,
        isDarkMode = false
    )

    private fun descendants(view: View): List<View> {
        if (view !is ViewGroup) return listOf(view)
        return listOf(view) + (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) }
    }

    private fun button(label: String): View {
        return descendants(loadingManager.getView()).single {
            (it is Button && it.text == label) || it.contentDescription == label
        }
    }

    @Test
    fun `the error state offers retry and keeps close`() {
        loadingManager.showError("Failed to load")

        assertEquals(View.VISIBLE, button("Retry").visibility)
        assertEquals(View.VISIBLE, button("Close").visibility)
    }

    @Test
    fun `retry returns to the loading state without the retry button`() {
        loadingManager.showError("Failed to load")

        loadingManager.showLoading()

        assertEquals(View.GONE, button("Retry").visibility)
        assertEquals(View.VISIBLE, button("Close").visibility)
        assertEquals(View.VISIBLE, loadingManager.getView().visibility)
    }
}
