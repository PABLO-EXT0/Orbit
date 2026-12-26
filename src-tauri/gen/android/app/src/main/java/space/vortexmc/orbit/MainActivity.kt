package space.vortexmc.orbit

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.roundToInt

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Orbit is always dark, so the status and navigation bar icons stay light
    val bar = SystemBarStyle.dark(Color.TRANSPARENT)
    enableEdgeToEdge(bar, bar)
    super.onCreate(savedInstanceState)
    // Keep the page clear of the status bar, navigation bar and camera cutout. Done here because
    // not every WebView passes these to CSS. The window background fills the space behind the bars.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  // Follow the system font size, but only as far as the home screen has room for
  override fun onWebViewCreate(webView: WebView) {
    // No side bars, edge stretch or pinch zoom, so it behaves like an app.
    webView.overScrollMode = View.OVER_SCROLL_NEVER
    webView.isVerticalScrollBarEnabled = false
    webView.isHorizontalScrollBarEnabled = false
    webView.settings.setSupportZoom(false)
    webView.settings.textZoom = (resources.configuration.fontScale * 100).roundToInt().coerceAtMost(115)
  }
}
