package de.pandatube

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors

/** Lädt Videos nacheinander, auch wenn die App im Hintergrund ist. */
class DownloadService : Service() {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var open = 0
    private var ready = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW),
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ServiceCompat.startForeground(
            this, NOTIFICATION, notification(getString(R.string.status_preparing), -1),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
        )
        val id = intent?.getIntExtra(EXTRA_ID, 0) ?: 0
        open++
        worker.execute {
            download(id)
            main.post { if (--open == 0) stop() }
        }
        return START_NOT_STICKY
    }

    private fun stop() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    // Android 15 begrenzt solche Dienste auf sechs Stunden am Tag.
    override fun onTimeout(startId: Int, fgsType: Int) {
        Downloads.items.filter { it.active }.forEach { fail(it.id, getString(R.string.time_limit)) }
        stop()
    }

    private fun fail(id: Int, message: String) {
        Downloads.update(id) { it.copy(status = Status.ERROR, error = message) }
        YoutubeDL.getInstance().destroyProcessById(id.toString())
    }

    override fun onDestroy() {
        worker.shutdown()
        super.onDestroy()
    }

    private fun download(id: Int) {
        val item = Downloads.get(id)?.takeIf { it.active } ?: return
        val dir = File(filesDir, "downloads/$id")
        try {
            Downloads.update(id) { it.copy(status = Status.PREPARING) }
            prepare()
            dir.deleteRecursively()
            if (!dir.mkdirs()) throw IOException(getString(R.string.save_failed))
            if (Downloads.get(id)?.active != true) return
            Downloads.update(id) { it.copy(status = Status.RUNNING) }

            YoutubeDL.getInstance().execute(request(item, dir), id.toString()) { _, _, line -> onLine(id, line) }

            if (Downloads.get(id)?.active != true) return
            val file = dir.listFiles()?.filter { it.isFile }?.maxByOrNull { it.length() }
                ?: throw IOException(getString(R.string.no_file))
            Media.publish(this, file)
            Downloads.update(id) { it.copy(title = file.nameWithoutExtension, status = Status.DONE, percent = 100) }
        } catch (e: Exception) {
            // Nach einem Abbruch ist der Eintrag nicht mehr aktiv und bleibt unverändert.
            Log.w(TAG, "Download fehlgeschlagen", e)
            Downloads.update(id) { it.copy(status = Status.ERROR, error = readable(e)) }
        } finally {
            dir.deleteRecursively()
        }
    }

    private fun readable(e: Exception): String {
        val message = e.message ?: return e.javaClass.simpleName
        return message.lines().lastOrNull { it.startsWith("ERROR:") }?.removePrefix("ERROR:")?.trim() ?: message
    }

    private fun prepare() {
        val ytdl = YoutubeDL.getInstance()
        if (!ready) {
            // Reste von Downloads, bei denen die App beendet wurde.
            File(filesDir, "downloads").deleteRecursively()
            ytdl.init(this)
            FFmpeg.getInstance().init(this)
            ready = true
        }
        // YouTube ändert sich oft, eine alte yt-dlp-Version funktioniert schnell nicht mehr.
        val prefs = getSharedPreferences("app", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("ytdlp_update", 0) < UPDATE_INTERVAL) return
        try {
            ytdl.updateYoutubeDL(this, YoutubeDL.UpdateChannel.STABLE)
            prefs.edit().putLong("ytdlp_update", now).apply()
        } catch (e: Exception) {
            Log.w(TAG, "yt-dlp-Update fehlgeschlagen, nutze vorhandene Version", e)
        }
    }

    private fun request(item: Download, dir: File) = YoutubeDLRequest(item.url).apply {
        addOption("--no-playlist")
        addOption("--no-mtime")
        addOption("--newline")
        addOption("--windows-filenames")
        addOption("--merge-output-format", "mp4")
        addOption("--progress-template", "download:@P|%(progress._percent_str)s|%(info.title)s")
        addOption("-o", "${dir.absolutePath}/%(title).100B.%(ext)s")
        addCommands(item.quality.args)
    }

    private fun onLine(id: Int, line: String) {
        if (!line.startsWith("@P|")) return
        val (percentText, title) = line.removePrefix("@P|").split('|', limit = 2).takeIf { it.size == 2 } ?: return
        val percent = percentText.trim().removeSuffix("%").toFloatOrNull()?.toInt() ?: -1
        if (Downloads.get(id)?.percent == percent) return
        Downloads.update(id) { it.copy(title = title, percent = percent) }
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION, notification(title, percent))
    }

    private fun notification(text: String, percent: Int): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_download)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setProgress(100, percent.coerceAtLeast(0), percent < 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .build()
    }

    companion object {
        private const val TAG = "PandaTube"
        private const val CHANNEL = "downloads"
        private const val NOTIFICATION = 1
        private const val EXTRA_ID = "id"
        private const val UPDATE_INTERVAL = 3 * 24 * 60 * 60 * 1000L

        fun start(context: Context, url: String, quality: Quality) {
            val id = Downloads.add(url, quality)
            ContextCompat.startForegroundService(
                context, Intent(context, DownloadService::class.java).putExtra(EXTRA_ID, id),
            )
        }

        fun cancel(id: Int) {
            Downloads.update(id) { it.copy(status = Status.CANCELED) }
            YoutubeDL.getInstance().destroyProcessById(id.toString())
        }
    }
}
