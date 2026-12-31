import {extractTextFromFile} from './extract.mjs';
import {ExtractionError,MAX_UPLOAD_BYTES} from './extract-errors.mjs';

process.once('message',async ({name,mime,buffer})=>{
 let result;
 try{
  if(!Buffer.isBuffer(buffer)||buffer.length>MAX_UPLOAD_BYTES)throw new ExtractionError('Upload exceeds 12 MB.',413);
  result={text:await extractTextFromFile(name,mime,buffer)};
 }catch(error){
  result=error instanceof ExtractionError?{error:error.message,status:error.status}:{error:'Could not read this document. Check that the file is valid and not encrypted, or upload plain text.',status:400};
 }
 // Never expose parser warnings, stack traces, raw document contents or credentials in logs.
 process.send(result,()=>process.exit(0));
});
