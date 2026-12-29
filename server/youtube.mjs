// Server-side YouTube transcript extraction. Callers must enforce admin-only access.
// Uses yt-dlp for captions/audio and ffmpeg for audio compression; audio fallback
// transcribes with OpenRouter using the shared OPENROUTER_API_KEY.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function parseYouTubeUrl(input) {
  let url;
  try { url = new URL(String(input).trim()); } catch { throw Object.assign(Error('Provide a valid YouTube URL.'), { status: 400 }); }
  const host = url.hostname.replace(/^www\.|^m\./, '').toLowerCase();
  let id = '';
  if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
  else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
    else if (/^\/(shorts|embed|live)\/[\w-]+/.test(url.pathname)) id = url.pathname.split('/')[2] || '';
  }
  if (!/^[\w-]{11}$/.test(id)) throw Object.assign(Error('Could not find a YouTube video ID in that URL.'), { status: 400 });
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

const ytDlp = () => process.env.YT_DLP_PATH || 'yt-dlp';
const ffmpeg = () => process.env.FFMPEG_PATH || 'ffmpeg';

function hasCommand(cmd) {
  const result = spawnSync(cmd, ['--version'], { stdio: 'ignore', timeout: 10000 });
  return !result.error && result.status === 0;
}

function run(cmd, args, { timeout = 90000 } = {}) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) {
    if (result.error.code === 'ENOENT') throw Object.assign(Error(`${cmd} is not installed on this server.`), { status: 503, code: 'DEPENDENCY_MISSING' });
    if (result.error.code === 'ETIMEDOUT') throw Object.assign(Error(`${cmd} timed out.`), { status: 504 });
    throw Object.assign(Error(`${cmd} failed: ${result.error.message}`), { status: 502 });
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().split('\n').slice(-4).join('\n');
    throw Object.assign(Error(`${cmd} failed (${result.status})${detail ? ': ' + detail : ''}`), { status: 502 });
  }
  return (result.stdout || '').trim();
}

function googleVideoTitle(url, maxDuration) {
  try {
    const out = spawnSync(ytDlp(), ['--skip-download', '--no-playlist', '--no-warnings', '--match-filter', `duration <= ${maxDuration}`, '--print', '%(title)s', url], { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
    return out.status === 0 ? (out.stdout || '').trim().split('\n')[0] : '';
  } catch { return ''; }
}

function extractCaptions(url, workDir, lang, maxDuration) {
  run(ytDlp(), [
    '--skip-download', '--no-warnings', '--no-playlist',
    '--match-filter', `duration <= ${maxDuration}`,
    '--write-subs', '--write-auto-subs',
    '--sub-langs', `${lang}.*,${lang}`,
    '--sub-format', 'vtt/srt/best', '--convert-subs', 'vtt',
    '-o', join(workDir, '%(id)s.%(ext)s'), url,
  ], { timeout: 90000 });
  const files = readdirSync(workDir).filter(f => /\.(vtt|srt)$/i.test(f));
  if (!files.length) return null;
  const preferred = files.find(f => new RegExp(`\\.${lang}\\.(vtt|srt)$`, 'i').test(f)) || files[0];
  const raw = readFileSync(join(workDir, preferred), 'utf8');
  const auto = /auto/i.test(preferred) || /\bauto-generated\b/i.test(raw);
  return { text: cleanCaptions(raw), file: preferred, auto };
}

export function openRouterTranscriptionUrl() {
  const base = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  return `${base}/audio/transcriptions`;
}

export function openRouterTranscriptionModel() {
  return process.env.OPENROUTER_TRANSCRIPTION_MODEL || 'openai/whisper-large-v3-turbo';
}

export async function transcribeWithOpenRouter(buffer, format = 'mp3', { language = '', model = openRouterTranscriptionModel(), fetchImpl = fetch } = {}) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw Object.assign(Error('No captions found, and OPENROUTER_API_KEY is not configured on the server for audio transcription.'), { status: 503 });
  const payload = { model, input_audio: { data: buffer.toString('base64'), format } };
  if (language) payload.language = language;
  let response;
  try {
    response = await fetchImpl(openRouterTranscriptionUrl(), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180000),
    });
  } catch (error) {
    throw Object.assign(Error(`OpenRouter transcription request failed: ${error.message}`), { status: 504 });
  }
  if (!response.ok) throw Object.assign(Error(`OpenRouter transcription returned ${response.status}: ${(await response.text()).slice(0, 200)}`), { status: 502 });
  const data = await response.json();
  if (typeof data.text !== 'string') throw Object.assign(Error('OpenRouter transcription returned no text.'), { status: 502 });
  return data;
}

