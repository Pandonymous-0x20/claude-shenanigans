package de.pandatube

import java.net.URI

/** Entscheidungen über Adressen, ohne Android-Klassen und damit testbar. */
object Links {
    private val ID = Regex("[\\w-]{11}")
    private val PATH = Regex("/(?:shorts|live|embed)/([^/]+).*")
    private val LINK = Regex("https?://\\S+")
    private val GOOGLE = Regex("www\\.google\\.[a-z.]+")
    private val GOOGLE_LOGIN = Regex("accounts\\.google\\.[a-z.]+")

    private fun parse(url: String): URI? = runCatching { URI(url) }.getOrNull()

    fun matches(host: String, suffix: String) = host == suffix || host.endsWith(".$suffix")

    fun videoId(url: String): String? {
        val uri = parse(url) ?: return null
        val host = uri.host ?: return null
        val path = uri.path.orEmpty()
        val id = when {
            host == "youtu.be" -> path.removePrefix("/")
            !matches(host, "youtube.com") -> null
            path == "/watch" -> uri.rawQuery.orEmpty().split('&')
                .firstOrNull { it.startsWith("v=") }?.removePrefix("v=")
            else -> PATH.matchEntire(path)?.groupValues?.get(1)
        }
        return id?.takeIf(ID::matches)
    }

    /** Sucht in einem eingefügten oder geteilten Text einen ladbaren Link. */
    fun downloadUrl(text: String): String? {
        val link = LINK.find(text)?.value ?: return null
        val id = videoId(link)
        if (id != null) return "https://www.youtube.com/watch?v=$id"
        return link.takeIf { !parse(it)?.host.isNullOrEmpty() }
    }

    /** Seiten, die in der App bleiben; alles andere öffnet der Browser. */
    fun staysInApp(url: String): Boolean {
        val uri = parse(url) ?: return false
        val host = uri.host ?: return false
        if (uri.scheme != "https") return false
        if (matches(host, "youtube.com")) return uri.path != "/redirect"
        // Sicherheitsabfrage, zu der YouTube bei auffälligem Verkehr weiterleitet
        if (GOOGLE.matches(host)) return uri.path.startsWith("/sorry/")
        return host == "youtu.be" || GOOGLE_LOGIN.matches(host)
    }
}

class Blocklist(private val hosts: List<String>, private val youtubePaths: List<String>) {
    fun isAd(host: String, path: String): Boolean =
        hosts.any { Links.matches(host, it) } ||
            (Links.matches(host, "youtube.com") && youtubePaths.any(path::startsWith))
}
