import { useState, useEffect, useCallback, Suspense } from 'react'
import { lazyNamed } from './utils/lazyPage'
import { usePathname } from './hooks/usePathname'
import { navigate } from './utils/navigation'
import { fetchMe } from './utils/api'
import { useSeo } from './hooks/useSeo'
import { isKnownPath } from '../seo.config.js'

const LoginPage = lazyNamed(() => import('./pages/LoginPage'), 'LoginPage')
const LandingPage = lazyNamed(() => import('./pages/LandingPage'), 'LandingPage')
const PrivacyPolicyPage = lazyNamed(() => import('./pages/PrivacyPolicyPage'), 'PrivacyPolicyPage')
const TermsOfServicePage = lazyNamed(() => import('./pages/TermsOfServicePage'), 'TermsOfServicePage')
const VerifyEmailPage = lazyNamed(() => import('./pages/VerifyEmailPage'), 'VerifyEmailPage')
const ForgotPasswordPage = lazyNamed(() => import('./pages/ForgotPasswordPage'), 'ForgotPasswordPage')
const ResetPasswordPage = lazyNamed(() => import('./pages/ResetPasswordPage'), 'ResetPasswordPage')
const AcceptInvitePage = lazyNamed(() => import('./pages/AcceptInvitePage'), 'AcceptInvitePage')
const DashboardLayout = lazyNamed(() => import('./components/DashboardLayout'), 'DashboardLayout')
const DashboardRouter = lazyNamed(() => import('./routes/DashboardRouter'), 'DashboardRouter')
const NotFoundPage = lazyNamed(() => import('./pages/NotFoundPage'), 'NotFoundPage')
const SignupModal = lazyNamed(() => import('./components/SignupModal'), 'SignupModal')

export default function App() {
  const path = usePathname()
  useSeo(path)
  const [signupOpen, setSignupOpen] = useState(false)
  const [signupPlan, setSignupPlan] = useState('Free')
  const [me, setMe] = useState(null)
  const [meLoaded, setMeLoaded] = useState(false)
  const isTestEnv = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test'

  const openSignup = (plan) => {
    setSignupPlan(plan)
    setSignupOpen(true)
  }

  useEffect(() => {
    let cancelled = false
    let timeoutId = null
    let loadHandlerRef = null

    const loadMe = () => {
      fetchMe()
        .then((m) => {
          if (!cancelled) setMe(m)
        })
        .finally(() => {
          if (!cancelled) setMeLoaded(true)
        })
    }

    const deferAuthHydration = path === '/' && !isTestEnv

    if (!deferAuthHydration) {
      setMeLoaded(false)
      loadMe()
    } else {
      // Defer /api/me until after load so it's not on the critical request chain (network dependency tree).
      setMeLoaded(true)
      if (typeof window !== 'undefined') {
        const onDone = () => {
          if (!cancelled) fetchMe().then((m) => !cancelled && setMe(m))
        }
        if (document.readyState === 'complete') {
          timeoutId = window.setTimeout(onDone, 0)
        } else {
          window.addEventListener('load', onDone, { once: true })
          loadHandlerRef = onDone
        }
      }
    }

    return () => {
      cancelled = true
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
      }
      if (loadHandlerRef !== null && typeof window !== 'undefined') {
        window.removeEventListener('load', loadHandlerRef)
      }
    }
  }, [path])

  const refreshMe = useCallback(() => fetchMe().then((m) => setMe(m)), [])

  // Redirect to login when on dashboard but not authenticated (e.g. after full-page load)
  const isDashboard = path === '/dashboard' || path.startsWith('/dashboard/')
  useEffect(() => {
    if (isDashboard && meLoaded && !me) {
      // Keep the requested page so signing in returns to it.
      const next = window.location.pathname + (window.location.search || '')
      navigate(next === '/dashboard' ? '/login' : '/login?next=' + encodeURIComponent(next))
    }
  }, [isDashboard, meLoaded, me])

  const doLogout = async () => {
    try {
      await fetch('/auth/logout', { method: 'POST', credentials: 'include' })
    } finally {
      setMe(null)
      navigate('/')
    }
  }

  if (path === '/login') {
    const returnTo = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('next') : null
    return <LoginPage onLoggedIn={(m) => setMe(m)} returnTo={returnTo} />
  }

  if (path === '/accept-invite') {
    if (!meLoaded) return null
    const token = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') : null
    if (!me) {
      const next = '/accept-invite' + (typeof window !== 'undefined' && window.location.search ? window.location.search : '')
      navigate('/login?next=' + encodeURIComponent(next))
      return null
    }
    return (
      <DashboardLayout me={me} onLogout={doLogout}>
        <AcceptInvitePage token={token} onSuccess={() => navigate('/dashboard')} />
      </DashboardLayout>
    )
  }

  if (path === '/forgot-password') {
    return <ForgotPasswordPage />
  }

  if (path === '/reset-password') {
    return <ResetPasswordPage />
  }

  if (path === '/privacy') {
    return <PrivacyPolicyPage />
  }

  if (path === '/terms') {
    return <TermsOfServicePage />
  }

  if (path === '/verify-email') {
    return <VerifyEmailPage onVerified={refreshMe} />
  }

  if (path === '/dashboard' || path.startsWith('/dashboard/')) {
    if (!meLoaded) return null
    if (!me) return null
    return (
      <DashboardLayout me={me} onLogout={doLogout}>
        <DashboardRouter path={path} me={me} />
      </DashboardLayout>
    )
  }

  if (!isKnownPath(path)) {
    return <NotFoundPage />
  }

  return (
    <>
      <LandingPage me={me} onSignupOpen={openSignup} onLogout={doLogout} />
      <SignupModal open={signupOpen} plan={signupPlan} onClose={() => setSignupOpen(false)} />
    </>
  )
}
