import { useEffect, useMemo, useState } from 'react'
import { supabase } from './lib/supabase'
import './App.css'

type Idea = { id: string; text: string; author: string | null; votes: number; created_at: string }

const VOTED_KEY = 'santiago-vota:voted'

function loadVoted(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(VOTED_KEY) ?? '[]'))
  } catch {
    return new Set()
  }
}

export default function App() {
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [text, setText] = useState('')
  const [author, setAuthor] = useState(() => localStorage.getItem('santiago-vota:author') ?? '')
  const [voted, setVoted] = useState<Set<string>>(loadVoted)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('ideas')
      .select('*')
      .order('votes', { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setIdeas(data ?? [])
      })

    const channel = supabase
      .channel('ideas-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ideas' }, (payload) => {
        const row = payload.new as Idea
        setIdeas((prev) => {
          const rest = prev.filter((i) => i.id !== row.id)
          return [...rest, row]
        })
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  const sorted = useMemo(
    () => [...ideas].sort((a, b) => b.votes - a.votes || b.created_at.localeCompare(a.created_at)),
    [ideas],
  )
  const totalVotes = ideas.reduce((n, i) => n + i.votes, 0)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const clean = text.trim()
    if (clean.length < 3) return
    setSending(true)
    setError(null)
    localStorage.setItem('santiago-vota:author', author.trim())
    const { error } = await supabase.from('ideas').insert({ text: clean, author: author.trim() || null })
    setSending(false)
    if (error) setError(error.message)
    else setText('')
  }

  async function vote(id: string) {
    if (voted.has(id)) return
    const next = new Set(voted).add(id)
    setVoted(next)
    localStorage.setItem(VOTED_KEY, JSON.stringify([...next]))
    setIdeas((prev) => prev.map((i) => (i.id === id ? { ...i, votes: i.votes + 1 } : i)))
    const { error } = await supabase.rpc('vote_idea', { idea_id: id })
    if (error) setError(error.message)
  }

  return (
    <main className="wrap">
      <header className="hero">
        <h1>Santiago Vota</h1>
        <p className="tag">Publica una idea en una frase. Vota las que te gustan. Todo en vivo.</p>
        <p className="stats">
          <span>{ideas.length} ideas</span> · <span>{totalVotes} votos</span> · <span className="live">● en vivo</span>
        </p>
      </header>

      <form className="composer" onSubmit={submit}>
        <input
          className="idea-input"
          placeholder="Mi idea para Santiago es…"
          maxLength={140}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="row">
          <input
            className="author-input"
            placeholder="Tu nombre (opcional)"
            maxLength={40}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          />
          <button type="submit" disabled={sending || text.trim().length < 3}>
            {sending ? 'Publicando…' : 'Publicar'}
          </button>
        </div>
        <small>{140 - text.length} caracteres</small>
      </form>

      {error && <p className="error">{error}</p>}

      <ol className="list">
        {sorted.map((idea, idx) => (
          <li key={idea.id} className={idx < 3 ? 'card top' : 'card'}>
            <span className="rank">#{idx + 1}</span>
            <div className="body">
              <p className="text">{idea.text}</p>
              <p className="meta">{idea.author ? `@${idea.author}` : 'anónimo'}</p>
            </div>
            <button
              className={voted.has(idea.id) ? 'vote done' : 'vote'}
              onClick={() => vote(idea.id)}
              disabled={voted.has(idea.id)}
              aria-label="Votar"
            >
              ▲ {idea.votes}
            </button>
          </li>
        ))}
        {sorted.length === 0 && <li className="empty">Aún no hay ideas. ¡Sé la primera persona!</li>}
      </ol>
      <footer className="foot">Hecho con Supabase Database + Realtime · Builder Day Santiago</footer>
    </main>
  )
}
