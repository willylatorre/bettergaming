import {apiFetch} from './native-api.mjs';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, ExternalLink, FileText, Globe, Lock, Plus, Save, Search, Send } from 'lucide-react';
import {GameLogo} from './game-logo.jsx';
import {KnowledgeReader} from './knowledge-reader.jsx';
import {TextDiff} from './text-diff.jsx';
import { RevisionHistory } from './revision-history.jsx';
import { SearchSelect } from './search-select.jsx';
import { documentLabel } from './catalog.mjs';
import { api } from './api.mjs';

const MarkdownEditor = React.lazy(() => import('./markdown-editor.jsx').then(module => ({ default: module.MarkdownEditor })));

const scopeLabel = game =>
  game.scope === 'local' ? 'Private' : game.publication === 'pending' ? 'Community · pending' : 'Community';

const gapStatusOptions = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'dismissed', label: 'Dismissed' },
];

const linkTypeOptions = [
  { value: 'hubs', label: 'KnowledgeHub link', description: 'Prioritized during live search' },
  { value: 'sources', label: 'Source bookmark', description: 'Saved reference link' },
];

function normalizeTitle(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function StudioGameForm({ games, notify, onCreated, onClose }) {
  const [form, setForm] = useState({ title: '', genre: '', description: '', releaseDate: '', logo: '' });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));

  const duplicate = useMemo(() => {
    const title = normalizeTitle(form.title);
    if (!title) return null;
    const local = games.find(game => normalizeTitle(game.title) === title);
    if (local) return local;
    return results?.find(result => result.existing && normalizeTitle(result.title) === title)?.existing || null;
  }, [form.title, games, results]);

  async function lookup(event) {
    event?.preventDefault();
    const term = query.trim();
    if (term.length < 2) return;
    setLooking(true);
    setLookupError('');
    setResults(null);
    try {
      const found = await api('/api/studio/game-lookup?q=' + encodeURIComponent(term));
      setResults(found);
      if (!found.length) setLookupError('No matching games found. You can still enter the details manually.');
    } catch (error) {
      setLookupError(error.message);
    } finally {
      setLooking(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (duplicate) return;
    setBusy(true);
    try {
      const id = form.title.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'game';
      const result = await api('/api/games', {
        id: id.slice(0, 60),
        title: form.title.trim(),
        genre: form.genre.trim(),
        description: form.description.trim(),
        scope: 'community',
        releaseDate: form.releaseDate || undefined,
        logo: form.logo || undefined,
      });
      notify(result.status === 'review' ? 'Game submitted for community review' : 'Game created');
      await onCreated(result.id);
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel stack studio-game-form" onSubmit={submit}>
      <div className="section-heading">
        <div>
          <h3>Add a game</h3>
          <p className="muted">Add only the game information. You will be redirected to its empty community page where you can add knowledge.</p>
        </div>
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      </div>
      <div className="lookup-box">
        <label htmlFor="studio-game-lookup">Find game information</label>
        <div className="lookup-row">
          <div className="lookup-input">
            <Search size={16} aria-hidden="true" />
            <input
              id="studio-game-lookup"
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void lookup();
                }
              }}
              placeholder="Search a game title to prefill details…"
            />
          </div>
          <button type="button" className="secondary" disabled={looking || query.trim().length < 2} onClick={lookup}>
            {looking ? 'Searching…' : 'Find info'}
          </button>
        </div>
        {lookupError && <p className="muted lookup-hint" role="status">{lookupError}</p>}
        {results?.length > 0 && (
          <div className="lookup-results" role="list">
            {results.map((result, index) => (
              <div className="lookup-result" role="listitem" key={result.title + '-' + index}>
                <button
                  type="button"
                  className="lookup-pick"
                  onClick={() => {
                    setForm(old => ({
                      ...old,
                      title: result.title,
                      genre: result.genre || old.genre,
                      description: result.description || old.description,
                      releaseDate: result.releaseDate || old.releaseDate,
                    }));
                    setQuery(result.title);
                  }}
                >
                  <span className="lookup-result-title">
                    <strong>{result.title}</strong>
                    {result.existing && <span className="lookup-badge">Already in catalog</span>}
                  </span>
                  <span className="lookup-result-copy">{result.description || 'No description returned.'}</span>
                  <small>{[result.genre, result.releaseDate].filter(Boolean).join(' · ') || 'Metadata may be incomplete'}</small>
                </button>
                {result.existing && <a href={'/games/' + result.existing.id}>Open page <ExternalLink size={13}/></a>}
              </div>
            ))}
          </div>
        )}
        <small className="lookup-hint">Details come from public Wikipedia/Wikidata game information and may be incomplete. Edit any field after prefilling.</small>
      </div>
      {duplicate && (
        <p className="notice warning" role="status">
          This game already exists: <a href={'/games/' + duplicate.id}>{duplicate.title}</a>. Open its community page instead of adding a duplicate.
        </p>
      )}
      <label>Game title
        <input value={form.title} onChange={event => set('title', event.target.value)} maxLength={120} required />
      </label>
      <div className="studio-form-row">
        <label>Genre
          <input value={form.genre} onChange={event => set('genre', event.target.value)} maxLength={120} />
        </label>
        <label>Release date (optional)
          <input type="date" value={form.releaseDate} onChange={event => set('releaseDate', event.target.value)} />
        </label>
      </div>
      <label>Description
        <textarea value={form.description} onChange={event => set('description', event.target.value)} rows={3} maxLength={500} />
      </label>
      <label>Game logo (optional PNG, JPEG or WebP, max 300 KB)
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={event => {
            const file = event.target.files[0];
            if (!file) return;
            if (file.size > 300000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
              notify('Choose a PNG, JPEG or WebP smaller than 300 KB.');
              event.target.value = '';
              return;
            }
            const reader = new FileReader();
            reader.onload = () => set('logo', reader.result);
            reader.readAsDataURL(file);
          }}
        />
      </label>
      {form.logo && <GameLogo game={form} large />}
      <p className="muted">New games are added as community games. You will be redirected to the game's community page, which starts empty until knowledge is contributed.</p>
      <button className="primary" disabled={busy || !!duplicate}>{busy ? 'Adding…' : 'Add game'}</button>
    </form>
  );
}

