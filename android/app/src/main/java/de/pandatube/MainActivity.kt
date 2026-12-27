package de.pandatube

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import de.pandatube.databinding.ActivityMainBinding
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private lateinit var ui: ActivityMainBinding
    private lateinit var blocklist: Blocklist
    private lateinit var script: String
    private val prefs by lazy { getSharedPreferences("app", MODE_PRIVATE) }
    private val io = Executors.newSingleThreadExecutor()
    private val adapter = LibraryAdapter(::play, ::confirmDelete)

    // Der WebView fragt den Netzwerkfilter aus eigenen Threads ab.
    @Volatile
    private var blockerOn = true
    private var scriptHandler: ScriptHandler? = null
    private var fullscreenCallback: WebChromeClient.CustomViewCallback? = null
    private var media: List<MediaItemInfo> = emptyList()
    private var finished: Set<Int> = emptySet()

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ui = ActivityMainBinding.inflate(layoutInflater)
        setContentView(ui.root)

        script = asset("adblock.js")
        val lists = JSONObject(asset("blocklist.json"))
        blocklist = Blocklist(lists.getJSONArray("hosts").strings(), lists.getJSONArray("youtubePaths").strings())
        blockerOn = prefs.getBoolean("blocker", true)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(ui.root) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            ui.content.updatePadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        ui.list.adapter = adapter
        setUpWeb()
        setUpNavigation()
        if (savedInstanceState == null || ui.web.restoreState(savedInstanceState) == null) ui.web.loadUrl(HOME)
        if (savedInstanceState == null) handleShare(intent)
    }

    override fun onStart() {
        super.onStart()
        Downloads.listener = ::showDownloads
        loadMedia()
    }

    override fun onStop() {
        Downloads.listener = null
        super.onStop()
    }

    override fun onDestroy() {
        io.shutdown()
        ui.web.destroy()
        super.onDestroy()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        ui.web.saveState(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShare(intent)
    }

    private fun handleShare(intent: Intent) {
        if (intent.action != Intent.ACTION_SEND) return
        val url = Links.downloadUrl(intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty())
        if (url == null) message(R.string.link_invalid) else chooseQuality(url)
    }

    private fun asset(name: String) = assets.open(name).bufferedReader().use { it.readText() }

    private fun JSONArray.strings() = List(length()) { getString(it) }

    private fun message(text: Int) = Snackbar.make(ui.root, text, Snackbar.LENGTH_SHORT).setAnchorView(ui.nav).show()

    // --- YouTube-Ansicht ---

    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWeb() {
        ui.web.settings.javaScriptEnabled = true
        ui.web.settings.domStorageEnabled = true
        ui.web.setBackgroundColor(ContextCompat.getColor(this, R.color.background))
        applyBlocker()

        ui.web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (!blockerOn || !blocklist.isAd(url.host.orEmpty(), url.path.orEmpty())) return null
                return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (Links.staysInApp(url.toString())) return false
                if (url.scheme == "https" || url.scheme == "http") openExternal(url)
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                // Nur für alte WebViews, die Skripte nicht vor der Seite ausführen können.
                if (blockerOn && scriptHandler == null) view.evaluateJavascript(script, null)
            }
        }

        ui.web.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View, callback: CustomViewCallback) = enterFullscreen(view, callback)
            override fun onHideCustomView() = leaveFullscreen()
        }
    }

    private fun openExternal(url: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            message(R.string.link_invalid)
        }
    }

    private fun applyBlocker() {
        scriptHandler?.remove()
        scriptHandler = null
        if (blockerOn && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            scriptHandler = WebViewCompat.addDocumentStartJavaScript(
                ui.web, script, setOf("https://youtube.com", "https://*.youtube.com"),
            )
        }
        ui.nav.menu.findItem(R.id.action_blocker)
            .setTitle(if (blockerOn) R.string.blocker_on else R.string.blocker_off)
    }

    private fun enterFullscreen(view: View, callback: WebChromeClient.CustomViewCallback) {
        fullscreenCallback = callback
        ui.fullscreen.addView(view, FrameLayout.LayoutParams(-1, -1))
        ui.fullscreen.isVisible = true
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.getInsetsController(window, ui.root).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun leaveFullscreen() {
        val callback = fullscreenCallback ?: return
        fullscreenCallback = null
        ui.fullscreen.removeAllViews()
        ui.fullscreen.isVisible = false
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.getInsetsController(window, ui.root).show(WindowInsetsCompat.Type.systemBars())
        callback.onCustomViewHidden()
    }

    // --- Navigation ---

    private fun setUpNavigation() {
        ui.nav.setOnItemSelectedListener { item ->
            when (item.itemId) {
                R.id.tab_youtube -> showLibrary(false)
                R.id.tab_library -> showLibrary(true)
                R.id.action_blocker -> toggleBlocker()
                R.id.action_download -> downloadCurrent()
            }
            // Blocker und Download sind Aktionen und werden nicht als Reiter markiert.
            item.itemId == R.id.tab_youtube || item.itemId == R.id.tab_library
        }
        ui.nav.setOnItemReselectedListener { if (it.itemId == R.id.tab_youtube) ui.web.loadUrl(HOME) }

        onBackPressedDispatcher.addCallback(this) {
            when {
                fullscreenCallback != null -> leaveFullscreen()
                ui.library.isVisible -> ui.nav.selectedItemId = R.id.tab_youtube
                ui.web.canGoBack() -> ui.web.goBack()
                else -> moveTaskToBack(true)
            }
        }
    }

    private fun showLibrary(show: Boolean) {
        ui.library.isVisible = show
        if (show) {
            ui.web.evaluateJavascript("document.querySelectorAll('video').forEach(v => v.pause())", null)
            loadMedia()
        }
    }

    private fun toggleBlocker() {
        blockerOn = !blockerOn
        prefs.edit { putBoolean("blocker", blockerOn) }
        applyBlocker()
        ui.web.reload()
    }

    // --- Downloads und eigene Videos ---

    private fun downloadCurrent() {
        val url = ui.web.url.orEmpty()
        if (!ui.library.isVisible && Links.videoId(url) != null) {
            Links.downloadUrl(url)?.let(::chooseQuality)
        } else {
            askForLink()
        }
    }

    private fun askForLink() {
        val input = EditText(this).apply {
            setHint(R.string.link_hint)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
        }
        val margin = (24 * resources.displayMetrics.density).toInt()
        val frame = FrameLayout(this).apply {
            setPadding(margin, margin / 3, margin, 0)
            addView(input)
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.download)
            .setView(frame)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.next) { _, _ ->
                val url = Links.downloadUrl(input.text.toString())
                if (url == null) message(R.string.link_invalid) else chooseQuality(url)
            }
            .show()
    }

    private fun chooseQuality(url: String) {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.download)
            .setItems(R.array.qualities) { _, index ->
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                ) {
                    askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
                DownloadService.start(this, url, Quality.entries[index])
                message(R.string.download_started)
            }
            .show()
    }

    private fun showDownloads() {
        val done = Downloads.items.filter { it.status == Status.DONE }.map { it.id }.toSet()
        if (done != finished) {
            finished = done
            loadMedia()
        }
        showRows()
    }

    private fun loadMedia() {
        io.execute {
            val items = Media.list(applicationContext)
            runOnUiThread {
                media = items
                showRows()
            }
        }
    }

    private fun showRows() {
        val rows = Downloads.items.map(Row::Job) + media.map(Row::File)
        adapter.submitList(rows)
        ui.empty.isVisible = rows.isEmpty()
    }

    private fun play(item: MediaItemInfo) {
        startActivity(Intent(this, PlayerActivity::class.java).setData(item.uri))
    }

    private fun confirmDelete(item: MediaItemInfo) {
        MaterialAlertDialogBuilder(this)
            .setMessage(getString(R.string.delete_question, item.title))
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.delete) { _, _ ->
                contentResolver.delete(item.uri, null, null)
                loadMedia()
            }
            .show()
    }

    companion object {
        private const val HOME = "https://m.youtube.com/"
    }
}
