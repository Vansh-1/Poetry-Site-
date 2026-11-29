import React, { useEffect, useState } from 'react'
import './App.css'

function App() {
  const [englishMicro, setEnglishMicro] = useState(
    'We were a poem left unfinished,\na bookmark in a story we never confessed.',
  )
  const [hinglishMicro, setHinglishMicro] = useState(
    '"Theek ho na?" poocha usne,\n"Haan" likh ke maine, poora sach mita diya.',
  )
  const [hinglishShayari, setHinglishShayari] = useState(
    'Raat ki siyahi mein teri yaadein ghulti rahi,\ndil ne har dhadkan par tera naam likh daala.',
  )

  // Simple routing: normal visitors at "/" (viewer), you at "/editor" (editor)
  const [route, setRoute] = useState<'viewer' | 'editor'>('viewer')

  // Writer controls state
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [isWriter, setIsWriter] = useState(false)
  const [writerSecret, setWriterSecret] = useState('')
  const [writerKeyInput, setWriterKeyInput] = useState('')
  const [writerAuthError, setWriterAuthError] = useState('')

  // People & Me interaction box state
  const [guestName, setGuestName] = useState('')
  const [guestMessage, setGuestMessage] = useState('')
  const [submittingMessage, setSubmittingMessage] = useState(false)
  const [messageError, setMessageError] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch('/api/content')
        if (!res.ok) return
        const data = await res.json()
        if (data.englishMicro) setEnglishMicro(data.englishMicro)
        if (data.hinglishMicro) setHinglishMicro(data.hinglishMicro)
        if (data.hinglishShayari) setHinglishShayari(data.hinglishShayari)
      } catch (err) {
        console.error(err)
      }
    }

    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search)
        setRoute(params.get('editor') === '1' ? 'editor' : 'viewer')
      }
    } catch (err) {
      console.error(err)
    }

    load()
  }, [])

  useEffect(() => {
    try {
      const stored = localStorage.getItem('writerSecret')
      if (stored) {
        setWriterSecret(stored)
        setIsWriter(true)
      }
    } catch (err) {
      console.error(err)
    }
  }, [])

  const handleSave = async () => {
    try {
      setSaving(true)
      setSaveMessage('')
      const headers: HeadersInit = { 'Content-Type': 'application/json' }
      if (writerSecret) (headers as any)['x-writer-secret'] = writerSecret

      const res = await fetch('/api/content', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ englishMicro, hinglishMicro, hinglishShayari }),
      })

      if (!res.ok) {
        if (res.status === 403) {
          setIsWriter(false)
          setSaveMessage('You are not allowed to save. Enter your writer key.')
          return
        }
        throw new Error('Failed to save')
      }

      setSaveMessage('Saved to database')
    } catch (err) {
      console.error(err)
      if (!saveMessage) setSaveMessage('Error saving to database')
    } finally {
      setSaving(false)
    }
  }

  const handleWriterLogin = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const trimmed = writerKeyInput.trim()
    if (!trimmed) {
      setWriterAuthError('Enter your writer key to unlock editing.')
      return
    }
    setWriterSecret(trimmed)
    setIsWriter(true)
    setWriterAuthError('')
    try {
      localStorage.setItem('writerSecret', trimmed)
    } catch (err) {
      console.error(err)
    }
  }

  const handleDeletePiece = async (piece: 'english' | 'hinglishMicro' | 'hinglishShayari') => {
    if (!isWriter) return

    try {
      setSaving(true)
      setSaveMessage('')
      const headers: HeadersInit = { 'Content-Type': 'application/json' }
      if (writerSecret) (headers as any)['x-writer-secret'] = writerSecret

      const res = await fetch('/api/content', {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ piece }),
      })

      if (!res.ok) {
        if (res.status === 403) {
          setIsWriter(false)
          setSaveMessage('You are not allowed to delete. Enter your writer key.')
          return
        }
        throw new Error('Failed to delete')
      }

      if (piece === 'english') setEnglishMicro('')
      if (piece === 'hinglishMicro') setHinglishMicro('')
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

    if (!guestMessage.trim()) {
      setMessageError('Write a few words before sending.')
      return
    }

    try {
      setSubmittingMessage(true)
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: guestName, message: guestMessage }),
      })

      if (!res.ok) throw new Error('Failed to send message')
      await res.json()
      setGuestMessage('')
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
        <div className="hero-topline">
          <a className="wordmark" href="#top" aria-label="Vansh, home">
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

      <main className="main">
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
                  disabled={!isWriter}
                />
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
                {saving ? 'Saving…' : 'Save all'}
              </button>
              {saveMessage && <p className="save-message" role="status">{saveMessage}</p>}
            </div>

            <div className="writer-auth">
              <p className="section-description">Writer login</p>
              <form className="writer-auth-form" onSubmit={handleWriterLogin}>
                <input
                  type="password"
                  placeholder="Writer key"
                  aria-label="Writer key"
                  className="input"
                  value={writerKeyInput}
                  onChange={(e) => setWriterKeyInput(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary">Unlock editing</button>
              </form>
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
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
              <label className="field-label" htmlFor="guest-message">Your note</label>
              <textarea
                id="guest-message"
                className="writer-textarea chat-textarea"
                placeholder="Write a few words"
                value={guestMessage}
                onChange={(e) => setGuestMessage(e.target.value)}
              />
              <div className="interaction-actions">
                <button type="submit" className="btn btn-primary" disabled={submittingMessage}>
                  {submittingMessage ? 'Sending…' : 'Send note'}
                </button>
                {messageError && <p className="save-message" role="alert">{messageError}</p>}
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
