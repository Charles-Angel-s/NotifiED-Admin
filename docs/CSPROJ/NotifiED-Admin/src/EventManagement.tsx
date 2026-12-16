import { useDialogFocus } from './useDialogFocus'
import { DateTimePicker } from './DateTimePicker'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { getSupabaseClient } from './supabase'

type Action = 'edit' | 'reschedule' | 'cancel'
export type EventActionSelection = { eventId: string; action: Action }
type Decision = 'approved' | 'denied' | 'needs_changes'
type EventFields = {
  title: string
  description: string
  venue_id: number
  venue_details: string | null
  start_datetime: string
  end_datetime: string
  registration_deadline: string | null
  capacity: number | null
  contact_name: string
  contact_email: string
  status: 'active' | 'cancelled'
}
type PublishedEvent = EventFields & { id: string }
type EventChanges = Partial<EventFields>
type ChangeRequest = {
  id: string
  event_id: string
  event: { title: string } | null
  request_type: Action | 'update' | null
  request_reason: string | null
  rejection_reason: string | null
  status: 'approved' | 'pending' | 'rejected'
  review_decision: 'denied' | 'needs_changes' | null
  reviewed_by: string | null
  reviewed_at: string | null
  submitted_at: string
  change_payload: EventChanges | null
  base_event: EventFields | null
  legacy: EventChanges
}
type Venue = { id: number; name: string }

const actions: Record<Action, string> = { edit: 'Edit', reschedule: 'Reschedule', cancel: 'Cancel event' }
const fieldLabels = {
  title: 'Event name', description: 'Description', venue_id: 'Venue', venue_details: 'Venue details',
  start_datetime: 'Start', end_datetime: 'End', registration_deadline: 'Registration deadline',
  capacity: 'Capacity', contact_name: 'Contact name', contact_email: 'Contact email', status: 'Event status',
}
const timeFields = ['start_datetime', 'end_datetime', 'registration_deadline'] as const
const timeZone = 'Asia/Manila'

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { timeZone })
}

function inputDate(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 16)
}

function errorMessage(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Please try again.'
}

