package de.pandatube

import android.os.SystemClock
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

@RunWith(AndroidJUnit4::class)
class AppTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    @Test
    fun blockerRunsBeforePageScripts() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity {
                it.findViewById<WebView>(R.id.web).loadDataWithBaseURL(
                    "https://m.youtube.com/test",
                    "<script>var ytInitialPlayerResponse = {adSlots: [1], ok: 1};" +
                        "document.title = 'test:' + JSON.stringify(ytInitialPlayerResponse)</script>",
                    "text/html", "utf-8", null,
                )
            }
            var title = ""
            waitFor(20) {
                val latch = CountDownLatch(1)
                scenario.onActivity { title = it.findViewById<WebView>(R.id.web).title.orEmpty(); latch.countDown() }
                latch.await(5, TimeUnit.SECONDS)
                title.startsWith("test:")
            }
            assertEquals("test:{\"ok\":1}", title)
        }
    }

    @Test
    fun downloadsVideoAndAudio() {
        val clip = instrumentation.context.assets.open("clip.mp4").use { it.readBytes() }
        ServerSocket(0, 10, InetAddress.getByName("127.0.0.1")).use { server ->
            thread(isDaemon = true) { serve(server, clip) }
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                scenario.onActivity {
                    DownloadService.start(it, "http://127.0.0.1:${server.localPort}/film.mp4", Quality.P720)
                    DownloadService.start(it, "http://127.0.0.1:${server.localPort}/lied.mp4", Quality.AUDIO)
                }
                waitFor(180) { Downloads.items.none { it.active } }
                Downloads.items.forEach { assertEquals(it.error, Status.DONE, it.status) }
            }
        }
        val items = Media.list(instrumentation.targetContext)
        assertTrue("$items", items.any { it.title.startsWith("film") && !it.audio && it.size > 0 })
        assertTrue("$items", items.any { it.title.startsWith("lied") && it.audio && it.size > 0 })
    }

    private fun serve(server: ServerSocket, body: ByteArray) {
        while (!server.isClosed) {
            val socket = runCatching { server.accept() }.getOrNull() ?: return
            runCatching {
                socket.use {
                    val reader = it.getInputStream().bufferedReader()
                    val request = reader.readLine().orEmpty()
                    while (!reader.readLine().isNullOrEmpty()) Unit
                    val out = it.getOutputStream()
                    out.write(
                        ("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\n" +
                            "Content-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray(),
                    )
                    if (!request.startsWith("HEAD")) out.write(body)
                    out.flush()
                }
            }
        }
    }

    private fun waitFor(seconds: Int, done: () -> Boolean) {
        val end = SystemClock.elapsedRealtime() + seconds * 1000L
        while (SystemClock.elapsedRealtime() < end) {
            if (done()) return
            SystemClock.sleep(300)
        }
        throw AssertionError("Nach $seconds s nicht fertig: ${Downloads.items}")
    }
}