function DocumentEditor({ doc, game, pending, notify, onCancel, onSubmitted }) {
  const [draft, setDraft] = useState(doc.markdown || '');
  const [summary, setSummary] = useState('');
  const [source, setSource] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [licenseGranted, setLicenseGranted] = useState(false);
  const [step, setStep] = useState('edit');
  const [busy, setBusy] = useState(false);
  const isCommunity = game.scope === 'community';
  const isLocal = game.scope === 'local';
  const changed = draft !== (doc.markdown || '');
  const canSend = !busy && changed && authorized && (!isCommunity || licenseGranted);

  function preview(event) {
    event.preventDefault();
    if (changed) setStep('diff');
  }

  async function send() {
    setBusy(true);
    try {
      const result = await api('/api/studio/edit', {
        game: game.id,
        path: doc.path,
        markdown: draft,
        summary,
        source,
        baseRevision: doc.revision,
        authorized,
        licenseGranted,
      });
      notify(result.status === 'review' ? 'Edit submitted for review' : 'Document updated');
      onSubmitted();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel stack document-editor">
      <div className="editor-heading">
        <button type="button" className="back-link editor-back" onClick={onCancel}>
          <ArrowLeft size={15} /> Current knowledge
        </button>
        <h3>Editing {documentLabel(doc.path)}</h3>
        <p className="muted editor-path">
          {doc.path} · current revision v{doc.revision}{pending ? ' · Pending review' : ''}
        </p>
      </div>

      {step === 'edit' ? (
        <form className="stack" onSubmit={preview}>
          <p className="muted">
            Edit this document&apos;s Markdown directly. Save to preview a line-by-line diff before sending it {isCommunity ? 'for community review' : 'and publishing it immediately'}.
          </p>
          <div className="editor-field">
            <span className="editor-field-label">Document Markdown</span>
            <React.Suspense fallback={<div className="markdown-editor-loading">Loading editor…</div>}>
              <MarkdownEditor
                value={draft}
                onChange={setDraft}
                ariaLabel="Document Markdown"
                placeholder="Write or paste Markdown here…"
              />
            </React.Suspense>
          </div>
          <div className="studio-form-row">
            <label>Change summary (optional)
              <input
                value={summary}
                onChange={event => setSummary(event.target.value)}
                maxLength={1000}
                placeholder={'Edit ' + doc.path}
              />
            </label>
            <label>Source URL (optional)
              <input
                type="url"
                value={source}
                onChange={event => setSource(event.target.value)}
                placeholder="https://…"
              />
            </label>
          </div>
          <div className="actions">
            <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
            <button className="primary" disabled={busy || !changed}>
              <Save size={16} /> Save &amp; preview diff
            </button>
          </div>
        </form>
      ) : (
        <div className="stack">
          <div>
            <h4>Proposed diff</h4>
            <p className="muted">Review the changes to {doc.path} before sending.</p>
          </div>
          <TextDiff before={doc.markdown || ''} after={draft} />
          <label className="check">
            <input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} required />
            <span>I have permission to contribute this edit.</span>
          </label>
          {isCommunity && (
            <label className="check">
              <input type="checkbox" checked={licenseGranted} onChange={event => setLicenseGranted(event.target.checked)} required />
              <span>I offer the original contribution rights I control under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</span>
            </label>
          )}
          <div className="actions">
            <button type="button" className="secondary" disabled={busy} onClick={() => setStep('edit')}>
              <ArrowLeft size={15} /> Back to edit
            </button>
            <button type="button" className="primary" disabled={!canSend} onClick={send}>
              {busy ? 'Working…' : isLocal ? 'Save changes' : <>Send for review <Send size={15} /></>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Studio({ games, active, notify, onGames, me, fixedGame = false }) {
  const [game, setGame] = useState(active || games[0]?.id || '');
  const [tab, setTab] = useState('current');
  const [mode, setMode] = useState('text');
  const [jobs, setJobs] = useState([]);
  const [gaps, setGaps] = useState([]);
  const [sources, setSources] = useState([]);
  const [docs, setDocs] = useState([]);
  const [hubs, setHubs] = useState([]);
  const [path, setPath] = useState('auto');
  const [source, setSource] = useState('');
  const [text, setText] = useState('');
  const [fetchSource, setFetchSource] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [licenseGranted, setLicenseGranted] = useState(false);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [youtubeBusy, setYoutubeBusy] = useState(false);
  const [youtubeError,setYoutubeError]=useState(''),[youtubeNotice,setYoutubeNotice]=useState(''),[youtubeResult,setYoutubeResult]=useState(null);
  const youtubeRun=useRef(0);
  useEffect(()=>()=>{youtubeRun.current++},[game]);
  const [newGame, setNewGame] = useState(false);
  const [linkType, setLinkType] = useState('hubs');
  const [editing, setEditing] = useState(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');

  const currentGame = games.find(item => item.id === game);
  const isCommunity = currentGame?.scope === 'community';
  const isLocal = currentGame?.scope === 'local';

  async function load() {
    try {
      setJobs(await api('/api/studio/jobs'));
      setGaps(await api('/api/studio/gaps'));
      if (game) {
        const [nextDocs, nextSources, nextHubs] = await Promise.all([
          api('/api/games/' + game + '/documents'),
          api('/api/games/' + game + '/sources'),
          api('/api/games/' + game + '/hubs'),
        ]);
        setDocs(nextDocs);
        setSources(nextSources);
        setHubs(nextHubs);
      } else {
        setDocs([]);
        setSources([]);
        setHubs([]);
      }
    } catch (error) {
      notify(error.message);
    }
  }

  useEffect(() => {
    void load();
    const interval = setInterval(() => void load(), 3000);
    return () => clearInterval(interval);
  }, [game]);

  useEffect(() => {
    if (games.length && !games.some(item => item.id === game)) setGame(active || games[0]?.id || '');
  }, [games, active, game]);

  function chooseGame(next) {
    setGame(next);
    setSelected(null);
    setEditing(null);
    setPath('auto');
  }

  async function startEdit(docPath) {
    try {
      setEditing(await api('/api/games/' + game + '/documents?path=' + encodeURIComponent(docPath)));
    } catch (error) {
      notify(error.message);
    }
  }

  async function submitSource(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const receipt = await api('/api/studio/ingest', { game, path, source, text, fetchSource, authorized, licenseGranted });
      if(!receipt?.id)throw Error('No ingestion job was returned. Your draft is still here.');
      setJobs(current=>[{id:receipt.id,game_id:game,kind:'ingestion',status:receipt.status||'queued',path,source},...current.filter(job=>job.id!==receipt.id)]);
      setSelected({jobId:receipt.id,initial:{id:receipt.id,game_id:game,kind:'ingestion',status:'queued',path,source}});
      setTab('current');
      setText('');
      setSource('');
      setFetchSource(false);
      setAuthorized(false);
      setLicenseGranted(false);
      notify('Source queued. The AI will merge it with the current knowledge; track the resulting draft in Ingestion activity.');
      await load();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function extractYoutube() {
    if (!youtubeUrl.trim()) return;
    const run=++youtubeRun.current;
    setYoutubeBusy(true);setYoutubeError('');setYoutubeNotice('Starting extraction…');setYoutubeResult(null);
    try {
      let job=await api('/api/admin/youtube/extract',{url:youtubeUrl.trim()});
      if(run!==youtubeRun.current)return;
      if(job.status==='running')setYoutubeNotice('Extracting captions or transcribing audio. Long videos can take several minutes.');
      const deadline=Date.now()+30*60_000;
      while(job.status==='running'){
        if(Date.now()>deadline)throw Error('Extraction is still running. Retry this URL to check its progress.');
        await new Promise(resolve=>setTimeout(resolve,2000));
        if(run!==youtubeRun.current)return;
        job=await api('/api/admin/youtube/extract/'+job.id);
        if(run!==youtubeRun.current)return;
      }
      if(job.status!=='completed')throw Error(job.error||'Extraction failed.');
      const result=job.result;
      setYoutubeResult(result);
      setYoutubeNotice('Transcript ready: '+result.method+(result.truncated?' — truncated to the maximum draft length.':'')+' Review before saving.');
      notify('YouTube transcript ready for review');
    } catch (error) {
      if(run===youtubeRun.current){setYoutubeError(error.message);setYoutubeNotice('');}
    } finally {
      if(run===youtubeRun.current)setYoutubeBusy(false);
    }
  }

  async function handleFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    if (/\.(txt|md|vtt|srt)$/i.test(file.name)) {
      setText(await file.text());
      notify('Text loaded from file');
      event.target.value = '';
      return;
    }
    const documentFile = /\.(pdf|docx?)$/i.test(file.name) ||
      ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'].includes(file.type);
    if (documentFile) {
      setBusy(true);
      try {
        const form = new FormData();
        form.append('file', file);
        const response = await apiFetch('/api/studio/extract', { method: 'POST', body: form });
        const result = await response.json().catch(() => ({ error: 'Upload failed.' }));
        if (!response.ok) throw Error(result.error || 'Upload failed.');
        setText(result.text);
        notify('Text extracted from ' + file.name);
      } catch (error) {
        notify(error.message);
      } finally {
        setBusy(false);
        event.target.value = '';
      }
      return;
    }
    if (!authorized) {
      notify('Confirm source permission before transcribing audio.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('model', 'whisper-1');
      const response = await apiFetch('/api/studio/transcribe', {
        method: 'POST',
        headers: { 'X-Source-Permission': 'confirmed' },
        body: form,
      });
      const result = await response.json().catch(() => ({ error: 'Transcription failed.' }));
      if (!response.ok) throw Error(result.error || 'Transcription failed.');
      setText(result.text);
      notify('Transcription ready for review');
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  async function submitLink(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api('/api/games/' + game + '/' + linkType, { url: linkUrl, title: linkTitle });
      notify(result.status === 'review'
        ? 'Link submitted for community review · contents are not parsed yet'
        : 'Link saved to the Links section · contents are not parsed yet');
      setLinkTitle('');
      setLinkUrl('');
      await load();
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeHub(hub) {
    if (!window.confirm('Remove this prioritized resource?')) return;
    try {
      const result = await api('/api/games/' + game + '/hubs/remove', { id: hub.id });
      notify(result.status === 'review' ? 'Removal submitted for review' : 'Resource removed');
      await load();
    } catch (error) {
      notify(error.message);
    }
  }

  async function retryJob(job) {
    try {
      await api('/api/studio/jobs/' + job.id + '/retry', {});
      setSelected({jobId:job.id});
      await load();
      notify('Regeneration queued');
    } catch (error) {
      notify(error.message);
    }
  }

  async function updateGap(gap, status) {
    try {
      await api('/api/studio/gaps/' + gap.id, { status });
      await load();
    } catch (error) {
      notify(error.message);
    }
  }

  const detail = useMemo(
    () => ({ game: currentGame, documents: docs, hubs, sources }),
    [currentGame, docs, hubs, sources]
  );
  const targetOptions = useMemo(
    () => [
      { value: 'auto', label: 'General knowledge', description: 'Let the editor choose the best document or create one' },
      ...docs.map(doc => ({
        value: doc.path,
        label: documentLabel(doc.path) + ' · ' + doc.path,
        description: doc.path,
      })),
    ],
    [docs]
  );
  const gameOptions = useMemo(
    () => games.map(item => ({
      value: item.id,
      label: item.title + ' · ' + scopeLabel(item),
      description: item.id,
    })),
    [games]
  );
  const gameGaps = gaps.filter(gap => gap.game_id === game);
  const gameJobs = jobs.filter(job => job.game_id === game);
  const selectedJob=gameJobs.find(job=>job.id===selected?.jobId)||(selected?.initial?.game_id===game?selected.initial:null);
  const pendingPaths = useMemo(
    () => new Set(gameJobs
      .filter(job => job.kind === 'ingestion' && job.status === 'review')
      .map(job => job.result?.path || job.path)
      .filter(Boolean)),
    [gameJobs]
  );
  const canViewHistory = isLocal || (me?.admin && currentGame?.publication === 'published');
  const sourceReady = fetchSource ? !!source.trim() : text.trim().length >= 20;
  const canSubmitSource = !busy && authorized && sourceReady && (!isCommunity || licenseGranted);

  return (
    <div className="studio">
      <div className="section-heading studio-heading">
        <div>
          <h1>{currentGame?.title ? currentGame.title+' knowledge' : 'Knowledge studio'}</h1>
          <p className="muted">Browse current knowledge and contribute updates, documents or links.</p>
        </div>
        {!fixedGame&&<button className="secondary" onClick={() => setNewGame(value => !value)}>
          <Plus size={16} /> Add game
        </button>}
      </div>

      {newGame && (
        <StudioGameForm
          games={games}
          notify={notify}
          onClose={() => setNewGame(false)}
          onCreated={async id => {
            await onGames();
            setNewGame(false);
            location.href = '/games/' + id;
          }}
        />
      )}

      <div className="studio-game-bar">
        {!fixedGame&&<SearchSelect
          label="Game"
          value={game}
          onChange={chooseGame}
          options={gameOptions}
          placeholder="Choose a game…"
          searchPlaceholder="Search games…"
          disabled={!games.length}
        />}
        <div className="studio-game-meta">
          {currentGame && (
            <span className={'studio-badge ' + (isLocal ? 'private' : currentGame.publication === 'pending' ? 'pending' : 'community')}>
              {isLocal ? <Lock size={13} /> : <Globe size={13} />}
              {scopeLabel(currentGame)}
            </span>
          )}
          {isCommunity && (
            <a className="secondary" href={'/games/' + game} target="_blank" rel="noopener noreferrer">
              View community page <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>

      {!currentGame ? (
        <div className="panel">
          <p className="muted">Choose a game or add a new one to get started.</p>
        </div>
      ) : (
        <>
          <div className="studio-tabs" role="tablist" aria-label="Knowledge studio sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'current'}
              className={tab === 'current' ? 'active' : ''}
              onClick={() => { setTab('current'); setEditing(null); }}
            >
              Current knowledge
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'contribute'}
              className={tab === 'contribute' ? 'active' : ''}
              onClick={() => { setTab('contribute'); setEditing(null); }}
            >
              <Plus size={15} /> Contribute
            </button>
          </div>

          {tab === 'current' && (editing ? (
            <DocumentEditor
              key={game + '/' + editing.path + '/' + editing.revision}
              doc={editing}
              game={currentGame}
              pending={pendingPaths.has(editing.path)}
              notify={notify}
              onCancel={() => setEditing(null)}
              onSubmitted={async () => {
                setEditing(null);
                setTab('current');
                await load();
              }}
            />
          ) : (
            <div className="studio-current">
              {selectedJob && (
                <div className="panel review">
                  <div className="section-heading">
                    <h3>{selectedJob.result?.path || selectedJob.result?.summary || (selectedJob.path==='auto'?'General knowledge':selectedJob.path) || selectedJob.kind}</h3>
                    <button className="secondary" onClick={() => setSelected(null)}>Close</button>
                  </div>
                  <span className={'status '+selectedJob.status}>{selectedJob.status==='running'?'Generating merged draft':selectedJob.status}</span>
                  {['queued','running'].includes(selectedJob.status)&&<p className="muted" role="status">The AI will combine the submitted source with the current target document. A reviewable draft is not ready yet.</p>}
                  {selectedJob.error && <div className="error" role="alert">{selectedJob.error}</div>}
                  {selectedJob.result?.markdown && (
                    <>
                      <p>{selectedJob.result.summary}</p>
                      <TextDiff before={selectedJob.result.before} after={selectedJob.result.markdown} />
                    </>
                  )}
                  {selectedJob.status === 'review' && <p className="muted">Merged draft is ready and awaiting community review. {me?.admin&&<a href={'/community/review?job='+encodeURIComponent(selectedJob.id)}>Review contribution</a>}</p>}
                  {selectedJob.status === 'failed' && (
                    <button className="secondary" onClick={() => retryJob(selectedJob)}>Retry</button>
                  )}
                </div>
              )}
              <KnowledgeReader
                key={game}
                detail={detail}
                loadDocument={docPath => api('/api/games/' + game + '/documents?path=' + encodeURIComponent(docPath))}
                showExport={isCommunity && currentGame.publication === 'published'}
                emptyTitle="No knowledge documents yet"
                emptyText="Use Contribute to add the first guide, upload a document or add a link."
                pendingPaths={pendingPaths}
                onContribute={docPath => {setPath(docPath);setMode('text');setTab('contribute');setEditing(null);}}
                onEdit={docPath => startEdit(docPath)}
                renderDocumentFooter={canViewHistory ? doc => (
                  <RevisionHistory
                    key={game + '/' + doc.path}
                    api={api}
                    game={game}
                    doc={doc}
                    notify={notify}
                    onRestored={async () => { await load(); }}
                  />
                ) : undefined}
              />
              <div className="studio-meta-grid">
                <div className="panel">
                  <h3>Knowledge gaps</h3>
                  <p className="muted">Questions that may need better curated evidence.</p>
                  {gameGaps.length === 0 ? (
                    <p className="muted">No gaps detected yet.</p>
                  ) : gameGaps.map(gap => (
                    <div className="gap-row" key={gap.id}>
                      <div>
                        <strong>{gap.topic}</strong>
                        <p>{gap.reason}</p>
                        <small>{gap.question} · {gap.occurrences} occurrence(s)</small>
                      </div>
                      <SearchSelect
                        ariaLabel={'Status for ' + gap.topic}
                        value={gap.status}
                        onChange={status => updateGap(gap, status)}
                        options={gapStatusOptions}
                        className="compact"
                      />
                    </div>
                  ))}
                </div>
                <div className="panel">
                  <h3>Ingestion activity</h3>
                  {gameJobs.length === 0 ? (
                    <p className="muted">No ingestion jobs yet for this game.</p>
                  ) : gameJobs.map(job => (
                    <button className="job-row" key={job.id} onClick={() => setSelected({ jobId:job.id })}>
                      <span>
                        <strong>{job.result?.path || job.result?.summary || (job.path==='auto'?'General knowledge':job.path) || job.kind}</strong>
                        <small>{job.source || 'Contributed notes'}</small>
                      </span>
                      <span className={'status ' + job.status}>{job.status}</span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                </div>
              </div>

            </div>
          ))}

          {tab === 'contribute' && (
            <div className="studio-contribute panel stack">
              <div>
                <h3>Contribute to {currentGame.title}</h3>
                <p className="muted">Submit new information, and the AI will merge it into a complete updated guide. Choose a target document or let the AI choose. Use Edit document for exact manual changes.</p>
              </div>
              <div className="mode-tabs" role="tablist" aria-label="Contribution type">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'text'}
                  className={mode === 'text' ? 'active' : ''}
                  onClick={() => setMode('text')}
                >
                  <FileText size={15} /> Text or document
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'link'}
                  className={mode === 'link' ? 'active' : ''}
                  onClick={() => setMode('link')}
                >
                  <Globe size={15} /> Add a link
                </button>
              </div>

              {mode === 'text' && (
                <form className="stack" onSubmit={submitSource}>
                  {me?.admin && (
                    <div className="stack youtube-extract">
                      <label>YouTube transcript (admin only)
                        <input
                          type="url"
                          value={youtubeUrl}
                          disabled={youtubeBusy}
                          onChange={event => {setYoutubeUrl(event.target.value);setYoutubeError('');setYoutubeNotice('');setYoutubeResult(null)}}
                          placeholder="https://www.youtube.com/watch?v=…"
                        />
                      </label>
                      <button type="button" className="secondary" disabled={youtubeBusy || !youtubeUrl.trim()} onClick={extractYoutube}>
                        {youtubeBusy ? 'Extracting…' : 'Extract YouTube transcript'}
                      </button>
                      {youtubeError&&<><div className="error" role="alert">{youtubeError}</div><div className="stack"><p className="muted">If you have permission, open the video in your own browser and use its transcript if available, or upload an authorized .vtt, .srt, .txt or audio file below. Public-caption extraction may be unavailable; restricted videos are not supported.</p><button type="button" className="secondary" onClick={()=>{setSource(youtubeUrl.trim());setFetchSource(false);setYoutubeNotice('Source link kept. Paste or upload your authorized transcript or notes below.')}}>Keep video as source and add transcript manually</button></div></>}
                      {youtubeNotice&&<p className="muted" role="status">{youtubeNotice}</p>}
                      {youtubeResult&&<button type="button" className="secondary" onClick={()=>{setSource(youtubeResult.source);setText(current=>current.trim()?current+'\n\n'+youtubeResult.text:youtubeResult.text);setFetchSource(false);setYoutubeResult(null);setYoutubeNotice('Transcript added to your draft. Review before saving.')}}>{text.trim()?'Append transcript to draft':'Use transcript in draft'}</button>}
                      <small>Extract authorized spoken content only. Captions first, then audio transcription and optional public-caption provider fallback. Review the result before saving; use a private Local game to keep it private.</small>
                    </div>
                  )}
                  <SearchSelect
                    label="Target document"
                    value={path}
                    onChange={setPath}
                    options={targetOptions}
                    searchPlaceholder="Search documents…"
                  />
                  <label>Source URL (optional)
                    <input
                      type="url"
                      value={source}
                      onChange={event => setSource(event.target.value)}
                      placeholder="https://…"
                      required={fetchSource}
                    />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={fetchSource} onChange={event => setFetchSource(event.target.checked)} />
                    <span>Fetch article text from this URL</span>
                  </label>
                  {fetchSource && (
                    <small>Fetched article text is used if available. YouTube and inaccessible pages need your notes or a transcript.</small>
                  )}
                  <div className="editor-field">
                    <span className="editor-field-label">Authorized transcript, notes or document text</span>
                    <React.Suspense fallback={<div className="markdown-editor-loading compact">Loading editor…</div>}>
                      <MarkdownEditor
                        key={game}
                        className="compact"
                        value={text}
                        onChange={setText}
                        ariaLabel="Authorized transcript, notes or document text"
                        placeholder="Paste transcript, notes or document text here, or upload a file below."
                      />
                    </React.Suspense>
                    <small>Markdown formatting and Markdown shortcuts are supported.</small>
                  </div>
                  <label className="file-input">Upload text, captions (.vtt/.srt), PDF, Word (.docx) or audio
                    <input
                      type="file"
                      accept=".txt,.md,.vtt,.srt,.pdf,.docx,.doc,audio/*,.mp4,.webm"
                      onChange={handleFile}
                    />
                    <small>PDF and Word (.docx) text is extracted automatically. Legacy .doc files are not supported.</small>
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} required />
                    <span>I have permission to process this source.</span>
                  </label>
                  {isCommunity && (
                    <label className="check">
                      <input type="checkbox" checked={licenseGranted} onChange={event => setLicenseGranted(event.target.checked)} required />
                      <span>I offer the original contribution rights I control under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.</span>
                    </label>
                  )}
                  <button className="primary" disabled={!canSubmitSource}>
                    {busy ? 'Submitting…' : isLocal ? 'Merge & save' : 'Generate merged proposal'} <ArrowRight size={16} />
                  </button>
                </form>
              )}

              {mode === 'link' && (
                <>
                  <p className="notice">
                    Links are saved for the Links section of this game. BetterGaming stores the name and URL only — we do not fetch or parse the link contents yet.
                  </p>
                  <form className="stack" onSubmit={submitLink}>
                    <SearchSelect
                      label="Link type"
                      value={linkType}
                      onChange={setLinkType}
                      options={linkTypeOptions}
                      searchPlaceholder="Search link types…"
                    />
                    <div className="studio-form-row">
                      <label>Link name
                        <input value={linkTitle} onChange={event => setLinkTitle(event.target.value)} maxLength={250} required />
                      </label>
                      <label>Link URL
                        <input type="url" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://…" required />
                      </label>
                    </div>
                    <button className="secondary" disabled={busy || !game}>Add link</button>
                  </form>

                  <div className="studio-links">
                    <h4>Existing links</h4>
                    {hubs.length === 0 && sources.length === 0 && <p className="muted">No links have been added for this game yet.</p>}
                    {hubs.map(hub => (
                      <div className="studio-source" key={hub.id}>
                        <a href={hub.url} target="_blank" rel="noopener noreferrer">{hub.title} <ExternalLink size={13} /></a>
                        <div className="studio-source-actions">
                          <span className="muted">KnowledgeHub</span>
                          <button className="secondary" onClick={() => removeHub(hub)}>
                            {isLocal ? 'Remove' : 'Propose removal'}
                          </button>
                        </div>
                      </div>
                    ))}
                    {sources.map(item => (
                      <div className="studio-source" key={item.id}>
                        <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title} <ExternalLink size={13} /></a>
                        <div className="studio-source-actions">
                          <span className="muted">Source bookmark</span>
                          <button
                            className="secondary"
                            onClick={() => {
                              setSource(item.url);
                              setPath('auto');
                              setFetchSource(item.kind === 'web');
                              setAuthorized(false);
                              setMode('text');
                            }}
                          >
                            Use for ingestion
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
