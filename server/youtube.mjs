// Server-side YouTube transcript extraction. Callers must enforce admin-only access.
// Uses yt-dlp for captions/audio and ffmpeg for audio compression; audio fallback
// transcribes with OpenRouter using the shared OPENROUTER_API_KEY.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TranscriptFetch } from 'transcriptfetch';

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

const exec=promisify(execFile);
const ytArgs=['--ignore-config','--js-runtimes','node','--no-playlist'];
function ytError(message,status=502,code='YOUTUBE_EXTRACTION_FAILED'){return Object.assign(Error(message),{status,code});}
async function hasCommand(cmd,args=['--version']) {
  try { await exec(cmd,args,{timeout:10000,maxBuffer:1024*1024});return true; } catch {return false;}
}
async function run(cmd,args,{timeout=90000}={}) {
  try {const {stdout}=await exec(cmd,args,{encoding:'utf8',timeout,maxBuffer:8*1024*1024});return stdout.trim();}
  catch(error){
    if(error.code==='ENOENT')throw ytError('A required extraction tool is not installed on the server.',503,'DEPENDENCY_MISSING');
    if(error.killed||error.code==='ETIMEDOUT')throw ytError('The extraction tool timed out. Try a shorter video or paste notes.',504);
    const output=String(error.stderr||'');
    if(/age.restrict|private video|members.only/i.test(output))throw ytError('YouTube requires sign-in or restricts access to this video. Use an authorized transcript or notes instead.',502,'YOUTUBE_ACCESS_RESTRICTED');
    if(/429|too many requests/i.test(output))throw ytError('YouTube is rate limiting the server. Try later or provide a transcript.',502,'YOUTUBE_RATE_LIMIT');
    if(/not a bot/i.test(output))throw ytError('YouTube could not verify automated access from this server.',502,'YOUTUBE_SERVER_ACCESS');
    if(/sign in/i.test(output))throw ytError('YouTube requires sign-in or restricts access to this video. Use an authorized transcript or notes instead.',502,'YOUTUBE_ACCESS_RESTRICTED');
    throw ytError(cmd===ffmpeg()?'Audio compression failed. Try a transcript instead.':'YouTube could not retrieve this video or its captions. Check that it is publicly accessible.');
  }
}
async function googleVideoTitle(url,maxDuration){
  try{return (await run(ytDlp(),[...ytArgs,'--skip-download','--no-warnings','--match-filter',`duration <= ${maxDuration}`,'--print','%(title)s',url],{timeout:30000})).split('\n')[0];}catch{return '';}
}
async function extractCaptions(url,workDir,lang,maxDuration) {
  await run(ytDlp(),[
    ...ytArgs,'--skip-download','--no-warnings',
    '--match-filter',`duration <= ${maxDuration}`,
    '--write-subs','--write-auto-subs','--sub-langs',`${lang}.*,${lang}`,
    '--sub-format','vtt/srt/best','--convert-subs','vtt',
    '-o',join(workDir,'%(id)s.%(ext)s'),url
  ]);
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
  if (!response.ok) throw ytError(`OpenRouter transcription failed (HTTP ${response.status}). Check the configured speech-to-text model and server key.`);
  const data = await response.json();
  if (typeof data.text !== 'string' || !data.text.trim()) throw Object.assign(Error('OpenRouter transcription returned no text.'), { status: 502 });
  return data;
}

async function transcribeAudio(url, workDir, maxDuration, lang, fetchImpl) {
  if (!process.env.OPENROUTER_API_KEY) throw Object.assign(Error('No captions found, and OPENROUTER_API_KEY is not configured on the server for audio transcription.'), { status: 503 });
  if (!(await hasCommand(ffmpeg(), ['-version']))) throw Object.assign(Error('ffmpeg is not installed on this server.'), { status: 503, code: 'DEPENDENCY_MISSING' });
  await run(ytDlp(), [
    ...ytArgs,'--no-warnings',
    '--match-filter', `duration <= ${maxDuration}`,
    '--max-filesize', '150M',
    '-f', 'bestaudio/best', '-o', join(workDir, 'audio.%(ext)s'), url,
  ], { timeout: 180000 });
  const downloaded = readdirSync(workDir).find(f => f.startsWith('audio.'));
  if (!downloaded) throw Object.assign(Error('YouTube did not provide an audio file (video may be too long or unavailable).'), { status: 422 });
  const compressed = join(workDir, 'audio-16k.mp3');
  await run(ffmpeg(), ['-y', '-loglevel', 'error', '-i', join(workDir, downloaded), '-ac', '1', '-ar', '16000', '-b:a', '32k', compressed], { timeout: 120000 });
  const chunks = [];
  // Keep each raw chunk well below the OpenRouter request limit (base64 adds ~33%).
  if (statSync(compressed).size > 12 * 1024 * 1024) {
    await run(ffmpeg(), ['-y', '-loglevel', 'error', '-i', compressed, '-f', 'segment', '-segment_time', '1800', '-reset_timestamps', '1', '-c', 'copy', join(workDir, 'chunk-%03d.mp3')], { timeout: 120000 });
    for (const f of readdirSync(workDir).filter(f => /^chunk-\d+\.mp3$/.test(f)).sort()) chunks.push(join(workDir, f));
  } else chunks.push(compressed);
  const parts = [];
  for (const chunk of chunks) {
    const data = await transcribeWithOpenRouter(readFileSync(chunk), 'mp3', { language: lang, fetchImpl });
    parts.push(data.text.trim());
  }
  return { text: parts.filter(Boolean).join('\n\n'), file: compressed, auto: false };
}

