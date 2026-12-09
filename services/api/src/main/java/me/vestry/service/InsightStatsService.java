package me.vestry.service;

import me.vestry.model.DemoSession;
import me.vestry.model.JournalEntry;
import me.vestry.model.JournalEntryType;
import me.vestry.model.RunUp;
import me.vestry.model.Tag;
import me.vestry.model.Transaction;
import me.vestry.model.User;
import me.vestry.repository.JournalEntryRepository;
import me.vestry.repository.RunUpRepository;
import me.vestry.repository.TransactionRepository;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Predicate;
import java.util.function.ToDoubleFunction;
import java.util.stream.Collectors;

/**
 * Insights counted from the user's own entries, trades and stored prices, with no AI involved. Every result is the
 * price change after an entry or trade; a sell's is flipped, so a drop after selling counts in its favor.
 */
@Service
public class InsightStatsService {
    static final int TOP = 5;
    static final int MAX_TAGS = 8;
    static final int EXCERPT = 160;
    static final Duration HORIZON = Duration.ofDays(30);
    /** A 30-day result needs a stored price this close to day 30, so one from a ticker no longer fetched isn't used. */
    static final Duration HORIZON_SLACK = Duration.ofDays(4);
    /** Hindsight's run_up threshold: a buy after the price rose this much over 20 trading days. */
    static final double RUN_UP = 0.10;
    static final Duration QUICK_EXIT = Duration.ofDays(14);
    private static final double EPSILON = 1e-9;

    public enum Horizon { SINCE_ENTRY, DAYS_30 }
    public enum GroupKind { RUN_UP, DIP, QUICK_EXIT, NO_REASON }
    public enum ScoreKind { TYPE, TAG }

    /** {@code result} is signed in the decision's favor; {@code change} is the price's own move. */
    public record Window(double result, double change, double high, double low, Instant asOf) {}
    public record EntryResult(int entryId, JournalEntryType entryType, String ticker, Instant timestamp, String excerpt,
                              double price, double result, double change, double high, double low, Instant asOf) {}
    /** {@code count} decisions fit the group and {@code known} of them have a result; the baseline is the rest. */
    public record Group(GroupKind kind, int count, int known, Double average, Double hitRate, int baselineKnown,
                        Double baselineAverage) {}
    public record ScoreRow(ScoreKind kind, String name, String color, int count, double average, double hitRate) {}
    public record HorizonStats(List<EntryResult> best, List<EntryResult> worst, List<EntryResult> swings,
                               List<Group> groups, List<ScoreRow> scorecard) {}
    /** {@code priced} counts the written entries with a ticker and a price, the ones a result can be counted for. */
    public record Stats(int priced, HorizonStats sinceEntry, HorizonStats days30) {}

    private record Observation(Instant at, double price) {}
    private record Decision(Transaction trade, Window since, Window days30) {
        Window in(Horizon horizon) { return horizon == Horizon.SINCE_ENTRY ? since : days30; }
    }

    private final TransactionRepository transactions;
    private final JournalEntryRepository entries;
    private final StockService stocks;
    private final RunUpRepository runUps;
    private final Clock clock;

    public InsightStatsService(TransactionRepository transactions, JournalEntryRepository entries, StockService stocks,
                               RunUpRepository runUps, Clock clock) {
        this.transactions = transactions;
        this.entries = entries;
        this.stocks = stocks;
        this.runUps = runUps;
        this.clock = clock;
    }

    public Stats stats(User user) {
        return stats(transactions.findByUserIdOrderByTimestampDesc(user.getId()),
                entries.findByUserIdOrderByTimestampDesc(user.getId()));
    }

    /** A visitor's own copies, trades they made included; nothing is written. */
    public Stats statsDemo(DemoSession session) {
        List<Transaction> trades;
        List<JournalEntry> journal;
        synchronized (session) {
            trades = List.copyOf(session.getTransactions());
            journal = List.copyOf(session.getJournalEntries());
        }
        return stats(trades, journal);
    }

    Stats stats(List<Transaction> trades, List<JournalEntry> journal) {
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

        var decisions = decisions(trades, journal, prices, now);
        return new Stats(priced.size(),
                horizon(since, decisions, trades, journal, Horizon.SINCE_ENTRY),
                horizon(days30, decisions, trades, journal, Horizon.DAYS_30));
    }

    private HorizonStats horizon(List<Map.Entry<JournalEntry, Window>> results, List<Decision> decisions,
                                 List<Transaction> trades, List<JournalEntry> journal, Horizon horizon) {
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
        var swings = results.stream()
                .sorted(Comparator.comparingDouble((Map.Entry<JournalEntry, Window> r) -> r.getValue().high() - r.getValue().low())
                        .reversed().thenComparing(r -> r.getKey().getId()))
                .filter(r -> r.getValue().high() - r.getValue().low() > EPSILON)
                .limit(TOP).toList();
        return new HorizonStats(view(best), view(worst), view(swings), groups(decisions, trades, journal, horizon),
                scorecard(results));
    }