async function transcribeAudio(url, workDir, maxDuration, lang) {
  if (!process.env.OPENROUTER_API_KEY) throw Object.assign(Error('No captions found, and OPENROUTER_API_KEY is not configured on the server for audio transcription.'), { status: 503 });
  if (!hasCommand(ffmpeg())) throw Object.assign(Error('ffmpeg is not installed on this server.'), { status: 503, code: 'DEPENDENCY_MISSING' });
  run(ytDlp(), [
    '--no-warnings', '--no-playlist',
    '--match-filter', `duration <= ${maxDuration}`,
    '--max-filesize', '150M',
    '-f', 'bestaudio/best', '-o', join(workDir, 'audio.%(ext)s'), url,
  ], { timeout: 180000 });
  const downloaded = readdirSync(workDir).find(f => f.startsWith('audio.'));
  if (!downloaded) throw Object.assign(Error('YouTube did not provide an audio file (video may be too long or unavailable).'), { status: 422 });
  const compressed = join(workDir, 'audio-16k.mp3');
  run(ffmpeg(), ['-y', '-loglevel', 'error', '-i', join(workDir, downloaded), '-ac', '1', '-ar', '16000', '-b:a', '32k', compressed], { timeout: 120000 });
  const chunks = [];
  // Keep each raw chunk well below the OpenRouter request limit (base64 adds ~33%).
  if (statSync(compressed).size > 12 * 1024 * 1024) {
    run(ffmpeg(), ['-y', '-loglevel', 'error', '-i', compressed, '-f', 'segment', '-segment_time', '1800', '-reset_timestamps', '1', '-c', 'copy', join(workDir, 'chunk-%03d.mp3')], { timeout: 120000 });
    for (const f of readdirSync(workDir).filter(f => /^chunk-\d+\.mp3$/.test(f)).sort()) chunks.push(join(workDir, f));
  } else chunks.push(compressed);
  const parts = [];
  for (const chunk of chunks) {
    const data = await transcribeWithOpenRouter(readFileSync(chunk), 'mp3', { language: lang });
    parts.push(data.text.trim());
  }
  return { text: parts.filter(Boolean).join('\n\n'), file: compressed, auto: false };
}

export async function extractYouTube(inputUrl, { lang = 'en', audio = false, title = '', maxDuration = 7200, maxChars = Infinity } = {}) {
  const { id, url } = parseYouTubeUrl(inputUrl);
  if (!hasCommand(ytDlp())) throw Object.assign(Error('YouTube extraction is unavailable: yt-dlp is not installed on this server.'), { status: 503, code: 'DEPENDENCY_MISSING' });
  const workDir = mkdtempSync(join(tmpdir(), 'bg-youtube-'));
  try {
    let result = null;
    let method = 'YouTube captions';
    if (!audio) {
      try { result = extractCaptions(url, workDir, lang, maxDuration); } catch (error) { if (error.code === 'DEPENDENCY_MISSING') throw error; console.warn('YouTube captions issue:', error.message.split('\n')[0]); }
    }
    if (!result) {
      if (!audio) console.warn('No YouTube captions found; falling back to audio transcription.');
      try { result = await transcribeAudio(url, workDir, maxDuration, lang); method = 'Audio transcription'; }
      catch (error) {
        if (!audio) error.message = `No captions were available and audio fallback failed: ${error.message}`;
        throw error;
      }
    }
    const videoTitle = title || googleVideoTitle(url, maxDuration) || id;
    const note = result.auto ? 'YouTube automatic captions may contain errors; verify names and numbers against the video.' : '';
    const methodLabel = method === 'YouTube captions'
      ? `YouTube captions (${result.auto ? 'automatic' : 'manual/provided'}, language: ${lang})`
      : `Audio transcription (OpenRouter ${openRouterTranscriptionModel()})`;
    const fullText = cleanCaptions(result.text) || result.text.trim();
    const truncated = fullText.length > maxChars;
    const text = truncated ? fullText.slice(0, maxChars) : fullText;
    return {
      id, url, title: videoTitle, text, parts: splitForIngestion(text),
      method: methodLabel, auto: result.auto, truncated, fullLength: fullText.length,
      note, source: url,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
