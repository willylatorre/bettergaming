import React from 'react';

// The intent handler and React.lazy share the same in-flight download.
export function lazyView(load,name){
 let pending;
 const preload=()=>pending??=(load().then(module=>({default:module[name]})).catch(error=>{pending=undefined;throw error;}));
 return Object.assign(React.lazy(preload),{preload});
}
export function preloadOnIntent(view){
 if(view&&!navigator.connection?.saveData)void view.preload().catch(()=>{});
}
export class ViewBoundary extends React.Component{
 state={failed:false,chunk:false};
 static getDerivedStateFromError(error){return {failed:true,chunk:/dynamically imported module|importing a module script|loading chunk|module script|preload CSS/i.test(String(error?.message||error))};}
 render(){return this.state.failed?(this.props.fallback??<div className="content" role="alert"><p>{this.state.chunk?'This screen could not load. A new version may be available.':'Unable to load this screen.'}</p><button className="secondary" onClick={()=>location.reload()}>Reload page</button></div>):this.props.children;}
}
