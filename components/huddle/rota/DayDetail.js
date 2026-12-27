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
  const title = day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div data-rota-day={day.isoKey} style={{ borderTop: '1px solid var(--sl-line)', padding: '10px 16px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="sl-sb">
        <b style={{ color: 'var(--g-text-max)' }}>{title}</b>
        <button type="button" className="sl-link" onClick={onClose} style={{ minHeight: 32 }}>Close</button>
      </div>

      {dd?.isBH ? (
        <span className="sl-d">Bank holiday.</span>
      ) : !dd ? (
        <span className="sl-d">No EMIS data has been uploaded for this day.</span>
      ) : (
        <>
          {dd.absence && <span style={{ color: 'var(--sl-tight-fg)', fontSize: 13 }}>Absence recorded: {dd.absence}</span>}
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
      <div className="sl-in" style={{ padding: '8px 12px' }}>
        {!canEditNotes ? (
          <span className="sl-d" style={{ fontSize: 13, fontStyle: 'italic' }}>{note || 'No note'}</span>
        ) : editing ? (
          <div>
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Note for this day..."
              aria-label={`Note for ${title}`}
              autoFocus
              className="w-full resize-none focus:outline-none"
              style={{ background: 'var(--g-panel)', border: '1px solid var(--sl-btn-bd)', borderRadius: 8, color: 'var(--g-text-hi)', minHeight: 64, padding: 8, fontSize: 14 }}
            />
            <div className="flex flex-wrap items-center" style={{ gap: 8, marginTop: 6 }}>
              <button type="button" className="sl-btn sl-btn-sm sl-btn-primary" onClick={() => onSave(noteDraft)}>Save</button>
              <button type="button" className="sl-btn sl-btn-sm" onClick={onCancel}>Cancel</button>
              {note && <button type="button" className="sl-link" onClick={() => onSave('')} style={{ marginLeft: 'auto', color: 'var(--sl-short-fg)', minHeight: 34 }}>Delete</button>}
            </div>
          </div>
        ) : (
          <button type="button" onClick={onEdit} className="w-full text-left" style={{ background: 'none', border: 0, padding: 0, minHeight: 28, cursor: 'pointer', fontSize: 13, color: 'var(--g-text-mid)', fontStyle: note ? 'italic' : 'normal' }}>
            {note || 'Add a note...'}
          </button>
        )}
      </div>
    </div>
  );
}
