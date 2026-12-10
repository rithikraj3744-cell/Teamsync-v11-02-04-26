package in.teamsync.portal;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Keeps native FCM and fallback polling on a common, durable notification identity. */
final class TeamNotificationKey {
    static final long SURVEY_REPEAT_MS = 30 * 60 * 1000L;
    private static final Pattern SAFE = Pattern.compile("[a-zA-Z0-9:_\\-.]{1,150}");
    private static final Pattern SURVEY = Pattern.compile(
        "^survey-(?:(?:published|reminder)-)?([0-9]{4}-[0-9]{2}-[0-9]{2})(?:-[0-9]{1,18})?$");
    private static final Pattern SURVEY_KEY = Pattern.compile("^survey-[0-9]{4}-[0-9]{2}-[0-9]{2}$");

    static String canonical(String original) {
        if (original == null || !SAFE.matcher(original).matches()) return null;
        Matcher match = SURVEY.matcher(original);
        return match.matches() ? "survey-" + match.group(1) : original;
    }

    static boolean isSurvey(String key) { return key != null && SURVEY_KEY.matcher(key).matches(); }

    static boolean shouldAlert(String key, long seen, long now) {
        if (key == null) return false;
        if (seen <= 0) return true;
        return isSurvey(key) && now - seen >= SURVEY_REPEAT_MS;
    }
}
