import { useState, useCallback, useEffect } from 'react'
import { fetchJson } from '../utils/api'
import { navigate } from '../utils/navigation'
import { UsageWidget } from '../components/UsageWidget'
import { ProjectDsn } from '../components/ProjectDsn'

export function ProjectsPage({ me }) {
  const [projects, setProjects] = useState(undefined) // undefined until load; (projects || []) in render handles it
  const [usage, setUsage] = useState(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const [projectsData, usageData] = await Promise.all([
        fetchJson('/api/user/projects'),
        fetchJson('/api/user/usage'),
      ])
      setProjects(Array.isArray(projectsData) ? projectsData : [])
      setUsage(usageData)
    } catch (e) {
      setError(e.message || 'Failed to load projects')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const create = async (e) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Project name is required.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await fetchJson('/api/user/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      })
      setName('')
      await load()
    } catch (e2) {
      setError(e2.message || 'Failed to create project')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container page">
      <header className="pageHeader">
        <h1 className="pageTitle">Projects</h1>
        <p className="pageSubtitle">
          Signed in as <code>{me?.email}</code>
        </p>
      </header>

      <UsageWidget usage={usage} />

      {!me?.email_verified && (
        <div className="pageAlert">
          Verify your email to create projects.
        </div>
      )}
      <form onSubmit={create} className="pageForm">
        <div className="pageFormRow">
          <div style={{ flex: 1, minWidth: 240 }}>
            <label className="fieldLabel" htmlFor="new-project-name">New project name</label>
            <input
              id="new-project-name"
              className="fieldInput"
              style={{ marginTop: 6 }}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New project name"
              disabled={!me?.email_verified}
            />
          </div>
          <button className="button buttonPrimary" type="submit" disabled={busy || !me?.email_verified} style={{ alignSelf: 'flex-end' }}>
            Create project
          </button>
        </div>
        {error ? (
          <div className="fieldError" role="alert">
            {error}
          </div>
        ) : null}
      </form>

      <section className="pageSection">
        <h2 className="pageSectionTitle">Your projects</h2>
        <div className="grid3">
          {(projects || []).map((p) => (
            <div
              key={p.id}
              className="pageCard pageCardInteractive"
              onClick={() => navigate(`/dashboard/projects/${p.id}`)}
            >
              <div className="pageCardTitle" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {/* The name is the keyboard/screen-reader link; the whole card stays clickable by mouse. */}
                <a
                  className="pageCardLink"
                  href={`/dashboard/projects/${p.id}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                    e.preventDefault()
                    navigate(`/dashboard/projects/${p.id}`)
                  }}
                >
                  {p.name}
                </a>
                {p.is_owner === false && (
                  <span className="badge" style={{ fontSize: 10, padding: '2px 6px', background: 'rgba(255,255,255,0.1)' }}>
                    Member
                  </span>
                )}
              </div>
              <div className="pageCardText" onClick={(e) => e.stopPropagation()}>
                <ProjectDsn projectId={p.id} compact />
              </div>
            </div>
          ))}
        </div>
        {Array.isArray(projects) && projects.length === 0 && (
          <p className="pageCardText">No projects yet. Create one above to get a DSN.</p>
        )}
      </section>
    </div>
  )
}
