import { useEffect, useRef, useState } from 'react'

const APP_NAME = 'Strangers'            // change the name here later
const TWITTER = 'https://x.com/your-handle' // put your Twitter/X link here
const QUICK = ['❤️', '😂', '😮', '😢', '👍', '🔥']
const MORE = ['😀','😍','😎','🥺','😭','🙏','🎉','🤔','😅','😡','🙌','💯','😴','🤯','🥳','👀','😉','🤝','👏','💔']
const PAGES = {
  terms: ['Terms of Use', 'Placeholder text. You must be 18 or older. Be respectful. Use the service at your own risk. Replace this with proper terms.'],
  privacy: ['Privacy Policy', 'We do not store messages, chat history, names or profiles, and we do not track visitors. Your IP address is used only when you connect, to work out your country (shown as a flag and name to the people you chat with). It is never stored or shown. Chats exist only in server memory while they are live. Your browser keeps one small flag to remember your 18+ confirmation.'],
  rules: ['Community Rules', 'No harassment, hate, threats or sexual content. No spam, scams or advertising. No sharing of personal details. Leave any chat at any time.'],
  about: ['About / Contact', 'Talk to someone new, with no profile and no history. Questions or feedback: find us on Twitter/X.']
}
const safe = (f, d) => { try { return f() } catch { return d } }
const WS_URL = import.meta.env.VITE_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
const cname = cc => safe(() => new Intl.DisplayNames(['en'], { type: 'region' }).of(cc), cc)
const Tag = ({ cc }) => <>~ {cc ? <>{cname(cc)} <span className={`fi fi-${cc.toLowerCase()}`} aria-hidden="true" /></> : 'Anonymous'}</>
const Note = ({ m }) => m.ev ? <><Tag cc={m.cc} /> {m.ev} the group</>
  : m.conn ? <>Connected to <Tag cc={m.cc} />. Say hi!</> : <>{m.note}</>

function Bubble({ m, myPid, onMenu, onReply, onReact, onJump }) {
  const [dx, setDx] = useState(0)
  const st = useRef(null), lp = useRef(0)
  const open = e => onMenu(m, e.currentTarget.getBoundingClientRect())
  const down = e => {
    const t = e.touches[0], el = e.currentTarget
    st.current = { x: t.clientX, y: t.clientY, go: false }
    lp.current = setTimeout(() => { st.current = null; onMenu(m, el.getBoundingClientRect()) }, 500)
  }
  const move = e => {
    const s = st.current; if (!s) return
    const t = e.touches[0], mx = t.clientX - s.x, my = t.clientY - s.y
    if (Math.abs(mx) > 10 || Math.abs(my) > 10) clearTimeout(lp.current)
    if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.5) { s.go = true; setDx(Math.max(-70, Math.min(70, mx))) }
    else if (Math.abs(my) > 10) st.current = null   // vertical scroll: never a reply
  }
  const up = () => { clearTimeout(lp.current); if (st.current?.go && Math.abs(dx) > 55) onReply(m); st.current = null; setDx(0) }
  const key = e => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); open(e) } }
  const more = <button className="more" aria-label="Message actions" onClick={open}>⋯</button>
  return (
    <div className={`msg${m.me ? ' me' : ''}`} id={`m-${m.id}`}>
      {Math.abs(dx) > 20 && <span className="ind" style={{ [dx > 0 ? 'left' : 'right']: -26, opacity: Math.min(1, Math.abs(dx) / 55) }}>↩</span>}
      <div className="line">
        {m.me && more}
        <div className={`bub ${m.me ? 'me' : 'c' + m.slot}`} tabIndex={0} style={{ transform: `translateX(${dx}px)` }}
          onTouchStart={down} onTouchMove={move} onTouchEnd={up} onTouchCancel={up}
          onContextMenu={e => { e.preventDefault(); open(e) }} onKeyDown={key}>
          {!m.me && <small className="lab"><Tag cc={m.cc} /></small>}
          {m.quote && <button type="button" className="quote" onClick={() => onJump(m.quote.id)}><b><Tag cc={m.quote.cc} /></b><span>{m.quote.text}</span></button>}
          {m.text}
        </div>
        {!m.me && more}
      </div>
      {Object.keys(m.rx).length > 0 && <div className="rx">{Object.entries(m.rx).map(([e, p]) =>
        <button key={e} className={p.includes(myPid) ? 'chip mine' : 'chip'} onClick={() => onReact(m, e)}>{e} {p.length}</button>)}</div>}
    </div>)
}

