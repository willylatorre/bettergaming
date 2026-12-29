import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, GitPullRequest, Save, Send, Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Header } from './landing.jsx';
import { api } from './api.mjs';
import { lineDiff } from './diff.mjs';
import { signInUrl } from './routes.mjs';

const MarkdownEditor = React.lazy(() => import('./markdown-editor.jsx').then(module => ({ default: module.MarkdownEditor })));

const kindLabel = { edit: 'Edit', note: 'Note', report: 'Report' };
const reasonLabel = { inaccurate: 'Inaccurate', outdated: 'Outdated', unverified: 'Unsupported / unverified claim', broken_source: 'Broken source', other: 'Other' };

function ProposalDiff({ before = '', after = '' }) {
  const rows = lineDiff(before, after);
  return <div className="text-diff" aria-label="Proposed text diff">{rows.map((r, i) => <div className={'diff-line ' + r.type} key={i}><span>{r.type === 'add' ? '+' : r.type === 'remove' ? '-' : ' '}</span><code>{r.text || ' '}</code></div>)}</div>;
}

function Assessment({ assessment }) {
  if (!assessment) return <p className="submission-assessment muted"><Sparkles size={14} /> AI assessment pending…</p>;
  const recommendation = assessment.recommendation || 'unavailable';
  return <div className="review-evaluation">
    <strong><Sparkles size={14} /> AI assessment: {recommendation.replaceAll('_', ' ')}</strong>
    <span>{assessment.confidence != null ? Math.round(assessment.confidence * 100) + '% confidence · ' : ''}{assessment.reason}</span>
    {assessment.evidence?.length > 0 && <small>Evidence: {assessment.evidence.join('; ')}</small>}
    {assessment.conflicts?.length > 0 && <small>Conflicts: {assessment.conflicts.join('; ')}</small>}
    {assessment.spoilers && <small>Potential spoilers</small>}
    <small>Recommendation only; a person decides whether to publish.</small>
  </div>;
}

export function SubmissionCard({ proposal: p, me, onVote, onDecision, busy }) {
  const publicPath = typeof location !== 'undefined' ? location.pathname + location.search + location.hash : '/games';
  const signedIn = !!me;
  return <article className="submission-card">
    <div className="submission-head">
      <div>
        <div className="submission-meta"><span className="submission-kind">{kindLabel[p.kind] || p.kind}</span><span className={'status ' + p.status}>{p.status === 'pending' ? 'Pending · unverified' : p.status}</span>{p.status === 'approved' && p.merged_revision && <span className="knowledge-revision">Revision {p.merged_revision}</span>}</div>
        <h3>{p.summary || kindLabel[p.kind]}</h3>
        <p className="muted submission-byline">
          {p.game_title && <a href={'/games/' + p.game_id + '#doc=' + encodeURIComponent(p.path)}>{p.game_title}</a>}
          <span>{p.path}</span><span>by {p.author || 'Contributor'}</span><span>{new Date(p.created_at).toLocaleDateString()}</span>
        </p>
      </div>
      <div className="submission-votes" aria-label="Community votes">
        {signedIn ? <>
          <button type="button" className={'vote-button' + (p.my_vote === 1 ? ' active' : '')} disabled={!!busy || p.status !== 'pending'} onClick={() => onVote?.(p, p.my_vote === 1 ? 0 : 1)} aria-label="Thumbs up" aria-pressed={p.my_vote === 1}><ThumbsUp size={15} /><span>{p.upvotes || 0}</span></button>
          <button type="button" className={'vote-button' + (p.my_vote === -1 ? ' active' : '')} disabled={!!busy || p.status !== 'pending'} onClick={() => onVote?.(p, p.my_vote === -1 ? 0 : -1)} aria-label="Thumbs down" aria-pressed={p.my_vote === -1}><ThumbsDown size={15} /><span>{p.downvotes || 0}</span></button>
        </> : <>
          <a className="vote-button" href={signInUrl(publicPath)} aria-label="Sign in to vote up"><ThumbsUp size={15} /><span>{p.upvotes || 0}</span></a>
          <a className="vote-button" href={signInUrl(publicPath)} aria-label="Sign in to vote down"><ThumbsDown size={15} /><span>{p.downvotes || 0}</span></a>
        </>}
      </div>
    </div>
    {p.kind === 'edit' && <ProposalDiff before={p.current_markdown || ''} after={p.body_markdown || ''} />}
    {p.kind === 'note' && <div className="submission-body"><p>{p.note_text}</p>{p.quoted_text && <blockquote>{p.quoted_text}</blockquote>}</div>}
    {p.kind === 'report' && <div className="submission-body"><p><strong>Reason:</strong> {reasonLabel[p.report_reason] || p.report_reason}</p><p>{p.note_text}</p>{p.quoted_text && <blockquote>{p.quoted_text}</blockquote>}</div>}
    {p.source_url && <a className="submission-source" href={p.source_url} target="_blank" rel="noopener noreferrer">View source <ExternalLink size={13} /></a>}
    <Assessment assessment={p.ai_assessment} />
    {me?.admin && p.status === 'pending' && <div className="actions submission-actions">
      <button type="button" className="primary" disabled={!!busy} onClick={() => onDecision?.(p, 'approve')}><Check size={15} /> {p.kind === 'edit' ? 'Approve & merge' : 'Approve'}</button>
      <button type="button" className="secondary" disabled={!!busy} onClick={() => onDecision?.(p, 'reject')}>Reject</button>
    </div>}
  </article>;
}