    private static List<EntryResult> view(List<Map.Entry<JournalEntry, Window>> rows) {
        return rows.stream().map(r -> {
            var e = r.getKey();
            var w = r.getValue();
            return new EntryResult(e.getId(), e.getEntryType(), key(e.getTicker()), e.getTimestamp(), excerpt(e.getBody()),
                    e.getPriceSnapshot(), w.result(), w.change(), w.high(), w.low(), w.asOf());
        }).toList();
    }

    // --- groups

    /** Every trade a decision was made on: initial portfolio buys are setup, not decisions. */
    private List<Decision> decisions(List<Transaction> trades, List<JournalEntry> journal,
                                     Map<String, List<Observation>> prices, Instant now) {
        var initial = initialBuys(journal);
        return trades.stream()
                .filter(t -> hasTicker(t.getTicker()) && t.getTimestamp() != null && t.getPrice() > 0 && t.getShares() > 0)
                .filter(t -> !(isBuy(t) && initial.contains(moment(t.getTicker(), t.getTimestamp()))))
                .map(t -> {
                    var history = history(t.getTicker(), prices);
                    boolean sell = !isBuy(t);
                    return new Decision(t, window(history, t.getTimestamp(), t.getPrice(), sell, null, now),
                            window(history, t.getTimestamp(), t.getPrice(), sell, HORIZON, now));
                })
                .toList();
    }

    private List<Group> groups(List<Decision> decisions, List<Transaction> trades, List<JournalEntry> journal,
                               Horizon horizon) {
        var buys = decisions.stream().filter(d -> isBuy(d.trade())).toList();
        var runUpByKey = new HashMap<RunUp.Key, Double>();
        var keys = buys.stream().map(d -> RunUp.Key.of(d.trade().getTicker(), d.trade().getTimestamp())).distinct().toList();
        // only what's stored: a page read never fetches a run-up
        if (!keys.isEmpty()) {
            for (var runUp : runUps.findAllById(keys)) {
                if (runUp.getStatus() == RunUp.Status.KNOWN && runUp.getValue() != null && Double.isFinite(runUp.getValue())) {
                    runUpByKey.put(runUp.getKey(), runUp.getValue());
                }
            }
        }
        var withRunUp = buys.stream()
                .filter(d -> runUpByKey.containsKey(RunUp.Key.of(d.trade().getTicker(), d.trade().getTimestamp()))).toList();
        ToDoubleFunction<Decision> runUp = d -> runUpByKey.get(RunUp.Key.of(d.trade().getTicker(), d.trade().getTimestamp()));

        var quickExits = quickExits(trades);
        var closingSells = decisions.stream().filter(d -> !isBuy(d.trade()) && quickExits.containsKey(d.trade().getId())).toList();

        var written = journal.stream()
                .filter(e -> !JournalEntryService.isAutoWritten(e) && hasTicker(e.getTicker()) && e.getTimestamp() != null
                        && e.getBody() != null && !e.getBody().isBlank())
                .map(e -> moment(e.getTicker(), day(e.getTimestamp())))
                .collect(Collectors.toSet());
        Predicate<Decision> unwritten = d -> !written.contains(moment(d.trade().getTicker(), day(d.trade().getTimestamp())));

        return List.of(
                group(GroupKind.RUN_UP, withRunUp, d -> runUp.applyAsDouble(d) >= RUN_UP, horizon),
                group(GroupKind.DIP, withRunUp, d -> runUp.applyAsDouble(d) <= -RUN_UP, horizon),
                group(GroupKind.QUICK_EXIT, closingSells, d -> quickExits.get(d.trade().getId()), horizon),
                group(GroupKind.NO_REASON, decisions, unwritten, horizon));
    }

    private static Group group(GroupKind kind, List<Decision> pool, Predicate<Decision> member, Horizon horizon) {
        var members = pool.stream().filter(member).toList();
        var rest = pool.stream().filter(member.negate()).toList();
        var known = results(members, horizon);
        var baseline = results(rest, horizon);
        return new Group(kind, members.size(), known.size(), average(known), hitRate(known), baseline.size(),
                average(baseline));
    }

    private static List<Double> results(List<Decision> decisions, Horizon horizon) {
        return decisions.stream().map(d -> d.in(horizon)).filter(Objects::nonNull).map(Window::result).toList();
    }