// The SDK accepts an origin, not the full transcript endpoint. Only send the
// TranscriptFetch key to its documented HTTPS origin.
export function transcriptFetchOrigin(value = process.env.TRANSCRIPTION_URL) {
  if (!value) return process.env.TRANSCRIPTION_API_KEY?.startsWith('tf_live_') ? 'https://transcriptfetch.com' : null;
  try {
    const url = new URL(value);
    return url.origin === 'https://transcriptfetch.com' && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

// TranscriptFetch is the last resort after the budgeted OpenRouter audio path.
// The provider is optional and receives only the canonical public video ID.
async function providerCaptions(id,url,{lang,title,maxDuration,maxChars,fetchImpl}){
  const baseUrl=transcriptFetchOrigin(),apiKey=process.env.TRANSCRIPTION_API_KEY;
  if(!baseUrl||!apiKey)return null;
  let result;
  const invalid=()=>ytError('TranscriptFetch could not return usable public captions.',502,'CAPTION_PROVIDER_FAILED');
  try{
    const client=new TranscriptFetch({apiKey,baseUrl,fetch:fetchImpl,timeout:30000,maxRetries:0});
    result=await client.transcripts.video(id,{mode:'captions',language:lang,timestamps:false});
  }catch(error){
    console.warn('TranscriptFetch fallback failed:',error?.name||'Error');
    throw invalid();
  }
  if(result?.videoId!==id||result.platform!=='youtube'||result.source!=='captions'||
     !Number.isFinite(result.duration)||result.duration<0)throw invalid();
  if(result.duration>maxDuration)throw ytError('This video exceeds the extraction duration limit. Provide a shorter authorized excerpt or notes.',422,'YOUTUBE_DURATION_LIMIT');
  if(typeof result.text!=='string'||!result.text.trim())throw invalid();
  const fullText=result.text.trim(),text=fullText.slice(0,maxChars);
  return {id,url,title:title||result.title||id,text,parts:splitForIngestion(text),
    method:'TranscriptFetch captions (language: '+(result.language||lang)+')',
    auto:false,truncated:fullText.length>maxChars,fullLength:fullText.length,
    note:'Caption accuracy is not verified; check names and numbers against the video.',source:url};
}

export async function extractYouTube(inputUrl,options={}){
  const {id,url}=parseYouTubeUrl(inputUrl);
  const {lang='en',title='',maxDuration=7200,maxChars=Infinity,fetchImpl=fetch,audio=false}=options;
  const nativeAvailable=await hasCommand(ytDlp());
  const workDir=nativeAvailable?mkdtempSync(join(tmpdir(),'bg-youtube-')):null;
  try{
    let result=null,captionError=null,method='YouTube captions';
    if(!nativeAvailable)captionError=ytError('YouTube extraction is unavailable: yt-dlp is not installed on this server.',503,'DEPENDENCY_MISSING');
    else if(!audio){
      try{result=await extractCaptions(url,workDir,lang,maxDuration);if(!result?.text?.trim())result=null;}
      catch(error){
        // Do not use either fallback to bypass a known access restriction or rate limit.
        if(['YOUTUBE_ACCESS_RESTRICTED','YOUTUBE_RATE_LIMIT'].includes(error.code))throw error;
        captionError=error;
        console.warn('YouTube captions issue:',error.code||'extraction failed');
      }
    }
    if(!result){
      let nativeError=captionError;
      // Only skip audio when native extraction cannot proceed. OpenRouter
      // transcription is covered by the existing budget; TranscriptFetch is
      // a separate paid service and should never be tried first.
      const nativeBlocked=!nativeAvailable||['DEPENDENCY_MISSING','YOUTUBE_SERVER_ACCESS'].includes(captionError?.code);
      if(!nativeBlocked){
        if(!audio)console.warn('No usable YouTube captions found; falling back to audio transcription.');
        try{result=await transcribeAudio(url,workDir,maxDuration,lang,fetchImpl);method='Audio transcription';}
        catch(error){
          if(audio||['YOUTUBE_ACCESS_RESTRICTED','YOUTUBE_RATE_LIMIT'].includes(error.code))throw error;
          error.message=[captionError?.message||'No usable captions were available.','Audio fallback: '+error.message].join(' ');
          nativeError=error;
        }
      }
      if(!result){
        if(audio)throw nativeError;
        try{
          const remote=await providerCaptions(id,url,{lang,title,maxDuration,maxChars,fetchImpl});
          if(remote)return remote;
        }catch(error){
          if(error.code==='YOUTUBE_DURATION_LIMIT')throw error;
          nativeError.message+=' '+error.message+' Provide an authorized transcript or notes instead.';
        }
        throw nativeError;
      }
    }
    const videoTitle=title||await googleVideoTitle(url,maxDuration)||id;
    const note=result.auto?'YouTube automatic captions may contain errors; verify names and numbers against the video.':'';
    const methodLabel=method==='YouTube captions'
      ? `YouTube captions (${result.auto?'automatic':'manual/provided'}, language: ${lang})`
      : `Audio transcription (OpenRouter ${openRouterTranscriptionModel()})`;
    const fullText=cleanCaptions(result.text)||result.text.trim();
    if(!fullText)throw ytError('Extraction returned no speech. Provide an authorized transcript or notes.',422);
    const text=fullText.slice(0,maxChars);
    return {id,url,title:videoTitle,text,parts:splitForIngestion(text),method:methodLabel,auto:result.auto,
      truncated:fullText.length>maxChars,fullLength:fullText.length,note,source:url};
  }finally{
    if(workDir)rmSync(workDir,{recursive:true,force:true});
  }
}
