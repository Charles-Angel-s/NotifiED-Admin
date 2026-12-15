import { useEffect, useState, type FormEvent } from 'react'
import { getSupabaseClient } from './supabase'
import { PasswordInput } from './PasswordInput'

const resendCooldown = 60_000

type Request = 'signup' | 'resend'

function registrationError(error: unknown, request: Request) {
  const authError = error as { code?: string; status?: number } | null
  const code = authError?.code
  if (authError?.status === 429 || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return 'Too many requests. Wait a minute before trying again.'
  }
  if (code === 'user_already_exists' || code === 'email_exists') {
    return 'An account already exists for this email. Return to the portal to sign in.'
  }
  if (code === 'weak_password') return 'Use a stronger password that meets the project’s password requirements.'
  if (request === 'signup' && (code === 'email_address_invalid' || code === 'validation_failed')) {
    return 'Check that you entered a valid email address.'
  }
  if (code === 'email_address_not_authorized') return 'This project cannot send a confirmation email to that address. Contact the portal team.'
  return 'Could not send the confirmation email. Check your connection and try again.'
}

type Props = {
  onBack: () => void
  onSignIn: (email: string) => void
}

export function OrganizerRegistration({ onBack, onSignIn }: Props) {
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState<Request | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(Date.now)
  const waitSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000))

  useEffect(() => {
    if (!awaitingConfirmation) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [awaitingConfirmation])

  function startCooldown() {
    const sentAt = Date.now()
    setNow(sentAt)
    setResendAt(sentAt + resendCooldown)
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    const address = email.trim().toLowerCase()
    if (!name.trim()) {
      setError('Enter your full name.')
      return
    }
    if (password.length < 12 || password !== confirmation) {
      setError('Use at least 12 characters and make sure the passwords match.')
      return
    }

    setBusy('signup')
    try {
      const { data, error: signupError } = await getSupabaseClient().auth.signUp({
        email: address,
        password,
        options: { data: { full_name: name.trim(), registration_flow: 'organizer' } },
      })
      if (signupError) throw signupError
      if (data.session) {
        await getSupabaseClient().auth.signOut({ scope: 'local' })
        setError('Email confirmation is unavailable. Contact the portal team before registering.')
        return
      }
      if (data.user?.identities?.length === 0) {
        setError(registrationError({ code: 'user_already_exists' }, 'signup'))
        return
      }
      setEmail(address)
      setPassword('')
      setConfirmation('')
      startCooldown()
      setAwaitingConfirmation(true)
    } catch (requestError) {
      setError(registrationError(requestError, 'signup'))
    } finally {
      setBusy(null)
    }
  }

  async function resend() {
    if (busy || Date.now() < resendAt) return
    setBusy('resend')
    setError('')
    setNotice('')
    try {
      const { error: resendError } = await getSupabaseClient().auth.resend({ email, type: 'signup' })
      if (resendError) throw resendError
      setNotice('Confirmation email requested again. Check your inbox and spam folder.')
    } catch (requestError) {
      setError(registrationError(requestError, 'resend'))
    } finally {
      startCooldown()
      setBusy(null)
    }
  }

  return (
    <>
      <button type="button" className="back-button form-back-button" disabled={busy !== null} onClick={onBack}>Back to portal</button>
      {!awaitingConfirmation ? (
        <>
          <h2 id="login-title">Organizer registration</h2>
          <p className="login-description">Use an email address you can access to create an organizer account.</p>
          <form className="login-form" onSubmit={register}>
            <label htmlFor="organizer-name">Full name</label>
            <input id="organizer-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} disabled={busy !== null} />
            <label htmlFor="organizer-email">Email address</label>
            <input id="organizer-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} disabled={busy !== null} />
            <label htmlFor="organizer-password">Password (at least 12 characters)</label>
            <PasswordInput id="organizer-password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={12} disabled={busy !== null} />
            <label htmlFor="organizer-confirmation">Confirm password</label>
            <PasswordInput id="organizer-confirmation" visibilityLabel="password confirmation" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required disabled={busy !== null} />
            <button className="submit-button" disabled={busy !== null}>{busy === 'signup' ? 'Sending email…' : 'Send confirmation email'}</button>
          </form>
        </>
      ) : (
        <>
          <h2 id="login-title">Check your email for confirmation</h2>
          <p className="login-description">Open the confirmation link sent to <strong>{email}</strong>, then sign in as Organizer.</p>
          <button type="button" className="submit-button" disabled={busy !== null} onClick={() => onSignIn(email)}>Go to Organizer sign-in</button>
          <button type="button" className="back-button" disabled={busy !== null || waitSeconds > 0} onClick={resend}>
            {busy === 'resend' ? 'Sending email…' : waitSeconds ? `Resend in ${waitSeconds}s` : 'Resend confirmation email'}
          </button>
        </>
      )}
      {error && <p className="sign-in-error" role="alert">{error}</p>}
      {notice && <p className="login-description" role="status">{notice}</p>}
    </>
  )
}
