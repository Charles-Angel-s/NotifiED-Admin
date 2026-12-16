import { useEffect, useState, type FormEvent } from 'react'
import { getSupabaseClient } from './supabase'
import './AdminAccess.css'

type PortalAccount = {
  user_id: string
  email: string
  has_admin_access: boolean
  email_confirmed: boolean
}

type Props = {
  email: string
  onSignOut: () => Promise<void>
}

export function AdminAccess({ email, onSignOut }: Props) {
  const [searchEmail, setSearchEmail] = useState('')
  const [filter, setFilter] = useState<{ email: string | null }>({ email: null })
  const [accounts, setAccounts] = useState<PortalAccount[] | null>(null)
  const [changingAccount, setChangingAccount] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    async function loadAccounts() {
      try {
        const { data, error: loadError } = await getSupabaseClient()
          .rpc('list_portal_admin_access', { p_email: filter.email })
          .abortSignal(controller.signal)
        if (loadError) throw loadError
        if (!controller.signal.aborted) setAccounts(data ?? [])
      } catch {
        if (!controller.signal.aborted) setError('Could not load accounts. Check your access and try again.')
      }
    }

    void loadAccounts()
    return () => controller.abort()
  }, [filter])

  function load(emailFilter: string | null) {
    setAccounts(null)
    setError('')
    setNotice('')
    setFilter({ email: emailFilter })
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!changingAccount) load(searchEmail.trim())
  }

  async function changeAccess(account: PortalAccount) {
    if (changingAccount) return
    const grant = !account.has_admin_access
    setChangingAccount(account.user_id)
    setError('')
    setNotice('')
    try {
      const { error: changeError } = await getSupabaseClient().rpc('set_portal_admin_access', {
        p_user_id: account.user_id,
        p_enabled: grant,
      })
      if (changeError) throw changeError
      setAccounts((current) => current?.flatMap((item) => {
        if (item.user_id !== account.user_id) return [item]
        return filter.email || grant ? [{ ...item, has_admin_access: grant }] : []
      }) ?? [])
      setNotice(grant ? `Admin access granted to ${account.email}.` : `Admin access revoked for ${account.email}.`)
    } catch (requestError) {
      const reason = requestError as { code?: string; message?: string }
      setError(reason.code === '42501' || reason.code === '22023'
        ? reason.message ?? 'That access change is unavailable.'
        : 'Could not save the access change. Refresh the list and try again.')
    } finally {
      setChangingAccount(null)
    }
  }

  return (
    <main className="admin-access super-admin-theme" aria-labelledby="admin-access-title">
      <header className="admin-access__header">
        <span className="admin-access__brand">Notifi<span>ED</span></span>
        <div>
          <span className="admin-access__email">{email}</span>
          <button type="button" onClick={() => void onSignOut()}>Sign out</button>
        </div>
      </header>

      <section className="admin-access__content">
        <p className="eyebrow">SUPER ADMIN</p>
        <h1 id="admin-access-title">User Management</h1>
        <p className="admin-access__description">Grant or revoke Admin access for existing portal accounts.</p>

        <form className="login-form admin-access__search" onSubmit={search}>
          <label htmlFor="admin-access-email">Find a user by email address</label>
          <div>
            <input id="admin-access-email" type="email" value={searchEmail} required maxLength={254}
              onChange={(event) => setSearchEmail(event.target.value)} />
            <button className="submit-button" disabled={changingAccount !== null}>Find user</button>
          </div>
        </form>

        <section className="admin-access__results" aria-labelledby="admin-access-results">
          <div className="admin-access__results-header">
            <h2 id="admin-access-results">{filter.email ? 'Search results' : 'Current admins'}</h2>
            <button type="button" disabled={changingAccount !== null} onClick={() => load(null)}>
              {filter.email ? 'View current admins' : 'Refresh list'}
            </button>
          </div>
          {error && <p className="sign-in-error" role="alert">{error}</p>}
          {notice && <p className="admin-access__description" role="status">{notice}</p>}
          {accounts === null && !error && <p role="status">Loading accounts…</p>}
          {accounts?.length === 0 && <p>{filter.email ? 'No eligible account matches that email.' : 'No accounts currently have Admin access.'}</p>}
          {!!accounts?.length && (
            <ul className="admin-access__list">
              {accounts.map((account) => (
                <li key={account.user_id}>
                  <div>
                    <strong>{account.email}</strong>
                    <p>{!account.email_confirmed ? 'Awaiting email confirmation' : account.has_admin_access ? 'Admin access' : 'No Admin access'}</p>
                  </div>
                  <button type="button"
                    disabled={changingAccount !== null || (!account.has_admin_access && !account.email_confirmed)}
                    onClick={() => void changeAccess(account)}>
                    {changingAccount === account.user_id ? 'Saving…' : account.has_admin_access ? 'Revoke Admin access' : 'Grant Admin access'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </main>
  )
}
