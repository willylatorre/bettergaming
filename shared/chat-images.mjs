export const MAX_CHAT_IMAGES=3;
export const MAX_IMAGE_DATA_LENGTH=400000;
export const IMAGE_TYPES=['image/jpeg','image/png','image/webp'];
export function imageDataType(url){
 if(typeof url!=='string'||url.length>MAX_IMAGE_DATA_LENGTH)return null;
 const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
 if(!match||match[2].length%4!==0)return null;
 // Validate signatures without decoding an entire upload in the browser.
 const prefix=match[2].slice(0,16);
 if(match[1]==='image/jpeg'&&!prefix.startsWith('/9j/'))return null;
 if(match[1]==='image/png'&&!prefix.startsWith('iVBORw0KGgo'))return null;
 if(match[1]==='image/webp'){
  try{const header=atob(prefix);if(header.slice(0,4)!=='RIFF'||header.slice(8,12)!=='WEBP')return null;}catch{return null;}
 }
 return match[1];
}
export function visionContent(text,images=[]){
 return images.length?[{type:'input_text',text},...images.map(imageUrl=>({type:'input_image',imageUrl,detail:'auto'}))]:text;
}