    /** For each sell that closed a position, whether the position had been open less than two weeks. */
    private static Map<Integer, Boolean> quickExits(List<Transaction> trades) {
        var chronological = trades.stream()
                .filter(t -> hasTicker(t.getTicker()) && t.getTimestamp() != null && t.getShares() > 0)
                .sorted(Comparator.comparing(Transaction::getTimestamp).thenComparingInt(Transaction::getId))
                .toList();
        var shares = new HashMap<String, Double>();
        var openedAt = new HashMap<String, Instant>();
        var exits = new HashMap<Integer, Boolean>();
        for (var t : chronological) {
            String ticker = key(t.getTicker());
            double held = shares.getOrDefault(ticker, 0.0);
            if (isBuy(t)) {
                if (held <= EPSILON) openedAt.put(ticker, t.getTimestamp());
                shares.put(ticker, held + t.getShares());
            } else if (held > EPSILON) {
                // selling what isn't held is ignored, as in the ledger
                double left = held - Math.min(held, t.getShares());
                shares.put(ticker, left);
                if (left <= EPSILON) {
                    exits.put(t.getId(), Duration.between(openedAt.get(ticker), t.getTimestamp()).compareTo(QUICK_EXIT) < 0);
                }
            }
        }
        return exits;
    }

    // --- scorecard

    private static List<ScoreRow> scorecard(List<Map.Entry<JournalEntry, Window>> results) {
        var rows = new ArrayList<ScoreRow>();
        for (var type : JournalEntryType.values()) {
            var values = results.stream().filter(r -> r.getKey().getEntryType() == type).map(r -> r.getValue().result()).toList();
            if (!values.isEmpty()) rows.add(new ScoreRow(ScoreKind.TYPE, type.name(), null, values.size(), average(values), hitRate(values)));
        }
        var byTag = new LinkedHashMap<Integer, List<Double>>();
        var tags = new HashMap<Integer, Tag>();
        for (var r : results) {
            for (var tag : r.getKey().getTags()) {
                tags.putIfAbsent(tag.getId(), tag);
                byTag.computeIfAbsent(tag.getId(), id -> new ArrayList<>()).add(r.getValue().result());
            }
        }
        byTag.entrySet().stream()
                .sorted(Comparator.comparingInt((Map.Entry<Integer, List<Double>> t) -> t.getValue().size()).reversed()
                        .thenComparing(t -> tags.get(t.getKey()).getName()))
                .limit(MAX_TAGS)
                .forEach(t -> {
                    var tag = tags.get(t.getKey());
                    rows.add(new ScoreRow(ScoreKind.TAG, tag.getName(), tag.getColor(), t.getValue().size(),
                            average(t.getValue()), hitRate(t.getValue())));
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
        double high = Double.NEGATIVE_INFINITY;
        double low = Double.POSITIVE_INFINITY;
        Observation last = null;
        for (int i = from; i < history.size(); i++) {
            var o = history.get(i);
            if (end != null && o.at().isAfter(end)) break;
            high = Math.max(high, o.price());
            low = Math.min(low, o.price());
            last = o;
        }
        if (last == null) return null;
        if (end != null && last.at().isBefore(end.minus(HORIZON_SLACK))) return null;
        double change = last.price() / price - 1;
        return new Window(sell ? -change : change, change, high / price - 1, low / price - 1, last.at());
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

    private static Set<String> initialBuys(List<JournalEntry> journal) {
        var initial = new HashSet<String>();
        for (var e : journal) {
            if (e.getEntryType() == JournalEntryType.BUY && JournalEntryService.INITIAL_ENTRY_BODY.equals(e.getBody())
                    && hasTicker(e.getTicker()) && e.getTimestamp() != null) {
                initial.add(moment(e.getTicker(), e.getTimestamp()));
            }
        }
        return initial;
    }

    private static Double average(List<Double> values) {
        return values.isEmpty() ? null : values.stream().mapToDouble(Double::doubleValue).average().orElseThrow();
    }

    private static Double hitRate(List<Double> values) {
        return values.isEmpty() ? null : values.stream().filter(v -> v > 0).count() / (double) values.size();
    }

    static String excerpt(String body) {
        if (body == null) return "";
        String flat = body.strip().replaceAll("\\s+", " ");
        if (flat.length() <= EXCERPT) return flat;
        int cut = flat.lastIndexOf(' ', EXCERPT);
        return flat.substring(0, cut > EXCERPT / 2 ? cut : EXCERPT) + "…";
    }

    private static boolean isBuy(Transaction t) {
        return t.getType() == Transaction.TransactionType.BUY;
    }

    private static boolean hasTicker(String ticker) {
        return ticker != null && !ticker.isBlank();
    }

    private static String moment(String ticker, Object at) {
        return key(ticker) + "@" + at;
    }

    private static LocalDate day(Instant instant) {
        return instant.atZone(JournalEntryFilters.MARKET_ZONE).toLocalDate();
    }

    private static String key(String ticker) {
        return ticker.strip().toUpperCase(Locale.ROOT);
    }
}
