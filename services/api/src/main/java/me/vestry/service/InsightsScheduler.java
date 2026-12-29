package me.vestry.service;

import lombok.RequiredArgsConstructor;
import me.vestry.api.HindsightClient;
import me.vestry.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;

/**
 * Generates behavior reports the morning after an account's trades, entries or feedback changed,
 * so reports settle overnight without manual refreshes or unchanged daily runs.
 */
@Service
@RequiredArgsConstructor
public class InsightsScheduler {
    private static final Logger log = LoggerFactory.getLogger(InsightsScheduler.class);

    private final UserRepository users;
    private final InsightsService insights;
    private final Clock clock;

    @Scheduled(cron = "0 0 4 * * *", zone = "America/New_York")
    public void generateMorningInsights() {
        if (!insights.available()) return;
        Instant startOfToday = LocalDate.now(clock.withZone(JournalEntryFilters.MARKET_ZONE))
                .atStartOfDay(JournalEntryFilters.MARKET_ZONE)
                .toInstant();
        for (var user : users.findUsersDueForMorningInsights(startOfToday)) {
            try {
                var response = insights.generateMorning(user);
                if (response.status() != HindsightClient.ReportStatus.READY) {
                    log.warn("Morning behavior report could not be generated: {}", response.status());
                }
            } catch (RuntimeException failure) {
                // Never log user context, entry text or provider payloads.
                log.warn("Morning behavior report could not be generated");
            }
        }
    }
}
