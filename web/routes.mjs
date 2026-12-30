const normalize = pathname => pathname.replace(/\/+$/, '') || '/';

export function routeForPath(pathname) {
  switch (normalize(pathname)) {
    case '/': return 'landing';
    case '/pricing': return 'pricing';
    case '/games': return 'games';
    case '/contributions':
    case '/submissions': return 'submissions';
    case '/community/review': return 'community-review';
    case '/app': return 'workspace';
    case '/sign-in': return 'sign-in';
    case '/consent': return 'consent';
    default: return /^\/games\/[a-z0-9-]{1,100}$/.test(normalize(pathname))?'game-detail':'not-found';
  }
}

export function safeReturnPath(value, fallback = '/app') {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return fallback;
  try {
    const url = new URL(value, 'http://bettergaming.local');
    if (url.origin !== 'http://bettergaming.local') return fallback;
    const route = routeForPath(url.pathname);
    if (route === 'not-found' || route === 'sign-in' || route === 'consent') return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

export function signInUrl(returnTo = '/app') {
  const path = safeReturnPath(returnTo);
  return path === '/app' ? '/sign-in' : '/sign-in?return=' + encodeURIComponent(path);
}

export function postLoginDestination(pathname, search) {
  if (routeForPath(pathname) !== 'sign-in') return null;
  const params = new URLSearchParams(search || '');
  if (params.has('client_id') || params.has('state')) return '/api/auth/oauth2/authorize' + (search || '');
  return safeReturnPath(params.get('return'), '/app');
}
