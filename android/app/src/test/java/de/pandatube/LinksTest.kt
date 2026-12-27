package de.pandatube

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LinksTest {
    private val id = "dQw4w9WgXcQ"

    @Test
    fun findsVideoIds() {
        listOf(
            "https://m.youtube.com/watch?app=m&v=$id",
            "https://youtu.be/$id?t=3",
            "https://www.youtube.com/shorts/$id",
        ).forEach { assertEquals(it, id, Links.videoId(it)) }
        assertNull(Links.videoId("https://m.youtube.com/"))
        assertNull(Links.videoId("https://evil.com/watch?v=$id"))
    }

    @Test
    fun readsSharedText() {
        assertEquals("https://www.youtube.com/watch?v=$id", Links.downloadUrl("Schau mal: https://youtu.be/$id"))
        assertNull(Links.downloadUrl("--exec boese"))
        assertNull(Links.downloadUrl("file:///data"))
    }

    @Test
    fun keepsOnlyYoutubeInApp() {
        assertTrue(Links.staysInApp("https://m.youtube.com/feed"))
        assertFalse(Links.staysInApp("https://www.youtube.com/redirect?q=x"))
        assertFalse(Links.staysInApp("https://youtube.com.evil.com/"))
        assertTrue(Links.staysInApp("https://www.google.com/sorry/index?continue=x"))
        assertFalse(Links.staysInApp("https://www.google.com/search?q=x"))
    }

    @Test
    fun blocksAds() {
        val list = Blocklist(listOf("doubleclick.net"), listOf("/pagead/"))
        assertTrue(list.isAd("ad.doubleclick.net", "/x"))
        assertTrue(list.isAd("m.youtube.com", "/pagead/id"))
        assertFalse(list.isAd("rr1.googlevideo.com", "/videoplayback"))
        assertFalse(list.isAd("notdoubleclick.net", "/"))
    }
}
