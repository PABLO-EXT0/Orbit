package space.vortexmc.orbit.plugin

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ChecksTest {
    private val wanted = Wanted("Ledger", "com.daygroups.app", "AB", "2.0.112", true)
    private val apk = Pkg("com.daygroups.app", "2.0", 112, listOf("ab"))

    private fun check(download: Pkg = apk, installed: Pkg? = null) =
        refusal(wanted, 34, download, installed)

    @Test
    fun goodDownloadsPass() {
        assertNull(check())
        assertNull(check(installed = apk.copy(versionCode = 111)))
        assertNull(check(installed = apk))
    }

    @Test
    fun wrongDownloadsAreRefused() {
        assertTrue(check(apk.copy(name = "other"))!!.contains("is not Ledger"))
        assertTrue(check(apk.copy(signers = listOf("cd")))!!.contains("not signed by the maker"))
        assertTrue(check(apk.copy(signers = listOf("ab", "cd")))!!.contains("not signed by the maker"))
        assertTrue(check(apk.copy(signers = emptyList()))!!.contains("not signed by the maker"))
        assertTrue(check(apk.copy(versionCode = 111))!!.contains("is not Ledger 2.0.112"))
        assertTrue(check(apk.copy(minSdk = 35))!!.contains("newer version of Android"))
    }

    @Test
    fun theInstalledAppIsProtected() {
        assertEquals(removeFirst("Ledger"), check(installed = apk.copy(signers = listOf("cd"))))
        assertTrue(check(installed = apk.copy(versionCode = 113))!!.contains("is newer"))
    }
}
