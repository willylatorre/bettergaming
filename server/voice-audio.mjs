import {spawn} from 'node:child_process';
import {MAX_VOICE_BYTES} from '../shared/chat-voice.mjs';

const RATE=16000,MAX_SECONDS=60,MAX_PCM=RATE*2*MAX_SECONDS;
const formats={'audio/webm':'matroska','audio/mp4':'mov','audio/x-m4a':'mov','audio/ogg':'ogg','audio/wav':'wav','audio/mpeg':'mp3','audio/aac':'aac'};
const invalid=message=>Object.assign(Error(message),{status:400});
// Decode a bounded prefix, not container-reported duration (which can be absent
// or forged). Pass only normalized, duration-bounded audio to the provider.
export async function normalizeVoiceAudio(bytes,type,{signal}={}){
 const format=formats[type];
 if(!format||!bytes.length||bytes.length>MAX_VOICE_BYTES)throw invalid('Invalid recording.');
 signal?.throwIfAborted();
 const pcm=await new Promise((resolve,reject)=>{
  const child=spawn('ffmpeg',['-nostdin','-v','error','-xerror','-max_alloc','67108864','-protocol_whitelist','pipe','-threads','1','-f',format,'-i','pipe:0','-map','0:a:0','-vn','-sn','-dn','-t',String(MAX_SECONDS+1),'-ac','1','-ar',String(RATE),'-f','s16le','pipe:1'],{stdio:['pipe','pipe','ignore'],signal});
  const chunks=[];let total=0,settled=false;
  const fail=error=>{if(settled)return;settled=true;clearTimeout(timer);child.kill('SIGKILL');reject(error);};
  const timer=setTimeout(()=>fail(invalid('Recording could not be decoded in time.')),10000);
  child.on('error',error=>fail(error.name==='AbortError'?error:invalid('Recording could not be decoded.')));
  child.stdin.on('error',()=>{});
  child.stdout.on('data',chunk=>{total+=chunk.length;if(total>MAX_PCM){fail(invalid('Recording exceeds 60 seconds.'));return;}chunks.push(chunk);});
  child.on('close',code=>{if(settled)return;if(code!==0||!total||total%2)return fail(invalid('Invalid or unsupported recording.'));settled=true;clearTimeout(timer);resolve(Buffer.concat(chunks,total));});
  child.stdin.end(bytes);
 });
 // A valid PCM WAV has explicit lengths; ffmpeg's nonseekable WAV output cannot
 // reliably populate these fields. Audio and normalized output stay in memory.
 const header=Buffer.alloc(44);
 header.write('RIFF',0);header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);
 header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
 header.writeUInt32LE(RATE,24);header.writeUInt32LE(RATE*2,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);
 header.write('data',36);header.writeUInt32LE(pcm.length,40);
 return Buffer.concat([header,pcm]);
}
