package me.vestry.service;

import me.vestry.model.DemoSession;
import me.vestry.model.JournalEntry;
import me.vestry.model.JournalEntryType;
import me.vestry.model.Tag;
import me.vestry.model.User;
import me.vestry.repository.JournalEntryRepository;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Insights counted from the user's own entries and stored prices, with no AI involved. Every result is the
 * price change after an entry; a sell's is flipped, so a drop after selling counts in its favor.
 */
@Service
public class InsightStatsService {
    static final int TOP = 5;
    static final int MAX_TAGS = 12;
    static final int EXCERPT = 160;
    static final Duration HORIZON = Duration.ofDays(30);
    /** A 30-day result needs a stored price this close to day 30, so one from a ticker no longer fetched isn't used. */
    static final Duration HORIZON_SLACK = Duration.ofDays(4);
    public enum ScoreKind { TYPE, TAG }

    /** {@code result} is signed in the decision's favor; {@code change} is the price's own move. */
    public record Window(double result, double change, Instant asOf) {}
    public record EntryResult(int entryId, JournalEntryType entryType, String ticker, Instant timestamp, String excerpt,
                              double price, double result, double change, Instant asOf) {}
    public record ScoreRow(ScoreKind kind, String name, String color, int count, int positive, double average,
                           double hitRate, List<Integer> entryIds) {}
    public record HorizonStats(List<EntryResult> entries, List<EntryResult> best, List<EntryResult> worst,
                               List<ScoreRow> scorecard) {}
    /** {@code priced} counts the written entries with a ticker and a price, the ones a result can be counted for. */
    public record Stats(int priced, HorizonStats sinceEntry, HorizonStats days30) {}

    private record Observation(Instant at, double price) {}

    private final JournalEntryRepository entries;
    private final StockService stocks;
    private final Clock clock;

    public InsightStatsService(JournalEntryRepository entries, StockService stocks, Clock clock) {
        this.entries = entries;
        this.stocks = stocks;
        this.clock = clock;
    }

    public Stats stats(User user) {
        return stats(entries.findByUserIdOrderByTimestampDesc(user.getId()));
    }

    /** A visitor's own copies; nothing is written. */
    public Stats statsDemo(DemoSession session) {
        List<JournalEntry> journal;
        synchronized (session) {
            journal = List.copyOf(session.getJournalEntries());
        }
        return stats(journal);
    }

    Stats stats(List<JournalEntry> journal) {
        Instant now = clock.instant();
        var prices = new HashMap<String, List<Observation>>();

        var priced = journal.stream()
                .filter(e -> !JournalEntryService.isAutoWritten(e) && hasTicker(e.getTicker()) && e.getTimestamp() != null
                        && e.getPriceSnapshot() != null && Double.isFinite(e.getPriceSnapshot()) && e.getPriceSnapshot() > 0)
                .toList();
        var since = new ArrayList<Map.Entry<JournalEntry, Window>>();
        var days30 = new ArrayList<Map.Entry<JournalEntry, Window>>();
        for (var entry : priced) {
            var history = history(entry.getTicker(), prices);
            boolean sell = entry.getEntryType() == JournalEntryType.SELL;
            var a = window(history, entry.getTimestamp(), entry.getPriceSnapshot(), sell, null, now);
            var b = window(history, entry.getTimestamp(), entry.getPriceSnapshot(), sell, HORIZON, now);
            if (a != null) since.add(Map.entry(entry, a));
            if (b != null) days30.add(Map.entry(entry, b));
        }

        return new Stats(priced.size(), horizon(since), horizon(days30));
    }

    private HorizonStats horizon(List<Map.Entry<JournalEntry, Window>> results) {
        var chronologicalDesc = results.stream()
                .sorted(Comparator.comparing((Map.Entry<JournalEntry, Window> r) -> r.getKey().getTimestamp()).reversed()
                        .thenComparing(Comparator.comparingInt((Map.Entry<JournalEntry, Window> r) -> r.getKey().getId()).reversed()))
                .toList();
        var byResult = results.stream()
                .sorted(Comparator.comparingDouble((Map.Entry<JournalEntry, Window> r) -> r.getValue().result()).reversed()
                        .thenComparing(r -> r.getKey().getId()))
                .toList();
        var best = byResult.stream().filter(r -> r.getValue().result() > 0).limit(TOP).toList();
        var bestIds = best.stream().map(r -> r.getKey().getId()).collect(Collectors.toSet());
        var worst = byResult.stream()
                .sorted(Comparator.comparingDouble((Map.Entry<JournalEntry, Window> r) -> r.getValue().result())
                        .thenComparing(r -> r.getKey().getId()))
                .filter(r -> r.getValue().result() < 0 && !bestIds.contains(r.getKey().getId())).limit(TOP).toList();
        return new HorizonStats(view(chronologicalDesc), view(best), view(worst), scorecard(chronologicalDesc));
    }

