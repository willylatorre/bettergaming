export const MAX_VOICE_BYTES=3*1024*1024;
export const VOICE_AUDIO_TYPES=Object.freeze({'audio/webm':'webm','audio/mp4':'m4a','audio/ogg':'ogg','audio/wav':'wav','audio/mpeg':'mp3','audio/aac':'aac','audio/x-m4a':'m4a'});
export function voiceAudioType(value){
 const type=typeof value==='string'?value.split(';',1)[0].trim().toLowerCase():'';
 return Object.hasOwn(VOICE_AUDIO_TYPES,type)?type:null;
}
