import React, { Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './styles.css'

// After a deploy, tabs opened on the previous build ask for chunk files that no
// longer exist. Reload once to pick up the new build instead of breaking.
const RELOAD_KEY = 'xrayradar:chunk-reload'
// sessionStorage throws where storage is blocked; then the automatic reload is skipped.
const reloadFlag = {
  isSet: () => { try { return Boolean(sessionStorage.getItem(RELOAD_KEY)) } catch { return true } },
  set: () => { try { sessionStorage.setItem(RELOAD_KEY, '1'); return true } catch { return false } },
  clear: () => { try { sessionStorage.removeItem(RELOAD_KEY) } catch { /* storage blocked */ } },
}
window.addEventListener('vite:preloadError', (event) => {
  if (reloadFlag.isSet() || !reloadFlag.set()) return
  event.preventDefault()
  window.location.reload()
})
// Allow another automatic reload only once the page has stayed up for a while,
// so a chunk that is missing for good cannot cause a reload loop.
window.addEventListener('load', () => {
  setTimeout(reloadFlag.clear, 10000)
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </React.StrictMode>,
)
