import {useEffect,useLayoutEffect,useState} from 'react';
export function useSmallViewport(query){
 const [small,setSmall]=useState(()=>typeof window!=='undefined'&&window.matchMedia(query).matches);
 useEffect(()=>{const media=window.matchMedia(query),update=()=>setSmall(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[query]);
 return small;
}

// Some mobile browsers shrink the visual viewport while leaving the layout
// viewport at full height. Follow the visible area so the composer stays above
// the keyboard, while keeping native layout resizing and pinch zoom intact.
export function useWorkspaceViewport(ref, enabled) {
 useLayoutEffect(() => {
  const workspace = ref.current;
  const viewport = window.visualViewport;
  if (!enabled || !workspace || !viewport) return;

  let frame = 0;
  function reset() {
   workspace.removeAttribute('data-viewport-inset');
   workspace.style.removeProperty('--workspace-visible-height');
   workspace.style.removeProperty('--workspace-visible-top');
  }
  function update() {
   frame = 0;
   if (Math.abs(viewport.scale - 1) > 0.01 || viewport.height <= 0 ||
       window.innerHeight - viewport.height <= 2) {
    reset();
    return;
   }
   workspace.style.setProperty('--workspace-visible-height', viewport.height + 'px');
   workspace.style.setProperty('--workspace-visible-top', Math.max(0, viewport.offsetTop) + 'px');
   workspace.setAttribute('data-viewport-inset', '');
  }
  function schedule() {
   if (!frame) frame = requestAnimationFrame(update);
  }
  viewport.addEventListener('resize', schedule);
  viewport.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  update();
  return () => {
   viewport.removeEventListener('resize', schedule);
   viewport.removeEventListener('scroll', schedule);
   window.removeEventListener('resize', schedule);
   cancelAnimationFrame(frame);
   reset();
  };
 }, [ref, enabled]);
}
