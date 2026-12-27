package de.pandatube

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import java.io.File
import java.io.IOException

data class MediaItemInfo(val uri: Uri, val title: String, val size: Long, val added: Long, val audio: Boolean)

/** Fertige Downloads liegen in der Mediensammlung und sind auch in der Galerie sichtbar. */
object Media {
    private val VIDEO = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    private val AUDIO = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)

    private fun folder(audio: Boolean) =
        (if (audio) Environment.DIRECTORY_MUSIC else Environment.DIRECTORY_MOVIES) + "/PandaTube/"

    fun publish(context: Context, file: File) {
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "video/mp4"
        val audio = mime.startsWith("audio/")
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, folder(audio))
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val failed = { IOException(context.getString(R.string.save_failed)) }
        val uri = resolver.insert(if (audio) AUDIO else VIDEO, values) ?: throw failed()
        try {
            val output = resolver.openOutputStream(uri) ?: throw failed()
            output.use { out -> file.inputStream().use { it.copyTo(out) } }
            resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
    }

    /** Ohne Leseberechtigung liefert Android nur Dateien, die diese App angelegt hat. */
    fun list(context: Context): List<MediaItemInfo> =
        (query(context, VIDEO, false) + query(context, AUDIO, true)).sortedByDescending { it.added }

    private fun query(context: Context, collection: Uri, audio: Boolean): List<MediaItemInfo> {
        val columns = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_ADDED,
        )
        val items = mutableListOf<MediaItemInfo>()
        context.contentResolver.query(
            collection, columns, "${MediaStore.MediaColumns.RELATIVE_PATH} = ?", arrayOf(folder(audio)), null,
        )?.use {
            while (it.moveToNext()) {
                items += MediaItemInfo(
                    ContentUris.withAppendedId(collection, it.getLong(0)),
                    it.getString(1).orEmpty().substringBeforeLast('.'),
                    it.getLong(2),
                    it.getLong(3),
                    audio,
                )
            }
        }
        return items
    }
}
