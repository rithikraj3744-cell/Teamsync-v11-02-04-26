package in.teamsync.portal;

import static org.junit.Assert.*;
import org.junit.Test;

public class TeamNotificationKeyTest {
    @Test public void surveySourcesUseSameIdentity() {
        String day = "2026-12-10";
        assertEquals("survey-" + day, TeamNotificationKey.canonical("survey-published-" + day));
        assertEquals("survey-" + day, TeamNotificationKey.canonical("survey-reminder-" + day + "-998240"));
        assertEquals("survey-" + day, TeamNotificationKey.canonical("survey-" + day));
    }
    @Test public void doubleDeliveryIsSuppressedWithoutRemovingLaterReminders() {
        String survey = TeamNotificationKey.canonical("survey-published-2026-12-10");
        long shown = 100000L;
        assertTrue(TeamNotificationKey.shouldAlert(survey, 0, shown));
        assertFalse(TeamNotificationKey.shouldAlert(survey, shown, shown + 1));
        assertFalse(TeamNotificationKey.shouldAlert(survey, shown, shown + TeamNotificationKey.SURVEY_REPEAT_MS - 1));
        assertTrue(TeamNotificationKey.shouldAlert(survey, shown, shown + TeamNotificationKey.SURVEY_REPEAT_MS));
    }
    @Test public void regularEventsAreOneTimeAndDecimalIdsSurvive() {
        String event = "message-1796888888888.1234";
        assertEquals(event, TeamNotificationKey.canonical(event));
        assertTrue(TeamNotificationKey.shouldAlert(event, 0, 100));
        assertFalse(TeamNotificationKey.shouldAlert(event, 100, Long.MAX_VALUE));
        assertNull(TeamNotificationKey.canonical("message-/unsafe"));
        assertNull(TeamNotificationKey.canonical(null));
    }
}
