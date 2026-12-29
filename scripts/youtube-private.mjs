#!/usr/bin/env node
// Local-only YouTube transcript extractor for the repository owner.
// It is never called by the web server and stores output under private/ (gitignored).
// Default: downloads YouTube captions (manual or auto) with yt-dlp.
// --audio: downloads audio, compresses it with ffmpeg, then calls TRANSCRIPTION_URL.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function parseYouTubeUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch { throw Error('Provide a valid YouTube URL.'); }
  const host = url.hostname.replace(/^www\.|^m\./, '').toLowerCase();
  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
  else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
    else if (/^\/(shorts|embed|live)\/[\w-]+/.test(url.pathname)) id = url.pathname.split('/')[2] || '';
  }
  if (!/^[\w-]{11}$/.test(id)) throw Error('Could not find a YouTube video ID in that URL.');
  const start = Number.parseInt(url.searchParams.get('t') || '', 10);
  return { id, url: `https://www.youtube.com/watch?v=${id}`, startSeconds: Number.isFinite(start) && start > 0 ? start : null };
}

export function cleanCaptions(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (let raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^WEBVTT\b/i.test(line) || /^(NOTE|STYLE|REGION)\b/i.test(line)) continue;
    if (/^\d+$/.test(line)) continue;
    if (/^\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s+-->\s+\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}/.test(line)) continue;
    const cleaned = line
      .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}>/g, '')
      .replace(/<\/?[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    // Auto-captions repeat rolling lines. Drop consecutive duplicates and lines contained in the previous line.
    const prev = out.at(-1) || '';
    if (cleaned === prev) continue;
    if (prev && cleaned.startsWith(prev + ' ')) { out[out.length - 1] = cleaned; continue; }
    if (prev && prev.endsWith(' ' + cleaned)) continue;
    out.push(cleaned);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function transcriptMarkdown({ id, title, sourceUrl, text, method, note = '' }) {
  const date = new Date().toISOString().slice(0, 10);
  return [
    `# ${title || `YouTube transcript — ${id}`}`,
    '',
    `Source: ${sourceUrl || `https://www.youtube.com/watch?v=${id}`}`,
    `Extracted: ${date}`,
    `Method: ${method}`,
    note ? `Note: ${note}` : '',
    '',
    '## Transcript',
    '',
    text.trim(),
    '',
  ].filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== '')).join('\n');
}

export function splitForIngestion(text, limit = 110000) {
  if (text.length <= limit) return [text];
  const parts = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < limit * 0.6) cut = rest.lastIndexOf('. ', limit);
    if (cut < limit * 0.6) cut = limit;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  if (rest.trim()) parts.push(rest.trim());
  return parts;
}

function loadDotEnv() {
  if (!existsSync('.env')) return;
  try {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* optional */ }
}

function hasCommand(cmd) {
  return spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;
}

function run(cmd, args, { inherit = false } = {}) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', stdio: inherit ? 'inherit' : 'pipe' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').slice(-4).join('\n');
    throw Error(`${cmd} failed (${result.status})${detail ? ': ' + detail : ''}`);
  }
  return (result.stdout || '').trim();
}

function googleVideoTitle(url) {
  try {
    const out = spawnSync('yt-dlp', ['--skip-download', '--no-playlist', '--print', '%(title)s', url], { encoding: 'utf8', timeout: 30000 });
    return out.status === 0 ? (out.stdout || '').trim().split('\n')[0] : '';
  } catch { return ''; }
}

function extractCaptions(url, workDir, lang) {
  run('yt-dlp', [
    '--skip-download', '--no-warnings', '--no-playlist',
    '--write-subs', '--write-auto-subs',
    '--sub-langs', `${lang}.*,${lang}`,
    '--sub-format', 'vtt/srt/best', '--convert-subs', 'vtt',
    '-o', join(workDir, '%(id)s.%(ext)s'), url,
  ]);
  const files = readdirSync(workDir).filter(f => /\.(vtt|srt)$/i.test(f));
  if (!files.length) return null;
  const preferred = files.find(f => new RegExp(`\\.${lang}\\.(vtt|srt)$`, 'i').test(f)) || files[0];
  const raw = readFileSync(join(workDir, preferred), 'utf8');
  const auto = /auto/i.test(preferred) || /\bauto-generated\b/i.test(raw);
  return { text: cleanCaptions(raw), file: preferred, auto };
}