function ChangeDialog({ event, action, venues, onClose, onSubmitted }: {
  event: PublishedEvent
  action: Action
  venues: Venue[]
  onClose: () => void
  onSubmitted: () => void
}) {
  const [draft, setDraft] = useState(event)
  const [venueInput, setVenueInput] = useState<string>()
  const [reason, setReason] = useState('')
  const [requestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const dialogRef = useDialogFocus(saving ? null : onClose)
  const update = <Key extends keyof EventFields>(key: Key, value: EventFields[Key]) =>
    setDraft(current => ({ ...current, [key]: value }))
  const effectiveDeadline = draft.registration_deadline
  const currentVenueName = venues.find(venue => venue.id === event.venue_id)?.name ?? ''
  const venueName = venueInput ?? currentVenueName
  const venueChanged = venueName.trim().toLowerCase() !== currentVenueName.trim().toLowerCase()
  const changes: EventChanges = {}
  for (const key of ['title', 'description', 'venue_details', 'capacity',
    'contact_name', 'contact_email', ...timeFields] as const) {
    if (draft[key] !== event[key]) Object.assign(changes, { [key]: draft[key] })
  }
  const direct = action === 'edit' && !venueChanged &&
    Object.keys(changes).every(key => key === 'contact_name' || key === 'contact_email')

  async function submit(formEvent: FormEvent) {
    formEvent.preventDefault()
    if (saving) return
    setError('')
    if (action === 'reschedule' && (!draft.start_datetime || !draft.end_datetime)) {
      setError('Choose the start and end date and time.')
      document.getElementById(draft.start_datetime ? 'end_datetime' : 'start_datetime')?.focus()
      return
    }
    if (action !== 'cancel' && !venueName.trim()) {
      setError('Enter a venue name.')
      document.getElementById('change-venue')?.focus()
      return
    }
    if (!reason.trim()) {
      setError('Enter a reason for the change.')
      return
    }
    if (action !== 'cancel' && !venueChanged && !Object.keys(changes).length) {
      setError('Make a change before submitting.')
      return
    }
    if (action === 'reschedule' &&
      Date.parse(draft.start_datetime) === Date.parse(event.start_datetime) &&
      Date.parse(draft.end_datetime) === Date.parse(event.end_datetime)) {
      setError('Choose a new start or end time.')
      return
    }
    if (action === 'reschedule' && (Date.parse(draft.end_datetime) <= Date.parse(draft.start_datetime) ||
      (effectiveDeadline && Date.parse(effectiveDeadline) > Date.parse(draft.start_datetime)))) {
      setError('Check the start, end, and registration deadline.')
      return
    }
    setSaving(true)
    try {
      const client = getSupabaseClient()
      const proposedChanges = { ...changes }
      if (action !== 'cancel' && venueChanged) {
        const { data: venueId, error: venueError } = await client.rpc('get_or_create_event_venue', {
          p_venue_name: venueName.trim(),
        })
        if (venueError) throw venueError
        proposedChanges.venue_id = venueId
      }
      const { error: submitError } = await client.rpc('submit_event_change_request', {
        p_event_id: event.id, p_proposed_changes: action === 'cancel' ? {} : proposedChanges,
        p_reason: reason.trim(), p_request_id: requestId, p_request_type: action,
      })
      if (submitError) throw submitError
      onSubmitted()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="submission-dialog" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="event-action-title">
        <div className="dialog-heading">
          <h2 id="event-action-title">{actions[action]}</h2>
          <button className="button button--quiet" type="button" onClick={onClose} disabled={saving} aria-label="Close dialog">×</button>
        </div>
        <form className="submission-form" onSubmit={submit}>
          <p><strong>{event.title}</strong></p>
          {action === 'edit' && <>
            <label htmlFor="change-title">Event name</label>
            <input id="change-title" required maxLength={200} value={draft.title} onChange={e => update('title', e.target.value)} />
            <label htmlFor="change-description">Description</label>
            <textarea id="change-description" required value={draft.description} onChange={e => update('description', e.target.value)} />
            <label htmlFor="change-venue-details">Venue details</label>
            <input id="change-venue-details" value={draft.venue_details ?? ''} onChange={e => update('venue_details', e.target.value || null)} />
            <label htmlFor="change-capacity">Capacity</label>
            <input id="change-capacity" type="number" min={1} value={draft.capacity ?? ''} onChange={e => update('capacity', e.target.value ? Number(e.target.value) : null)} />
            <label htmlFor="change-contact">Contact name</label>
            <input id="change-contact" required maxLength={150} value={draft.contact_name} onChange={e => update('contact_name', e.target.value)} />
            <label htmlFor="change-email">Contact email</label>
            <input id="change-email" type="email" required maxLength={320} value={draft.contact_email} onChange={e => update('contact_email', e.target.value)} />
          </>}
          {action !== 'cancel' && <>
            <label htmlFor="change-venue">Venue</label>
            <input id="change-venue" list="change-venue-options" value={venueName}
              placeholder="Type a venue name" required onChange={event => { setVenueInput(event.target.value); setError('') }} />
            <datalist id="change-venue-options">
              {venues.map(venue => <option key={venue.id} value={venue.name} />)}
            </datalist>
          </>}
          {action === 'reschedule' && <>
            <p className="field-help">Times use Manila time (UTC+8).</p>
            {timeFields.map(key => <DateTimePicker key={key} id={key} label={fieldLabels[key]}
              required={key !== 'registration_deadline'} value={inputDate(draft[key])} referenceDate={inputDate(draft.start_datetime)}
              onChange={value => {
                if (value) update(key, new Date(value + '+08:00').toISOString())
                else if (key === 'registration_deadline') update(key, null)
                else update(key, '')
                setError('')
              }} />)}
          </>}
          <p className="field-help">{action === 'cancel'
            ? 'Cancellation takes effect after approval. Registered students will see the reason.'
            : direct ? 'Contact-only corrections are applied immediately.' : 'An admin must approve these changes.'}</p>
          <label htmlFor="change-reason">{action === 'cancel' ? 'Cancellation reason' : 'Reason for the change'}</label>
          <textarea id="change-reason" required maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} />
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button className="button button--quiet" type="button" onClick={onClose} disabled={saving}>Back</button>
            <button className="button button--primary" disabled={saving}>{saving ? 'Submitting…' : direct ? 'Apply changes' : 'Submit for review'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function RequestCard({ request, admin, venues, onReviewed }: {
  request: ChangeRequest
  admin: boolean
  venues: Venue[]
  onReviewed: () => void
}) {
  const [decision, setDecision] = useState<Decision | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const status = request.status === 'pending' ? 'Pending'
    : request.status === 'approved' ? request.reviewed_by ? 'Approved' : 'Applied directly'
    : request.review_decision === 'needs_changes' ? 'Needs changes' : 'Denied'
  function formatValue(key: keyof EventFields, value: EventFields[keyof EventFields] | undefined) {
    if (value == null || value === '') return 'None'
    if (key === 'venue_id') return venues.find(venue => venue.id === value)?.name ?? String(value)
    if (timeFields.some(field => field === key) && typeof value === 'string') return formatDate(value)
    return String(value)
  }
  async function review(event: FormEvent) {
    event.preventDefault()
    if (!decision || saving) return
    setSaving(true)
    setError('')
    try {
      const { error: reviewError } = await getSupabaseClient().rpc('review_event_change_request', {
        p_decision: decision, p_request_id: request.id, p_review_reason: reason.trim() || null,
      })
      if (reviewError) throw reviewError
      setDecision(null)
      onReviewed()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }
  return (
    <article className="change-request-card">
      <h3>{request.base_event?.title ?? request.event?.title ?? 'Published event'}</h3>
      <p>{request.request_type && request.request_type in actions ? actions[request.request_type as Action] : 'Event update'} · <strong>{status}</strong> · {formatDate(request.submitted_at)}</p>
      {request.request_reason && <p>{request.request_reason}</p>}
      <dl className="change-request-diff">
        {Object.entries(request.change_payload ?? request.legacy).map(([field, next]) => {
          const key = field as keyof EventFields
          return <div key={field}>
            <dt>{fieldLabels[key] ?? field.replaceAll('_', ' ')}</dt>
            <dd>{request.base_event && <>{formatValue(key, request.base_event[key])} → </>}{formatValue(key, next)}</dd>
          </div>
        })}
      </dl>
      {request.rejection_reason && <p><strong>Reviewer’s reason</strong> {request.rejection_reason}</p>}
      {admin && request.status === 'pending' && <div className="dialog-actions">
        <button type="button" className="button button--primary" disabled={saving} onClick={() => setDecision('approved')}>Approve</button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={() => setDecision('denied')}>Deny</button>
        <button type="button" className="button button--secondary" disabled={saving} onClick={() => setDecision('needs_changes')}>Needs changes</button>
      </div>}
      {admin && request.status === 'pending' && decision && <form className="submission-form" onSubmit={review}>
        {decision === 'approved' ? <p>Apply these changes to the published event?</p> : <>
          <label htmlFor={`review-${request.id}`}>Reviewer’s reason</label>
          <textarea id={`review-${request.id}`} required maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} />
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="button button--quiet" type="button" disabled={saving} onClick={() => setDecision(null)}>Back</button>
          <button className="button button--primary" disabled={saving}>Confirm {decision === 'approved' ? 'approval' : decision === 'denied' ? 'denial' : 'changes requested'}</button>
        </div>
      </form>}
    </article>
  )
}

export function EventManagement({ visible, admin, userId, eventIds, onActivityChange, selection, onSelectionChange }: {
  visible: boolean
  admin: boolean
  userId: string
  eventIds: string[]
  onActivityChange: (count: number) => void
  selection: EventActionSelection | null
  onSelectionChange: (selection: EventActionSelection | null) => void
}) {
  const [events, setEvents] = useState<PublishedEvent[]>([])
  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [venues, setVenues] = useState<Venue[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>(admin ? 'pending' : 'all')
  const ownedEventIds = eventIds.join(',')
  const refresh = useCallback(async () => {
    try {
      const client = getSupabaseClient()
      let requestsQuery = client.from('event_change_requests')
        .select('*,event:events!event_change_requests_event_id_fkey(title)')
        .order('submitted_at', { ascending: false }).limit(100)
      if (!admin) requestsQuery = requestsQuery.eq('submitted_by', userId)
      const [requestResult, eventResult, venueResult] = await Promise.all([
        requestsQuery,
        !admin && ownedEventIds ? client.from('events')
          .select('id,title,description,venue_id,venue_details,start_datetime,end_datetime,registration_deadline,capacity,contact_name,contact_email,status')
          .in('id', ownedEventIds.split(',')).order('start_datetime') : Promise.resolve({ data: [], error: null }),
        client.from('venues').select('id,name').order('name'),
      ])
      const loadError = requestResult.error ?? eventResult.error ?? venueResult.error
      if (loadError) throw loadError
      setRequests((requestResult.data ?? []).map(row => ({
        ...row,
        legacy: Object.fromEntries(Object.entries(row)
          .filter(([key, value]) => key.startsWith('proposed_') && value != null)
          .map(([key, value]) => [key.slice(9), value])),
      })) as unknown as ChangeRequest[])
      setEvents(eventResult.data ?? [])
      setVenues(venueResult.data ?? [])
      setError('')
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setLoaded(true)
    }
  }, [admin, ownedEventIds, userId])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    const recent = Date.now() - 7 * 24 * 60 * 60 * 1000
    onActivityChange(admin ? requests.filter(request => request.status === 'pending' ||
      (request.status === 'approved' && !request.reviewed_by && request.reviewed_at &&
        Date.parse(request.reviewed_at) >= recent)).length : 0)
  }, [admin, requests, onActivityChange])
  const pendingIds = new Set(requests.filter(request => request.status === 'pending').map(request => request.event_id))
  const selectedEvent = selection && events.find(event => event.id === selection.eventId)
  const canManageSelected = selectedEvent && selectedEvent.status === 'active' && !pendingIds.has(selectedEvent.id)
  const visibleRequests = requests.filter(request => filter === 'all' || request.status === filter)
  const recentChanges = requests.filter(request =>
    request.status === 'approved' && request.reviewed_at &&
    Date.now() - Date.parse(request.reviewed_at) < 7 * 24 * 60 * 60 * 1000)
  return (
    <>
      <section className="submissions-section" id="event-management" hidden={!visible}>
        <div className="submissions-section__heading"><p>{admin ? 'Review changes to published events.' : 'Edit, reschedule, or cancel your published events.'}</p>
          <button className="button button--quiet" type="button" onClick={() => void refresh()}>Refresh</button></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {!admin && <div className="submission-list">
          {events.length === 0 && !error && <p>Approved events will appear here.</p>}
          {events.map(event => <article key={event.id} className="change-request-card">
            <h3>{event.title}</h3>
            <p>{formatDate(event.start_datetime)} · {event.status === 'cancelled' ? 'Cancelled' : pendingIds.has(event.id) ? 'Change pending' : 'Published'}</p>
            {event.status === 'active' && !pendingIds.has(event.id) && <div className="dialog-actions">
              {(['edit', 'reschedule', 'cancel'] as const).map(action =>
                <button type="button" className="button button--secondary" key={action} onClick={() => onSelectionChange({ eventId: event.id, action })}>{actions[action]}</button>)}
            </div>}
          </article>)}
        </div>}
        {!admin && <h3>Request history</h3>}
        {admin && recentChanges.length > 0 && <p role="status">
          {recentChanges.length} published event {recentChanges.length === 1 ? 'change' : 'changes'} in the last 7 days.
          {' '}<button className="button button--quiet" type="button" onClick={() => setFilter('approved')}>View changes</button>
        </p>}
        <div className="filter-row" role="group" aria-label="Filter event requests">
          {(['all', 'pending', 'approved', 'rejected'] as const).map(item => <button type="button" key={item}
            className={`filter-chip${filter === item ? ' filter-chip--active' : ''}`} aria-pressed={filter === item} onClick={() => setFilter(item)}>
            {item === 'rejected' ? 'Returned' : item[0].toUpperCase() + item.slice(1)}
            {item === 'pending' && <span>{requests.filter(request => request.status === 'pending').length}</span>}
          </button>)}
        </div>
        <div className="change-request-list">
          {visibleRequests.length === 0 && !error && <p>No event change requests in this view.</p>}
          {visibleRequests.map(request => <RequestCard key={request.id} request={request} admin={admin} venues={venues}
            onReviewed={() => { setNotice('Review saved.'); void refresh() }} />)}
        </div>
      </section>
      {selection && (canManageSelected ? (
        <ChangeDialog key={selection.eventId + selection.action} event={selectedEvent} action={selection.action} venues={venues}
          onClose={() => onSelectionChange(null)}
          onSubmitted={() => { onSelectionChange(null); setNotice('Event change saved.'); void refresh() }} />
      ) : (
        <div className="dialog-backdrop">
          <section className="submission-dialog" role="dialog" aria-modal="true" aria-labelledby="event-action-unavailable">
            <div className="dialog-heading"><h2 id="event-action-unavailable">Manage event</h2></div>
            <div className="submission-form">
              <p role="status">{error || (!loaded ? 'Loading the published event…'
                : selectedEvent?.status === 'cancelled' ? 'This event was cancelled.'
                : selectedEvent && pendingIds.has(selectedEvent.id) ? 'This event already has a change waiting for review.'
                : 'This published event is unavailable to this account.')}</p>
              <button className="button button--secondary" type="button" onClick={() => onSelectionChange(null)}>Close</button>
            </div>
          </section>
        </div>
      ))}
    </>
  )
}
