import { lazy } from 'react'

/**
 * React.lazy for a named export. When a chunk fails to load after a deploy,
 * main.jsx cancels Vite's preload error and reloads the page; the import then
 * resolves to undefined. Stay suspended in that case instead of throwing, so the
 * page waits for the reload rather than crashing.
 */
export function lazyNamed(loader, name) {
  return lazy(() => loader().then((m) => (m ? { default: m[name] } : new Promise(() => {}))))
}
