import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateDocx,readPdf,MAX_PDF_PAGES} from '../server/extract.mjs';

test('expanded Word archive budget measures actual bytes and limits entry count',async()=>{
 const {default:JSZip}=await import('jszip');
 const zip=new JSZip();
 zip.file('word/document.xml','x'.repeat(4096));
 zip.file('word/styles.xml','y'.repeat(4096));
 const buffer=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
 await validateDocx(buffer,{maxBytes:8192});
 await assert.rejects(validateDocx(buffer,{maxBytes:8191}),{status:413});
 await assert.rejects(validateDocx(buffer,{maxEntries:1}),{status:413});
});

test('PDF page limit rejects before extraction and always disposes the document',async()=>{
 let destroyed=0;
 const open=async()=>({numPages:MAX_PDF_PAGES+1,destroy:async()=>{destroyed++;}});
 await assert.rejects(readPdf(Buffer.from('pdf'),{open,extract:async()=>assert.fail('Over-limit PDF must not extract pages')}),{status:413});
 assert.equal(destroyed,1);
 const valid=async()=>({numPages:1,destroy:async()=>{destroyed++;}});
 assert.equal(await readPdf(Buffer.from('pdf'),{open:valid,extract:async()=>({text:'Guide text'})}),'Guide text');
 assert.equal(destroyed,2);
});
