package me.vestry.service;

import me.vestry.model.JournalEntry;
import me.vestry.model.JournalEntryType;
import me.vestry.model.RunUp;
import me.vestry.model.Stock;
import me.vestry.model.Tag;
import me.vestry.model.Transaction;
import me.vestry.model.Transaction.TransactionType;
import me.vestry.repository.JournalEntryRepository;
import me.vestry.repository.RunUpRepository;
import me.vestry.repository.TransactionRepository;
import me.vestry.service.InsightStatsService.EntryResult;
import me.vestry.service.InsightStatsService.Group;
import me.vestry.service.InsightStatsService.GroupKind;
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
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.lenient;

@ExtendWith(MockitoExtension.class)
class InsightStatsServiceTest {
    @Mock TransactionRepository transactions;
    @Mock JournalEntryRepository entries;
    @Mock StockService stocks;
    @Mock RunUpRepository runUps;
    InsightStatsService service;

    private static final Clock NOW = Clock.fixed(Instant.parse("2026-12-08T17:00:00Z"), ZoneOffset.UTC);
    private static final double TOLERANCE = 1e-9;

    private final Map<String, List<Stock>> prices = new HashMap<>();
    private final List<RunUp> stored = new ArrayList<>();
    private final List<Transaction> ledger = new ArrayList<>();
    private final List<JournalEntry> journal = new ArrayList<>();

    @BeforeEach
    void setUp() {
        service = new InsightStatsService(transactions, entries, stocks, runUps, NOW);
        lenient().when(stocks.getHistoricalStockData(anyString())).thenAnswer(inv -> prices.getOrDefault(inv.getArgument(0, String.class), List.of()));
        lenient().when(runUps.findAllById(any())).thenAnswer(inv -> stored);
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

        var stats = service.stats(ledger, journal);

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

        var stats = service.stats(ledger, journal);

        var days30 = stats.days30();
        assertEquals(List.of(1), ids(days30.best()));
        var first = days30.best().get(0);
        // the last price up to day 30, and the range within it
        assertEquals(0.20, first.result(), TOLERANCE);
        assertEquals(0.40, first.high(), TOLERANCE);
        assertEquals(0.0, first.low(), TOLERANCE);
        assertEquals(Instant.parse("2026-11-01T13:00:00Z"), first.asOf());
        assertEquals(List.of(1), ids(days30.swings()));

        // since the entry, the old ticker's result stops at its last stored price
        var old = stats.sinceEntry().best().stream().filter(r -> r.entryId() == 3).findFirst().orElseThrow();
        assertEquals(0.10, old.result(), TOLERANCE);
        assertEquals(Instant.parse("2026-10-12T15:00:00Z"), old.asOf());
        assertTrue(ids(stats.sinceEntry().worst()).containsAll(List.of(1, 2)));
    }

    @Test
    void groupsTradesByRunUpDipQuickExitAndAMissingReason() {
        price("NVDA", "2026-12-07T15:00:00Z", 120);
        price("AAPL", "2026-12-07T15:00:00Z", 80);
        price("MSFT", "2026-12-07T15:00:00Z", 100);
        trade(1, "NVDA", TransactionType.BUY, 100, "2026-09-01T14:00:00Z");
        trade(2, "AAPL", TransactionType.BUY, 100, "2026-09-02T14:00:00Z");
        trade(3, "MSFT", TransactionType.BUY, 100, "2026-09-03T14:00:00Z");
        // closed within two weeks, before the price fell
        trade(4, "AAPL", TransactionType.SELL, 100, "2026-09-10T14:00:00Z");
        // a portfolio-creation buy is setup, not a decision
        trade(5, "MSFT", TransactionType.BUY, 100, "2026-08-01T14:00:00Z");
        entry(10, JournalEntryType.BUY, "MSFT", "2026-08-01T14:00:00Z", 100.0, JournalEntryService.INITIAL_ENTRY_BODY);
        entry(11, JournalEntryType.BUY, "NVDA", "2026-09-01T18:00:00Z", 100.0, "Bought after the earnings call");
        entry(12, JournalEntryType.SELL, "AAPL", "2026-09-10T14:00:00Z", 100.0, "Sold 100.0 AAPL");
        runUp("NVDA", "2026-09-01T14:00:00Z", 0.10);
        runUp("AAPL", "2026-09-02T14:00:00Z", -0.12);
        runUp("MSFT", "2026-09-03T14:00:00Z", 0.02);

        var groups = service.stats(ledger, journal).sinceEntry().groups();

        var runUp = group(groups, GroupKind.RUN_UP);
        assertEquals(1, runUp.count());
        assertEquals(0.20, runUp.average(), TOLERANCE);
        assertEquals(2, runUp.baselineKnown());
        assertEquals(-0.10, runUp.baselineAverage(), TOLERANCE);
        var dip = group(groups, GroupKind.DIP);
        assertEquals(1, dip.count());
        assertEquals(-0.20, dip.average(), TOLERANCE);
        var quick = group(groups, GroupKind.QUICK_EXIT);
        assertEquals(1, quick.count());
        assertEquals(0.20, quick.average(), TOLERANCE);
        assertEquals(1.0, quick.hitRate(), TOLERANCE);
        // the auto-written sell note isn't a reason; the initial buy isn't counted at all
        var unwritten = group(groups, GroupKind.NO_REASON);
        assertEquals(3, unwritten.count());
        assertEquals(1, unwritten.baselineKnown());
        assertEquals(0.20, unwritten.baselineAverage(), TOLERANCE);
    }

    @Test
    void scoresEachTypeAndTag() {
        price("NVDA", "2026-12-07T15:00:00Z", 110);
        var patient = tag(1, "patient");
        entry(1, JournalEntryType.BUY, "NVDA", "2026-11-02T14:00:00Z", 100.0, "One").setTags(Set.of(patient));
        entry(2, JournalEntryType.INSIGHT, "NVDA", "2026-11-02T14:00:00Z", 120.0, "Two").setTags(Set.of(patient));

        var scorecard = service.stats(ledger, journal).sinceEntry().scorecard();

        assertEquals(List.of("BUY", "INSIGHT", "patient"), scorecard.stream().map(r -> r.name()).toList());
        var tagRow = scorecard.get(2);
        assertEquals(ScoreKind.TAG, tagRow.kind());
        assertEquals(2, tagRow.count());
        assertEquals(0.5, tagRow.hitRate(), TOLERANCE);
        assertEquals((0.10 + (110.0 / 120 - 1)) / 2, tagRow.average(), TOLERANCE);
    }

    @Test
    void shortensLongBodiesAtAWord() {
        String body = "word ".repeat(60);
        String excerpt = InsightStatsService.excerpt(body);
        assertTrue(excerpt.endsWith("…"));
        assertTrue(excerpt.length() <= InsightStatsService.EXCERPT + 1);
        assertFalse(excerpt.contains("  "));
    }

    private static Group group(List<Group> groups, GroupKind kind) {
        return groups.stream().filter(g -> g.kind() == kind).findFirst().orElseThrow();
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

    private void trade(int id, String ticker, TransactionType type, double price, String at) {
        var tx = new Transaction(ticker, 1, price, type);
        tx.setId(id);
        tx.setTimestamp(Instant.parse(at));
        ledger.add(tx);
    }

    private void runUp(String ticker, String boughtAt, double value) {
        stored.add(RunUp.known(RunUp.Key.of(ticker, Instant.parse(boughtAt)), value, NOW.instant()));
    }

    private static Tag tag(int id, String name) {
        var tag = new Tag();
        tag.setId(id);
        tag.setName(name);
        tag.setColor("#888888");
        return tag;
    }
}
