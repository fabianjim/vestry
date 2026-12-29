import type { QueryClient } from '@tanstack/react-query'
import { insightsQueries, journalQueries, portfolioQueries, stockQueries } from './queries'

export function refreshPrices(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: stockQueries.all }),
    client.invalidateQueries({ queryKey: portfolioQueries.holdings().queryKey }),
    client.invalidateQueries({ queryKey: portfolioQueries.history().queryKey }),
    client.invalidateQueries({ queryKey: portfolioQueries.pnl().queryKey }),
    client.invalidateQueries({ queryKey: insightsQueries.stats().queryKey }),
  ])
}

export function refreshAfterTrade(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: portfolioQueries.all }),
    refreshJournal(client),
    client.invalidateQueries({ queryKey: stockQueries.all }),
  ])
}

// Lists, reflections, calendar counts, tag suggestions, and deterministic entry stats depend on journal mutations.
export function refreshJournal(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: journalQueries.all }),
    client.invalidateQueries({ queryKey: insightsQueries.stats().queryKey }),
  ])
}

// Refreshes the Insights overview state.
export function refreshInsights(client: QueryClient) {
  return client.invalidateQueries({ queryKey: insightsQueries.overview().queryKey })
}

// Feedback and notes count as new input for the gate, and the report carries both.
export function refreshInsightsAll(client: QueryClient) {
  return client.invalidateQueries({ queryKey: insightsQueries.all })
}
