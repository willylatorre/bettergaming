#!/usr/bin/env node
// Local-only wrapper around the shared YouTube extractor for the repository owner.
// The web app uses server/youtube.mjs through an admin-only endpoint instead.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractYouTube, parseYouTubeUrl, cleanCaptions, transcriptMarkdown, splitForIngestion } from '../server/youtube.mjs';

export { parseYouTubeUrl, cleanCaptions, transcriptMarkdown, splitForIngestion };

function loadDotEnv() {
  if (!existsSync('.env')) return;
  try {
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* optional */ }
}

export async function extractVideo(inputUrl, { outDir = 'private/youtube', outFile = '', lang = 'en', audio = false, title = '' } = {}) {
  const result = await extractYouTube(inputUrl, { lang, audio, title });
  const parts = result.parts;
  const paths = [];
  const base = outFile ? resolve(outFile) : resolve(outDir, `${result.id}.md`);
  mkdirSync(dirname(base), { recursive: true });
  parts.forEach((part, index) => {
    const suffix = parts.length > 1 ? `-part${index + 1}` : '';
    const path = base.replace(/\.md$/i, '') + suffix + '.md';
    const body = transcriptMarkdown({
      id: result.id,
      title: result.title + (parts.length > 1 ? ` (part ${index + 1}/${parts.length})` : ''),
      sourceUrl: result.url,
      text: part,
      method: result.method,
      note: result.note,
    });
    writeFileSync(path, body, 'utf8');
    paths.push(path);
  });
  return { id: result.id, url: result.url, title: result.title, paths, characters: result.text.length, method: result.method };
}

async function main() {
  loadDotEnv();
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: node scripts/youtube-private.mjs <youtube-url> [options]

Extracts one or more YouTube videos into private Markdown (not committed or served).
Default output: private/youtube/<video-id>.md (gitignored, two nested levels).
For the in-app admin-only endpoint use POST /api/admin/youtube/extract instead.

Options:
  --out <file>        Output Markdown path (default private/youtube/<video-id>.md)
  --lang <code>       Caption language (default en)
  --audio             Download audio and transcribe with OpenRouter (OPENROUTER_API_KEY) instead of captions
  --title <text>      Override the video title`);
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
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error('Error:', error.message); process.exitCode = 1; });
}
