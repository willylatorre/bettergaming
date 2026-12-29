import mammoth from 'mammoth';
import { extractText as extractPdfText } from 'unpdf';

export const MAX_EXTRACTED_TEXT = 120000;

function normalize(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_EXTRACTED_TEXT);
}

function extensionOf(name = '') {
  const match = /\.([a-z0-9]+)$/i.exec(String(name));
  return match ? match[1].toLowerCase() : '';
}

export async function extractTextFromFile(name, mime, buffer, parsers = {}) {
  if (!buffer?.length) throw Object.assign(Error('The uploaded file is empty.'), { status: 400 });
  const extension = extensionOf(name);
  const type = String(mime || '').toLowerCase();
  let text = '';

  if (['txt', 'md', 'vtt', 'srt'].includes(extension) || type === 'text/plain' || type === 'text/markdown') {
    text = buffer.toString('utf8');
  } else if (extension === 'docx' || type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const extract = parsers.docx || (async input => (await mammoth.extractRawText({ buffer: input })).value);
    text = await extract(buffer);
  } else if (extension === 'pdf' || type === 'application/pdf') {
    const extract = parsers.pdf || (async input => (await extractPdfText(new Uint8Array(input), { mergePages: true })).text);
    text = await extract(buffer);
  } else if (extension === 'doc' || type === 'application/msword') {
    throw Object.assign(Error('Legacy .doc files are not supported. Save the document as .docx or PDF and upload it again.'), { status: 400 });
  } else {
    throw Object.assign(Error('Upload a text, Markdown, PDF or Word (.docx) document.'), { status: 400 });
  }

  const normalized = normalize(text);
  if (normalized.length < 20) throw Object.assign(Error('No readable text was found in the uploaded file.'), { status: 400 });
  return normalized;
}
