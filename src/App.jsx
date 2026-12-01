import { useEffect, useMemo, useRef, useState } from 'react'
import { applyEntryPatches, buildBackup, downloadJSON, formatMoney, mergeById, normalizeFilm, parseBackup, useLocalStorage } from './utils.js'
import { I18nContext, LANGS, translate } from './i18n.jsx'
import FilmList from './components/FilmList.jsx'
import FilmEditor from './components/FilmEditor.jsx'
import UniverseManager from './components/UniverseManager.jsx'
import UniverseDetail from './components/UniverseDetail.jsx'
import { SyncStatus, SyncErrorBanner, PasswordModal } from './components/Sync.jsx'
import { useCloudSync } from './useCloudSync.js'
import { UndoProvider, UndoToast, useUndoState } from './undo.jsx'

// Rotas por hash: #/films, #/universes, #/film/:id, #/universe/:id
const parseHash = () => {
  const [, page = 'films', id, tab] = window.location.hash.replace(/^#/, '').split('/')
  return { page, id, tab }
}

export default function App() {
  const [universes, setUniverses] = useLocalStorage('cinesim:universes', [])
  const [films, setFilms] = useLocalStorage('cinesim:films', [])
  const [lang, setLang] = useLocalStorage('cinesim:lang', 'en')
  const [theme, setTheme] = useLocalStorage('cinesim:theme', 'dark')
  const [route, setRoute] = useState(parseHash)
  const [depth, setDepth] = useState(0) // navegações feitas dentro do app (pro botão voltar)

  const fileRef = useRef(null)
  const sync = useCloudSync({ universes, films, setUniverses, setFilms })
  const [showPassword, setShowPassword] = useState(false)

  // Migração: garante que filmes salvos antes tenham os campos novos
  useEffect(() => { setFilms((prev) => prev.map(normalizeFilm)) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  useEffect(() => {
    const onHash = () => { setRoute(parseHash()); window.scrollTo({ top: 0 }) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const i18n = useMemo(
    () => ({ lang, t: (key, vars) => translate(lang, key, vars), money: (v) => formatMoney(v, lang) }),
    [lang]
  )
  const { t } = i18n

  const exportData = () => {
    const date = new Date().toISOString().slice(0, 10)
    downloadJSON(buildBackup(universes, films), `cinesim-backup-${date}.json`)
  }

  const importData = async (file) => {
    if (!file) return
    const data = parseBackup(await file.text())
    fileRef.current.value = ''
    if (!data) { alert(t('import_invalid')); return }
    const counts = { films: data.films.length, universes: data.universes.length }
    if (window.confirm(t('import_mode', counts))) {
      setUniverses((prev) => mergeById(prev, data.universes))
      setFilms((prev) => mergeById(prev, data.films))
    } else if (window.confirm(t('import_replace'))) {
      setUniverses(data.universes)
      setFilms(data.films)
    } else return
    alert(t('import_done', counts))
  }

  const go = (path) => { setDepth((d) => d + 1); window.location.hash = path }
  const back = (fallback) => {
    if (depth > 0) { setDepth((d) => d - 1); window.history.back() }
    else window.location.hash = fallback
  }

  const updateFilm = (id, patch) =>
    setFilms((prev) =>
      prev.map((f) => (f.id === id ? (typeof patch === 'function' ? patch(f) : { ...f, ...patch }) : f))
    )
  // Reordenação/ano vindos do arrasto na lista (filmes, séries e temporadas)
  const patchEntries = (patches) => setFilms((prev) => applyEntryPatches(prev, patches))
  const createFilm = (film) => { setFilms((prev) => [film, ...prev]); go(`/film/${film.id}`) }
  const { toast, showUndo, undo, dismiss } = useUndoState()

  // Reinsere um item na mesma posição (se ainda não tiver voltado)
  const reinsert = (list, item, index) =>
    list.some((x) => x.id === item.id) ? list : [...list.slice(0, index), item, ...list.slice(index)]

  const deleteFilm = (id) => {
    const index = films.findIndex((f) => f.id === id)
    const removed = films[index]
    setFilms((prev) => prev.filter((f) => f.id !== id))
    window.location.hash = '/films'
    if (removed) {
      showUndo(t('undo_deleted', { name: removed.title || t('unnamed') }), () => {
        setFilms((prev) => reinsert(prev, removed, index))
        window.location.hash = `/film/${id}`
      })
    }
  }

  const updateUniverse = (id, patch) => setUniverses((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)))
  const deleteUniverse = (id) => {
    const index = universes.findIndex((u) => u.id === id)
    const removed = universes[index]
    const linked = films.filter((f) => f.universeId === id).map((f) => f.id)
    setUniverses((prev) => prev.filter((u) => u.id !== id))
    setFilms((prev) => prev.map((f) => (f.universeId === id ? { ...f, universeId: null } : f)))
    window.location.hash = '/universes'
    if (removed) {
      showUndo(t('undo_deleted', { name: removed.name || t('unnamed') }), () => {
        setUniverses((prev) => reinsert(prev, removed, index))
        // devolve os filmes/séries pro universo (se não foram colocados em outro nesse meio-tempo)
        setFilms((prev) => prev.map((f) => (linked.includes(f.id) && !f.universeId ? { ...f, universeId: id } : f)))
        window.location.hash = `/universe/${id}`
      })
    }
  }

  const film = route.page === 'film' && films.find((f) => f.id === route.id)
  const universe = route.page === 'universe' && universes.find((u) => u.id === route.id)
  const homeTab = route.page === 'universes' ? 'universes' : 'films'
  const isHome = route.page === 'films' || route.page === 'universes' || !route.page

  let page
  if (film) {
    page = (
      <FilmEditor
        key={film.id}
        film={film}
        films={films}
        universes={universes}
        onChange={(patch) => updateFilm(film.id, patch)}
        onDelete={() => deleteFilm(film.id)}
        onBack={() => back('/films')}
        onOpenUniverse={(id) => go(`/universe/${id}`)}
        initialTab={route.tab}
      />
    )
  } else if (universe) {
    page = (
      <UniverseDetail
        key={universe.id}
        universe={universe}
        films={films}
        onChange={(patch) => updateUniverse(universe.id, patch)}
        onDelete={() => deleteUniverse(universe.id)}
        onBack={() => back('/universes')}
        onOpenFilm={(id, tab) => go(`/film/${id}${tab ? `/${tab}` : ''}`)}
        onCreateFilm={createFilm}
        onUpdateFilm={updateFilm}
        onPatchEntries={patchEntries}
      />
    )
  } else if (isHome) {
    page = (
      <>
        <div className="segmented-wrap">
          <div className="segmented" role="tablist">
            <span className={`segmented-thumb ${homeTab === 'universes' ? 'right' : ''}`} aria-hidden />
            <button role="tab" aria-selected={homeTab === 'films'} className={homeTab === 'films' ? 'active' : ''} onClick={() => (window.location.hash = '/films')}>
              {t('nav_films')} <span className="count">{films.length}</span>
            </button>
            <button role="tab" aria-selected={homeTab === 'universes'} className={homeTab === 'universes' ? 'active' : ''} onClick={() => (window.location.hash = '/universes')}>
              {t('nav_universes')} <span className="count">{universes.length}</span>
            </button>
          </div>
        </div>
        {homeTab === 'films' ? (
          <FilmList films={films} universes={universes} onCreate={createFilm} onPatchEntries={patchEntries} onOpen={(id, tab) => go(`/film/${id}${tab ? `/${tab}` : ''}`)} />
        ) : (
          <UniverseManager universes={universes} films={films} setUniverses={setUniverses} onOpen={(id) => go(`/universe/${id}`)} />
        )}
      </>
    )
  } else {
    page = (
      <div className="empty">
        <p>{t('not_found')}</p>
        <button className="link" onClick={() => (window.location.hash = '/films')}>{t('back_generic')}</button>
      </div>
    )
  }

  return (
    <I18nContext.Provider value={i18n}>
      <UndoProvider value={showUndo}>
      <div className="app">
        <header className="topbar">
          <button className="logo" onClick={() => (window.location.hash = '/films')}>
            CINE<span>SIM</span>
          </button>
          <nav>
            <SyncStatus status={sync.status} detail={sync.errorDetail} onClick={() => (sync.status === 'locked' ? setShowPassword(true) : sync.retry())} />
            <button className="btn small" onClick={exportData} title={t('export_title')}>⬇ {t('export')}</button>
            <button className="btn small" onClick={() => fileRef.current.click()} title={t('import_title')}>⬆ {t('import')}</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => importData(e.target.files[0])} />
            <div className="lang-switch" role="group" aria-label="Language">
              {Object.entries(LANGS).map(([code, label]) => (
                <button key={code} className={lang === code ? 'active' : ''} onClick={() => setLang(code)}>{label}</button>
              ))}
            </div>
            <button
              className="theme-toggle"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? t('theme_light') : t('theme_dark')}
              aria-label={theme === 'dark' ? t('theme_light') : t('theme_dark')}
            >
              {theme === 'dark' ? '☀' : '☾'}
            </button>
          </nav>
        </header>

        <SyncErrorBanner status={sync.status} detail={sync.errorDetail} onRetry={sync.retry} />
        <main className="content">{page}</main>

        {(sync.status === 'locked' || showPassword) && sync.status !== 'saved' && sync.status !== 'local' && (
          <PasswordModal
            error={sync.authError}
            onSubmit={async (pw) => { await sync.unlock(pw); setShowPassword(false) }}
            onOffline={() => { sync.goOffline(); setShowPassword(false) }}
          />
        )}

        <footer className="footer">
          <span>{t('footer_data')} <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">TMDB</a>.</span>
          <span>{t('footer_notice')}</span>
        </footer>
      </div>
        <UndoToast toast={toast} onUndo={undo} onDismiss={dismiss} />
      </UndoProvider>
    </I18nContext.Provider>
  )
}
