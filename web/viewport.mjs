import {useEffect,useState} from 'react';
export function useSmallViewport(query){
 const [small,setSmall]=useState(()=>typeof window!=='undefined'&&window.matchMedia(query).matches);
 useEffect(()=>{const media=window.matchMedia(query),update=()=>setSmall(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[query]);
 return small;
}