export function SubmissionsPanel({ gameId = null, me = null, refreshKey = 0, onUpdated, notify }) {
  const [items, setItems] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [busyId, setBusyId] = useState('');
  async function load() {
    setLoading(true); setError('');
    try { setItems(await api('/api/community/submissions' + (gameId ? '?game=' + encodeURIComponent(gameId) : ''))); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [gameId, refreshKey]);
  async function vote(proposal, value) {
    setBusyId(proposal.id);
    try {
      const result = await api('/api/proposals/' + proposal.id + '/vote', { value });
      setItems(old => old.map(item => item.id === proposal.id ? { ...item, ...result } : item));
    } catch (e) { notify?.(e.message); setError(e.message); }
    finally { setBusyId(''); }
  }
  async function decide(proposal, action) {
    setBusyId(proposal.id);
    try {
      const result = await api('/api/admin/proposals/' + proposal.id + '/' + action, {});
      notify?.(action === 'approve' ? (proposal.kind === 'edit' ? 'Edit approved and merged' : 'Submission approved') : 'Submission rejected');
      await load(); onUpdated?.(result);
    } catch (e) { notify?.(e.message); setError(e.message); await load(); }
    finally { setBusyId(''); }
  }
  if (loading) return <p className="muted" role="status">Loading community submissions…</p>;
  if (error && !items.length) return <p className="error" role="alert">{error}</p>;
  return <div className="submissions-panel">
    {error && <p className="error" role="alert">{error}</p>}
    {!items.length ? <p className="muted" role="status">No open community submissions yet. Signed-in readers can suggest an edit, add a note or report a problem from a game page.</p> : <div className="submission-list">{items.map(p => <SubmissionCard key={p.id} proposal={p} me={me} busy={busyId === p.id} onVote={vote} onDecision={decide} />)}</div>}
  </div>;
}

export function ContributionForm({ game, doc, kind, onClose, onSubmitted, notify }) {
  const [draft, setDraft] = useState(doc.markdown || '');
  const [summary, setSummary] = useState('');
  const [source, setSource] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [licenseGranted, setLicenseGranted] = useState(false);
  const [note, setNote] = useState('');
  const [quotedText, setQuotedText] = useState('');
  const [reason, setReason] = useState('inaccurate');
  const [step, setStep] = useState('edit');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const changed = draft !== (doc.markdown || '');

  async function sendEdit() {
    setBusy(true); setError('');
    try {
      await api('/api/community/games/' + game.id + '/proposals', { kind: 'edit', path: doc.path, markdown: draft, summary, source, baseRevision: doc.revision, licenseGranted });
      setDone('Edit submitted for community review. It is pending and unverified until approved.'); onSubmitted?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function sendSimple(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (kind === 'note') await api('/api/community/games/' + game.id + '/proposals', { kind: 'note', path: doc.path, note, quotedText, source, licenseGranted });
      else await api('/api/community/games/' + game.id + '/proposals', { kind: 'report', path: doc.path, reason, note, quotedText, source });
      setDone(kind === 'note' ? 'Note submitted for community review. It is pending and unverified until approved.' : 'Problem report submitted for review.');
      onSubmitted?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  if (done) return <div className="panel stack contribution-form" role="status"><h3><Check size={17} /> Submitted</h3><p className="notice">{done}</p><div className="actions"><button type="button" className="secondary" onClick={onClose}>Close</button></div></div>;

  if (kind === 'edit') return <div className="panel stack contribution-form">
    <div className="section-heading"><h3>Suggest an edit to {doc.path}</h3><button type="button" className="secondary" onClick={onClose} aria-label="Close contribution form"><X size={15} /></button></div>
    <p className="muted">Propose Markdown changes to the current revision v{doc.revision}. Your submission is public and stays pending until a reviewer approves it. Contributions may be edited or removed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</p>
    {error && <p className="error" role="alert">{error}</p>}
    {step === 'edit' ? <form className="stack" onSubmit={e => { e.preventDefault(); if (changed) setStep('diff'); }}>
      <div className="editor-field"><span className="editor-field-label">Proposed Markdown</span><React.Suspense fallback={<div className="markdown-editor-loading">Loading editor…</div>}><MarkdownEditor value={draft} onChange={setDraft} ariaLabel="Proposed document Markdown" placeholder="Write or paste Markdown here…" /></React.Suspense></div>
      <div className="studio-form-row">
        <label>Change summary (optional)<input value={summary} onChange={e => setSummary(e.target.value)} maxLength={1000} placeholder={'Edit ' + doc.path} /></label>
        <label>Source URL (optional)<input type="url" value={source} onChange={e => setSource(e.target.value)} placeholder="https://…" /></label>
      </div>
      <div className="actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !changed}><Save size={16} /> Preview diff</button></div>
    </form> : <>
      <h4>Proposed diff</h4>
      <ProposalDiff before={doc.markdown || ''} after={draft} />
      <label className="check"><input type="checkbox" checked={authorized} onChange={e => setAuthorized(e.target.checked)} /><span>I have permission to contribute this edit.</span></label>
      <label className="check"><input type="checkbox" checked={licenseGranted} onChange={e => setLicenseGranted(e.target.checked)} /><span>I offer the original contribution rights I control under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</span></label>
      <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={() => setStep('edit')}><ArrowLeft size={15} /> Back to edit</button><button type="button" className="primary" disabled={busy || !authorized || !licenseGranted} onClick={sendEdit}>{busy ? 'Submitting…' : <>Submit for review <Send size={15} /></>}</button></div>
    </>}
  </div>;

  return <div className="panel stack contribution-form">
    <div className="section-heading"><h3>{kind === 'note' ? 'Add a note to ' + doc.path : 'Report a problem in ' + doc.path}</h3><button type="button" className="secondary" onClick={onClose} aria-label="Close contribution form"><X size={15} /></button></div>
    <p className="muted">{kind === 'note' ? 'Notes are public and labeled pending/unverified until reviewed; they are never presented as verified knowledge.' : 'Reports are visible to reviewers and the community as pending. Reports do not publish content directly.'} {kind === 'note' && <>Contributions may be edited or removed under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</>}</p>
    <form className="stack" onSubmit={sendSimple}>
      {error && <p className="error" role="alert">{error}</p>}
      {kind === 'report' && <label>Reason<select value={reason} onChange={e => setReason(e.target.value)}>{Object.entries(reasonLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
      <label>{kind === 'note' ? 'Note' : 'Description'}<textarea value={note} onChange={e => setNote(e.target.value)} rows={4} maxLength={4000} required placeholder={kind === 'note' ? 'Add context or a clarification…' : 'Describe what looks wrong…'} /></label>
      <label>Quoted text (optional)<textarea value={quotedText} onChange={e => setQuotedText(e.target.value)} rows={2} maxLength={1000} placeholder="Quote the exact passage if relevant" /></label>
      <label>Source URL (optional)<input type="url" value={source} onChange={e => setSource(e.target.value)} placeholder="https://…" /></label>
      {kind === 'note' && <label className="check"><input type="checkbox" checked={licenseGranted} onChange={e => setLicenseGranted(e.target.checked)} required /><span>I offer the original contribution rights I control under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</span></label>}
      <div className="actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !note.trim() || kind === 'note' && !licenseGranted}>{busy ? 'Submitting…' : <>Submit for review <Send size={15} /></>}</button></div>
    </form>
  </div>;
}

export function SubmissionsPage() {
  const [me, setMe] = useState(null), [loading, setLoading] = useState(true), [refresh, setRefresh] = useState(0);
  useEffect(() => { let live = true; api('/api/me').then(user => { if (live) setMe(user); }).catch(() => {}).finally(() => { if (live) setLoading(false); }); return () => { live = false; }; }, []);
  return <div className="bg-landing catalog-page"><Header signedIn={!!me} /><main className="bg-container catalog-main">
    <a className="back-link" href="/games"><ArrowLeft size={16} /> All games</a>
    <div className="catalog-heading"><h1>Community submissions</h1><p>Open proposals, notes and reports from signed-in readers. They are unverified until reviewed. Vote on what looks useful and discuss proposed changes like a pull request.</p></div>
    {loading ? <p className="muted" role="status">Loading…</p> : <SubmissionsPanel me={me} refreshKey={refresh} />}
  </main></div>;
}
