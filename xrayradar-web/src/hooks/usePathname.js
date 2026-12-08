import { useState, useEffect } from 'react'
import { NAVIGATE_EVENT } from '../utils/navigation'
import { normalizePath } from '../../seo.config.js'

export function usePathname() {
  const [path, setPath] = useState(() => normalizePath(window.location.pathname))
  useEffect(() => {
    const updatePath = () => setPath(normalizePath(window.location.pathname))
    // navigate() targets can carry a query or hash ("/login?next=…"); routes match on the path only.
    const onNavigate = (e) => setPath(normalizePath(String(e.detail?.path || window.location.pathname).split(/[?#]/)[0]))

    window.addEventListener('popstate', updatePath)
    window.addEventListener(NAVIGATE_EVENT, onNavigate)
    return () => {
      window.removeEventListener('popstate', updatePath)
      window.removeEventListener(NAVIGATE_EVENT, onNavigate)
    }
  }, [])
  return path
}
