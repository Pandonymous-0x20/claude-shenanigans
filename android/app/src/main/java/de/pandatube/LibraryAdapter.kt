package de.pandatube

import android.text.format.Formatter
import android.util.Size
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.ImageView
import androidx.core.view.isVisible
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import de.pandatube.databinding.RowBinding
import java.util.concurrent.Executors

sealed interface Row {
    data class Job(val download: Download) : Row
    data class File(val media: MediaItemInfo) : Row
}

class LibraryAdapter(
    private val onPlay: (MediaItemInfo) -> Unit,
    private val onDelete: (MediaItemInfo) -> Unit,
) : ListAdapter<Row, LibraryAdapter.Holder>(Diff) {
    private val loader = Executors.newFixedThreadPool(2)

    class Holder(val ui: RowBinding) : RecyclerView.ViewHolder(ui.root)

    private object Diff : DiffUtil.ItemCallback<Row>() {
        override fun areItemsTheSame(a: Row, b: Row) = when (a) {
            is Row.Job -> b is Row.Job && a.download.id == b.download.id
            is Row.File -> b is Row.File && a.media.uri == b.media.uri
        }

        override fun areContentsTheSame(a: Row, b: Row) = a == b
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
        Holder(RowBinding.inflate(LayoutInflater.from(parent.context), parent, false))

    override fun onBindViewHolder(holder: Holder, position: Int) = when (val row = getItem(position)) {
        is Row.Job -> bindJob(holder.ui, row.download)
        is Row.File -> bindFile(holder.ui, row.media)
    }

    private fun bindJob(ui: RowBinding, item: Download) {
        val context = ui.root.context
        ui.thumb.tag = null
        ui.thumb.scaleType = ImageView.ScaleType.CENTER
        ui.thumb.setImageResource(R.drawable.ic_download)
        ui.title.text = item.title
        ui.info.text = when (item.status) {
            Status.WAITING -> context.getString(R.string.status_waiting)
            Status.PREPARING -> context.getString(R.string.status_preparing)
            Status.RUNNING -> if (item.percent < 0) "" else context.getString(R.string.progress, item.percent)
            Status.DONE -> context.getString(R.string.status_done)
            Status.CANCELED -> context.getString(R.string.status_canceled)
            Status.ERROR -> item.error
        }
        ui.bar.isVisible = item.active
        ui.bar.isIndeterminate = item.percent < 0
        ui.bar.progress = item.percent.coerceAtLeast(0)
        ui.action.contentDescription = context.getString(if (item.active) R.string.cancel else R.string.dismiss)
        ui.action.setOnClickListener {
            if (item.active) DownloadService.cancel(item.id) else Downloads.dismiss(item.id)
        }
        ui.root.setOnClickListener(null)
        ui.root.isClickable = false
    }

    private fun bindFile(ui: RowBinding, item: MediaItemInfo) {
        val context = ui.root.context
        ui.title.text = item.title
        ui.info.text = Formatter.formatFileSize(context, item.size)
        ui.bar.isVisible = false
        ui.action.contentDescription = context.getString(R.string.delete)
        ui.action.setOnClickListener { onDelete(item) }
        ui.root.setOnClickListener { onPlay(item) }

        ui.thumb.tag = item.uri
        ui.thumb.scaleType = ImageView.ScaleType.CENTER
        ui.thumb.setImageResource(R.drawable.ic_play)
        if (item.audio) return
        val resolver = context.applicationContext.contentResolver
        loader.execute {
            val bitmap = runCatching { resolver.loadThumbnail(item.uri, Size(448, 252), null) }.getOrNull()
                ?: return@execute
            ui.thumb.post {
                // Die Zeile kann inzwischen ein anderes Video zeigen.
                if (ui.thumb.tag != item.uri) return@post
                ui.thumb.scaleType = ImageView.ScaleType.CENTER_CROP
                ui.thumb.setImageBitmap(bitmap)
            }
        }
    }
}
