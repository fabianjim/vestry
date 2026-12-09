import {
  HomeIcon,
  ChartPieIcon,
  DocumentCurrencyDollarIcon,
  BookOpenIcon,
  DocumentMagnifyingGlassIcon,
} from './icons'

export type NavItem = { path: string; label: string; phoneLabel?: string; icon: typeof HomeIcon }

export const navItems: NavItem[] = [
  { path: '/dashboard', label: 'Dashboard', icon: HomeIcon },
  { path: '/analysis', label: 'Holdings', icon: ChartPieIcon },
  { path: '/transactions', label: 'Transactions', phoneLabel: 'Trades', icon: DocumentCurrencyDollarIcon },
  { path: '/journal', label: 'Journal', icon: BookOpenIcon },
  // always shown: its numbers are counted by vestry, and only its reports need hindsight
  { path: '/insights', label: 'Insights', icon: DocumentMagnifyingGlassIcon },
]
