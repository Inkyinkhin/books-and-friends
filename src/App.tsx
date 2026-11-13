import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Compass,
  Heart,
  Leaf,
  Library,
  Menu,
  Plus,
  Sprout,
  Users,
  X,
} from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import AuthDialog, { type AuthMode } from './components/AuthDialog'
import SessionCard from './components/SessionCard'
import SessionDetail from './components/SessionDetail'
import MyReadingRoom from './components/MyReadingRoom'
import PublicSessions from './components/PublicSessions'
import PrivateInvitationPage from './components/PrivateInvitationPage'
import SavedSessionDetail from './components/SavedSessionDetail'
import { useMyReadingSessions } from './lib/useMyReadingSessions'
import {
  CreateDialog,
  InviteDialog,
  ProgressDialog,
} from './components/SessionDialogs'
import {
  Avatar,
  EmptyState,
  Logo,
  Modal,
  ReadingIllustration,
} from './components/ui'
import { joinSession, leaveSession, updateProgress } from './lib/model'
import { supabase } from './lib/supabase'
import { useWorkspace } from './lib/useWorkspace'
import { useOwnProfile } from './lib/useOwnProfile'

type Dialog =
  'create' | 'progress' | 'invite' | 'leave' | 'about' | AuthMode | null
type Filter = 'all' | 'reading' | 'finished'
const filterNames: Record<Filter, string> = {
  all: 'All books',
  reading: 'In progress',
  finished: 'Finished',
}

function route() {
  return window.location.hash.startsWith('#/')
    ? window.location.hash.slice(2)
    : 'home'
}
function navigate(path: string) {
  if (window.location.hash.startsWith('#/invitation/')) {
    // Leave the current invitation entry without carrying its credential onward.
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}#/${path}`,
    )
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else window.location.hash = `/${path}`
  window.scrollTo({ top: 0, behavior: 'instant' })
}

function navigateAfterSignIn() {
  // The invitation URL is the only intentional login continuation. Never save
  // its credential (or a previous account's room URL) as a general return path.
  if (!window.location.hash.startsWith('#/invitation/')) navigate('home')
}

