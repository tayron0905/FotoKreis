import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isConfigured } from './supabase'
import {
  Aperture, Bell, Bookmark, ChevronDown, Compass, Heart, Home, ImagePlus,
  LogOut, Menu, MessageCircle, Plus, Search, Settings, Shield, Sparkles, Upload,
  UserRound, Users, X, LockKeyhole, Globe2, LoaderCircle
} from 'lucide-react'

type Profile = { id: string; username: string; display_name: string; avatar_url: string | null; bio: string | null }
type Post = {
  id: string; user_id: string; image_url: string; media_path: string; caption: string; visibility: 'public'|'friends'|'private';
  created_at: string; profiles: Profile; likes: { user_id: string }[]; saves: { user_id: string }[]
}
type View = 'home'|'explore'|'saved'|'profile'
const initials = (name = 'F') => name.slice(0, 1).toUpperCase()
const timeAgo = (date: string) => {
  const days = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86400000))
  if (days === 0) return 'Heute'
  if (days === 1) return 'Gestern'
  return `vor ${days} Tagen`
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [posts, setPosts] = useState<Post[]>([])
  const [view, setView] = useState<View>('home')
  const [query, setQuery] = useState('')
  const [authMode, setAuthMode] = useState<'login'|'signup'>('login')
  const [authOpen, setAuthOpen] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [authError, setAuthError] = useState('')
  const [caption, setCaption] = useState('')
  const [visibility, setVisibility] = useState<'public'|'friends'|'private'>('public')
  const [file, setFile] = useState<File | null>(null)
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authName, setAuthName] = useState('')
  const [editName, setEditName] = useState('')
  const [editBio, setEditBio] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
    if (data) setProfile(data as Profile)
  }, [])

  const loadPosts = useCallback(async () => {
    const client = supabase
    if (!client || !session) { setPosts([]); return }
    const { data, error } = await client.from('posts')
      .select('id,user_id,image_url,media_path,caption,visibility,created_at,profiles!posts_user_id_fkey(id,username,display_name,avatar_url,bio),likes(user_id),saves(user_id)')
      .order('created_at', { ascending: false }).limit(80)
    if (error) { setNotice(error.message); return }
    const rows = (data ?? []) as unknown as Post[]
    const hydrated = await Promise.all(rows.map(async post => {
      const { data: signed } = await client.storage.from('post-media').createSignedUrl(post.media_path, 3600)
      return { ...post, image_url: signed?.signedUrl ?? '' }
    }))
    setPosts(hydrated)
  }, [session])

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => { if (session?.user) void loadProfile(session.user.id); else setProfile(null) }, [session, loadProfile])
  useEffect(() => { void loadPosts() }, [loadPosts])

  const visiblePosts = useMemo(() => {
    let result = posts
    if (view === 'saved') result = result.filter(p => p.saves?.some(s => s.user_id === session?.user.id))
    if (view === 'profile') result = result.filter(p => p.user_id === session?.user.id)
    if (query.trim()) {
      const q = query.toLowerCase()
      result = result.filter(p => p.caption?.toLowerCase().includes(q) || p.profiles?.username?.toLowerCase().includes(q) || p.profiles?.display_name?.toLowerCase().includes(q))
    }
    return result
  }, [posts, view, query, session])

  async function submitAuth(e: FormEvent) {
    e.preventDefault(); if (!supabase) return
    setBusy(true); setAuthError('')
    try {
      if (authMode === 'signup') {
        const { error } = await supabase.auth.signUp({ email: authEmail, password: authPassword, options: { data: { display_name: authName } } })
        if (error) throw error
        setNotice('Konto erstellt. Bitte bestätige deine E-Mail-Adresse, falls die Bestätigung aktiviert ist.')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword })
        if (error) throw error
        setAuthOpen(false)
      }
    } catch (e) { setAuthError(e instanceof Error ? e.message : 'Anmeldung fehlgeschlagen.') }
    finally { setBusy(false) }
  }

  async function uploadPost(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !session || !file) return
    setBusy(true); setNotice('')
    try {
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) throw new Error('Bitte wähle ein Foto oder Video aus.')
      if (file.size > 100 * 1024 * 1024) throw new Error('Die Datei darf maximal 100 MB groß sein.')
      const ext = file.name.split('.').pop() || 'bin'
      const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`
      const { error: storageError } = await supabase.storage.from('post-media').upload(path, file, { upsert: false, contentType: file.type })
      if (storageError) throw storageError
      const { error } = await supabase.from('posts').insert({ user_id: session.user.id, image_url: path, media_path: path, caption, visibility })
      if (error) throw error
      setUploadOpen(false); setCaption(''); setFile(null); setVisibility('public')
      await loadPosts(); setNotice('Dein Beitrag wurde veröffentlicht.')
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Upload fehlgeschlagen.') }
    finally { setBusy(false) }
  }

  async function toggleRelation(table: 'likes'|'saves', post: Post) {
    if (!supabase || !session) { setAuthOpen(true); return }
    const exists = post[table]?.some(x => x.user_id === session.user.id)
    const result = exists
      ? await supabase.from(table).delete().eq('post_id', post.id).eq('user_id', session.user.id)
      : await supabase.from(table).insert({ post_id: post.id, user_id: session.user.id })
    if (result.error) setNotice(result.error.message)
    else await loadPosts()
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault(); if (!supabase || !session || !profile) return
    setBusy(true)
    const username = editName.toLowerCase().trim().replace(/[^a-z0-9_]/g, '')
    const { error } = await supabase.from('profiles').update({ display_name: editName.trim(), username, bio: editBio.trim() }).eq('id', session.user.id)
    if (error) setNotice(error.message)
    else { await loadProfile(session.user.id); setProfileOpen(false); setNotice('Profil gespeichert.') }
    setBusy(false)
  }

  const nav = [
    { id: 'home' as View, label: 'Startseite', icon: Home },
    { id: 'explore' as View, label: 'Entdecken', icon: Compass },
    { id: 'saved' as View, label: 'Gespeichert', icon: Bookmark },
    { id: 'profile' as View, label: 'Mein Profil', icon: UserRound }
  ]
  const title = view === 'home' ? 'Dein Kreis' : view === 'explore' ? 'Entdecken' : view === 'saved' ? 'Gespeicherte Momente' : 'Dein Profil'

  if (!isConfigured) return <SetupScreen />
  return <div className="app-shell">
    <aside className={mobileMenu ? 'sidebar open' : 'sidebar'}>
      <a className="brand" href="#" onClick={() => setView('home')}><span className="brand-mark"><Aperture size={23}/></span><span>Foto<span className="brand-accent">Kreis</span></span></a>
      <button className="mobile-close icon-button" onClick={() => setMobileMenu(false)} aria-label="Menü schließen"><X/></button>
      <div className="side-label">MENÜ</div>
      <nav className="nav-list">{nav.map(item => <button key={item.id} className={view === item.id ? 'nav-item active' : 'nav-item'} onClick={() => {setView(item.id);setMobileMenu(false)}}><item.icon size={19}/><span>{item.label}</span>{item.id === 'saved' && <span className="nav-dot"/>}</button>)}</nav>
      <div className="sidebar-bottom">
        <div className="sidebar-note"><Sparkles size={17}/><div><strong>Dein Raum für Ideen</strong><span>Teile, was dich inspiriert.</span></div></div>
        {profile && <button className="mini-profile" onClick={() => setView('profile')}><Avatar profile={profile}/><span><b>{profile.display_name}</b><small>@{profile.username}</small></span><ChevronDown size={16}/></button>}
      </div>
    </aside>
    {mobileMenu && <button className="scrim" onClick={() => setMobileMenu(false)} aria-label="Menü schließen"/>}
    <main className="main-area">
      <header className="topbar">
        <button className="icon-button mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Menü öffnen"><Menu/></button>
        <div className="search-wrap"><Search size={19}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Ideen, Menschen und Momente suchen …"/><kbd>⌘ K</kbd></div>
        <div className="top-actions">
          <button className="icon-button notification-button" title="Hinweise" onClick={() => setNotice('Du bist auf dem neuesten Stand.')}><Bell size={19}/></button>
          {profile ? <button className="top-avatar" onClick={() => setView('profile')}><Avatar profile={profile}/></button> : <button className="button button-dark small" onClick={() => setAuthOpen(true)}>Anmelden</button>}
          {profile && <button className="icon-button logout-button" title="Abmelden" onClick={() => supabase?.auth.signOut()}><LogOut size={18}/></button>}
        </div>
      </header>
      <section className="content">
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>{view === 'home' ? 'DEIN PERSÖNLICHER FEED' : 'FINDE DEINE INSPIRATION'}</div><h1>{title}<span className="heading-period">.</span></h1><p>{view === 'home' ? 'Schön, dass du da bist. Was gibt es Neues in deinem Kreis?' : view === 'explore' ? 'Entdecke Beiträge aus der FotoKreis-Community.' : view === 'saved' ? 'Alles, was du für später aufgehoben hast.' : 'Deine geteilten Momente an einem Ort.'}</p></div>
          <button className="button button-dark create-button" onClick={() => profile ? setUploadOpen(true) : setAuthOpen(true)}><Plus size={18}/> Beitrag erstellen</button>
        </div>
        {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Hinweis schließen"><X size={16}/></button></div>}
        {!session && <div className="welcome-strip"><div className="welcome-icon"><Users size={21}/></div><div><strong>Ein Ort für deinen Kreis.</strong><span>Melde dich an, um Beiträge zu teilen, zu speichern und mit anderen verbunden zu bleiben.</span></div><button onClick={() => {setAuthMode('signup');setAuthOpen(true)}}>Konto erstellen <span>→</span></button></div>}
        {session && <div className="filter-row"><span><span className="online-dot"/> {visiblePosts.length} {visiblePosts.length === 1 ? 'Beitrag' : 'Beiträge'}</span><div className="filter-pill"><Globe2 size={15}/> Community</div></div>}
        {visiblePosts.length ? <div className="masonry">{visiblePosts.map(post => <article className="post-card" key={post.id}>
          <div className="post-media">{ /\.(mp4|webm|mov)(?:$|\?)/i.test(post.image_url) ? <video src={post.image_url} controls preload="metadata"/> : <img src={post.image_url} alt={post.caption || 'Geteilter Moment'} loading="lazy"/> }<div className="media-overlay"><span className="visibility-tag">{post.visibility === 'private' ? <LockKeyhole size={13}/> : post.visibility === 'friends' ? <Users size={13}/> : <Globe2 size={13}/>} {post.visibility === 'private' ? 'Privat' : post.visibility === 'friends' ? 'Freunde' : 'Öffentlich'}</span><button className="save-float" onClick={() => void toggleRelation('saves', post)} title="Beitrag speichern"><Bookmark size={18} fill={post.saves?.some(s => s.user_id === session?.user.id) ? 'currentColor' : 'none'}/></button></div></div>
          <div className="post-info"><div className="post-author"><Avatar profile={post.profiles}/><div><strong>{post.profiles?.display_name || 'FotoKreis Mitglied'}</strong><span>@{post.profiles?.username || 'mitglied'} · {timeAgo(post.created_at)}</span></div></div><div className="post-caption">{post.caption}</div><div className="post-actions"><button onClick={() => void toggleRelation('likes', post)} className={post.likes?.some(l => l.user_id === session?.user.id) ? 'liked' : ''}><Heart size={17} fill={post.likes?.some(l => l.user_id === session?.user.id) ? 'currentColor' : 'none'}/>{post.likes?.length || 0}</button><span><MessageCircle size={16}/> Moment teilen</span></div></div>
        </article>)}</div> : <div className="empty-state"><div className="empty-icon"><ImagePlus size={27}/></div><h3>{!session ? 'Dein Feed wartet auf dich' : view === 'saved' ? 'Noch nichts gespeichert' : view === 'profile' ? 'Deine Galerie ist noch leer' : 'Hier ist noch Platz für Inspiration'}</h3><p>{!session ? 'Melde dich an oder erstelle ein Konto, um deinen persönlichen FotoKreis zu starten.' : 'Teile deinen ersten Moment oder schau später noch einmal vorbei.'}</p><button className="button button-dark" onClick={() => session ? setUploadOpen(true) : setAuthOpen(true)}><Plus size={17}/>{session ? 'Ersten Beitrag teilen' : 'Jetzt mitmachen'}</button></div>}
        <footer className="footer"><span>© {new Date().getFullYear()} FotoKreis</span><span>Momente verbinden.</span><a href="https://github.com/tayron0905/FotoKreis">Projekt & Datenschutz</a></footer>
      </section>
    </main>

    {authOpen && <Modal onClose={() => setAuthOpen(false)}><div className="modal-brand"><span className="brand-mark"><Aperture size={22}/></span><span>Foto<span className="brand-accent">Kreis</span></span></div><div className="modal-heading"><h2>{authMode === 'login' ? 'Willkommen zurück.' : 'Werde Teil des Kreises.'}</h2><p>{authMode === 'login' ? 'Melde dich an und entdecke deinen Feed.' : 'Erstelle dein persönliches Konto.'}</p></div><form onSubmit={submitAuth} className="form-stack">
      {authMode === 'signup' && <label>Dein Name<input required value={authName} onChange={e => setAuthName(e.target.value)} placeholder="Wie sollen wir dich nennen?"/></label>}
      <label>E-Mail-Adresse<input type="email" required value={authEmail} onChange={e => setAuthEmail(e.target.value)} placeholder="du@beispiel.de"/></label>
      <label>Passwort<input type="password" minLength={8} required value={authPassword} onChange={e => setAuthPassword(e.target.value)} placeholder="Mindestens 8 Zeichen"/></label>
      {authError && <p className="form-error">{authError}</p>}
      <button className="button button-dark full" disabled={busy}>{busy && <LoaderCircle className="spin" size={17}/>}{authMode === 'login' ? 'Anmelden' : 'Konto erstellen'}</button>
    </form><p className="switch-auth">{authMode === 'login' ? 'Noch kein Konto?' : 'Du hast schon ein Konto?'} <button onClick={() => {setAuthMode(authMode === 'login' ? 'signup' : 'login');setAuthError('')}}>{authMode === 'login' ? 'Jetzt registrieren' : 'Zum Login'}</button></p></Modal>}

    {uploadOpen && <Modal onClose={() => setUploadOpen(false)}><div className="modal-heading"><h2>Neuen Moment teilen.</h2><p>Ein Bild sagt mehr als tausend Worte.</p></div><form onSubmit={uploadPost} className="form-stack"><label className="file-drop"><Upload size={25}/><strong>{file ? file.name : 'Foto oder Video auswählen'}</strong><span>PNG, JPG, WEBP oder MP4 · max. 100 MB</span><input type="file" accept="image/*,video/*" required onChange={e => setFile(e.target.files?.[0] ?? null)}/></label><label>Bildunterschrift<textarea rows={3} value={caption} onChange={e => setCaption(e.target.value)} placeholder="Woran möchtest du uns teilhaben lassen?"/></label><label>Sichtbarkeit<select value={visibility} onChange={e => setVisibility(e.target.value as typeof visibility)}><option value="public">Öffentlich</option><option value="friends">Freunde</option><option value="private">Privat</option></select></label><button className="button button-dark full" disabled={busy || !file}>{busy ? <LoaderCircle className="spin" size={17}/> : <Upload size={17}/>} Beitrag veröffentlichen</button></form></Modal>}

    {profileOpen && <Modal onClose={() => setProfileOpen(false)}><div className="modal-heading"><h2>Profil bearbeiten.</h2><p>So sehen dich andere in FotoKreis.</p></div><form onSubmit={saveProfile} className="form-stack"><label>Anzeigename<input required value={editName} onChange={e => setEditName(e.target.value)}/></label><label>Bio<textarea rows={3} maxLength={180} value={editBio} onChange={e => setEditBio(e.target.value)}/></label><button className="button button-dark full" disabled={busy}>Änderungen speichern</button></form></Modal>}
    {view === 'profile' && profile && <div className="profile-edit-trigger"><button className="button button-light" onClick={() => {setEditName(profile.display_name);setEditBio(profile.bio || '');setProfileOpen(true)}}><Settings size={16}/> Profil bearbeiten</button></div>}
  </div>
}

function Avatar({profile}:{profile:Profile}) { return profile.avatar_url ? <img className="avatar" src={profile.avatar_url} alt=""/> : <span className="avatar avatar-fallback">{initials(profile.display_name || profile.username)}</span> }
function Modal({children,onClose}:{children:ReactNode;onClose:()=>void}) { return <div className="modal-backdrop" onMouseDown={e => {if(e.target === e.currentTarget) onClose()}}><section className="modal"><button className="modal-close icon-button" onClick={onClose} aria-label="Schließen"><X size={19}/></button>{children}</section></div> }
function SetupScreen() { return <div className="setup-page"><div className="setup-card"><span className="brand-mark"><Aperture size={25}/></span><div className="eyebrow">FAST BEREIT</div><h1>FotoKreis braucht noch seine Verbindung.</h1><p>Die Anwendung ist eingerichtet. Verbinde jetzt dein Supabase-Projekt, damit echte Konten, Uploads und Beiträge gespeichert werden können.</p><ol><li>Erstelle ein Projekt bei <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Supabase</a>.</li><li>Führe <code>supabase/schema.sql</code> im SQL Editor aus.</li><li>Trage URL und Anon-Key in eine lokale <code>.env</code>-Datei ein (siehe <code>.env.example</code>).</li><li>Starte die Anwendung mit <code>npm install</code> und <code>npm run dev</code>.</li></ol><div className="setup-foot"><Shield size={17}/> Zugangsdaten gehören in Umgebungsvariablen, niemals ins Repository.</div></div></div> }