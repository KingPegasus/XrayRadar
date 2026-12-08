import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProjectDsn, projectDsn } from './ProjectDsn'

describe('projectDsn', () => {
  it('joins origin and project id', () => {
    expect(projectDsn(7, 'https://xrayradar.com')).toBe('https://xrayradar.com/7')
    expect(projectDsn(7, 'https://xrayradar.com/')).toBe('https://xrayradar.com/7')
  })
})

describe('ProjectDsn', () => {
  let writeText
  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    window.location.origin = 'https://xrayradar.com'
  })

  it('shows the DSN and copies it', async () => {
    render(<ProjectDsn projectId={42} />)
    expect(screen.getByText('https://xrayradar.com/42')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Copy DSN' }))
    expect(writeText).toHaveBeenCalledWith('https://xrayradar.com/42')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument())
  })

  it('links to tokens unless compact', () => {
    const { rerender } = render(<ProjectDsn projectId={1} />)
    expect(screen.getByRole('link', { name: 'Tokens' })).toHaveAttribute('href', '/dashboard/tokens')
    rerender(<ProjectDsn projectId={1} compact />)
    expect(screen.queryByRole('link', { name: 'Tokens' })).not.toBeInTheDocument()
  })

  it('shows an error when copying fails everywhere', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    document.execCommand = vi.fn().mockReturnValue(false)
    render(<ProjectDsn projectId={1} />)
    await userEvent.click(screen.getByRole('button', { name: 'Copy DSN' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/copy it manually/i)
  })

  it('falls back to execCommand when the Clipboard API is denied', async () => {
    writeText.mockRejectedValue(new Error('denied'))
    document.execCommand = vi.fn().mockReturnValue(true)
    render(<ProjectDsn projectId={1} />)
    await userEvent.click(screen.getByRole('button', { name: 'Copy DSN' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument())
    expect(document.execCommand).toHaveBeenCalledWith('copy')
  })
})
