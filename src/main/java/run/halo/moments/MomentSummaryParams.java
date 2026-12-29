package run.halo.moments;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import org.apache.commons.lang3.StringUtils;
import org.springframework.lang.Nullable;
import org.springframework.web.reactive.function.server.ServerRequest;

/**
 * Parsed query parameters for console and user-center moment summary endpoints.
 *
 * @param days trailing day count clamped to {@code [1, 366]}
 * @param zoneId IANA time zone used for daily bucketing
 * @param endDate optional inclusive window end date; {@code null} defaults to today in
 *     {@code zoneId}
 */
public record MomentSummaryParams(int days, ZoneId zoneId, @Nullable LocalDate endDate) {

    private static final int DEFAULT_DAYS = 84;
    private static final int MIN_DAYS = 1;
    private static final int MAX_DAYS = 366;

    /**
     * Parses summary query parameters from an incoming reactive HTTP request with safe fallbacks.
     *
     * @param request server request carrying optional {@code days}, {@code timezone}, and
     *     {@code endDate} query params
     * @return validated {@link MomentSummaryParams}
     */
    public static MomentSummaryParams from(ServerRequest request) {
        var days = parseDays(request.queryParam("days").orElse(null));
        var zoneId = parseZoneId(request.queryParam("timezone").orElse(null));
        var endDate = parseEndDate(request.queryParam("endDate").orElse(null));
        return new MomentSummaryParams(days, zoneId, endDate);
    }

    @Nullable
    private static LocalDate parseEndDate(@Nullable String rawEndDate) {
        if (StringUtils.isBlank(rawEndDate)) {
            return null;
        }
        try {
            return LocalDate.parse(rawEndDate.trim());
        } catch (DateTimeParseException ignored) {
            return null;
        }
    }

    private static int parseDays(@Nullable String rawDays) {
        if (StringUtils.isBlank(rawDays)) {
            return DEFAULT_DAYS;
        }
        try {
            return Math.min(Math.max(Integer.parseInt(rawDays.trim()), MIN_DAYS), MAX_DAYS);
        } catch (NumberFormatException ignored) {
            return DEFAULT_DAYS;
        }
    }

    private static ZoneId parseZoneId(@Nullable String rawTimezone) {
        if (StringUtils.isBlank(rawTimezone)) {
            return ZoneOffset.UTC;
        }
        try {
            return ZoneId.of(rawTimezone.trim());
        } catch (DateTimeException ignored) {
            return ZoneOffset.UTC;
        }
    }
}
