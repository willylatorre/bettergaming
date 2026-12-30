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
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?(this.props.fallback??<div className="content" role="alert"><p>Unable to load this screen.</p><button className="secondary" onClick={()=>location.reload()}>Reload page</button></div>):this.props.children;}
}
