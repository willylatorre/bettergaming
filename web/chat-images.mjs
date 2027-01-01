import {IMAGE_TYPES,imageDataType,MAX_IMAGE_DATA_LENGTH} from '../shared/chat-images.mjs';

function read(file,signal){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const reader=new FileReader(),abort=()=>reader.abort();
  const cleanup=()=>signal?.removeEventListener('abort',abort);
  reader.onload=()=>{cleanup();resolve(reader.result);};
  reader.onerror=()=>{cleanup();reject(Error('Unable to read image.'));};
  reader.onabort=()=>{cleanup();reject(new DOMException('Attachment cancelled','AbortError'));};
  signal?.addEventListener('abort',abort,{once:true});reader.readAsDataURL(file);
 });
}
export async function prepareChatImage(file,signal){
 if(!IMAGE_TYPES.includes(file.type))throw Error('Choose a JPEG, PNG or WebP image.');
 if(file.size>15*1024*1024)throw Error('Choose an image smaller than 15 MB.');
 const original=await read(file,signal);signal?.throwIfAborted();
 const image=new Image(),abort=()=>{image.src='';};
 signal?.addEventListener('abort',abort,{once:true});
 try{
  image.src=original;await image.decode();signal?.throwIfAborted();
  let width=image.naturalWidth,height=image.naturalHeight;
  if(!width||!height||width*height>16_000_000)throw Error('Choose an image under 16 megapixels.');
  const scale=Math.min(1,1600/Math.max(width,height));width=Math.max(1,Math.round(width*scale));height=Math.max(1,Math.round(height*scale));
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Unable to resize image.');
  // Always normalize, even small files, to strip metadata.
  for(let attempt=0;attempt<5;attempt++){
   signal?.throwIfAborted();
   canvas.width=width;canvas.height=height;ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(image,0,0,width,height);
   const url=canvas.toDataURL('image/jpeg',0.82-attempt*0.07);
   if(url.length<=MAX_IMAGE_DATA_LENGTH&&imageDataType(url))return url;
   width=Math.max(1,Math.round(width*.8));height=Math.max(1,Math.round(height*.8));
  }
  throw Error('Image is too large. Try cropping it first.');
 }finally{signal?.removeEventListener('abort',abort);image.src='';}
}
