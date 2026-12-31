import {IMAGE_TYPES,imageDataType,MAX_IMAGE_DATA_LENGTH} from '../shared/chat-images.mjs';

function read(file){
 return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Unable to read image.'));reader.readAsDataURL(file);});
}
export async function prepareChatImage(file){
 if(!IMAGE_TYPES.includes(file.type))throw Error('Choose a JPEG, PNG or WebP image.');
 if(file.size>15*1024*1024)throw Error('Choose an image smaller than 15 MB.');
 const original=await read(file);
 if(imageDataType(original))return original;
 const image=new Image();image.src=original;await image.decode();
 let width=image.naturalWidth,height=image.naturalHeight;
 const scale=Math.min(1,1600/Math.max(width,height));width=Math.max(1,Math.round(width*scale));height=Math.max(1,Math.round(height*scale));
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Unable to resize image.');
 for(let attempt=0;attempt<5;attempt++){
  canvas.width=width;canvas.height=height;ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.drawImage(image,0,0,width,height);
  const url=canvas.toDataURL('image/jpeg',0.82-attempt*0.07);
  if(url.length<=MAX_IMAGE_DATA_LENGTH&&imageDataType(url))return url;
  width=Math.max(1,Math.round(width*.8));height=Math.max(1,Math.round(height*.8));
 }
 throw Error('Image is too large. Try cropping it first.');
}