export default function App() {
  const { sessions, update, storageWarning } = useWorkspace()
  const [path, setPath] = useState(route)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(!supabase)
  const [authError, setAuthError] = useState('')
  const mySessions = useMyReadingSessions(user?.id ?? null)
  const ownProfile = useOwnProfile(user?.id ?? null)
  const [profileVersion, setProfileVersion] = useState(0)
  const currentAccount = useRef<string | null>(null)
  currentAccount.current = user?.id ?? null
  const [mobileNav, setMobileNav] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [visibleCount, setVisibleCount] = useState(6)
  const [feedback, setFeedback] = useState('')
  const [readingRoomVersion, setReadingRoomVersion] = useState(0)
  const navigationRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!mobileNav) return
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    navigationRef.current
      ?.querySelector<HTMLButtonElement>('.mobile-nav-close')
      ?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNav(false)
      if (event.key !== 'Tab') return
      const controls = navigationRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href]',
      )
      if (!controls?.length) return
      const first = controls[0],
        last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    const handleResize = () => {
      if (window.innerWidth > 760) setMobileNav(false)
    }
    document.addEventListener('keydown', handleKey)
    window.addEventListener('resize', handleResize)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKey)
      window.removeEventListener('resize', handleResize)
      previousFocus?.focus()
    }
  }, [mobileNav])
  useEffect(() => {
    const handle = () => {
      setPath(route())
      setMobileNav(false)
      setVisibleCount(6)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    window.addEventListener('hashchange', handle)
    return () => window.removeEventListener('hashchange', handle)
  }, [])
  useEffect(() => {
    if (!supabase) return
    let active = true
    let authEventReceived = false
    let authenticatedId: string | null | undefined
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active || authEventReceived) return
        if (error)
          setAuthError(
            'Account access could not be restored. You can try signing in again.',
          )
        authenticatedId = data.session?.user.id ?? null
        setUser(data.session?.user ?? null)
        setAuthReady(true)
      })
      .catch(() => {
        if (active && !authEventReceived) {
          setAuthError('Account access is temporarily unavailable.')
          setAuthReady(true)
        }
      })
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return
      authEventReceived = true
      const nextId = session?.user.id ?? null
      if (
        (event === 'SIGNED_OUT' && route().startsWith('reading-room/')) ||
        (event === 'SIGNED_IN' &&
          authenticatedId !== undefined &&
          authenticatedId !== nextId)
      )
        navigateAfterSignIn()
      authenticatedId = nextId
      setUser(session?.user ?? null)
      setAuthReady(true)
      if (event === 'PASSWORD_RECOVERY') setDialog('recovery')
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])
  useEffect(() => {
    if (!feedback) return
    const timeout = setTimeout(() => setFeedback(''), 4500)
    return () => clearTimeout(timeout)
  }, [feedback])
  const joined = sessions.filter((session) => session.joined)
  const finished = joined.filter(
    (session) => session.completed === session.chapters,
  )
  const reading = joined.filter(
    (session) => session.completed < session.chapters,
  )
  const privateInvitation = path.startsWith('invitation/')
    ? path.slice('invitation/'.length)
    : null
  const publicExplore = path === 'explore'
  const explore = path === 'demo-explore'
  const demo = path === 'demo'
  const invitation = path.startsWith('invite/') ? path.slice(7) : undefined
  const selected = path.startsWith('room/')
    ? sessions.find(
        (session) =>
          session.id === path.slice(5) &&
          (session.visibility === 'public' || session.joined),
      )
    : invitation
      ? sessions.find((session) => session.invitation === invitation)
      : undefined
  const isDetail = path.startsWith('room/') || path.startsWith('invite/')
  const isSavedDetail = path.startsWith('reading-room/')
  const savedSessionId = isSavedDetail ? path.slice('reading-room/'.length) : ''
  const showingDemo = demo || explore || isDetail
  const publicSessions = sessions
    .filter((session) => session.visibility === 'public')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const filtered = explore
    ? publicSessions
    : filter === 'finished'
      ? finished
      : filter === 'reading'
        ? reading
        : joined
  const displayName = String(
    ownProfile.profile?.displayName ??
      user?.user_metadata.display_name ??
      'Reader',
  )
  function closeDialog() {
    setDialog(null)
  }
  function changePage(page: string) {
    navigate(page)
    setMobileNav(false)
  }
  function join() {
    if (!selected) return
    try {
      update(selected.id, (current) => joinSession(current, invitation))
      navigate(`room/${selected.id}`)
      setFeedback('You’re in. Make yourself at home.')
    } catch (cause) {
      setFeedback(
        cause instanceof Error
          ? cause.message
          : 'This session could not be joined.',
      )
    }
  }
  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
      >
        Skip to content
      </a>
      <aside
        ref={navigationRef}
        id="app-navigation"
        aria-label="Reading room navigation"
        className={`app-sidebar ${mobileNav ? 'mobile-open' : ''}`}
      >
        <button
          className="brand-button"
          aria-label="Books and Friends home"
          onClick={() => changePage('home')}
        >
          <Logo />
        </button>
        <button
          className="mobile-nav-close icon-button"
          aria-label="Close navigation"
          onClick={() => setMobileNav(false)}
        >
          <X size={21} />
        </button>
        <div className="sidebar-navigation">
          <span className="nav-label">YOUR LITTLE CORNER</span>
          <nav aria-label="Main navigation">
            <button
              className={!showingDemo && !publicExplore ? 'active' : ''}
              aria-current={!showingDemo && !publicExplore ? 'page' : undefined}
              onClick={() => changePage('home')}
            >
              <Library size={18} strokeWidth={1.7} />
              My reading room
              <span className="nav-count">
                {mySessions.status === 'loading'
                  ? '…'
                  : mySessions.sessions.length}
              </span>
            </button>
            <button
              className={publicExplore ? 'active' : ''}
              aria-current={publicExplore ? 'page' : undefined}
              onClick={() => changePage('explore')}
            >
              <Compass size={18} strokeWidth={1.7} />
              Explore sessions
              <ArrowUpRight className="nav-arrow" size={14} />
            </button>
          </nav>
          <nav aria-label="Demo navigation">
            <button
              className={showingDemo ? 'active' : ''}
              aria-current={showingDemo ? 'page' : undefined}
              onClick={() => changePage('demo')}
            >
              <BookOpen size={18} strokeWidth={1.7} />
              Demo library
            </button>
          </nav>
          <div className="sidebar-invitation">
            <span className="mini-sprout">
              <Sprout size={23} strokeWidth={1.3} />
            </span>
            <h3>A story starts with you.</h3>
            <p>Pick a book. Gather your people. Turn the first page.</p>
            <button
              className="text-button"
              onClick={() => {
                setMobileNav(false)
                setDialog('create')
              }}
            >
              Start a session
              <Plus size={14} />
            </button>
          </div>
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-quote">
            <span>“</span>
            <p>
              Happiness is only real
              <br />
              when shared.
            </p>
            <span className="quote-caption">ESPECIALLY THE BOOKISH KIND.</span>
          </div>
          <button
            className="sidebar-about"
            onClick={() => {
              setMobileNav(false)
              setDialog('about')
            }}
          >
            <Heart size={14} />A place for book people
            <ArrowUpRight size={13} />
          </button>
        </div>
      </aside>
      {mobileNav && (
        <div className="nav-backdrop" onClick={() => setMobileNav(false)} />
      )}
      <div className="app-main" inert={mobileNav}>
        <header className="topbar">
          <div className="topbar-location">
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              aria-controls="app-navigation"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(true)}
            >
              <Menu size={22} />
            </button>
            <span className="topbar-flower">
              <Leaf size={17} strokeWidth={1.5} />
            </span>
            <span>A good day for a good book.</span>
          </div>
          <div className="topbar-actions">
            <span className="preview-badge">
              <span />
              {showingDemo
                ? 'DEMO LIBRARY'
                : publicExplore
                  ? 'PUBLIC READING CIRCLES'
                  : 'YOUR READING ROOM'}
            </span>
            <button
              className="account-button"
              disabled={!authReady}
              onClick={() => {
                setAuthError('')
                setDialog(user ? 'account' : 'signin')
              }}
            >
              <Avatar name={user ? displayName : 'Reader'} small />
              <span>
                {authReady ? (user ? displayName : 'Sign in') : 'Connecting…'}
              </span>
              <ArrowUpRight size={13} />
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          {privateInvitation !== null ? (
            <PrivateInvitationPage
              key={`${user?.id ?? 'signed-out'}:${privateInvitation}`}
              token={privateInvitation}
              userId={user?.id ?? null}
              authReady={authReady}
              onSignIn={() => setDialog('signin')}
              onBack={() => navigate('home')}
              onJoined={(id) => {
                mySessions.refresh()
                setReadingRoomVersion((value) => value + 1)
                navigate(`reading-room/${id}`)
                setFeedback('You’re in. Your private reading room is ready.')
              }}
            />
          ) : isSavedDetail ? (
            <SavedSessionDetail
              currentProfile={ownProfile.profile}
              sessionId={savedSessionId}
              userId={user?.id ?? null}
              authReady={authReady}
              onBack={() => navigate('home')}
              onSignIn={() => setDialog('signin')}
              onProgressSaved={mySessions.refresh}
              onDiscussionChanged={mySessions.refresh}
              onLeft={() => {
                mySessions.refresh()
                navigate('home')
                setFeedback(
                  'You’ve left the session. Your progress is saved for when you rejoin.',
                )
              }}
            />
          ) : isDetail ? (
            selected ? (
              <SessionDetail
                key={selected.id}
                session={selected}
                invitation={invitation}
                onBack={() => navigate('demo')}
                onProgress={() => setDialog('progress')}
                onInvite={() => setDialog('invite')}
                onLeave={() => setDialog('leave')}
                onJoin={join}
                onUpdate={(mutate) => update(selected.id, mutate)}
                onFeedback={setFeedback}
              />
            ) : (
              <EmptyState
                title="This reading room isn’t available."
                action={
                  <button
                    className="button primary"
                    onClick={() => navigate('home')}
                  >
                    Back to my reading room
                    <ArrowRight size={15} />
                  </button>
                }
              >
                The invitation may be invalid, or this session may not be saved
                in this browser’s preview.
              </EmptyState>
            )
          ) : (
            <>
              <section className="welcome-hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <span className="eyebrow-line" />
                    {explore || publicExplore
                      ? 'THERE’S ALWAYS ANOTHER GOOD STORY'
                      : demo
                        ? 'DEMO LIBRARY · SAVED ON THIS DEVICE'
                        : 'A LITTLE READING. A LITTLE CONNECTION.'}
                  </span>
                  <h1>
                    {explore || publicExplore ? (
                      <>
                        Your next read.
                        <br />
                        <em>Your kind of people.</em>
                      </>
                    ) : (
                      <>
                        Good books.
                        <br />
                        <em>Better company.</em>
                      </>
                    )}
                  </h1>
                  <p>
                    {explore || publicExplore
                      ? publicExplore
                        ? 'Find a public reading circle, share a good book, and read at your own pace.'
                        : 'Try example reading sessions in the demo library. These books are saved only on this device.'
                      : 'A place to turn pages, share thoughts, and find a little more connection in every chapter.'}
                  </p>
                  <div className="hero-footnote">
                    <span className="hero-heart">
                      <Heart size={13} />
                    </span>
                    For the love of stories, and the people in them.
                  </div>
                </div>
                <ReadingIllustration />
              </section>
              {publicExplore ? (
                <PublicSessions
                  key={`${user?.id ?? 'signed-out'}:${profileVersion}`}
                  userId={user?.id ?? null}
                  authReady={authReady}
                  onSignIn={() => setDialog('signin')}
                  onCreate={() => setDialog('create')}
                  onJoined={(id) => {
                    mySessions.refresh()
                    setReadingRoomVersion((value) => value + 1)
                    navigate(`reading-room/${id}`)
                    setFeedback(
                      'Your reading room is ready. Make yourself at home.',
                    )
                  }}
                />
              ) : !showingDemo ? (
                <MyReadingRoom
                  key={user?.id ?? 'signed-out'}
                  resetVersion={readingRoomVersion}
                  state={mySessions}
                  authReady={authReady}
                  onRefresh={mySessions.refresh}
                  onCreate={() => setDialog('create')}
                  onSignIn={() => setDialog('signin')}
                />
              ) : (
                <section
                  className="library-section"
                  aria-labelledby="library-heading"
                >
                  <div className="section-heading">
                    <div>
                      <span className="eyebrow">
                        {explore || publicExplore
                          ? 'FIND YOUR NEXT CHAPTER'
                          : 'PICK UP WHERE YOU LEFT OFF'}
                      </span>
                      <h2 id="library-heading">
                        {explore || publicExplore
                          ? 'Explore demo sessions'
                          : 'Demo reading room'}
                        <span className="section-count">
                          {explore ? publicSessions.length : joined.length}
                        </span>
                      </h2>
                    </div>
                    <button
                      className="button primary"
                      onClick={() => setDialog('create')}
                    >
                      <Plus size={17} />
                      Create session
                    </button>
                  </div>
                  {!explore ? (
                    <div className="library-toolbar">
                      <div
                        className="filter-tabs"
                        role="group"
                        aria-label="Filter my sessions"
                      >
                        {(['all', 'reading', 'finished'] as const).map(
                          (value) => (
                            <button
                              key={value}
                              aria-pressed={filter === value}
                              className={filter === value ? 'selected' : ''}
                              onClick={() => {
                                setFilter(value)
                                setVisibleCount(6)
                              }}
                            >
                              {filterNames[value]}
                              <span>
                                {value === 'all'
                                  ? joined.length
                                  : value === 'reading'
                                    ? reading.length
                                    : finished.length}
                              </span>
                            </button>
                          ),
                        )}
                      </div>
                      <span className="reading-note">
                        <BookOpen size={14} />
                        Every chapter counts.
                      </span>
                    </div>
                  ) : (
                    <div className="explore-toolbar">
                      <span>
                        <Users size={15} />
                        Example sessions · Saved only on this device.
                      </span>
                      <span>Newest first</span>
                    </div>
                  )}
                  {filtered.length ? (
                    <div className="session-grid">
                      {filtered.slice(0, visibleCount).map((session) => (
                        <SessionCard
                          key={session.id}
                          session={session}
                          discover={explore}
                          onOpen={() => navigate(`room/${session.id}`)}
                        />
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      title={
                        filter === 'finished'
                          ? 'The last page is still ahead.'
                          : 'A new chapter is waiting.'
                      }
                      action={
                        <button
                          className="button secondary"
                          onClick={() => navigate('demo-explore')}
                        >
                          Find a reading session
                          <ArrowRight size={15} />
                        </button>
                      }
                    >
                      {filter === 'finished'
                        ? 'Finished books will find their home here. Keep reading at your own pace.'
                        : 'Start a session or find a book to read with new friends.'}
                    </EmptyState>
                  )}
                  {filtered.length > visibleCount && (
                    <button
                      className="button secondary load-more"
                      onClick={() => setVisibleCount((count) => count + 6)}
                    >
                      Show more sessions
                      <Plus size={15} />
                    </button>
                  )}
                </section>
              )}
              {demo && (
                <section className="community-banner">
                  <span className="community-icon">
                    <Users size={23} strokeWidth={1.4} />
                  </span>
                  <div>
                    <h3>There’s a whole shelf of possibilities.</h3>
                    <p>
                      Find a new book, a fresh perspective, and a few kindred
                      spirits.
                    </p>
                  </div>
                  <button
                    className="text-button"
                    onClick={() => navigate('demo-explore')}
                  >
                    Explore demo sessions
                    <ArrowRight size={16} />
                  </button>
                </section>
              )}
            </>
          )}
          {showingDemo && storageWarning && (
            <p className="storage-warning" role="alert">
              {storageWarning}
            </p>
          )}
          {authError && (
            <p className="storage-warning" role="alert">
              {authError}
            </p>
          )}
          <footer className="page-footer">
            <span>
              Made for the moments between pages.
              <Heart size={12} />
            </span>
            <span>
              <span>
                {showingDemo
                  ? 'Demo reading room · Changes saved on this device'
                  : 'Your reading sessions · From your Supabase account'}
              </span>
              <a
                className="cover-credit"
                href="https://openlibrary.org/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Book covers via Open Library
              </a>
            </span>
          </footer>
        </main>
      </div>
      {feedback && (
        <div className="feedback-toast" role="status">
          <Check size={16} />
          <span>{feedback}</span>
          <button
            className="icon-button"
            aria-label="Dismiss message"
            onClick={() => setFeedback('')}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {dialog === 'create' && (
        <CreateDialog
          key={user?.id ?? 'signed-out'}
          onClose={closeDialog}
          onSaved={(session) => {
            setReadingRoomVersion((value) => value + 1)
            mySessions.refresh()
            navigate(
              session.visibility === 'private'
                ? `reading-room/${session.id}`
                : 'home',
            )
          }}
        />
      )}
      {dialog === 'progress' && selected?.joined && (
        <ProgressDialog
          session={selected}
          onClose={closeDialog}
          onSave={(completed) => {
            try {
              update(selected.id, (current) =>
                updateProgress(current, completed),
              )
              closeDialog()
              setFeedback(
                'Your bookmark has been moved. Keep going at your own pace.',
              )
            } catch (cause) {
              setFeedback(
                cause instanceof Error
                  ? cause.message
                  : 'Progress could not be saved.',
              )
            }
          }}
        />
      )}
      {dialog === 'invite' && selected?.joined && (
        <InviteDialog session={selected} onClose={closeDialog} />
      )}
      {dialog === 'leave' && selected?.joined && (
        <Modal
          title="Close this chapter for now?"
          subtitle="Your comments and reactions will stay. Your progress will be here if you rejoin."
          onClose={closeDialog}
        >
          <p className="helper">
            {selected.visibility === 'private'
              ? 'Keep your invitation link: you’ll need it to rejoin this private session.'
              : 'You can find this public session again in Explore.'}
          </p>
          <div className="modal-actions">
            <button className="button secondary" onClick={closeDialog}>
              Stay a little longer
            </button>
            <button
              className="button danger"
              onClick={() => {
                update(selected.id, leaveSession)
                closeDialog()
                navigate('demo')
                setFeedback(
                  'You’ve left the session. There’s always another good book.',
                )
              }}
            >
              Leave session
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'about' && (
        <Modal
          title="For the book people."
          subtitle="The ones who underline a sentence and wish someone else could read it too."
          onClose={closeDialog}
        >
          <div className="about-content">
            <BookOpen size={35} strokeWidth={1.2} />
            <p>
              Books & Friends is a small place for shared stories. Choose one
              book, read at your own pace, and let the conversation unfold.
            </p>
            <p>
              My reading room and session creation use your Supabase account.
              The separate demo library keeps sample reading activities on this
              device. Saved progress and public membership use Supabase; private
              invitations and discussions use Supabase too.
            </p>
            <button
              className="button primary full-width"
              onClick={() => setDialog('create')}
            >
              Start a little reading circle
              <Plus size={15} />
            </button>
          </div>
        </Modal>
      )}
      {dialog &&
        ['signin', 'signup', 'forgot', 'recovery', 'account'].includes(
          dialog,
        ) && (
          <AuthDialog
            key={
              dialog === 'account'
                ? `${dialog}:${user?.id ?? 'signed-out'}`
                : dialog
            }
            onResetPassword={() => setDialog('forgot')}
            onAuthenticated={navigateAfterSignIn}
            onProfileSaved={(updatedUser, profile) => {
              if (
                currentAccount.current !== profile.id ||
                updatedUser.id !== profile.id
              )
                return
              setUser(updatedUser)
              ownProfile.recordConfirmed(profile)
              mySessions.refresh()
              setProfileVersion((value) => value + 1)
            }}
            mode={dialog as AuthMode}
            user={user}
            onClose={closeDialog}
            onFeedback={setFeedback}
          />
        )}
    </div>
  )
}
