'use client';
// The agenda or the minutes of one meeting as a document: printed (or saved
// as a PDF from the print dialog) and copied as plain text for an email.

import { useState } from 'react';
import { useToast } from '@/components/ui';
import { fmt, clock } from './overview';

const TYPE_LABELS = {
  partners: 'Partners meeting',
  practice: 'Practice meeting',
  clinical_governance: 'Clinical governance meeting',
  plt: 'Protected learning time',
  other: 'Meeting',
};
const typeOf = (meeting) => TYPE_LABELS[meeting.meeting_type] || 'Meeting';
const fmtLong = (iso) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtDue = (iso) => fmt(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const whenLine = (meeting) => `${fmtLong(meeting.meeting_date)}${meeting.start_time ? ` at ${clock(meeting.start_time)}` : ''}`;
const presentNames = (meeting) => (Array.isArray(meeting.attendees) ? meeting.attendees.filter((a) => a.present !== false).map((a) => a.name).filter(Boolean) : []);
// Actions the minutes list: everything except the cancelled ones.
const listed = (actions) => (actions || []).filter((a) => a.status !== 'cancelled');

// Build a plain-text agenda for copy-to-clipboard (email friendly).
export function buildAgendaText(meeting, items, practiceName) {
  const lines = [];
  lines.push((practiceName ? `${practiceName}: ` : '') + typeOf(meeting));
  lines.push(meeting.title);
  lines.push(whenLine(meeting));
  if (meeting.location) lines.push(meeting.location);
  lines.push('');
  lines.push('AGENDA');
  lines.push('');
  items.forEach((it, i) => {
    lines.push(`${i + 1}. ${it.title}${it.owner_name ? `  (${it.owner_name})` : ''}`);
    if (it.pre_notes) lines.push(`   ${it.pre_notes.replace(/\n/g, '\n   ')}`);
  });
  return lines.join('\n');
}

// Build a plain-text minutes document.
export function buildMinutesText(meeting, items, actions, practiceName) {
  const lines = [];
  lines.push((practiceName ? `${practiceName}: ` : '') + typeOf(meeting));
  lines.push(`MINUTES: ${meeting.title}`);
  lines.push(whenLine(meeting));
  if (meeting.location) lines.push(meeting.location);
  const present = presentNames(meeting);
  if (present.length) lines.push(`Present: ${present.join(', ')}`);
  lines.push('');
  items.forEach((it, i) => {
    lines.push(`${i + 1}. ${it.title}`);
    if (it.minute_note) lines.push(`   ${it.minute_note.replace(/\n/g, '\n   ')}`);
    if (it.outcome) lines.push(`   Outcome: ${cap(it.outcome)}`);
    lines.push('');
  });
  const acts = listed(actions);
  if (acts.length) {
    lines.push('ACTIONS');
    acts.forEach((a) => {
      const who = a.assignee_name ? `, ${a.assignee_name}` : '';
      const due = a.due_date ? ` (by ${fmtDue(a.due_date)})` : '';
      lines.push(`- ${a.description}${who}${due}${a.status === 'done' ? ' [done]' : ''}`);
    });
  }
  return lines.join('\n');
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// The printed page: black on white, one typeface for headings and one for
// reading, nothing that depends on the app's theme.
const PRINT_CSS = `
  @page { size: A4; margin: 20mm 18mm; }
  * { box-sizing: border-box; }
  html { background: #fff; }
  body { font-family: Georgia, 'Times New Roman', serif; font-size: 11.5pt; line-height: 1.5; color: #000; background: #fff; max-width: 170mm; margin: 12mm auto; padding: 0 6mm; }
  header { border-bottom: 1.5pt solid #000; padding-bottom: 10pt; margin-bottom: 18pt; }
  .kicker, h3, th { font-family: 'Helvetica Neue', Arial, sans-serif; }
  .kicker { font-size: 9pt; letter-spacing: 0.08em; text-transform: uppercase; margin: 0 0 4pt; }
  h1 { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 20pt; line-height: 1.2; font-weight: 700; margin: 0 0 4pt; }
  .meta { font-size: 11pt; margin: 0; }
  h3 { font-size: 9pt; letter-spacing: 0.08em; text-transform: uppercase; font-weight: 700; margin: 22pt 0 8pt; }
  ol { margin: 0; padding-left: 20pt; }
  ol > li { margin-bottom: 11pt; padding-left: 4pt; break-inside: avoid; }
  ol > li::marker { font-family: 'Helvetica Neue', Arial, sans-serif; font-weight: 700; }
  .item { font-weight: 700; }
  .owner { font-weight: 400; }
  .note { margin-top: 3pt; white-space: pre-wrap; }
  .outcome { margin-top: 3pt; font-style: italic; }
  .empty { font-style: italic; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5pt; }
  th { text-align: left; font-size: 8.5pt; letter-spacing: 0.06em; text-transform: uppercase; border-bottom: 1pt solid #000; padding: 0 8pt 4pt 0; }
  td { vertical-align: top; border-bottom: 0.5pt solid #999; padding: 6pt 8pt 6pt 0; }
  tr { break-inside: avoid; }
  td:first-child { width: 52%; }
  td.who, td.due { white-space: nowrap; }
  footer { margin-top: 26pt; padding-top: 8pt; border-top: 0.5pt solid #999; font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 8.5pt; }
  @media print { body { margin: 0; padding: 0; max-width: none; } }
`;

export function buildPrintHtml({ meeting, items, actions, practiceName, mode }) {
  const minutes = mode === 'minutes';
  const acts = minutes ? listed(actions) : [];
  const present = minutes ? presentNames(meeting) : [];
  const title = `${minutes ? 'Minutes' : 'Agenda'}: ${meeting.title}`;
  const list = items.length
    ? `<ol>${items.map((it) => `<li><span class="item">${escapeHtml(it.title)}</span>${!minutes && it.owner_name ? ` <span class="owner">(${escapeHtml(it.owner_name)})</span>` : ''}${
      minutes
        ? `${it.minute_note ? `<div class="note">${escapeHtml(it.minute_note)}</div>` : ''}${it.outcome ? `<div class="outcome">Outcome: ${escapeHtml(cap(it.outcome))}</div>` : ''}`
        : (it.pre_notes ? `<div class="note">${escapeHtml(it.pre_notes)}</div>` : '')
    }</li>`).join('')}</ol>`
    : '<p class="empty">No agenda items.</p>';
  const body = `
    <header>
      <p class="kicker">${escapeHtml([practiceName, typeOf(meeting)].filter(Boolean).join(' · '))}</p>
      <h1>${escapeHtml(title)}</h1>
      <p class="meta">${escapeHtml(whenLine(meeting))}${meeting.location ? `, ${escapeHtml(meeting.location)}` : ''}</p>
      ${present.length ? `<p class="meta">Present: ${escapeHtml(present.join(', '))}</p>` : ''}
    </header>
    <h3>${minutes ? 'Items' : 'Agenda'}</h3>
    ${list}
    ${acts.length ? `<h3>Actions</h3><table><thead><tr><th scope="col">Action</th><th scope="col">Owner</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead><tbody>${acts.map((a) => `<tr><td>${escapeHtml(a.description)}</td><td class="who">${escapeHtml(a.assignee_name || 'Unassigned')}</td><td class="due">${a.due_date ? escapeHtml(fmtDue(a.due_date)) : 'No date'}</td><td class="due">${a.status === 'done' ? 'Done' : a.status === 'in_progress' ? 'In progress' : 'Open'}</td></tr>`).join('')}</tbody></table>` : ''}
    <footer>${escapeHtml(practiceName || 'GPDash')} · printed ${escapeHtml(fmtDue(new Date().toLocaleDateString('en-CA')))}</footer>`;
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
}

export default function AgendaDocument({ meeting, items, actions, practiceName, mode = 'agenda' }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const confirmedItems = items.filter((it) => it.item_status !== 'proposed');
  const word = mode === 'minutes' ? 'minutes' : 'agenda';

  const copy = async () => {
    const text = mode === 'minutes' ? buildMinutesText(meeting, confirmedItems, actions, practiceName) : buildAgendaText(meeting, confirmedItems, practiceName);
    try {
      if (!navigator.clipboard) throw new Error('this browser does not allow copying from here');
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (e) {
      toast?.(`The ${word} could not be copied: ${e?.message || 'the clipboard is not available'}`, 'error');
    }
  };

  // Printable HTML in a new window (saved as a PDF from the print dialog).
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { toast?.(`The ${word} could not be opened for printing: the browser blocked the new window. Allow pop-ups for this site and try again.`, 'error'); return; }
    w.document.write(buildPrintHtml({ meeting, items: confirmedItems, actions, practiceName, mode }));
    w.document.close();
    setTimeout(() => w.print(), 300);
  };

  return (
    <>
      <button type="button" className="sl-btn" onClick={print} title="Opens the print dialog, where it can also be saved as a PDF">Print or PDF {word}</button>
      <button type="button" className="sl-btn" onClick={copy} title="Copies it as plain text, ready to paste into an email">
        <span aria-live="polite">{copied ? 'Copied' : `Copy ${word}`}</span>
      </button>
    </>
  );
}
