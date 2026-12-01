import { useState } from 'react'
import { placeInYear, sameYear } from '../utils.js'
import { useI18n } from '../i18n.jsx'
import { useDragReorder } from './useDragReorder.js'

const gripIcon = (
  <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden><g fill="currentColor"><circle cx="2" cy="2" r="1.5" /><circle cx="8" cy="2" r="1.5" /><circle cx="2" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="2" cy="14" r="1.5" /><circle cx="8" cy="14" r="1.5" /></g></svg>
)

// Grade de obras. Com `reorderable` (lista ordenada por lançamento), dá pra arrastar pela alça:
// - solto ao lado de uma obra do mesmo ano → só reordena dentro do ano;
// - solto entre obras de outro ano → aviso pra cancelar ou mudar o ano de lançamento.
export default function FilmGrid({ items, allEntries, reorderable, renderCard, onPatch }) {
  const { t } = useI18n()
  const [pending, setPending] = useState(null) // { entry, prevId, nextId, years }
  const ids = items.map((f) => f.id)
  const byId = Object.fromEntries(items.map((f) => [f.id, f]))

  const onDrop = (id, order) => {
    if (order.join() === ids.join()) return
    const i = order.indexOf(id)
    const entry = byId[id]
    const prev = byId[order[i - 1]]
    const next = byId[order[i + 1]]
    const year = entry.releaseYear ?? null
    if ((prev && sameYear(prev.releaseYear, year)) || (next && sameYear(next.releaseYear, year))) {
      onPatch(placeInYear(allEntries, entry, year, prev?.id, next?.id))
      return
    }
    // temporada sem ano próprio herda o da série, então "sem ano" não vale pra ela
    const years = [...new Set([prev, next].filter(Boolean).map((e) => e.releaseYear ?? null))]
      .filter((y) => !(y === null && entry.seasonOf))
    setPending({ entry, prevId: prev?.id, nextId: next?.id, years })
  }

  const { drag, order, startDrag, cardRef, gridRef } = useDragReorder(ids, onDrop)
  const yearLabel = (y) => (y == null ? t('reorder_no_year') : String(y))

  const confirm = (y) => {
    onPatch(placeInYear(allEntries, pending.entry, y, pending.prevId, pending.nextId))
    setPending(null)
  }

  return (
    <>
      <div className="film-grid" ref={gridRef}>
        {order.map((id) => {
          const f = byId[id]
          if (!f) return null
          return (
            <div key={id} ref={cardRef(id)} className={`film-card-wrap ${drag?.id === id ? 'drag-placeholder' : ''}`}>
              {reorderable && items.length > 1 && (
                <span className="drag-handle" title={t('drag_hint')} aria-label={t('drag_hint')} onPointerDown={(e) => startDrag(e, id)}>
                  {gripIcon}
                </span>
              )}
              {renderCard(f)}
            </div>
          )
        })}
      </div>

      {drag && byId[drag.id] && (
        <div className="film-card-wrap drag-ghost" style={{ width: drag.w, left: drag.x - drag.offX, top: drag.y - drag.offY }} aria-hidden>
          <span className="drag-handle">{gripIcon}</span>
          {renderCard(byId[drag.id])}
        </div>
      )}

      {pending && (
        <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setPending(null)}>
          <div className="card modal stack" role="dialog" aria-modal="true">
            <h3>{t('reorder_warn_title')}</h3>
            <p className="small">
              {t('reorder_warn_text', {
                title: pending.entry.title || t('unnamed'),
                year: yearLabel(pending.entry.releaseYear),
                near: pending.years.map(yearLabel).join(' / '),
              })}
            </p>
            {pending.years.map((y) => (
              <button key={String(y)} className="btn primary" onClick={() => confirm(y)}>
                {y == null ? t('reorder_clear_year') : t('reorder_set_year', { y })}
              </button>
            ))}
            <button className="btn" onClick={() => setPending(null)}>{t('cancel')}</button>
          </div>
        </div>
      )}
    </>
  )
}
