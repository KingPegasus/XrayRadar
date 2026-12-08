import { useState, useEffect, useMemo, useRef } from 'react'
import { fetchJson, bulkUpdateIssueStatus } from '../utils/api'
import { navigate } from '../utils/navigation'
import { EventFrequencyChart } from '../components/EventFrequencyChart'
import { ProjectSettingsModal } from '../components/ProjectSettingsModal'
import { IssueStatusBadge } from '../components/IssueStatusBadge'
import { ProjectDsn } from '../components/ProjectDsn'

function initialEnvironment(projectId) {
  const params = new URLSearchParams(window.location.search || '')
  const envFromUrl = (params.get('environment') || '').trim()
  const envFromStorage = (localStorage.getItem(`project:${projectId}:environment`) || '').trim()
  return envFromUrl || envFromStorage || null
}

export function ProjectIssuesPage({ projectId, me }) {
  const [projectName, setProjectName] = useState(null)
  const [isOwner, setIsOwner] = useState(false)
  const [issues, setIssues] = useState([])
  const [error, setError] = useState('')
  const [eventFrequencyData, setEventFrequencyData] = useState(null)
  const [statusFilter, setStatusFilter] = useState('all')
  // Read synchronously so the first fetch already uses the filter from the URL.
  const [environmentFilter, setEnvironmentFilter] = useState(() => initialEnvironment(projectId))
  const [environmentOptions, setEnvironmentOptions] = useState([])
  const [selectedFingerprints, setSelectedFingerprints] = useState(new Set())
  const [bulkActionLoading, setBulkActionLoading] = useState(false)
  const [issuesLoaded, setIssuesLoaded] = useState(false)
  // Only the latest request may update state; slower stale replies are dropped.
  const issuesReq = useRef(0)
  const freqReq = useRef(0)

  useEffect(() => {
    setEnvironmentFilter(initialEnvironment(projectId))
  }, [projectId])

  useEffect(() => {
    const storageKey = `project:${projectId}:environment`
    const params = new URLSearchParams(window.location.search || '')
    if (environmentFilter) {
      localStorage.setItem(storageKey, environmentFilter)
      params.set('environment', environmentFilter)
    } else {
      localStorage.removeItem(storageKey)
      params.delete('environment')
    }
    const query = params.toString()
    const next = `${window.location.pathname}${query ? `?${query}` : ''}`
    window.history.replaceState({}, '', next)
  }, [projectId, environmentFilter])

  const loadIssues = () => {
    setError('')
    const params = new URLSearchParams()
    if (statusFilter !== 'all') params.set('status', statusFilter)
    if (environmentFilter) params.set('environment', environmentFilter)
    const url = `/api/user/projects/${projectId}/issues${params.toString() ? `?${params.toString()}` : ''}`
    const req = ++issuesReq.current
    Promise.resolve(fetchJson(url))
      .then((rows) => {
        if (req !== issuesReq.current) return
        setIssues(Array.isArray(rows) ? rows : [])
        setIssuesLoaded(true)
      })
      .catch((e) => { if (req === issuesReq.current) setError(e.message || 'Failed to load issues') })
  }

  useEffect(() => {
    Promise.resolve(fetchJson('/api/user/projects'))
      .then((projects) => {
        const p = Array.isArray(projects) ? projects.find((x) => x.id === projectId) : null
        setProjectName(p ? p.name : null)
        setIsOwner(p?.is_owner ?? false)
      })
      .catch(() => { setProjectName(null); setIsOwner(false) })
  }, [projectId])

  useEffect(() => {
    loadIssues()
    const params = new URLSearchParams()
    if (environmentFilter) params.set('environment', environmentFilter)
    const req = ++freqReq.current
    Promise.resolve(fetchJson(`/api/user/projects/${projectId}/events/frequency${params.toString() ? `?${params.toString()}` : ''}`))
      .then((data) => { if (req === freqReq.current) setEventFrequencyData(data) })
      .catch((e) => {
        console.warn('Failed to load event frequency:', e)
      })
  }, [projectId, statusFilter, environmentFilter])

  useEffect(() => {
    Promise.resolve(fetchJson(`/api/user/projects/${projectId}/environments`))
      .then((rows) => setEnvironmentOptions(Array.isArray(rows) ? rows : []))
      .catch(() => setEnvironmentOptions([]))
  }, [projectId])

  const eventFrequency = useMemo(() => {
    // No chart until data arrives, so loading or a failed request never reads as "no events".
    if (!eventFrequencyData) return null
    // Use UTC dates to match backend (which returns UTC dates)
    const now = new Date()
    const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const last30Days = []
    for (let i = 29; i >= 0; i--) {
      const date = new Date(todayUTC)
      date.setUTCDate(date.getUTCDate() - i)
      const dateKey = date.toISOString().split('T')[0]
      last30Days.push(dateKey)
    }
    const freq = {}
    last30Days.forEach(dateKey => {
      freq[dateKey] = eventFrequencyData?.frequency?.[dateKey] || 0
    })
    const sorted = last30Days.map(dateKey => [dateKey, freq[dateKey] || 0])
    const counts = Object.values(freq)
    const maxCount = counts.length > 0 ? Math.max(...counts) : 1
    return { data: sorted, maxCount, total: eventFrequencyData?.total || 0 }
  }, [eventFrequencyData])

  const openIssue = (fingerprint) => {
    const envQ = environmentFilter ? `?environment=${encodeURIComponent(environmentFilter)}` : ''
    navigate(`/dashboard/projects/${projectId}/issues/${fingerprint}${envQ}`)
  }

  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedFingerprints(new Set(issues.map(i => i.fingerprint)))
    } else {
      setSelectedFingerprints(new Set())
    }
  }

  const handleSelectIssue = (fingerprint, checked) => {
    const newSelected = new Set(selectedFingerprints)
    if (checked) {
      newSelected.add(fingerprint)
    } else {
      newSelected.delete(fingerprint)
    }
    setSelectedFingerprints(newSelected)
  }

  const handleBulkAction = async (status) => {
    if (selectedFingerprints.size === 0) return
    setBulkActionLoading(true)
    try {
      await bulkUpdateIssueStatus(projectId, Array.from(selectedFingerprints), { status })
      setSelectedFingerprints(new Set())
      loadIssues()
    } catch (e) {
      setError(e.message || 'Failed to update issues')
    } finally {
      setBulkActionLoading(false)
    }
  }

  return (
    <div className="container page">
      <header className="pageHeader" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 className="pageTitle">{projectName ?? `Project ${projectId}`}</h1>
          <p className="pageSubtitle">
            Issues are grouped by fingerprint.
          </p>
          <ProjectDsn projectId={projectId} />
        </div>
        <div className="pageActions" style={{ marginTop: 0 }}>
          {isOwner && (
            <ProjectSettingsModal
              projectId={projectId}
              me={me}
              projectName={projectName}
              isOwner={isOwner}
              onProjectNameUpdated={setProjectName}
            />
          )}
          <button className="button" type="button" onClick={() => navigate('/dashboard/projects')}>
            Back
          </button>
        </div>
      </header>

      {error ? (
        <div className="fieldError" role="alert">
          {error}
        </div>
      ) : null}

      <EventFrequencyChart eventFrequency={eventFrequency} />

      <section className="pageSection">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
          <h2 className="pageSectionTitle" style={{ margin: 0 }}>Issues</h2>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <label htmlFor="environment-filter" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              Environment:
              <select
                className="fieldInput"
                id="environment-filter"
                value={environmentFilter || 'all'}
                onChange={(e) => setEnvironmentFilter(e.target.value === 'all' ? null : e.target.value)}
                style={{ width: 160 }}
              >
                <option value="all">All</option>
                {environmentOptions.map((opt) => (
                  <option key={opt.environment} value={opt.environment}>
                    {opt.environment}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="status-filter" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              Filter:
              <select
                className="fieldInput"
                id="status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={{ width: 160 }}
              >
                <option value="all">All</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="ignored">Ignored</option>
              </select>
            </label>
          </div>
        </div>

        {selectedFingerprints.size > 0 && (
          <div className="bulk-actions-bar" style={{ marginBottom: 16, padding: 8, background: '#1f2937', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13 }}>{selectedFingerprints.size} selected</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="button"
                type="button"
                onClick={() => handleBulkAction('in_progress')}
                disabled={bulkActionLoading}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                In Progress
              </button>
              <button
                className="button"
                type="button"
                onClick={() => handleBulkAction('resolved')}
                disabled={bulkActionLoading}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                Resolve
              </button>
              <button
                className="button"
                type="button"
                onClick={() => handleBulkAction('ignored')}
                disabled={bulkActionLoading}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                Ignore
              </button>
              <button
                className="button"
                type="button"
                onClick={() => setSelectedFingerprints(new Set())}
                disabled={bulkActionLoading}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        <div className="pageCard pageTableScroll" style={{ padding: 0 }}>
          <table className="pageTable" aria-label="Issues">
            <thead>
              <tr>
                <th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    checked={issues.length > 0 && selectedFingerprints.size === issues.length}
                    onChange={handleSelectAll}
                    disabled={issues.length === 0}
                    aria-label="Select all issues"
                  />
                </th>
                <th>Status</th>
                <th>First seen</th>
                <th>Last seen</th>
                <th>Count</th>
                <th>Level</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {(Array.isArray(issues) ? issues : []).map((it) => (
                <tr
                  key={it.fingerprint}
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  aria-label={`Open issue: ${it.message || it.fingerprint}`}
                  onClick={(e) => {
                    // Don't navigate if clicking checkbox
                    if (e.target.type !== 'checkbox') openIssue(it.fingerprint)
                  }}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      openIssue(it.fingerprint)
                    }
                  }}
                >
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedFingerprints.has(it.fingerprint)}
                      onChange={(e) => handleSelectIssue(it.fingerprint, e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Select issue: ${it.message || it.fingerprint}`}
                    />
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <IssueStatusBadge
                      status={it.status || 'open'}
                      resolvedRelease={it.resolved_release}
                      reopened={it.reopened}
                      onClick={(e) => {
                        e.stopPropagation()
                        openIssue(it.fingerprint)
                      }}
                    />
                  </td>
                  <td>{new Date(it.first_seen).toLocaleString()}</td>
                  <td>{new Date(it.last_seen).toLocaleString()}</td>
                  <td>{it.count}</td>
                  <td>{it.level}</td>
                  <td>{it.message}</td>
                </tr>
              ))}
              {issuesLoaded && issues.length === 0 && (
                <tr>
                  <td colSpan={7} className="pageTableEmpty">
                    {statusFilter !== 'all' || environmentFilter
                      ? 'No issues match these filters.'
                      : 'No issues yet. Point your SDK at the DSN above to start sending events.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
