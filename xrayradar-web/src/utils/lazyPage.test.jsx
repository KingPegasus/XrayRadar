import { describe, it, expect } from 'vitest'
import { Suspense } from 'react'
import { render, screen } from '@testing-library/react'
import { lazyNamed } from './lazyPage'

describe('lazyNamed', () => {
  it('renders the named export', async () => {
    const Page = lazyNamed(() => Promise.resolve({ Hello: () => <p>hello</p> }), 'Hello')
    render(<Suspense fallback={<p>loading</p>}><Page /></Suspense>)
    expect(await screen.findByText('hello')).toBeInTheDocument()
  })

  it('stays suspended when the import resolves to undefined (reload pending)', async () => {
    const Page = lazyNamed(() => Promise.resolve(undefined), 'Hello')
    render(<Suspense fallback={<p>loading</p>}><Page /></Suspense>)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText('loading')).toBeInTheDocument()
  })
})
