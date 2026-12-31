// Loaded only by the disposable parser process, not the HTTP server.
import {Writable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {ExtractionError,MAX_EXTRACTED_TEXT} from './extract-errors.mjs';
export {MAX_EXTRACTED_TEXT};
export const MAX_DOCX_EXPANDED_BYTES=48*1024*1024;
export const MAX_DOCX_ENTRIES=2048;
export const MAX_PDF_PAGES=200;

function normalize(text){
 return String(text||'').replace(/\r\n?/g,'\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,MAX_EXTRACTED_TEXT);
}

// Measure the actual streamed decompressed bytes, not the archive's declared sizes.
// Mammoth uses the same ZIP implementation; no extracted files are written to disk.
export async function validateDocx(buffer,{maxBytes=MAX_DOCX_EXPANDED_BYTES,maxEntries=MAX_DOCX_ENTRIES}={}){
 const {default:JSZip}=await import('jszip');
 const zip=await JSZip.loadAsync(buffer);
 const entries=Object.values(zip.files);
 if(entries.length>maxEntries)throw new ExtractionError('Word document has too many archive entries.',413);
 let total=0;
 for(const entry of entries){
  if(entry.dir)continue;
  await pipeline(entry.nodeStream('nodebuffer'),new Writable({write(chunk,encoding,callback){
   total+=chunk.length;
   if(total>maxBytes)return callback(new ExtractionError('Word document expands beyond the allowed size. Split it into smaller documents.',413));
   callback();
  }}));
 }
}

async function readDocx(buffer){
 await validateDocx(buffer);
 const {default:mammoth}=await import('mammoth');
 return (await mammoth.extractRawText({buffer})).value;
}

export async function readPdf(buffer,{open,extract}={}){
 if(!open||!extract){
  const pdf=await import('unpdf');
  open??=pdf.getDocumentProxy;extract??=pdf.extractText;
 }
 const pdf=await open(new Uint8Array(buffer));
 try{
  if(pdf.numPages>MAX_PDF_PAGES)throw new ExtractionError('PDF exceeds 200 pages. Split it into smaller documents.',413);
  return (await extract(pdf,{mergePages:true})).text;
 }finally{await pdf.destroy();}
}

export async function extractTextFromFile(name,mime,buffer,parsers={}){
 if(!buffer?.length)throw new ExtractionError('The uploaded file is empty.');
 const extension=/\.([a-z0-9]+)$/i.exec(String(name||''))?.[1]?.toLowerCase()||'',type=String(mime||'').toLowerCase();
 let text;
 if(['txt','md','vtt','srt'].includes(extension)||type==='text/plain'||type==='text/markdown')text=buffer.toString('utf8');
 else if(extension==='docx'||type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document')text=await (parsers.docx||readDocx)(buffer);
 else if(extension==='pdf'||type==='application/pdf')text=await (parsers.pdf||readPdf)(buffer);
 else if(extension==='doc'||type==='application/msword')throw new ExtractionError('Legacy .doc files are not supported. Save the document as .docx or PDF and upload it again.');
 else throw new ExtractionError('Upload a text, Markdown, PDF or Word (.docx) document.');
 const normalized=normalize(text);
 if(normalized.length<20)throw new ExtractionError('No readable text was found in the uploaded file.');
 return normalized;
}
