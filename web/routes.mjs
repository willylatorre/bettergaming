const normalize = pathname => pathname.replace(/\/+$/, '') || '/';

export function routeForPath(pathname) {
  switch (normalize(pathname)) {
    case '/': return 'landing';
    case '/games': return 'games';
    case '/community/review': return 'community-review';
    case '/app': return 'workspace';
    case '/sign-in': return 'sign-in';
    case '/consent': return 'consent';
    default: return /^\/games\/[a-z0-9-]{1,100}$/.test(normalize(pathname))?'game-detail':'not-found';
  }
}

export function postLoginDestination(pathname, search) {
  if (routeForPath(pathname) !== 'sign-in') return null;
  return search ? '/api/auth/oauth2/authorize' + search : '/app';
}
