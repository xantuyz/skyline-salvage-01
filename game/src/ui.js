// The HUD: objective card, scrap counter, test controls and the part
// toolbar, all as DOM above the canvas so the text stays sharp in a
// screenshot. The UI talks to the game through callbacks the main module
// wires up; it never touches the physics world itself.
import { PART_ORDER, PARTS } from './config.js';

export function createUI(game, hooks) {
  const root = document.getElementById('hud');
  root.innerHTML = `
    <div id="objective" class="panel">
      <div id="obj-title">SKYLINE SALVAGE</div>
      <div id="obj-name"></div>
      <div id="obj-goal"></div>
      <div id="obj-bar"><div id="obj-fill"></div></div>
      <div id="obj-progress">0%</div>
      <div id="obj-stars"></div>
    </div>
    <div id="top-right" class="panel">
      <div id="scrap">SCRAP <b id="scrap-value">800</b></div>
      <div id="level-buttons"></div>
      <div id="controls">
        <button id="btn-test" class="big">▶ TEST RUN</button>
        <button id="btn-slow" class="small">SLOW-MO</button>
        <button id="btn-demolish" class="small danger">DEMOLISH</button>
        <button id="btn-mute" class="small">SOUND ON</button>
        <button id="btn-pause" class="small">PAUSE</button>
      </div>
    </div>
    <div id="toolbar" class="panel"></div>
    <div id="hint">Click to place · R rotate · G snap · Ctrl+Z undo · Right-click delete · Space test run</div>
    <div id="result" class="panel hidden">
      <div id="result-title"></div>
      <div id="result-stars"></div>
      <div id="result-detail"></div>
      <div id="result-salvage"></div>
      <div id="result-buttons">
        <button id="btn-rebuild" class="big">REBUILD</button>
        <button id="btn-next" class="big">NEXT LEVEL</button>
        <button id="btn-retry" class="small">RETRY TEST</button>
      </div>
    </div>
    <div id="title-screen" class="panel">
      <h1>SKYLINE SALVAGE</h1>
      <p>Build scrap machines. Test them until they break. Save the cargo.</p>
      <p class="sub">Pick a challenge, build with the toolbar, press TEST RUN.</p>
      <button id="btn-start" class="big">START BUILDING</button>
    </div>
    <div id="toast"></div>
  `;
  const ui = {
    root,
    hooks,
    selectedPart: null,
  };
  buildToolbar(ui, game);
  buildLevelButtons(ui, game);
  wireButtons(ui, game, hooks);
  return ui;
}

function buildToolbar(ui, game) {
  const bar = document.getElementById('toolbar');
  bar.innerHTML = '';
  for (const id of PART_ORDER) {
    const def = PARTS[id];
    const button = document.createElement('button');
    button.className = 'part';
    button.dataset.part = id;
    button.innerHTML = `<span class="part-icon">${partIcon(id)}</span><span class="part-name">${def.name}</span><span class="part-cost">${def.cost === 0 ? 'FREE' : def.cost + ' scrap'}</span><span class="part-key">${def.key}</span>`;
    button.title = def.hint;
    button.addEventListener('click', () => {
      ui.hooks.selectPart(id);
      refreshToolbar(ui, game);
    });
    bar.appendChild(button);
  }
  refreshToolbar(ui, game);
}

function partIcon(id) {
  const icons = {
    steelBeam: '▬',
    woodBeam: '▬',
    plate: '▭',
    wheel: '◉',
    hinge: '⊙',
    rope: '〰',
    tnt: '✹',
    anchor: '⚓',
    spring: '∿',
  };
  return icons[id] || '■';
}

export function refreshToolbar(ui, game) {
  const bar = document.getElementById('toolbar');
  for (const button of bar.querySelectorAll('.part')) {
    button.classList.toggle('selected', button.dataset.part === game.builder.selected);
  }
}

function buildLevelButtons(ui, game) {
  const holder = document.getElementById('level-buttons');
  holder.innerHTML = '';
  for (const id of ['bridge', 'crane', 'catapult', 'free']) {
    const button = document.createElement('button');
    button.className = 'level-btn';
    button.dataset.level = id;
    button.textContent = id === 'free' ? 'FREE PLAY' : id.toUpperCase();
    button.addEventListener('click', () => ui.hooks.loadLevel(id));
    holder.appendChild(button);
  }
}

function wireButtons(ui, game, hooks) {
  document.getElementById('btn-test').addEventListener('click', () => hooks.toggleTest());
  document.getElementById('btn-slow').addEventListener('click', (event) => {
    hooks.toggleSlowMo();
    event.currentTarget.classList.toggle('active', game.slowMo);
    event.currentTarget.textContent = game.slowMo ? 'SLOW-MO 0.35×' : 'SLOW-MO';
  });
  document.getElementById('btn-demolish').addEventListener('click', () => hooks.demolish());
  document.getElementById('btn-mute').addEventListener('click', (event) => {
    hooks.toggleMute();
    event.currentTarget.textContent = game.audio.muted ? 'SOUND OFF' : 'SOUND ON';
  });
  document.getElementById('btn-pause').addEventListener('click', () => hooks.togglePause());
  document.getElementById('btn-start').addEventListener('click', () => hooks.startGame());
  document.getElementById('btn-rebuild').addEventListener('click', () => hooks.rebuild());
  document.getElementById('btn-next').addEventListener('click', () => hooks.nextLevel());
  document.getElementById('btn-retry').addEventListener('click', () => hooks.retryTest());
}

/** Refresh the objective card, scrap counter and level buttons. */
export function refreshHUD(ui, game) {
  const meta = game.levelState.meta;
  document.getElementById('obj-name').textContent = `${meta.name} — ${meta.subtitle}`;
  document.getElementById('obj-goal').textContent = meta.goal;
  const percent = Math.round((game.score ? game.score.progress : 0) * 100);
  document.getElementById('obj-fill').style.width = `${percent}%`;
  document.getElementById('obj-progress').textContent = meta.id === 'free' ? 'FREE PLAY' : `${percent}%`;
  const best = game.bestStars[meta.id] || 0;
  document.getElementById('obj-stars').textContent = meta.stars.length > 0
    ? '★'.repeat(best) + '☆'.repeat(3 - best)
    : '';
  const scrapEl = document.getElementById('scrap-value');
  scrapEl.textContent = meta.budget === Infinity ? '∞' : String(Math.max(0, game.score ? game.score.scrap : 0));
  document.getElementById('btn-test').textContent = game.score && game.score.testRunning ? '■ STOP TEST' : '▶ TEST RUN';
  for (const button of document.querySelectorAll('.level-btn')) {
    button.classList.toggle('active', button.dataset.level === meta.id);
  }
}

export function showResult(ui, result) {
  const panel = document.getElementById('result');
  document.getElementById('result-title').textContent = result.won ? 'CHALLENGE CLEAR!' : 'IT BROKE APART';
  document.getElementById('result-stars').textContent = '★'.repeat(result.stars) + '☆'.repeat(3 - result.stars);
  document.getElementById('result-detail').textContent = result.detail;
  document.getElementById('result-salvage').textContent = `+${result.salvage} SCRAP SALVAGE — rebuild and try again`;
  document.getElementById('btn-next').style.display = result.won ? '' : 'none';
  panel.classList.remove('hidden');
}

export function hideResult(ui) {
  document.getElementById('result').classList.add('hidden');
}

export function showTitle(ui, show) {
  document.getElementById('title-screen').classList.toggle('hidden', !show);
}

export function showToast(ui, message, ms) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.setTimeout(() => toast.classList.remove('show'), ms || 2200);
}
