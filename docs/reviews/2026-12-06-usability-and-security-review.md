# Usability and security review — 2026-12-06

Branch `release/1.0.0`. Covers the FastAPI backend (`src/xrayradar_server`), the React dashboard (`xrayradar-web`), and their dependencies. Usability was tested by hand against a local SQLite instance in desktop and mobile (375 px) viewports.

## Security findings

### Fixed in this branch

| # | Severity | Finding | Fix |
|---|----------|---------|-----|
| S1 | **Critical** | **Admin takeover through a user session cookie.** User sessions (`xrayradar_user_session`) and admin GitHub-OAuth sessions (`xrayradar_session`) were signed with the same secret, the same salt and the same `{"email"}` payload. Signup takes any address without verification and sets a session at once, so anyone could sign up as an address on `XRAYRADAR_ADMIN_EMAILS`, copy their user cookie into `xrayradar_session`, and get full admin UI/API access. | Each cookie type has its own salt (user, admin, OAuth state), so a value issued for one can't be used as another. |
| S2 | High | **Sessions never expired and survived password resets.** `URLSafeSerializer` has no age check, so a stolen cookie worked forever. The 30-day/12-hour `max_age` only told the browser when to drop it. Resetting the password didn't log out existing sessions. | Timed signatures (user 30 days, admin 12 hours, OAuth state 10 minutes). User sessions carry a digest of the password hash, so changing or resetting the password revokes every existing session. Existing users must sign in once after deploy. |
| S3 | High | **Rate limits could be bypassed by spoofing `X-Forwarded-For`.** The client IP was the *first* XFF entry, which the client controls. A random header on each request got around the login/signup/reset limits (password brute force) and the daily signup cap. | The client IP is now the entry added by the outermost trusted proxy (counted from the right). Set with `XRAYRADAR_TRUSTED_PROXY_HOPS` (default 1, or 0 when the app faces the internet directly). |
| S4 | Medium | **Members limited to some environments could still see events from other environments**: event detail by id (`/events/{id}`) and dashboard totals, trend and top-5 error messages. | The event detail check and the dashboard queries now apply the member's environment restriction (`user_event_visibility_filter`). |
| S5 | Medium | **Email squatting.** An owner could "add member" by email to an account that never verified that email. Anyone can register an unverified account for any address and would then get the project's data. | Adding a member directly now requires a verified account. Unverified users should be sent an invite instead. |
| S6 | Medium | No size limit on ingested events (memory exhaustion). | Payloads over `XRAYRADAR_MAX_EVENT_BYTES` (default 1 MB) get 413 based on `Content-Length`. Chunked uploads have no `Content-Length`, so also set a body limit at the reverse proxy. |
| S7 | Low | Admin page inserted the session email into HTML without escaping (XSS; usable together with S1, where the email is attacker-chosen). | `html.escape`. |
| S8 | Low | Login timing showed which emails are registered (no hash computed for unknown users). | A dummy hash is checked for unknown users. |
| S9 | Low | No security headers. | `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, a CSP with `frame-ancestors 'none'; base-uri 'self'; object-src 'none'`, and HSTS when cookies are secure. |
| S10 | Low | Bulk issue-status input was unbounded. A bulk "open" on a fingerprint never seen before failed with an unbound `prev_status` (500), or reused the previous item's status. | At most 500 fingerprints of up to 64 chars each, notes up to 10 000 chars; `prev_status` is reset for every item. |
| S12 | Low | **Open redirect after sign-in.** `?next=` accepted any value starting with `/`, including `//evil.example`, which browsers treat as another site. | Only same-site paths; `//`, backslashes and control characters fall back to `/dashboard`. |
| S11 | Low | The OAuth callback echoed the rejected email, and the state check wasn't constant-time. | Generic message; `secrets.compare_digest`. |

Regression tests: `tests/test_security_hardening.py`.

### Open (recommended, not changed)