async function transcribeAudio(url, workDir, lang) {
  if (!process.env.TRANSCRIPTION_URL) {
    throw Error('Set TRANSCRIPTION_URL (an OpenAI-compatible audio transcription endpoint) and TRANSCRIPTION_API_KEY, or use captions without --audio.');
  }
  if (!hasCommand('ffmpeg')) throw Error('ffmpeg is required for --audio compression. Install it (for example: brew install ffmpeg).');
  run('yt-dlp', ['--no-warnings', '--no-playlist', '-f', 'bestaudio/best', '-o', join(workDir, 'audio.%(ext)s'), url]);
  const downloaded = readdirSync(workDir).find(f => f.startsWith('audio.'));
  if (!downloaded) throw Error('yt-dlp did not produce an audio file.');
  const compressed = join(workDir, 'audio-16k.mp3');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(workDir, downloaded), '-ac', '1', '-ar', '16000', '-b:a', '32k', compressed]);
  const chunks = [];
  if (statSync(compressed).size > 24 * 1024 * 1024) {
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', compressed, '-f', 'segment', '-segment_time', '1800', '-reset_timestamps', '1', '-c', 'copy', join(workDir, 'chunk-%03d.mp3')]);
    for (const f of readdirSync(workDir).filter(f => /^chunk-\d+\.mp3$/.test(f)).sort()) chunks.push(join(workDir, f));
  } else chunks.push(compressed);
  const parts = [];
  for (const chunk of chunks) {
    const form = new FormData();
    form.append('file', new Blob([readFileSync(chunk)], { type: 'audio/mpeg' }), basename(chunk));
    form.append('model', process.env.TRANSCRIPTION_MODEL || 'whisper-1');
    const response = await fetch(process.env.TRANSCRIPTION_URL, {
      method: 'POST',
      headers: process.env.TRANSCRIPTION_API_KEY ? { Authorization: 'Bearer ' + process.env.TRANSCRIPTION_API_KEY } : {},
      body: form,
    });
    if (!response.ok) throw Error(`Transcription service returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
    const data = await response.json();
    if (typeof data.text !== 'string') throw Error('Transcription service returned no text.');
    parts.push(data.text.trim());
  }
  return { text: parts.filter(Boolean).join('\n\n'), file: compressed, auto: false };
}

export async function extractVideo(inputUrl, { outDir = 'private/youtube', outFile = '', lang = 'en', audio = false, title = '' } = {}) {
  const { id, url } = parseYouTubeUrl(inputUrl);
  if (!hasCommand('yt-dlp')) {
    throw Error('yt-dlp is required. Install it first (macOS: brew install yt-dlp; Linux: use your package manager or pipx install yt-dlp).');
  }
  const workDir = mkdtempSync(join(tmpdir(), 'bg-youtube-'));
  try {
    let result = null;
    let method = 'YouTube captions';
    if (!audio) {
      try { result = extractCaptions(url, workDir, lang); } catch (error) { console.warn('Caption download issue:', error.message.split('\n')[0]); }
    }
    if (!result) {
      if (!audio) console.warn('No captions found; falling back to audio transcription.');
      try { result = await transcribeAudio(url, workDir, lang); method = 'Audio transcription'; }
      catch (error) {
        if (!audio) throw Error(`No captions were available and audio fallback failed: ${error.message}`);
        throw error;
      }
    }
    const videoTitle = title || googleVideoTitle(url) || id;
    const note = result.auto ? 'YouTube automatic captions may contain errors; verify names and numbers against the video.' : '';
    const methodLabel = method === 'YouTube captions'
      ? `YouTube captions (${result.auto ? 'automatic' : 'manual/provided'}, language: ${lang})`
      : `Audio transcription (${process.env.TRANSCRIPTION_URL ? 'OpenAI-compatible endpoint' : 'local'})`;
    const text = cleanCaptions(result.text) || result.text.trim();
    const parts = splitForIngestion(text);
    const paths = [];
    const base = outFile ? resolve(outFile) : resolve(outDir, `${id}.md`);
    mkdirSync(dirname(base), { recursive: true });
    parts.forEach((part, index) => {
      const suffix = parts.length > 1 ? `-part${index + 1}` : '';
      const path = base.replace(/\.md$/i, '') + suffix + '.md';
      const body = transcriptMarkdown({
        id, title: videoTitle + (parts.length > 1 ? ` (part ${index + 1}/${parts.length})` : ''),
        sourceUrl: url, text: part, method: methodLabel, note,
      });
      writeFileSync(path, body, 'utf8');
      paths.push(path);
    });
    return { id, url, title: videoTitle, paths, characters: text.length, method: methodLabel };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main() {
  loadDotEnv();
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: node scripts/youtube-private.mjs <youtube-url> [options]

Extracts one or more YouTube videos into private Markdown (not committed or served).
Default output: private/youtube/<video-id>.md (gitignored, two nested levels).

Options:
  --out <file>        Output Markdown path (default private/youtube/<video-id>.md)
  --lang <code>       Caption language (default en)
  --audio             Download audio and transcribe with TRANSCRIPTION_URL instead of captions
  --title <text>      Override the video title

The web server never downloads YouTube content. To use the transcript in your
BetterGaming workspace: add a Local game (private library), open Knowledge Studio,
select that game, Contribute -> Text or document, upload the generated .md file,
confirm source permission, and Process & save.`);
    return;
  }
  const options = { outDir: 'private/youtube', outFile: '', lang: 'en', audio: false, title: '' };
  const urls = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--audio') options.audio = true;
    else if (arg === '--out') options.outFile = args[++i] || '';
    else if (arg === '--lang') options.lang = args[++i] || 'en';
    else if (arg === '--title') options.title = args[++i] || '';
    else if (arg.startsWith('-')) throw Error(`Unknown option: ${arg}`);
    else urls.push(arg);
  }
  if (!urls.length) throw Error('Provide at least one YouTube URL.');
  for (const url of urls) {
    const result = await extractVideo(url, options);
    console.log(`\nSaved transcript: ${result.paths.join(', ')}`);
    console.log(`Method: ${result.method} | ${result.characters.toLocaleString()} characters`);
    console.log('Private import: create/select a Local game in BetterGaming, open Knowledge Studio -> Contribute -> Text or document, upload the .md file, confirm permission, then Process & save.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error('Error:', error.message); process.exitCode = 1; });
}
