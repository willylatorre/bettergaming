import React from 'react';
import {createRoot} from 'react-dom/client';
import {LoaderCircle} from 'lucide-react';
import {routeForPath} from './routes.mjs';
import {lazyView,ViewBoundary} from './lazy-view.jsx';
import './style.css';

const Landing=lazyView(()=>import('./landing.jsx'),'Landing');
const Pricing=lazyView(()=>import('./landing.jsx'),'Pricing');
const NotFound=lazyView(()=>import('./landing.jsx'),'NotFound');
const SubmissionsPage=lazyView(()=>import('./contributions.jsx'),'SubmissionsPage');
const PublicLibraryPage=lazyView(()=>import('./community.jsx'),'PublicLibraryPage');
const App=lazyView(()=>import('./workspace-app.jsx'),'App');
const route=routeForPath(location.pathname);
const page=route==='landing'?<Landing/>:route==='pricing'?<Pricing/>:route==='not-found'?<NotFound/>:route==='submissions'?<SubmissionsPage/>:['games','game-detail'].includes(route)?<PublicLibraryPage gameId={route==='game-detail'?location.pathname.split('/')[2]:null}/>:<App/>;
createRoot(document.getElementById('root')).render(<ViewBoundary><React.Suspense fallback={<div className="auth-page" role="status"><LoaderCircle className="spin" aria-label="Loading page"/></div>}>{page}</React.Suspense></ViewBoundary>);