    private static List<EntryResult> view(List<Map.Entry<JournalEntry, Window>> rows) {
        return rows.stream().map(r -> {
            var e = r.getKey();
            var w = r.getValue();
            return new EntryResult(e.getId(), e.getEntryType(), key(e.getTicker()), e.getTimestamp(), excerpt(e.getBody()),
                    e.getPriceSnapshot(), w.result(), w.change(), w.asOf());
        }).toList();
    }

    // --- scorecard

    private static List<ScoreRow> scorecard(List<Map.Entry<JournalEntry, Window>> results) {
        var rows = new ArrayList<ScoreRow>();
        for (var type : JournalEntryType.values()) {
            var matched = results.stream().filter(r -> r.getKey().getEntryType() == type).toList();
            if (!matched.isEmpty()) {
                var values = matched.stream().map(r -> r.getValue().result()).toList();
                var ids = matched.stream().map(r -> r.getKey().getId()).toList();
                rows.add(new ScoreRow(ScoreKind.TYPE, type.name(), null, values.size(), positiveCount(values),
                        average(values), hitRate(values), ids));
            }
        }
        var byTag = new LinkedHashMap<Integer, List<Map.Entry<JournalEntry, Window>>>();
        var tags = new HashMap<Integer, Tag>();
        for (var r : results) {
            for (var tag : r.getKey().getTags()) {
                tags.putIfAbsent(tag.getId(), tag);
                byTag.computeIfAbsent(tag.getId(), id -> new ArrayList<>()).add(r);
            }
        }
        byTag.entrySet().stream()
                .sorted(Comparator.comparingInt((Map.Entry<Integer, List<Map.Entry<JournalEntry, Window>>> t) -> t.getValue().size()).reversed()
                        .thenComparing(t -> tags.get(t.getKey()).getName()))
                .limit(MAX_TAGS)
                .forEach(t -> {
                    var tag = tags.get(t.getKey());
                    var values = t.getValue().stream().map(r -> r.getValue().result()).toList();
                    var ids = t.getValue().stream().map(r -> r.getKey().getId()).toList();
                    rows.add(new ScoreRow(ScoreKind.TAG, tag.getName(), tag.getColor(), values.size(),
                            positiveCount(values), average(values), hitRate(values), ids));
                });
        return rows;
    }

    // --- prices

    /**
     * The move from {@code price} at {@code at}: to the latest stored price, or with a {@code horizon}, to the last one
     * up to that long after. Null when there's no later price, or the horizon hasn't passed or has no price near its end.
     */
    private static Window window(List<Observation> history, Instant at, double price, boolean sell, Duration horizon,
                                 Instant now) {
        Instant end = horizon == null ? null : at.plus(horizon);
        if (end != null && end.isAfter(now)) return null;
        int from = firstAfter(history, at);
        Observation last = null;
        for (int i = from; i < history.size(); i++) {
            var o = history.get(i);
            if (end != null && o.at().isAfter(end)) break;
            last = o;
        }
        if (last == null) return null;
        if (end != null && last.at().isBefore(end.minus(HORIZON_SLACK))) return null;
        double change = last.price() / price - 1;
        return new Window(sell ? -change : change, change, last.at());
    }

    private static int firstAfter(List<Observation> history, Instant at) {
        int lo = 0;
        int hi = history.size();
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (history.get(mid).at().isAfter(at)) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private List<Observation> history(String ticker, Map<String, List<Observation>> prices) {
        return prices.computeIfAbsent(key(ticker), k -> stocks.getHistoricalStockData(k).stream()
                .filter(s -> s.getTimestamp() != null && s.getCurrentPrice() > 0 && Double.isFinite(s.getCurrentPrice()))
                .map(s -> new Observation(s.getTimestamp(), s.getCurrentPrice()))
                .sorted(Comparator.comparing(Observation::at))
                .toList());
    }

    // --- helpers

    private static int positiveCount(List<Double> values) {
        return (int) values.stream().filter(v -> v > 0).count();
    }

    private static Double average(List<Double> values) {
        return values.isEmpty() ? null : values.stream().mapToDouble(Double::doubleValue).average().orElseThrow();
    }

    private static Double hitRate(List<Double> values) {
        return values.isEmpty() ? null : positiveCount(values) / (double) values.size();
    }

    static String excerpt(String body) {
        if (body == null) return "";
        String flat = body.strip().replaceAll("\\s+", " ");
        if (flat.length() <= EXCERPT) return flat;
        int cut = flat.lastIndexOf(' ', EXCERPT);
        return flat.substring(0, cut > EXCERPT / 2 ? cut : EXCERPT) + "…";
    }

    private static boolean hasTicker(String ticker) {
        return ticker != null && !ticker.isBlank();
    }

    private static String key(String ticker) {
        return ticker.strip().toUpperCase(Locale.ROOT);
    }
}
