import { useQuery } from '@tanstack/react-query'
import { insightsQueries } from '../services/queries'

// how often the overview is read while a background report is running
export const POLL_MS = 3000

export function useInsights() {
  const stats = useQuery(insightsQueries.stats())
  const availability = useQuery(insightsQueries.availability())
  const available = availability.data?.available === true
  const overview = useQuery({
    ...insightsQueries.overview(),
    enabled: available,
    refetchInterval: query => (query.state.data?.status === 'GENERATING' ? POLL_MS : false),
  })
  const latestDay = overview.data?.reports[0]?.day ?? ''
  const latestReport = useQuery({
    ...insightsQueries.behaviorReport(latestDay),
    enabled: available && !!latestDay,
  })
  return { stats, availability, available, overview, latestReport }
}