1. **Plan chosen at signup with no payment.** `/auth/signup` accepts `"plan": "Teams Pro"` from anyone. If paid plans matter, default to Free and change plans only from admin or billing.
2. **Secrets stored in plain text.** Ingest/admin API tokens, password-reset, verification and invite tokens are kept as is, so a database leak exposes working credentials. Store a SHA-256 of each and compare hashes. Verification tokens also never expire.
3. **Full ingest tokens are always visible** on the Tokens page. Hide them by default behind a show/copy control.
4. **Sessions can't be revoked one at a time.** Sessions are stateless: logout clears the cookie but can't revoke a copy someone else holds (a password change now can). For a "sign out everywhere" button, add a per-user session counter.
5. **Ingest rate limit is per token value.** Requests with made-up tokens each get a new bucket and a DB lookup. Add a per-IP limit in front of token checks.
6. **Password policy.** Minimum length is 8, with no check against breached passwords and no MFA for user accounts.
7. **CORS `*` applies to every route.** It's harmless today because credentials are off, but it could be limited to `/api/{project_id}/store/`.
8. **Admin bearer tokens** (`is_admin` API tokens) never expire. Consider giving them an expiry and logging their use.
9. Tooling: Starlette now warns that `TestClient` on `httpx` is deprecated (`httpx2`). Plan the switch before Starlette removes it.

Dependency audit after the upgrade: `pip-audit` reports no known vulnerabilities, and neither does `npm audit` (0).

## Usability findings

### Fixed in this branch

- **The project DSN couldn't be copied easily.** The project page now shows the DSN with a copy button and a link to Tokens. Project cards also show the DSN with a copy button. Copying falls back to `execCommand` when the Clipboard API is blocked (plain HTTP, embedded views).
- **Event frequency chart**
  - X-axis labels were cut to "Nov …" by `text-overflow: ellipsis` on columns about 30 px wide, and were unevenly spaced (`floor(n/6)` plus the last day, e.g. Dec 2 next to Dec 6). Labels are now weekly, counted back from today so the latest day is always labelled, and never truncated.
  - There was no y-axis. It now has clean ticks (1/2/5×10ⁿ) with hairline gridlines.
  - Zero days drew 2 px "dash" marks that looked like data. They now draw nothing, and an empty period says "No events in this period".
  - Added a hover tooltip and keyboard reading (arrow keys, Home and End on the focused chart), a peak/day summary, a screen-reader table, and support for reduced motion. The bar animation no longer shows today's bar last.
- **The issue table had no empty state.** It now shows "No issues yet — point your SDK at the DSN above", or "No issues match these filters".
- **Issue rows and project cards** couldn't be reached by keyboard (`div`/`tr` with `onClick` only). They are now focusable and open with Enter or Space, and checkboxes have labels.
- **The issue page heading** was "Issue" followed by a 64-character fingerprint. The heading is now the error message, and the fingerprint is shortened (full value on hover). "First seen" and "Total" were computed from only the latest 50 events, which is wrong for busy issues, so they were removed (the chart shows the 30-day total).
- **Dashboard trend** showed "+100%" when the previous period had no errors. It now shows "New" and says which period it compares against.
- **Mobile:** the dashboard header pushed the page to 701 px wide on a 375 px phone. The nav now wraps and scrolls sideways, and the issue table scrolls inside its card.
- The nav had no active state. The current section is now highlighted with `aria-current="page"`.
- **Deep links were lost on sign-in:** opening a dashboard URL while signed out always landed on Overview, and `/login?next=…` (also used by invites) showed "Page not found" after a client-side redirect. Both are fixed.
- **Wrong issues for the selected environment:** a slow unfiltered response could arrive after the filtered one and replace it. Stale responses are now ignored.
- After a deploy, tabs left open failed to load lazily loaded screens. The page now reloads once.
- On phones, Sign out was off-screen at the end of the scrolling nav. It is now pinned to the logo row.
- Form labels weren't linked to their inputs on the login, forgot/reset password, signup, team and tokens forms, so screen readers announced only placeholders. They are now linked with `htmlFor`/`id`.

### Open (recommended)

- Settings has no **change password** (only the forgot-password email flow).
- Dashboard nav links reload the whole page (`Link` sets `window.location.href`) instead of using client-side `navigate()`.
- Onboarding needs an admin to fulfil each token request by hand ("Request a token from an admin"). This is the biggest wait between signup and first event.
- The Tokens page layout (one big card, no page header) doesn't match the other dashboard pages.
- The issue list has no search, sort or pagination, and timestamps are absolute locale strings (relative "2h ago" would scan faster).
- The login error reads "Invalid credentials". "Incorrect email or password" is friendlier.
