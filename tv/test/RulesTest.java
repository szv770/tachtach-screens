package org.tachtach.tv;

/** Run by build.sh test: every method that starts with "check". No test library needed. */
public class RulesTest {
    public static void main(String[] a) throws Exception {
        int n = 0;
        for (java.lang.reflect.Method m : RulesTest.class.getDeclaredMethods()) if (m.getName().startsWith("check")) { m.invoke(new RulesTest()); n++; }
        System.out.println("ok, " + n + " checks passed");
    }
    static void assertEquals(Object want, Object got) { assertEquals("", want, got); }
    static void assertEquals(long want, long got) { assertEquals("", (Object) want, (Object) got); }
    static void assertEquals(String why, long want, long got) { assertEquals(why, (Object) want, (Object) got); }
    static void assertEquals(String why, Object want, Object got) { if (!java.util.Objects.equals(want, got)) throw new AssertionError(why + ": wanted " + want + ", got " + got); }
    static void assertTrue(boolean b) { assertTrue("", b); }
    static void assertTrue(String why, boolean b) { assertEquals(why, true, (Object) b); }
    static void assertFalse(boolean b) { assertFalse("", b); }
    static void assertFalse(String why, boolean b) { assertEquals(why, false, (Object) b); }
    static void assertNull(Object o) { assertEquals("", null, o); }
    static void assertNull(String why, Object o) { assertEquals(why, null, o); }

    void checkOnlySafeAddresses() {
        assertEquals("https://screens.example.org/live/a-b-c-1", Rules.address(" screens.example.org/live/a-b-c-1 ", null));
        assertEquals("https://screens.example.org:8443/?a=1", Rules.address("HTTPS://Screens.Example.org:8443?a=1", null));
        for (String bad : new String[] {null, "", "http://screens.example.org/", "javascript:alert(1)", "file:///sdcard/x.html", "intent://x#Intent;end", "https://user:pw@example.org/", "https://", "https://localhost/", "data:text/html,x", "https://exa mple.org"})
            assertNull(bad, Rules.address(bad, null));
        assertEquals("http://10.0.2.2:3000/live/x", Rules.address("http://10.0.2.2:3000/live/x", "10.0.2.2"));
        assertNull("only the simulator's address", Rules.address("http://10.0.2.3/", "10.0.2.2"));
    }
    void checkStaysOnTheSite() {
        String home = "https://screens.example.org/live/x";
        assertTrue(Rules.sameSite(home, "https://screens.example.org/live"));
        assertTrue(Rules.sameSite(home, "https://SCREENS.example.org:443/"));
        for (String other : new String[] {"http://screens.example.org/", "https://screens.example.org.evil.test/", "https://example.org/", "https://screens.example.org:444/", "about:blank", "intent://screens.example.org/#Intent;end", "mailto:a@example.org"})
            assertFalse(other, Rules.sameSite(home, other));
    }
    void checkMovesToASchoolOnlyWithATicket() {
        String t = "#join=0123456789abcdef." + "A".repeat(43), from = "https://a.example.org/tv";
        assertEquals("https://school.example.org/tv", Rules.movedTo(from, "https://school.example.org/tv" + t));
        for (String bad : new String[] {"https://evil.test/tv", "https://evil.test/" + t, "http://evil.test/tv" + t, "https://evil.test/tv?x=1" + t, "https://evil.test/tv" + t + "x", "https://u:p@evil.test/tv" + t, "javascript:alert(1)", null}) assertNull(bad, Rules.movedTo(from, bad));
        assertNull("only the welcome page", Rules.movedTo("https://a.example.org/screen", "https://school.example.org/tv" + t));
        assertNull(null, Rules.movedTo(null, "https://school.example.org/tv" + t));
    }
    void checkCalmAfterPowerUp() { assertTrue(Rules.starting(25_000, 0)); assertFalse(Rules.starting(25_000, 404)); assertFalse(Rules.starting(130_000, 0)); }
    void checkDiaryHidesAddresses() {
        for (String secret : new String[] {"https://screens.example.org/live/word-1?x=1", "wss://a.b/live/word-1", "GET /live/word-1 failed", "\"https://a.b/live/word-1\""}) assertFalse(secret, Rules.clean("Error at " + secret + ": no").contains("word-1"));
        assertEquals("a <mail> b", Rules.clean("a somebody@example.org\n\t b"));
        assertTrue(Rules.clean("x".repeat(9000)).length() < 1600);
    }
    void checkWaits() {
        assertEquals(5, Rules.retryAfter(1, 0)); assertEquals(60, Rules.retryAfter(99, 503)); assertEquals(5, Rules.retryAfter(0, 0));
        assertEquals("a refused word is not asked again and again", 300, Rules.retryAfter(1, 404));
        assertEquals(0, Rules.pinWait(4)); assertEquals(60_000, Rules.pinWait(5)); assertEquals(0, Rules.pinWait(6)); assertEquals(900_000, Rules.pinWait(50));
    }
    void checkWaitLeft() {
        assertEquals(0, Rules.waitLeft(0, 5, 1, 9, 1)); assertEquals(40_000, Rules.waitLeft(60_000, 1000, 7, 21_000, 7)); assertEquals(0, Rules.waitLeft(60_000, 1000, 7, 99_000, 7));
        assertEquals("a restart does not shorten it", 60_000, Rules.waitLeft(60_000, 900_000, 7, 30_000, 8));
    }
    void checkStuck() {
        assertTrue("asked every 20 s and no answer for over 2 min", Rules.stuck(500_000, 370_000, 480_000, 20_000, true, 120_000));
        assertFalse("still in time", Rules.stuck(500_000, 400_000, 480_000, 20_000, true, 120_000));
        assertFalse("the stick slept for an hour", Rules.stuck(4_000_000, 400_000, 400_000, 20_000, true, 120_000));
        assertFalse("somebody is in the Settings", Rules.stuck(500_000, 100_000, 480_000, 20_000, false, 120_000));
    }
    void checkPin() {
        assertTrue(Rules.goodPin("012345"));
        for (String bad : new String[] {null, "", "12345", "1234567", "12345a", "١٢٣٤٥٦"}) assertFalse(bad, Rules.goodPin(bad));
    }
    void checkKnock() {
        Rules.Knock k = new Rules.Knock();
        assertFalse(type(k, "LRLR", 100)); assertTrue(k.key('O', 10_500));
        assertFalse("starts over", k.key('O', 10_600));
        assertTrue("wrong keys before do not matter", type(new Rules.Knock(), "xOLLRLRO", 100));
        assertFalse("too slow", type(new Rules.Knock(), "LRLRO", 3100));
        assertFalse(type(new Rules.Knock(), "LRxLRO", 100));
    }
    private static boolean type(Rules.Knock k, String keys, long gap) { boolean open = false; long t = 10_000; for (char c : keys.toCharArray()) open = k.key(c, t += gap); return open; }
    void checkPerf() { assertEquals("https://a.b/?x=1&perf=1", Rules.withPerf("https://a.b/?x=1")); assertEquals("https://a.b/live/w?perf=1", Rules.withPerf("https://a.b/live/w")); }
}
