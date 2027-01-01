// Native projects are generated locally/CI and deliberately not committed.
// Apply the permission declarations every time they are generated or synced.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
async function edit(relative,transform){
 const path=fileURLToPath(new URL(relative,root));
 let original;
 try{original=await readFile(path,'utf8');}catch(error){if(error.code==='ENOENT')return;throw error;}
 const next=transform(original);
 if(next!==original)await writeFile(path,next);
}
await edit('ios/App/App/Info.plist',xml=>{
 const permissions={
  NSMicrophoneUsageDescription:'Record your questions for voice input in BetterGaming.',
  NSSpeechRecognitionUsageDescription:'Convert your spoken questions to editable text.'
 };
 for(const [key,value] of Object.entries(permissions)){
  if(xml.includes('<key>'+key+'</key>'))continue;
  if(!xml.includes('<dict>'))throw Error('Unexpected Info.plist format');
  xml=xml.replace('<dict>','<dict>\n\t<key>'+key+'</key>\n\t<string>'+value+'</string>');
 }
 return xml;
});
await edit('android/app/src/main/AndroidManifest.xml',xml=>{
 if(/android:name\s*=\s*["']android\.permission\.RECORD_AUDIO["']/.test(xml))return xml;
 if(!xml.includes('<application'))throw Error('Unexpected AndroidManifest.xml format');
 return xml.replace('<application','<uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <application');
});
