import { useState, type FormEvent } from 'react'
import {
  Workspace,
  starterOrganizations,
  starterSubmissions,
  type DemoOrganization,
  type DemoOrganizationChangeRequest,
  type DemoRole,
  type DemoSubmission,
  type SubmissionStatus,
} from './Workspace'
import './App.css'

function BrandMark() {
  return (
    <div className="brand-mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  )
}

function OrganizerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3.75 20.25h16.5M5.25 20.25V7.5l6.75-3.75 6.75 3.75v12.75M8.25 9.75h.75m-.75 3h.75m6-3h.75m-.75 3h.75M10.5 20.25v-4.5h3v4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AdminIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.75 19.5 6v5.25c0 4.5-3.075 7.425-7.5 9-4.425-1.575-7.5-4.5-7.5-9V6l7.5-2.25Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4.25 10h11.5m-4.5-4.5 4.5 4.5-4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function App() {
  const [selectedRole, setSelectedRole] = useState<DemoRole | null>(null)
  const [signedInRole, setSignedInRole] = useState<DemoRole | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submissions, setSubmissions] = useState<DemoSubmission[]>(starterSubmissions)
  const [organizations, setOrganizations] = useState<DemoOrganization[]>(starterOrganizations)
  const [organizationChangeRequests, setOrganizationChangeRequests] = useState<DemoOrganizationChangeRequest[]>([])

  const role = signedInRole ?? selectedRole
  const roleLabel = role === 'organizer' ? 'Organizer' : 'Admin'

  function chooseRole(nextRole: DemoRole) {
    setSelectedRole(nextRole)
    setSignedInRole(null)
  }

  function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedRole) return
    setPassword('')
    setSignedInRole(selectedRole)
  }

  function returnToRoleSelection() {
    setSelectedRole(null)
    setSignedInRole(null)
    setPassword('')
  }

  function addSubmission(submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) {
    setSubmissions((current) => [{
      ...submission,
      id: `demo-${Date.now()}`,
      submittedAt: 'Just now',
      status: 'Pending',
    }, ...current])
  }

  function reviewSubmission(id: string, status: SubmissionStatus, reviewNote?: string) {
    setSubmissions((current) => current.map((submission) => submission.id === id
      ? { ...submission, status, reviewNote }
      : submission))
  }

  function addOrganizationChangeRequest(request: Omit<DemoOrganizationChangeRequest, 'id' | 'submittedAt' | 'status'>) {
    setOrganizationChangeRequests((current) => [{
      ...request,
      id: `org-change-${Date.now()}`,
      submittedAt: 'Just now',
      status: 'Pending',
    }, ...current])
  }

  function reviewOrganizationChangeRequest(id: string, status: SubmissionStatus, reviewNote?: string) {
    const request = organizationChangeRequests.find((item) => item.id === id)
    if (request && status === 'Approved') {
      setOrganizations((current) => current.map((organization) => organization.id === request.organizationId
        ? { ...organization, fields: { ...organization.fields, ...request.proposed } }
        : organization))
    }
    setOrganizationChangeRequests((current) => current.map((item) => item.id === id
      ? { ...item, status, reviewNote }
      : item))
  }

  if (signedInRole) {
    return (
      <Workspace
        role={signedInRole}
        email={email}
        submissions={submissions}
        organizations={organizations}
        organizationChangeRequests={organizationChangeRequests}
        onSignOut={returnToRoleSelection}
        onAddSubmission={addSubmission}
        onReviewSubmission={reviewSubmission}
        onAddOrganizationChangeRequest={addOrganizationChangeRequest}
        onReviewOrganizationChangeRequest={reviewOrganizationChangeRequest}
      />
    )
  }

  return (
    <main className="portal-shell">
      <section className="welcome-panel" aria-label="About NotifiED">
        <div className="welcome-panel__inner">
          <a className="brand" href="#home" onClick={returnToRoleSelection} aria-label="NotifiED home">
            <BrandMark />
            <span>Notifi<span className="brand__accent">ED</span></span>
          </a>

          <div className="welcome-copy">
            <p className="eyebrow eyebrow--light">CAMPUS INFORMATION HUB</p>
            <h1>Good campus<br />days start<br /><em>in the loop.</em></h1>
            <p className="welcome-copy__description">
              One place to share the organizations, events, and updates that bring your campus together.
            </p>
          </div>

          <div className="campus-art" aria-hidden="true">
            <div className="campus-art__orbit campus-art__orbit--one" />
            <div className="campus-art__orbit campus-art__orbit--two" />
            <div className="campus-art__dot campus-art__dot--one" />
            <div className="campus-art__dot campus-art__dot--two" />
            <div className="campus-art__building">
              <div className="campus-art__roof" />
              <div className="campus-art__columns"><i /><i /><i /><i /></div>
              <div className="campus-art__base" />
            </div>
            <div className="campus-art__spark campus-art__spark--one">✳</div>
            <div className="campus-art__spark campus-art__spark--two">✳</div>
          </div>

          <div className="welcome-footnote">
            <span className="status-dot" />
            <span>Built for the people who make campus happen</span>
          </div>
        </div>
      </section>

      <section className="login-panel" id="home" aria-labelledby="login-title">
        <div className="login-panel__topline">
          <span className="demo-tag"><span /> DEMO PORTAL</span>
          <span className="login-panel__caption">NotifiED Admin</span>
        </div>

        <div className="login-content" aria-live="polite">
          {signedInRole ? (
            <div className="signed-in-state">
              <div className="success-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none"><path d="m6.5 12.5 3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </div>
              <p className="eyebrow">DEMO SIGN-IN COMPLETE</p>
              <h2 id="login-title">You’re in as<br /><span>{roleLabel}</span></h2>
              <p className="login-description">
                This demo session is ready. You can switch roles any time while we build the campus information workflow.
              </p>
              <div className="session-card">
                <div className="session-card__avatar">{role === 'organizer' ? 'O' : 'A'}</div>
                <div>
                  <strong>{roleLabel} demo account</strong>
                  <span>{email || 'Signed in for this demonstration'}</span>
                </div>
                <span className="session-card__check" aria-label="Active">✓</span>
              </div>
              <button className="back-button" type="button" onClick={returnToRoleSelection}>
                <span>←</span> Choose a different role
              </button>
            </div>
          ) : selectedRole ? (
            <>
              <button className="back-button form-back-button" type="button" onClick={returnToRoleSelection}>
                <span>←</span> Back to role selection
              </button>
              <p className="eyebrow">{selectedRole === 'organizer' ? 'ORGANIZER ACCESS' : 'ADMIN ACCESS'}</p>
              <h2 id="login-title">Sign in as<br /><span>{roleLabel}</span></h2>
              <p className="login-description">
                Enter your account details to continue to the {roleLabel.toLowerCase()} portal.
              </p>

              <form className="login-form" onSubmit={handleSignIn}>
                <label htmlFor="login-email">Email address</label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  placeholder={selectedRole === 'organizer' ? 'organizer@demo.local' : 'admin@demo.local'}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />

                <label htmlFor="login-password">Password</label>
                <div className="password-field">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>

                <button className="submit-button" type="submit">
                  Sign in as {roleLabel}
                  <span aria-hidden="true">→</span>
                </button>
              </form>

              <div className="demo-note">
                <span className="demo-note__spark">✳</span>
                <p><strong>Demo sign-in</strong> — any valid email and non-empty password works. Credentials stay local and aren’t checked.</p>
              </div>
            </>
          ) : (
            <>
              <p className="eyebrow">WELCOME TO NOTIFIED</p>
              <h2 id="login-title">Choose your<br /><span>sign-in role</span></h2>
              <p className="login-description">
                Choose a role to open its sign-in form. You’ll enter your email and password on the next screen.
              </p>

              <div className="role-options" aria-label="Choose a sign-in role">
                <button className="role-card" type="button" onClick={() => chooseRole('organizer')}>
                  <span className="role-card__icon role-card__icon--organizer"><OrganizerIcon /></span>
                  <span className="role-card__copy">
                    <strong>Continue as Organizer</strong>
                    <span>Submit events and organization updates</span>
                  </span>
                  <span className="role-card__arrow"><ArrowIcon /></span>
                </button>
                <button className="role-card" type="button" onClick={() => chooseRole('admin')}>
                  <span className="role-card__icon role-card__icon--admin"><AdminIcon /></span>
                  <span className="role-card__copy">
                    <strong>Continue as Admin</strong>
                    <span>Review and approve campus submissions</span>
                  </span>
                  <span className="role-card__arrow"><ArrowIcon /></span>
                </button>
              </div>

              <div className="demo-note">
                <span className="demo-note__spark">✳</span>
                <p><strong>Demo mode</strong> — choose a role, enter any valid email and non-empty password, and continue to its workspace.</p>
              </div>
            </>
          )}
        </div>

        <footer className="login-footer">
          <span>NotifiED · Campus, connected.</span>
          <span>Admin portal</span>
        </footer>
      </section>
    </main>
  )
}

export default App
