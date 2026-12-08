import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePathname } from './usePathname'

describe('usePathname', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/' },
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('returns current pathname', () => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/dashboard' },
      writable: true,
      configurable: true,
    })
    const { result } = renderHook(() => usePathname())
    expect(result.current).toBe('/dashboard')
  })

  it('updates on popstate event', () => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/' },
      writable: true,
      configurable: true,
    })
    const { result } = renderHook(() => usePathname())
    expect(result.current).toBe('/')

    act(() => {
      Object.defineProperty(window, 'location', {
        value: { pathname: '/dashboard' },
        writable: true,
        configurable: true,
      })
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(result.current).toBe('/dashboard')
  })

  it('handles missing pathname in popstate event', () => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/' },
      writable: true,
      configurable: true,
    })
    const { result } = renderHook(() => usePathname())
    expect(result.current).toBe('/')

    act(() => {
      Object.defineProperty(window, 'location', {
        value: {},
        writable: true,
        configurable: true,
      })
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    // Should default to '/' when pathname is missing
    expect(result.current).toBe('/')
  })

  it('handles missing pathname', () => {
    Object.defineProperty(window, 'location', {
      value: {},
      writable: true,
      configurable: true,
    })
    const { result } = renderHook(() => usePathname())
    expect(result.current).toBe('/')
  })

  it('cleans up event listener on unmount', () => {
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener')
    const { unmount } = renderHook(() => usePathname())
    unmount()
    expect(removeEventListenerSpy).toHaveBeenCalledWith('popstate', expect.any(Function))
  })
})

describe('usePathname trailing slash', () => {
  it('strips trailing slashes so /privacy/ routes like /privacy', () => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/privacy/' },
      writable: true,
      configurable: true,
    })
    const { result } = renderHook(() => usePathname())
    expect(result.current).toBe('/privacy')
  })
})

describe('usePathname with query strings', () => {
  it('ignores the query and hash of a navigate() target', async () => {
    const { renderHook, act } = await import('@testing-library/react')
    const { usePathname } = await import('./usePathname')
    const { NAVIGATE_EVENT } = await import('../utils/navigation')
    const { result } = renderHook(() => usePathname())
    act(() => {
      window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: { path: '/login?next=%2Fdashboard#x' } }))
    })
    expect(result.current).toBe('/login')
  })
})
