import React, { useEffect, useState } from 'react'
import './App.css'

function App() {
  const [hinglishShayari, setHinglishShayari] = useState(
    'Raat ki siyahi mein teri yaadein ghulti rahi,\ndil ne har dhadkan par tera naam likh daala.',
  )

  // Simple routing: normal visitors at "/" (viewer), you at "/editor" (editor)
  const [route, setRoute] = useState<'viewer' | 'editor'>('viewer')

  // Writer controls state
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [isWriter, setIsWriter] = useState(false)
  const [authChecking, setAuthChecking] = useState(false)
  const [writerKeyInput, setWriterKeyInput] = useState('')
  const [writerAuthError, setWriterAuthError] = useState('')

  // People & Me interaction box state
  const [guestName, setGuestName] = useState('')
  const [guestMessage, setGuestMessage] = useState('')
  const [submittingMessage, setSubmittingMessage] = useState(false)
  const [messageError, setMessageError] = useState('')
  const [messageSuccess, setMessageSuccess] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/content')
        if (!res.ok) return
        const data = await res.json()
        if (typeof data.hinglishShayari === 'string') setHinglishShayari(data.hinglishShayari)
      } catch (err) {
        console.error(err)
      }
    }

    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search)
        const isEditor = params.get('editor') === '1'
        setRoute(isEditor ? 'editor' : 'viewer')
        document.title = isEditor
          ? 'Writer access | Poetry & Shayari by Vansh'
          : 'Poetry & Shayari by Vansh'
        document.querySelector('meta[name="robots"]')?.setAttribute(
          'content',
          isEditor ? 'noindex, nofollow' : 'index, follow',
        )
        if (isEditor) {
          setAuthChecking(true)
          fetch('/api/auth', { credentials: 'same-origin' })
            .then(async (res) => {
              if (!res.ok) throw new Error('Writer access is unavailable')
              return res.json()
            })
            .then((data) => {
              setIsWriter(data.authenticated === true)
              setWriterAuthError('')
            })
            .catch(() => {
              setIsWriter(false)
              setWriterAuthError('Writer sign-in is currently unavailable.')
            })
            .finally(() => setAuthChecking(false))
        }
      }
    } catch (err) {
      console.error(err)
    }

    load()
  }, [])

  const handleSave = async () => {
    try {
      setSaving(true)
      setSaveMessage('')
      const res = await fetch('/api/content', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hinglishShayari }),
      })

      if (!res.ok) {
        if (res.status === 401) {
          setIsWriter(false)
          setSaveMessage('Your session expired. Sign in again to save.')
          return
        }
        setSaveMessage(res.status === 429 ? 'Too many requests. Try again later.' : 'Could not save your changes.')
        return
      }

      setSaveMessage('Saved to database')
    } catch (err) {
      console.error(err)
      if (!saveMessage) setSaveMessage('Error saving to database')
    } finally {
      setSaving(false)
    }
  }

  const handleWriterLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!writerKeyInput) {
      setWriterAuthError('Enter your writer key to unlock editing.')
      return
    }

    setAuthChecking(true)
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: writerKeyInput }),
      })

      if (res.status === 401) {
        setWriterAuthError('That writer key is incorrect.')
        return
      }
      if (res.status === 429) {
        setWriterAuthError('Too many attempts. Wait a while before trying again.')
        return
      }
      if (!res.ok) {
        setWriterAuthError('Writer sign-in is currently unavailable.')
        return
      }

      setIsWriter(true)
      setWriterKeyInput('')
      setWriterAuthError('')
    } catch (err) {
      console.error(err)
      setWriterAuthError('Could not sign in. Check your connection and try again.')
    } finally {
      setAuthChecking(false)
    }
  }

  const handleWriterLogout = async () => {
    try {
      const res = await fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' })
      if (!res.ok) throw new Error('Sign-out failed')
      setIsWriter(false)
      setSaveMessage('Signed out')
    } catch (err) {
      console.error(err)
      setSaveMessage('Could not sign out. Try again.')
    }
  }

  const handleDeletePiece = async (piece: 'english' | 'hinglishMicro' | 'hinglishShayari') => {
    if (!isWriter) return

    try {
      setSaving(true)
      setSaveMessage('')
      const res = await fetch('/api/content', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ piece }),
      })

      if (!res.ok) {
        if (res.status === 401) {
          setIsWriter(false)
          setSaveMessage('Your session expired. Sign in again to delete.')
          return
        }
        setSaveMessage('Could not delete the piece.')
        return
      }

      if (piece === 'hinglishShayari') setHinglishShayari('')
      setSaveMessage('Deleted successfully')
    } catch (err) {
      console.error(err)
      if (!saveMessage) setSaveMessage('Error deleting from database')
    } finally {
      setSaving(false)
    }
  }

  const handleSubmitMessage = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setMessageError('')
    setMessageSuccess('')

    if (!guestMessage.trim()) {
      setMessageError('Write a few words before sending.')
      return
    }

    try {
      setSubmittingMessage(true)
      const res = await fetch('/api/messages', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: guestName, message: guestMessage }),
      })

      if (!res.ok) {
        if (res.status === 429) {
          setMessageError('Too many notes were sent. Try again later.')
          return
        }
        if (res.status === 400) {
          setMessageError('Check the name and note length, then try again.')
          return
        }
        throw new Error('Failed to send message')
      }
      setGuestMessage('')
      setMessageSuccess('Your note was sent.')
    } catch (err) {
      console.error(err)
      setMessageError('Something went wrong while sending your words.')
    } finally {
      setSubmittingMessage(false)
    }
  }

  const splitTales = (text: string): string[] =>
    text
      .split(/\n\s*\n/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0)

  const parseShayari = (text: string) =>
    splitTales(text).map((block) => {
      const lines = block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)

      if (!lines.length) return { title: 'Untitled', bodyLines: [] as string[] }

      const [first, ...rest] = lines
      return { title: first || 'Untitled', bodyLines: rest.length ? rest : [first] }
    })

  const shayari = parseShayari(hinglishShayari)
  const featuredPoem = shayari[0]

  return (
    <div className="page">
      <header className="hero">
        <a className="skip-link" href="#main-content">Skip to content</a>
        <div className="hero-topline">
          <a className="wordmark" href="#top">
            <span className="wordmark-mark" aria-hidden="true">V</span>
            <span>Vansh <small>Poetry &amp; Shayari</small></span>
          </a>
          <nav className="site-nav" aria-label="Main navigation">
            <a href="#featured">Read</a>
            <a href="#about">About</a>
          </nav>
        </div>

        <div className="hero-layout" id="top">
          <div className="hero-content">
            <p className="hero-tag">English · Hindi · Hinglish</p>
            <h1 className="hero-title">Hindi and English poetry for the things left unsaid</h1>
            <p className="hero-subtitle">
              Poems and shayari by Vansh, gathered here for a slower read.
            </p>
            <div className="hero-actions">
              <a href="#featured" className="btn btn-primary">Read the shayari</a>
              <a href="#about" className="btn btn-secondary">Meet the writer</a>
            </div>
          </div>

          {featuredPoem && (
            <aside className="hero-poem" aria-label="Featured shayari excerpt">
              <div className="hero-poem-heading">
                <span className="bookmark-rule" aria-hidden="true" />
                <span>A shayari by Vansh</span>
              </div>
              <h2 className="hero-poem-title">{featuredPoem.title}</h2>
              <p className="hero-poem-lines">
                {featuredPoem.bodyLines.map((line, index) => (
                  <React.Fragment key={index}>
                    {line}
                    {index < featuredPoem.bodyLines.length - 1 && <br />}
                  </React.Fragment>
                ))}
              </p>
              <a className="hero-poem-link" href="#featured">Continue reading <span aria-hidden="true">↘</span></a>
            </aside>
          )}
        </div>
      </header>

      <main className="main" id="main-content">
        <section id="featured" className="section">
          <div className="section-header">
            <div>
              <p className="section-eyebrow">From the notebook</p>
              <h2 className="section-title">Shayari</h2>
            </div>
            <p className="section-description">Hinglish verses, with the newest at the top.</p>
          </div>

          <div className="piece-panel">
            {shayari.map(({ title, bodyLines }, index) => (
              <article key={index} className="card poem">
                <p className="poem-language">Shayari <span aria-hidden="true">·</span> Hinglish</p>
                <h3 className="card-title">{title}</h3>
                <p className="card-snippet">
                  {bodyLines.map((line, lineIndex) => (
                    <React.Fragment key={lineIndex}>
                      {line}
                      {lineIndex < bodyLines.length - 1 && <br />}
                    </React.Fragment>
                  ))}
                </p>
              </article>
            ))}
          </div>
          {shayari.length === 0 && <p className="empty-poems">No shayari is available yet.</p>}
        </section>

        <section id="about" className="section section-alt">
          <div className="about">
            <div className="about-content">
              <p className="section-eyebrow">About the writer</p>
              <h2 className="section-title">A few lines by Vansh</h2>
              <p className="section-description">
                This is a small place for poetry and shayari about memory,
                affection, and the words that arrive too late.
              </p>
              <p className="section-description">
                Read a piece, stay with a line, or leave a note in the message
                box below.
              </p>
            </div>
            <p className="about-signoff" aria-hidden="true">V.</p>
          </div>
        </section>

        {route === 'editor' && (
          <section className="section section-writer" id="writer">
            <div className="section-header section-header-stacked">
              <p className="section-eyebrow">Writer’s corner</p>
              <h2 className="section-title">Update your lines</h2>
              <p className="section-description">
                Edit the shayari here. Visitors can read, but cannot change it.
              </p>
            </div>

            <div className="writer-grid">
              <div className="writer-card">
                <p className="poem-language">Shayari <span aria-hidden="true">·</span> Hinglish</p>
                <label className="writer-label" htmlFor="shayari-editor">
                  First line becomes the title. Leave a blank line between pieces.
                </label>
                <textarea
                  id="shayari-editor"
                  className="writer-textarea"
                  value={hinglishShayari}
                  onChange={(e) => setHinglishShayari(e.target.value)}
                  maxLength={32000}
                  aria-describedby="shayari-editor-help"
                  disabled={!isWriter}
                />
                <span className="visually-hidden" id="shayari-editor-help">
                  Maximum 32,000 characters. Separate poems with a blank line.
                </span>
                {isWriter && (
                  <button
                    type="button"
                    className="text-button writer-delete-btn"
                    onClick={() => handleDeletePiece('hinglishShayari')}
                  >
                    Delete all shayari
                  </button>
                )}
              </div>
            </div>

            <div className="writer-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSave}
                disabled={saving || !isWriter}
              >
                {saving ? 'Saving…' : 'Save shayari'}
              </button>
              {saveMessage && <p className="save-message" role="status">{saveMessage}</p>}
            </div>

            <div className="writer-auth">
              <p className="section-description">Writer login</p>
              {authChecking && <p className="save-message" role="status">Checking writer access…</p>}
              {isWriter ? (
                <button type="button" className="btn btn-secondary" onClick={handleWriterLogout}>
                  Sign out
                </button>
              ) : (
                <form className="writer-auth-form" onSubmit={handleWriterLogin}>
                  <label className="visually-hidden" htmlFor="writer-key">Writer key</label>
                  <input
                    id="writer-key"
                    type="password"
                    placeholder="Writer key"
                    autoComplete="current-password"
                    className="input"
                    value={writerKeyInput}
                    onChange={(e) => setWriterKeyInput(e.target.value)}
                    disabled={authChecking}
                  />
                  <button type="submit" className="btn btn-secondary" disabled={authChecking}>
                    {authChecking ? 'Signing in…' : 'Unlock editing'}
                  </button>
                </form>
              )}
              {writerAuthError && <p className="save-message" role="alert">{writerAuthError}</p>}
            </div>
          </section>
        )}

        <section className="section section-message">
          <div className="section-header section-header-stacked">
            <p className="section-eyebrow">People &amp; me</p>
            <h2 className="section-title">Leave a note</h2>
            <p className="section-description">
              A small message box for a thought, a line, or a hello.
            </p>
          </div>

          <div className="interaction chat-box">
            <form className="chat-input" onSubmit={handleSubmitMessage}>
              <label className="field-label" htmlFor="guest-name">Name <span>(optional)</span></label>
              <input
                id="guest-name"
                type="text"
                placeholder="Your name"
                className="input chat-name-input"
                autoComplete="name"
                maxLength={80}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
              <label className="field-label" htmlFor="guest-message">Your note</label>
              <textarea
                id="guest-message"
                className="writer-textarea chat-textarea"
                placeholder="Write a few words"
                required
                maxLength={2000}
                value={guestMessage}
                onChange={(e) => setGuestMessage(e.target.value)}
              />
              <div className="interaction-actions">
                <button type="submit" className="btn btn-primary" disabled={submittingMessage}>
                  {submittingMessage ? 'Sending…' : 'Send note'}
                </button>
                {messageError && <p className="save-message" role="alert">{messageError}</p>}
                {messageSuccess && <p className="save-message" role="status" aria-live="polite">{messageSuccess}</p>}
              </div>
            </form>
          </div>
        </section>
      </main>

      <footer className="footer">
        <p>© {new Date().getFullYear()} Vansh <span aria-hidden="true">·</span> Poetry &amp; Shayari</p>
      </footer>
    </div>
  )
}

export default App
