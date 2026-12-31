import sharp from 'sharp';
import {imageDataType,MAX_CHAT_IMAGES,MAX_IMAGE_DATA_LENGTH} from '../shared/chat-images.mjs';

const MAX_PIXELS=4_000_000,MAX_EDGE=1600;
const failure=(message,status=400)=>Object.assign(Error(message),{status});

// The wire size alone is not a decoded pixel bound. Decode under libvips' limit,
// reject animated/multipage images, enforce the declared format, and re-encode
// without metadata. failOn:'warning' rejects truncated image data.
export async function normalizeChatImages(urls){
 if(!Array.isArray(urls)||urls.length>MAX_CHAT_IMAGES)throw failure('Too many pictures.');
 const result=[];
 for(const url of urls){
  const type=imageDataType(url);
  if(!type)throw failure('Invalid screenshot.');
  try{
   const image=sharp(Buffer.from(url.slice(url.indexOf(',')+1),'base64'),{limitInputPixels:MAX_PIXELS,failOn:'warning',sequentialRead:true});
   const info=await image.metadata();
   if(info.format!==type.slice(6)||!info.width||!info.height||info.width*info.height>MAX_PIXELS||(info.pages??1)>1)throw Error();
   let normalized;
   for(const [size,quality] of [[MAX_EDGE,85],[1400,75],[1100,65],[800,55]]){
    const bytes=await image.clone().autoOrient().resize(size,size,{fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).jpeg({quality}).toBuffer();
    const candidate='data:image/jpeg;base64,'+bytes.toString('base64');
    if(candidate.length<=MAX_IMAGE_DATA_LENGTH){normalized=candidate;break;}
   }
   if(!normalized)throw Error();
   result.push(normalized);
  }catch{throw failure('Invalid or oversized screenshot. Choose a still JPEG, PNG or WebP under 4 megapixels after compression.');}
 }
 return result;
}
