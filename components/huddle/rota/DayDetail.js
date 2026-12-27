'use client';
// One day in full: each session's site, duty and slot counts, the buddy
// cover held that day, and the note for the day with its editor.
import { Chip } from '@/components/ui/slate';
import { personName, siteChipStyle } from './helpers';

function SessionTile({ label, sess, slots, siteCol }) {
  const mine = sess?.isMeDuty ? 'duty' : sess?.isMeSupport ? 'support' : null;
  return (
    <div className="sl-in" style={{ padding: '9px 12px', flex: '1 1 200px', lineHeight: 1.4 }}>
      <div className="sl-sb">
        <span className="sl-k">{label}</span>
        {mine === 'duty' && <Chip tone="tight">Duty doctor</Chip>}
        {mine === 'support' && <Chip tone="over">Duty support</Chip>}
      </div>
      {sess?.myIn ? (
        <>
          <div style={{ marginTop: 5 }}>
            <span style={{ borderRadius: 5, padding: '2px 7px', fontSize: 14, fontWeight: 600, ...siteChipStyle(sess.myLoc ? siteCol(sess.myLoc) : null) }}>{sess.myLoc || 'In'}</span>
          </div>
          <div className="sl-d" style={{ fontSize: 13, marginTop: 5 }}>
            {slots && slots.total > 0 && <div>{slots.total} slots: {slots.booked} booked, {slots.available} free{slots.embargoed > 0 ? `, ${slots.embargoed} embargoed` : ''}</div>}
            {sess.dutyDoc && !sess.isMeDuty && <div>Duty doctor: {personName(sess.dutyDoc)}</div>}
            {sess.support && !sess.isMeSupport && <div>Duty support: {personName(sess.support)}</div>}
          </div>
        </>
      ) : (
        <div className="sl-d" style={{ marginTop: 5 }}>Not in</div>
      )}
    </div>
  );
}

export default function DayDetail({ day, dd, detail, siteCol, note, canEditNotes, editing, noteDraft, setNoteDraft, onEdit, onSave, onCancel, onClose }) {
  const title = day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
  return (
    <div data-rota-day={day.isoKey} role="region" aria-label={title} style={{ borderTop: '1px solid var(--sl-line)', padding: '10px 20px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sl-sb">
        <h3 className="sl-h" style={{ margin: 0, fontSize: 16, fontWeight: 500, color: 'var(--g-text-max)' }}>{title}</h3>
        <button type="button" className="sl-link inline-flex items-center min-h-[44px] md:min-h-[32px]" onClick={onClose}>Close</button>
      </div>

      {dd?.isBH ? (
        <span className="sl-d">Bank holiday.</span>
      ) : !dd ? (
        <span className="sl-d">No EMIS data has been uploaded for this day.</span>
      ) : (
        <>
          {dd.absence && <span><Chip tone="tight">Absence recorded: {dd.absence}</Chip></span>}
          {detail ? (
            <div className="flex flex-wrap" style={{ gap: 8 }}>
              <SessionTile label="Morning" sess={detail.am} slots={dd.amSlots} siteCol={siteCol} />
              <SessionTile label="Afternoon" sess={detail.pm} slots={dd.pmSlots} siteCol={siteCol} />
            </div>
          ) : (
            <span className="sl-d">No session detail for this day.</span>
          )}
          {dd.covers.length > 0 && (
            <div className="sl-d" style={{ fontSize: 13, lineHeight: 1.5 }}>
              Covering: {dd.covers.map((c, i) => <span key={i}>{i > 0 && ', '}<span style={{ color: 'var(--g-text-hi)' }}>{personName(c)}</span> ({c.coverType === 'fileAction' ? 'file and action' : 'view only'})</span>)}
            </div>
          )}
        </>
      )}

      {/* The note for the day */}
      <div>
        <div className="sl-k" style={{ marginBottom: 6 }}>Note</div>
        {!canEditNotes ? (
          <div className="sl-in sl-d" style={{ padding: '10px 12px', fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{note || 'No note for this day. Notes can be added by the person themselves or a practice admin.'}</div>
        ) : editing ? (
          <div>
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(noteDraft); }
              }}
              placeholder="A note for this day"
              aria-label={`Note for ${title}`}
              autoFocus
              rows={3}
              className="w-full resize-y"
              style={{ display: 'block', background: 'var(--g-tile)', border: '1px solid var(--sl-btn-bd)', borderRadius: 10, color: 'var(--g-text-hi)', minHeight: 72, padding: '10px 12px', fontSize: 14, lineHeight: 1.5 }}
            />
            <div className="flex flex-wrap items-center" style={{ gap: 8, marginTop: 8 }}>
              <button type="button" className="sl-btn sl-btn-sm sl-btn-primary min-h-[44px] md:min-h-[36px]" onClick={() => onSave(noteDraft)} disabled={noteDraft.trim() === (note || '')}>Save note</button>
              <button type="button" className="sl-btn sl-btn-sm min-h-[44px] md:min-h-[36px]" onClick={onCancel}>Cancel</button>
              {note && <button type="button" className="sl-btn sl-btn-sm min-h-[44px] md:min-h-[36px]" onClick={() => onSave('')} style={{ marginLeft: 'auto', color: 'var(--sl-short-fg)' }}>Delete note</button>}
            </div>
          </div>
        ) : (
          <button type="button" onClick={onEdit} className="sl-in w-full text-left" aria-label={note ? `Edit the note for ${title}: ${note}` : `Add a note for ${title}`} style={{ padding: '10px 12px', minHeight: 44, cursor: 'pointer', fontSize: 14, lineHeight: 1.5, overflowWrap: 'anywhere', color: note ? 'var(--g-text-hi)' : 'var(--g-text-mid)' }}>
            {note || 'Add a note'}
          </button>
        )}
      </div>
    </div>
  );
}
