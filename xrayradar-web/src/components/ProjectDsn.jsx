import { useState } from 'react'
import { CopyButton } from './CopyButton'
import { navigate } from '../utils/navigation'

/** The DSN an SDK points at: this server's origin followed by the project id. */
export function projectDsn(projectId, origin = typeof window !== 'undefined' ? window.location.origin : '') {
  return `${String(origin || '').replace(/\/+$/, '')}/${projectId}`
}

/** Project DSN shown read-only with a one-click copy button. */
export function ProjectDsn({ projectId, compact = false }) {
  const [copyError, setCopyError] = useState(false)
  const dsn = projectDsn(projectId)
  return (
    <div className={`projectDsn${compact ? ' projectDsnCompact' : ''}`}>
      <span className="projectDsnLabel" id={`dsn-label-${projectId}`}>DSN</span>
      <code className="projectDsnValue" aria-labelledby={`dsn-label-${projectId}`}>{dsn}</code>
      <CopyButton
        textToCopy={dsn}
        ariaLabel="Copy DSN"
        title="Copy DSN"
        className="button codeCopy"
        onError={() => setCopyError(true)}
      />
      {!compact && (
        <span className="projectDsnHint">
          Use with an ingest token from{' '}
          <a
            href="/dashboard/tokens"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
              e.preventDefault()
              navigate('/dashboard/tokens')
            }}
          >
            Tokens
          </a>.
        </span>
      )}
      {copyError && (
        <span className="fieldError" role="alert">Couldn&apos;t copy. Select the DSN and copy it manually.</span>
      )}
    </div>
  )
}
