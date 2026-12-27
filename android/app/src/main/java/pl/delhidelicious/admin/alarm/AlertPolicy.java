package pl.delhidelicious.admin.alarm;

import java.util.HashMap;
import java.util.Map;

/** Device-local snoozes never change a ticket or remove it from the alarm queue. */
public final class AlertPolicy {
    private final Map<String,Long> deadlines = new HashMap<>();

    public void snooze(String key, long now) {
        deadlines.put(key, now + 30_000L);
    }

    public boolean muted(String key, long now) {
        Long until = deadlines.get(key);
        if (until == null) return false;
        if (now < until) return true;
        deadlines.remove(key);
        return false;
    }

    public void clear(String key) { deadlines.remove(key); }

    public static boolean canRetire(boolean complete, boolean managed, boolean present,
                                    long receivedAt, long requestStarted) {
        return complete && managed && !present && receivedAt < requestStarted;
    }
}
