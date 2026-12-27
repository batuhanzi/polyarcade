import './styles/main.css';
import { getGameById } from './core/registry';
import { renderPortal } from './ui/portal';
import { mountStage } from './ui/stage';

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app root element');
}

let teardownCurrent: (() => void) | null = null;

function navigate(hash: string): void {
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  } else {
    renderRoute();
  }
}

function parseRoute(hash: string): { view: 'portal' } | { view: 'play'; id: string } {
  const cleaned = hash.replace(/^#/, '');
  const match = cleaned.match(/^\/play\/([a-z0-9-]+)$/i);
  if (match) {
    return { view: 'play', id: match[1] };
  }
  return { view: 'portal' };
}

function renderRoute(): void {
  if (teardownCurrent) {
    teardownCurrent();
    teardownCurrent = null;
  }

  const route = parseRoute(window.location.hash);

  if (route.view === 'play') {
    const meta = getGameById(route.id);
    if (meta) {
      document.title = `${meta.title} · PolyArcade`;
      teardownCurrent = mountStage(appRoot!, meta, {
        onBack: () => navigate('#/'),
        onSelectGame: (gameId) => navigate(`#/play/${gameId}`),
      });
      return;
    }
    navigate('#/');
    return;
  }

  document.title = 'PolyArcade — Minimalist Geometric Arcade';
  teardownCurrent = renderPortal(appRoot!, {
    onPlay: (gameId) => navigate(`#/play/${gameId}`),
  });
}

window.addEventListener('hashchange', renderRoute);
renderRoute();
