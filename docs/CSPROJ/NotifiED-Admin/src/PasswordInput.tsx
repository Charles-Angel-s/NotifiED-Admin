import { useState, type ComponentPropsWithoutRef } from 'react'

type Props = Omit<ComponentPropsWithoutRef<'input'>, 'type' | 'id'> & {
  id: string
  visibilityLabel?: string
}

export function PasswordInput({ id, visibilityLabel = 'password', ...inputProps }: Props) {
  const [visible, setVisible] = useState(false)
  const action = `${visible ? 'Hide' : 'Show'} ${visibilityLabel}`

  return (
    <div className="password-field">
      <input {...inputProps} id={id} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="password-toggle"
        aria-controls={id}
        aria-label={action}
        title={action}
        disabled={inputProps.disabled}
        onClick={() => setVisible((current) => !current)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {visible ? (
            <path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.7 5.3A9 9 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-2.6 3.2M6.2 6.2A18.4 18.4 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4.1-.9" />
          ) : (
            <>
              <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
            </>
          )}
        </svg>
      </button>
    </div>
  )
}
