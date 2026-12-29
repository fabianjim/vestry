package me.vestry.service;

import me.vestry.model.JournalEntry;
import me.vestry.model.JournalEntryType;
import me.vestry.model.Stock;
import me.vestry.model.Tag;
import me.vestry.repository.JournalEntryRepository;
import me.vestry.service.InsightStatsService.EntryResult;
import me.vestry.service.InsightStatsService.ScoreKind;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.lenient;

@ExtendWith(MockitoExtension.class)
class InsightStatsServiceTest {
    @Mock JournalEntryRepository entries;
    @Mock StockService stocks;
    InsightStatsService service;

    private static final Clock NOW = Clock.fixed(Instant.parse("2026-12-08T17:00:00Z"), ZoneOffset.UTC);
    private static final double TOLERANCE = 1e-9;

    private final Map<String, List<Stock>> prices = new HashMap<>();
    private final List<JournalEntry> journal = new ArrayList<>();

    @BeforeEach
    void setUp() {
        service = new InsightStatsService(entries, stocks, NOW);
        lenient().when(stocks.getHistoricalStockData(anyString())).thenAnswer(inv -> prices.getOrDefault(inv.getArgument(0, String.class), List.of()));
    }

    @Test
    void ranksWrittenEntriesWithASellsResultFlippedAndLeavesOutEntriesWithoutAPrice() {
        price("NVDA", "2026-11-02T15:00:00Z", 100, "2026-12-08T15:00:00Z", 130);
        price("AAPL", "2026-11-02T15:00:00Z", 100, "2026-12-08T15:00:00Z", 90);
        entry(1, JournalEntryType.BUY, "NVDA", "2026-11-02T14:00:00Z", 100.0, "Strong data centre demand");
        // sold before a 10% drop: that counts in the sale's favor
        entry(2, JournalEntryType.SELL, "AAPL", "2026-11-02T14:00:00Z", 100.0, "Taking profit");
        entry(3, JournalEntryType.BUY, "AAPL", "2026-11-02T14:00:00Z", 100.0, "Services will carry it");
        entry(4, JournalEntryType.INSIGHT, "NVDA", "2026-11-02T14:00:00Z", 0.0, "No price was stored then");
        entry(5, JournalEntryType.INSIGHT, null, "2026-11-02T14:00:00Z", null, "About the market");
        entry(6, JournalEntryType.BUY, "NVDA", "2026-11-02T14:00:00Z", 100.0, JournalEntryService.INITIAL_ENTRY_BODY);

        var stats = service.stats(journal);

        assertEquals(3, stats.priced());
        var since = stats.sinceEntry();
        assertEquals(List.of(1, 2), ids(since.best()));
        assertEquals(0.30, since.best().get(0).result(), TOLERANCE);
        assertEquals(0.10, since.best().get(1).result(), TOLERANCE);
        assertEquals(-0.10, since.best().get(1).change(), TOLERANCE);
        assertEquals(List.of(3), ids(since.worst()));
        assertEquals(-0.10, since.worst().get(0).result(), TOLERANCE);
    }

    @Test
    void thirtyDaysAfterNeedsThirtyDaysAndAPriceNearTheirEnd() {
        price("NVDA", "2026-10-05T15:00:00Z", 100, "2026-10-20T15:00:00Z", 140, "2026-11-01T13:00:00Z", 120,
                "2026-12-07T15:00:00Z", 90);
        // a ticker no one tracks any more: its prices stop eleven days in
        price("OLD", "2026-10-12T15:00:00Z", 55);
        entry(1, JournalEntryType.BUY, "NVDA", "2026-10-02T14:00:00Z", 100.0, "Thirty days have passed");
        entry(2, JournalEntryType.BUY, "NVDA", "2026-11-20T14:00:00Z", 100.0, "Too recent");
        entry(3, JournalEntryType.BUY, "OLD", "2026-10-01T14:00:00Z", 50.0, "Prices stopped");

        var stats = service.stats(journal);

        var days30 = stats.days30();
        assertEquals(List.of(1), ids(days30.best()));
        var first = days30.best().get(0);
        // the last price up to day 30
        assertEquals(0.20, first.result(), TOLERANCE);
        assertEquals(Instant.parse("2026-11-01T13:00:00Z"), first.asOf());

        // since the entry, the old ticker's result stops at its last stored price
        var old = stats.sinceEntry().best().stream().filter(r -> r.entryId() == 3).findFirst().orElseThrow();
        assertEquals(0.10, old.result(), TOLERANCE);
        assertEquals(Instant.parse("2026-10-12T15:00:00Z"), old.asOf());
        assertTrue(ids(stats.sinceEntry().worst()).containsAll(List.of(1, 2)));
    }

    @Test
    void scoresEachTypeAndTag() {
        price("NVDA", "2026-12-07T15:00:00Z", 110);
        var patient = tag(1, "patient");
        entry(1, JournalEntryType.BUY, "NVDA", "2026-11-02T14:00:00Z", 100.0, "One").setTags(Set.of(patient));
        entry(2, JournalEntryType.INSIGHT, "NVDA", "2026-11-02T14:00:00Z", 120.0, "Two").setTags(Set.of(patient));

        var scorecard = service.stats(journal).sinceEntry().scorecard();

        assertEquals(List.of("BUY", "INSIGHT", "patient"), scorecard.stream().map(r -> r.name()).toList());
        var tagRow = scorecard.get(2);
        assertEquals(ScoreKind.TAG, tagRow.kind());
        assertEquals(2, tagRow.count());
        assertEquals(1, tagRow.positive());
        assertEquals(List.of(2, 1), tagRow.entryIds());
        assertEquals(0.5, tagRow.hitRate(), TOLERANCE);
        assertEquals((0.10 + (110.0 / 120 - 1)) / 2, tagRow.average(), TOLERANCE);
        assertEquals(List.of(2, 1), ids(service.stats(journal).sinceEntry().entries()));
    }

    @Test
    void shortensLongBodiesAtAWord() {
        String body = "word ".repeat(60);
        String excerpt = InsightStatsService.excerpt(body);
        assertTrue(excerpt.endsWith("…"));
        assertTrue(excerpt.length() <= InsightStatsService.EXCERPT + 1);
        assertFalse(excerpt.contains("  "));
    }

    private static List<Integer> ids(List<EntryResult> rows) {
        return rows.stream().map(EntryResult::entryId).toList();
    }

    private void price(String ticker, Object... atAndPrice) {
        var rows = new ArrayList<Stock>();
        for (int i = 0; i < atAndPrice.length; i += 2) {
            Instant at = Instant.parse((String) atAndPrice[i]);
            double p = ((Number) atAndPrice[i + 1]).doubleValue();
            rows.add(0, new Stock(ticker, at, p, p, p, p, p, Stock.StockType.INTRADAY, at));
        }
        prices.put(ticker, rows);
    }

    private JournalEntry entry(int id, JournalEntryType type, String ticker, String at, Double price, String body) {
        var entry = new JournalEntry();
        entry.setId(id);
        entry.setEntryType(type);
        entry.setTicker(ticker);
        entry.setTimestamp(Instant.parse(at));
        entry.setPriceSnapshot(price);
        entry.setBody(body);
        journal.add(entry);
        return entry;
    }

    private static Tag tag(int id, String name) {
        var tag = new Tag();
        tag.setId(id);
        tag.setName(name);
        tag.setColor("#888888");
        return tag;
    }
}
