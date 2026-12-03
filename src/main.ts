import './ui/style.css';
import { Game } from './core/Game';
import { createPlatformAdapter } from './platform/PlatformAdapter';

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  if (location.search.includes('gallery')) {
    // Developer-only monster gallery (lazy chunk, never loaded in normal play).
    document.getElementById('loading')?.classList.add('done');
    const { startGallery } = await import('./dev/MonsterGallery');
    startGallery(canvas);
    return;
  }
  const ui = document.getElementById('ui') as HTMLElement;
  const loading = document.getElementById('loading') as HTMLElement;
  const bar = document.getElementById('loadbar') as HTMLElement;
  const platform = createPlatformAdapter();
  await platform.init();
  bar.style.width = '40%';
  platform.loadingProgress(0.4);
  // Let the loading screen paint before the (procedural) world build.
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  let game: Game;
  try {
    game = new Game(canvas, ui, platform);
  } catch (err) {
    loading.querySelector('.hint')!.textContent = 'Could not start WebGL. Please try another browser.';
    throw err;
  }
  bar.style.width = '100%';
  platform.loadingComplete();
  game.start();
  setTimeout(() => loading.classList.add('done'), 150);
  canvas.focus();
  (window as unknown as { game: Game }).game = game;
}

boot();
