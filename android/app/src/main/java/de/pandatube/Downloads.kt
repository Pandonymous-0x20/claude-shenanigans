package de.pandatube

import android.os.Handler
import android.os.Looper

enum class Status { WAITING, PREPARING, RUNNING, DONE, CANCELED, ERROR }

/** Reihenfolge wie in R.array.qualities. */
enum class Quality(val args: List<String>) {
    BEST(listOf("-S", "res,ext:mp4:m4a")),
    P1080(listOf("-S", "res:1080,vcodec:h264,acodec:aac")),
    P720(listOf("-S", "res:720,vcodec:h264,acodec:aac")),
    P480(listOf("-S", "res:480,vcodec:h264,acodec:aac")),
    AUDIO(listOf("-f", "ba/b", "-x", "--audio-format", "mp3", "--audio-quality", "0")),
}

data class Download(
    val id: Int,
    val url: String,
    val quality: Quality,
    val title: String = url,
    val status: Status = Status.WAITING,
    val percent: Int = -1,
    val error: String? = null,
) {
    val active get() = status == Status.WAITING || status == Status.PREPARING || status == Status.RUNNING
}

/** Gemeinsamer Stand von Dienst und Oberfläche. */
object Downloads {
    private val main = Handler(Looper.getMainLooper())
    private var nextId = 1

    @Volatile
    var items: List<Download> = emptyList()
        private set

    /** Wird im Haupt-Thread aufgerufen. */
    var listener: (() -> Unit)? = null

    @Synchronized
    fun add(url: String, quality: Quality): Int {
        val item = Download(nextId++, url, quality)
        items = listOf(item) + items
        notifyListener()
        return item.id
    }

    fun get(id: Int) = items.firstOrNull { it.id == id }

    /** Ändert nur laufende Downloads, damit ein Abbruch nicht überschrieben wird. */
    @Synchronized
    fun update(id: Int, change: (Download) -> Download) {
        val updated = items.map { if (it.id == id && it.active) change(it) else it }
        if (updated == items) return
        items = updated
        notifyListener()
    }

    @Synchronized
    fun dismiss(id: Int) {
        items = items.filter { it.id != id || it.active }
        notifyListener()
    }

    private fun notifyListener() {
        main.post { listener?.invoke() }
    }
}
