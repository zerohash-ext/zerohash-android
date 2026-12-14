package com.zerohash.sdk.ui

import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.content.Context
import android.graphics.Color
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import android.graphics.Typeface
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import com.zerohash.sdk.R
import com.zerohash.sdk.internal.Constants
import com.zerohash.sdk.internal.LoaderBrand

/**
 * Loading UI with animated dot sequence.
 *
 * Features:
 * - Three-dot animation with fade and translation effects
 * - Dot colors of the [LoaderBrand]
 * - Loading label and close button
 * - Smooth transition to WebView (300ms with 100ms delay)
 * - Error state with retry button
 * - Theme-aware colors and animations
 */
internal class WebViewLoadingManager(
    private val context: Context,
    private val brand: LoaderBrand,
    private val isDarkMode: Boolean,
    /** Initial label under the dots. */
    private val loadingText: String = "Loading..."
) {
    companion object {
        private const val TAG = "WebViewLoadingManager"
        private const val COLOR_RETRY_LIGHT = 0xFF007AFF.toInt()
        private const val CLOSE_BUTTON_SIZE_DP = 48
        private const val CLOSE_BUTTON_MARGIN_DP = 8
    }

    interface Delegate {
        fun onLoadingClose()
        fun onRetry()
    }

    var delegate: Delegate? = null

    private lateinit var loadingView: FrameLayout
    private lateinit var dotsContainer: LinearLayout
    private lateinit var loadingLabel: TextView
    private lateinit var closeButton: ImageButton
    private lateinit var retryButton: Button
    private val dots = mutableListOf<View>()
    private var animatorSet: AnimatorSet? = null

    init {
        loadingView = createLoadingView()
    }

    /**
     * Get the loading view.
     */
    fun getView(): View = loadingView

    /**
     * Start loading animation.
     */
    fun startAnimation() {
        stopAnimation()

        val animators = dots.mapIndexed { index, dot ->
            createDotAnimation(dot, index)
        }

        animatorSet = AnimatorSet().apply {
            playTogether(animators)
            start()
        }
    }

    /**
     * Stop loading animation.
     */
    fun stopAnimation() {
        animatorSet?.cancel()
        animatorSet = null
    }

    /**
     * Hide loading view with smooth transition.
     */
    fun hide() {
        stopAnimation()

        loadingView.animate()
            .alpha(0f)
            .setDuration(Constants.TRANSITION_DURATION_MS)
            .setStartDelay(Constants.TRANSITION_DELAY_MS)
            .withEndAction {
                loadingView.visibility = View.GONE
            }
            .start()
    }

    /**
     * Show error state with retry button.
     */
    fun showError(message: String) {
        stopAnimation()

        loadingLabel.text = message
        dotsContainer.visibility = View.GONE
        retryButton.visibility = View.VISIBLE
    }

    fun showLoading() {
        loadingView.animate().cancel()
        loadingView.alpha = 1f
        loadingView.visibility = View.VISIBLE
        loadingLabel.text = loadingText
        dotsContainer.visibility = View.VISIBLE
        retryButton.visibility = View.GONE
        startAnimation()
    }

    /**
     * Create loading view layout.
     */
    private fun createLoadingView(): FrameLayout {
        var backgroundColor = Color.WHITE
        var textColor = Color.BLACK
        var retryColor = COLOR_RETRY_LIGHT
        if (isDarkMode) {
            backgroundColor = Constants.COLOR_DARK_BACKGROUND
            textColor = Color.WHITE
            retryColor = Color.WHITE
        }

        val container = FrameLayout(context).apply {
            setBackgroundColor(backgroundColor)
            isClickable = true
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }

        val centerColumn = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        }

        dotsContainer = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }

        brand.dotColors.forEach { color ->
            val dot = createDot(color)
            dots.add(dot)
            dotsContainer.addView(dot)
        }

        centerColumn.addView(dotsContainer)

        loadingLabel = TextView(context).apply {
            text = loadingText
            setTextColor(textColor)
            textSize = 16f
            gravity = Gravity.CENTER
            val topMargin = dpToPx(Constants.LABEL_SPACING_DP)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(0, topMargin, 0, 0)
            }
        }

        centerColumn.addView(loadingLabel)

        retryButton = Button(context).apply {
            text = "Retry"
            isAllCaps = false
            textSize = 16f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            setTextColor(retryColor)
            background = null
            visibility = View.GONE
            val topMargin = dpToPx(Constants.RETRY_BUTTON_SPACING_DP)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(0, topMargin, 0, 0)
            }
            setOnClickListener {
                delegate?.onRetry()
            }
        }

        centerColumn.addView(retryButton)
        container.addView(centerColumn)

        closeButton = ImageButton(context).apply {
            setImageResource(R.drawable.zh_close)
            setColorFilter(textColor)
            background = null
            contentDescription = "Close"
            val size = dpToPx(CLOSE_BUTTON_SIZE_DP)
            val margin = dpToPx(CLOSE_BUTTON_MARGIN_DP)
            layoutParams = FrameLayout.LayoutParams(size, size, Gravity.TOP or Gravity.END).apply {
                setMargins(margin, margin, margin, margin)
            }
            setOnClickListener {
                delegate?.onLoadingClose()
            }
        }

        container.addView(closeButton)

        return container
    }

    /**
     * Create a single animated dot.
     */
    private fun createDot(color: Int): View {
        return View(context).apply {
            val size = dpToPx(Constants.DOT_SIZE_DP)
            val margin = dpToPx(Constants.DOT_SPACING_DP / 2)

            layoutParams = LinearLayout.LayoutParams(size, size).apply {
                setMargins(margin, 0, margin, 0)
            }

            // Make it circular
            background = android.graphics.drawable.GradientDrawable().apply {
                shape = android.graphics.drawable.GradientDrawable.OVAL
                setColor(color)
            }
        }
    }

    /**
     * Create animation for a single dot.
     */
    private fun createDotAnimation(dot: View, index: Int): AnimatorSet {
        val delay = index * Constants.ANIMATION_DELAY_MS

        // Fade animation
        val fadeOut = ObjectAnimator.ofFloat(dot, "alpha", 1f, 0.3f).apply {
            duration = Constants.ANIMATION_DURATION_MS
            startDelay = delay
        }

        val fadeIn = ObjectAnimator.ofFloat(dot, "alpha", 0.3f, 1f).apply {
            duration = Constants.ANIMATION_DURATION_MS
            startDelay = delay + Constants.ANIMATION_DURATION_MS
        }

        // Translation animation
        val translateUp = ObjectAnimator.ofFloat(dot, "translationY", 0f, -20f).apply {
            duration = Constants.ANIMATION_DURATION_MS
            startDelay = delay
        }

        val translateDown = ObjectAnimator.ofFloat(dot, "translationY", -20f, 0f).apply {
            duration = Constants.ANIMATION_DURATION_MS
            startDelay = delay + Constants.ANIMATION_DURATION_MS
        }

        return AnimatorSet().apply {
            playSequentially(
                AnimatorSet().apply { playTogether(fadeOut, translateUp) },
                AnimatorSet().apply { playTogether(fadeIn, translateDown) }
            )
            interpolator = AccelerateDecelerateInterpolator()
            // Repeat infinitely
            addListener(object : android.animation.AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: android.animation.Animator) {
                    animation.start()
                }
            })
        }
    }

    /**
     * Convert dp to pixels.
     */
    private fun dpToPx(dp: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp.toFloat(),
            context.resources.displayMetrics
        ).toInt()
    }
}
