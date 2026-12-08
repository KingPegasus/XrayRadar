import { Suspense } from 'react'
import { lazyNamed } from '../utils/lazyPage'

const DashboardHome = lazyNamed(() => import('../pages/DashboardHome'), 'DashboardHome')
const ProjectsPage = lazyNamed(() => import('../pages/ProjectsPage'), 'ProjectsPage')
const TokensPage = lazyNamed(() => import('../pages/TokensPage'), 'TokensPage')
const TeamPage = lazyNamed(() => import('../pages/TeamPage'), 'TeamPage')
const SettingsPage = lazyNamed(() => import('../pages/SettingsPage'), 'SettingsPage')
const ProjectIssuesPage = lazyNamed(() => import('../pages/ProjectIssuesPage'), 'ProjectIssuesPage')
const IssueDetailPage = lazyNamed(() => import('../pages/IssueDetailPage'), 'IssueDetailPage')
const EventDetailPage = lazyNamed(() => import('../pages/EventDetailPage'), 'EventDetailPage')

export function DashboardRouter({ path, me }) {
  const fallback = null
  // /dashboard = overview (stats)
  if (path === '/dashboard') {
    return (
      <Suspense fallback={fallback}>
        <DashboardHome me={me} />
      </Suspense>
    )
  }
  if (path === '/dashboard/projects') {
    return (
      <Suspense fallback={fallback}>
        <ProjectsPage me={me} />
      </Suspense>
    )
  }
  if (path === '/dashboard/tokens') {
    return (
      <Suspense fallback={fallback}>
        <TokensPage me={me} />
      </Suspense>
    )
  }
  if (path === '/dashboard/team') {
    return (
      <Suspense fallback={fallback}>
        <TeamPage me={me} />
      </Suspense>
    )
  }
  if (path === '/dashboard/settings') {
    return (
      <Suspense fallback={fallback}>
        <SettingsPage me={me} />
      </Suspense>
    )
  }
  const m1 = path.match(/^\/dashboard\/projects\/(\d+)$/)
  if (m1) {
    return (
      <Suspense fallback={fallback}>
        <ProjectIssuesPage projectId={Number(m1[1])} me={me} />
      </Suspense>
    )
  }
  const m2 = path.match(/^\/dashboard\/projects\/(\d+)\/issues\/([a-f0-9]+)$/)
  if (m2) {
    return (
      <Suspense fallback={fallback}>
        <IssueDetailPage projectId={Number(m2[1])} fingerprint={m2[2]} />
      </Suspense>
    )
  }
  const m3 = path.match(/^\/dashboard\/projects\/(\d+)\/issues\/([a-f0-9]+)\/events\/([^/]+)$/i)
  if (m3) {
    return (
      <Suspense fallback={fallback}>
        <EventDetailPage projectId={Number(m3[1])} fingerprint={m3[2]} eventId={m3[3]} />
      </Suspense>
    )
  }
  return (
    <Suspense fallback={fallback}>
      <DashboardHome me={me} />
    </Suspense>
  )
}
