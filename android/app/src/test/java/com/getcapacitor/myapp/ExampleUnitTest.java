package com.getcapacitor.myapp;
import static org.junit.Assert.*;
import org.junit.Test;
import pl.delhidelicious.admin.alarm.AlertPolicy;
public class ExampleUnitTest {
    @Test public void snoozeIsScopedAndExpires() {
        AlertPolicy phone = new AlertPolicy();
        phone.snooze("a", 100);
        assertTrue(phone.muted("a", 30099));
        assertFalse(phone.muted("b", 101));
        assertFalse(new AlertPolicy().muted("a", 101));
        assertFalse(phone.muted("a", 30100));
    }
    @Test public void onlyFreshCompleteManagedSnapshotRetiresMissingTicket() {
        assertFalse(AlertPolicy.canRetire(false,true,false,1,2));
        assertFalse(AlertPolicy.canRetire(true,false,false,1,2));
        assertFalse(AlertPolicy.canRetire(true,true,true,1,2));
        assertFalse(AlertPolicy.canRetire(true,true,false,2,1));
        assertTrue(AlertPolicy.canRetire(true,true,false,1,2));
    }
}
