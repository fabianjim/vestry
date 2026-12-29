package me.vestry.service;

import me.vestry.api.HindsightClient;
import me.vestry.model.User;
import me.vestry.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.support.CronExpression;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InsightsSchedulerTest {
    private final UserRepository users = mock(UserRepository.class);
    private final InsightsService insights = mock(InsightsService.class);
    // Oct 29, 2026 at 04:00 America/New_York (EDT = UTC-4 -> 08:00Z)
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-29T08:00:00Z"), ZoneOffset.UTC);
    private final InsightsScheduler scheduler = new InsightsScheduler(users, insights, clock);

    private static User user(int id) {
        var user = new User();
        user.setId(id);
        return user;
    }

    @Test
    void runsAtFourNewYorkEveryMorning() throws Exception {
        var schedule = InsightsScheduler.class.getMethod("generateMorningInsights").getAnnotation(Scheduled.class);
        assertEquals("America/New_York", schedule.zone());
        var cron = CronExpression.parse(schedule.cron());
        var saturday = ZonedDateTime.of(2026, 10, 31, 4, 0, 0, 0, ZoneId.of(schedule.zone()));
        assertEquals(saturday, cron.next(saturday.minusSeconds(1)));
    }

    @Test
    void skipsWhenHindsightIsOffAndChecksOnlyUsersWithPriorDayChanges() {
        scheduler.generateMorningInsights();
        verifyNoInteractions(users);

        when(insights.available()).thenReturn(true);
        var u1 = user(11);
        var u2 = user(12);
        Instant startOfToday = Instant.parse("2026-10-29T04:00:00Z");
        when(users.findUsersDueForMorningInsights(startOfToday)).thenReturn(List.of(u1, u2));
        when(insights.generateMorning(u1)).thenThrow(new IllegalStateException("timeout"));
        when(insights.generateMorning(u2)).thenReturn(
                new HindsightClient.BehaviorReportResponse(HindsightClient.ReportStatus.READY, null));

        assertDoesNotThrow(scheduler::generateMorningInsights);
        verify(insights).generateMorning(u1);
        verify(insights).generateMorning(u2);
    }
}
