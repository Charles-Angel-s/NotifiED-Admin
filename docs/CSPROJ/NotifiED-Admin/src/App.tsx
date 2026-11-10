import { useState } from 'react'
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
import { getSupabaseClient } from './supabase'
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
  const [activeRole, setActiveRole] = useState<DemoRole | null>(null)
  const [signedInEmail, setSignedInEmail] = useState('')
  const [loadingRole, setLoadingRole] = useState<DemoRole | null>(null)
  const [signInError, setSignInError] = useState('')
  const [submissions, setSubmissions] = useState<DemoSubmission[]>(starterSubmissions)
  const [organizations, setOrganizations] = useState<DemoOrganization[]>(starterOrganizations)
  const [organizationChangeRequests, setOrganizationChangeRequests] = useState<DemoOrganizationChangeRequest[]>([])

  function chooseRole(nextRole: DemoRole) {
    void signInAndOpenWorkspace(nextRole)
  }

  async function signInAndOpenWorkspace(nextRole: DemoRole) {
    const { VITE_DEMO_EMAIL, VITE_DEMO_PASSWORD } = import.meta.env
    if (!VITE_DEMO_EMAIL || !VITE_DEMO_PASSWORD) {
      setSignInError('Add the Supabase URL, anon key, and demo credentials to the Admin app .env.local file.')
      return
    }

    setLoadingRole(nextRole)
    setSignInError('')
    try {
      const { data, error } = await getSupabaseClient().auth.signInWithPassword({
        email: VITE_DEMO_EMAIL,
        password: VITE_DEMO_PASSWORD,
      })
      if (error) throw error
      setSignedInEmail(data.user.email ?? VITE_DEMO_EMAIL)
      setActiveRole(nextRole)
    } catch (error) {
      setSignInError(error instanceof Error ? error.message : 'Could not sign in to the demo account.')
    } finally {
      setLoadingRole(null)
    }
  }

  async function returnToRoleSelection() {
    await getSupabaseClient().auth.signOut()
    setSignedInEmail('')
    setActiveRole(null)
  }

  async function addSubmission(submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) {
    let id = `demo-${Date.now()}`
    if (submission.kind === 'Organization' && submission.organizationDetails) {
      const client = getSupabaseClient()
      const { data: { user }, error: userError } = await client.auth.getUser()
      if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')

      const details = submission.organizationDetails
      const { data, error } = await client
        .from('organization_submissions')
        .insert({
          submitted_by: user.id,
          name: submission.title,
          description: submission.description,
          goals: details.goals,
          category_id: details.categoryId,
          school_id: details.schoolId,
          logo_url: details.logoUrl || null,
          status: 'pending',
        })
        .select('id')
        .single()
      if (error) throw error
      id = data.id

      if (details.contacts.length) {
        const { error: contactsError } = await client.from('organization_submission_contacts').insert(
          details.contacts.map((contact, index) => ({
            submission_id: data.id,
            name: contact.name || null,
            position: contact.position || null,
            email: contact.email,
            phone: contact.phone || null,
            sort_order: index,
          })),
        )
        if (contactsError) throw contactsError
      }

      if (details.socialLinks.length) {
        const { error: socialLinksError } = await client.from('organization_submission_social_links').insert(
          details.socialLinks.map((link, index) => ({
            submission_id: data.id,
            platform: link.platform,
            url: link.url,
            sort_order: index,
          })),
        )
        if (socialLinksError) throw socialLinksError
      }

      if (details.officers.length) {
        const { error: officerError } = await client.from('organization_submission_officers').insert(
          details.officers.map((officer) => ({
            submission_id: data.id,
            student_id: null,
            name: officer.name,
            position: officer.position,
          })),
        )
        if (officerError) throw officerError
      }
    }

    setSubmissions((current) => [{
      ...submission,
      id,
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

  if (activeRole) {
    return (
      <Workspace
        role={activeRole}
        email={signedInEmail}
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
          <p className="eyebrow">WELCOME TO NOTIFIED</p>
          <h2 id="login-title">Open a<br /><span>demo workspace</span></h2>
          <p className="login-description">
            Choose a workspace to explore the organizer and admin workflows.
          </p>

          <div className="role-options" aria-label="Choose a demo workspace">
            <button className="role-card" type="button" onClick={() => chooseRole('organizer')} disabled={loadingRole !== null}>
              <span className="role-card__icon role-card__icon--organizer"><OrganizerIcon /></span>
              <span className="role-card__copy">
                <strong>{loadingRole === 'organizer' ? 'Signing in…' : 'Continue as Organizer'}</strong>
                <span>Submit events and organization updates</span>
              </span>
              <span className="role-card__arrow"><ArrowIcon /></span>
            </button>
            <button className="role-card" type="button" onClick={() => chooseRole('admin')} disabled={loadingRole !== null}>
              <span className="role-card__icon role-card__icon--admin"><AdminIcon /></span>
              <span className="role-card__copy">
                <strong>{loadingRole === 'admin' ? 'Signing in…' : 'Continue as Admin'}</strong>
                <span>Review and approve campus submissions</span>
              </span>
              <span className="role-card__arrow"><ArrowIcon /></span>
            </button>
          </div>

          <div className="demo-note">
            <span className="demo-note__spark">✳</span>
            <p><strong>Demo mode</strong> — choose a workspace to sign in with the configured demo account.</p>
          </div>
          {signInError && <p className="sign-in-error" role="alert">{signInError}</p>}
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