export default function App() {
  const [ok, setOk] = useState(() => safe(() => localStorage.getItem('adult') === '1', false))
  const [theme, setTheme] = useState(() => safe(() => localStorage.getItem('theme'), null))
  const [view, setView] = useState('home')
  const [mode, setMode] = useState('duo')
  const [status, setStatus] = useState('idle')
  const [msgs, setMsgs] = useState([])
  const [typing, setTyping] = useState(null)
  const [count, setCount] = useState(null)
  const [online, setOnline] = useState(0)
  const [text, setText] = useState('')
  const [emoji, setEmoji] = useState(false)
  const [muted, setMuted] = useState(false)
  const [down, setDown] = useState(false)
  const [reply, setReply] = useState(null)
  const [menu, setMenu] = useState(null)
  const [more, setMore] = useState(false)
  const [toast, setToast] = useState('')
  const ws = useRef(null), mutedRef = useRef(false), lastTyped = useRef(0), tt = useRef(0), end = useRef(null), pid = useRef(''), inp = useRef(null)
  mutedRef.current = muted

  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme
    else delete document.documentElement.dataset.theme
  }, [theme])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs, typing])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') { setMenu(null); setReply(null) } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])

  const add = m => setMsgs(x => [...x, m])
  const beep = () => { if (mutedRef.current) return; safe(() => {
    const c = new AudioContext(), o = c.createOscillator(), g = c.createGain()
    o.connect(g); g.connect(c.destination); o.frequency.value = 660; g.gain.value = 0.05
    o.start(); o.stop(c.currentTime + 0.12) }) }

  useEffect(() => {
    const q = new URLSearchParams(location.search).get('cc')
    const s = new WebSocket(WS_URL + (q ? `?cc=${encodeURIComponent(q)}` : ''))
    ws.current = s
    s.onclose = () => setDown(true)
    s.onmessage = e => {
      const d = JSON.parse(e.data)
      if (d.t === 'online') setOnline(d.n)
      else if (d.t === 'searching') setStatus('searching')
      else if (d.t === 'matched') {
        pid.current = d.pid; setStatus('chat')
        if (d.mode === 'group') add({ note: 'You joined the group.' }); else add({ conn: 1, cc: d.cc })
      }
      else if (d.t === 'count') setCount({ n: d.n, max: d.max })
      else if (d.t === 'msg') {
        setTyping(null)
        add({ id: d.id, pid: d.pid, slot: d.slot, cc: d.cc, text: d.text, quote: d.quote, rx: {}, me: d.pid === pid.current })
        if (d.pid !== pid.current) beep()
      }
      else if (d.t === 'react') setMsgs(x => x.map(m => m.id === d.id ? { ...m, rx: d.rx } : m))
      else if (d.t === 'typing') { setTyping({ cc: d.cc }); clearTimeout(tt.current); tt.current = setTimeout(() => setTyping(null), 2500) }
      else if (d.t === 'notice') add({ ev: d.ev, cc: d.cc })
      else if (d.t === 'partner_left') { setStatus('left'); setTyping(null); add({ note: 'Stranger has left.' }) }
      else if (d.t === 'error') add({ note: d.text, err: true })
    }
    return () => s.close()
  }, [])

  const send = o => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(o))
  const reset = () => { setMsgs([]); setTyping(null); setCount(null); setReply(null); setMenu(null); setMore(false) }
  const find = m => { setMode(m); reset(); setView('chat'); setStatus('searching'); send({ t: 'find', mode: m }) }
  const home = () => { send({ t: 'leave' }); reset(); setStatus('idle'); setView('home') }
  const submit = e => {
    e.preventDefault(); const v = text.trim(); if (!v || status !== 'chat') return
    send({ t: 'msg', text: v, replyTo: reply?.id }); setText(''); setEmoji(false); setReply(null)
  }
  const onType = e => {
    setText(e.target.value)
    if (Date.now() - lastTyped.current > 2000) { lastTyped.current = Date.now(); send({ t: 'typing' }) }
  }
  const react = (m, e) => { send({ t: 'react', id: m.id, emoji: e }); setMenu(null); setMore(false) }
  const startReply = m => { setReply(m); setMenu(null); setMore(false); setTimeout(() => inp.current?.focus(), 0) }
  const openMenu = (m, r) => { setMore(false); setMenu({ m, r }) }
  const say = t => { setToast(t); setTimeout(() => setToast(''), 1600) }
  const copy = async t => {
    setMenu(null); let good = true
    try { await navigator.clipboard.writeText(t) } catch {
      good = safe(() => { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'
        document.body.appendChild(a); a.select(); const r = document.execCommand('copy'); a.remove(); return r }, false)
    }
    say(good ? 'Copied!' : 'Copy isn’t available in this browser')
  }
  const jump = id => {
    const el = document.getElementById('m-' + id); if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1200)
  }
  const toggleTheme = () => {
    const dark = theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    const n = dark ? 'light' : 'dark'; setTheme(n); safe(() => localStorage.setItem('theme', n))
  }

  if (!ok) return (
    <main className="gate">
      <h1>{APP_NAME}</h1>
      <p>Talk to someone new. No profile, no history. This site is for adults only.</p>
      <button className="primary" onClick={() => { safe(() => localStorage.setItem('adult', '1')); setOk(true) }}>I’m 18 or older, enter</button>
    </main>)

  if (PAGES[view]) return (
    <main className="page">
      <button className="link" onClick={() => setView('home')}>Back</button>
      <h2>{PAGES[view][0]}</h2><p>{PAGES[view][1]}</p>
      {view === 'about' && <p><a href={TWITTER} target="_blank" rel="noopener noreferrer">Find us on Twitter/X</a></p>}
    </main>)

  if (view === 'home') return (
    <main className="home">
      <button className="link theme" onClick={toggleTheme}>Switch theme</button>
      <h1>{APP_NAME}</h1>
      <p className="lead">Someone is always up for a chat.</p>
      <div className="choices">
        <button className="primary" onClick={() => find('duo')}><b>Two Strangers</b><span>Chat one-to-one with a random person</span></button>
        <button className="secondary" onClick={() => find('group')}><b>Group Chat</b><span>Join a room of up to four people</span></button>
      </div>
      <p className="count"><i className={down ? 'dot off' : 'dot'} />{down ? 'Disconnected. Reload the page.' : `${online} online now`}</p>
      <nav>{Object.entries(PAGES).map(([k, v]) => <button key={k} className="link" onClick={() => setView(k)}>{v[0]}</button>)}</nav>
    </main>)

  const mt = menu && (menu.r.top < 170 ? { top: menu.r.bottom + 8 } : { bottom: innerHeight - menu.r.top + 8 })
  return (
    <main className="chat">
      <header>
        <button className="link" onClick={home}>Home</button>
        <b>{mode === 'group' ? `Group Chat${count ? ` · ${count.n}/${count.max}` : ''}` : 'Two Strangers'}</b>
        <button className="link" onClick={() => setMuted(!muted)}>{muted ? 'Unmute' : 'Mute'}</button>
      </header>
      <section className="log">
        {status === 'searching' && <div className="wait"><p>Looking for someone…</p><button className="secondary" onClick={home}>Cancel</button></div>}
        {msgs.map((m, i) => m.id
          ? <Bubble key={m.id} m={m} myPid={pid.current} onMenu={openMenu} onReply={startReply} onReact={react} onJump={jump} />
          : <p key={i} className={m.err ? 'note err' : 'note'}><Note m={m} /></p>)}
        {typing && <p className="note"><Tag cc={typing.cc} /> is typing…</p>}
        {status === 'left' && <div className="wait"><button className="primary" onClick={() => find('duo')}>Find new stranger</button></div>}
        <div ref={end} />
      </section>
      {menu && <>
        <div className="scrim" onClick={() => setMenu(null)} />
        <div className="tools" role="menu" style={{ ...mt, left: Math.min(Math.max(8, menu.r.left), innerWidth - 292) }}>
          <div className="tr">{QUICK.map(e => <button key={e} role="menuitem" aria-label={`React ${e}`} onClick={() => react(menu.m, e)}>{e}</button>)}
            <button role="menuitem" aria-label="More emojis" onClick={() => setMore(!more)}>+</button></div>
          {more && <div className="tr wrap">{MORE.map(e => <button key={e} role="menuitem" aria-label={`React ${e}`} onClick={() => react(menu.m, e)}>{e}</button>)}</div>}
          <div className="tr act"><button role="menuitem" onClick={() => startReply(menu.m)}>Reply</button><button role="menuitem" onClick={() => copy(menu.m.text)}>Copy</button></div>
        </div></>}
      {toast && <div className="toast" role="status">{toast}</div>}
      {emoji && <div className="emoji">{[...QUICK, ...MORE].map(x => <button key={x} onClick={() => setText(t => t + x)}>{x}</button>)}</div>}
      {reply && <div className="replying"><div><small>Replying to</small><b>{reply.me ? 'You' : <Tag cc={reply.cc} />}</b><span>{reply.text}</span></div>
        <button className="x" aria-label="Cancel reply" onClick={() => setReply(null)}>✕</button></div>}
      <form onSubmit={submit}>
        <button type="button" className="ico" aria-label="Emoji" onClick={() => setEmoji(!emoji)}>🙂</button>
        <input ref={inp} value={text} onChange={onType} maxLength={500} placeholder={status === 'chat' ? 'Type a message' : 'Waiting for a connection'} disabled={status !== 'chat'} />
        <button className="primary" disabled={status !== 'chat'}>Send</button>
        {mode === 'duo' && status === 'chat' && <button type="button" className="secondary" onClick={() => find('duo')}>Next</button>}
      </form>
    </main>)
}
