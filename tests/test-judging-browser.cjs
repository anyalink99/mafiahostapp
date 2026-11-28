'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(
    root,
    '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)
  );
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

async function exercise(browser, base, width) {
  const context = await browser.newContext({
    viewport: { width, height: width < 768 ? 844 : 900 },
    hasTouch: width < 768,
    serviceWorkers: 'block',
  });
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) =>
    route.fulfill({ contentType: 'text/css', body: '' })
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base);
  await page.evaluate(() => {
    const app = window.MafiaApp;
    app.rolesApi.assignPlayerRole(8, 'mafia');
    app.rolesApi.assignPlayerRole(9, 'mafia');
    app.rolesApi.assignPlayerRole(10, 'don');
    app.players[4].nick = 'Пятый';
    app.players[5].fouls = 2;
    app.navigateToScreen('game-screen');
  });
  const screen = page.locator('#judging-screen');
  const dialog = page.locator('#judging-dialog');
  const seat = (id) => screen.locator(`.player-cell[data-player-id="${id}"]`);
  const action = (key, id) =>
    page.locator(`[data-action="judging-${key}"]${id == null ? '' : `[data-id="${id}"]`}`);
  const click = (key, id) => action(key, id).click();
  const menuForRound = async (tab = screen.locator('#judging-rounds [aria-current="step"]')) => {
    await tab.click({ button: 'right' });
    await action('confirm-clear-notes').waitFor({ state: 'visible' });
  };
  const enter = async () => {
    await page.click('#btn-host-tools');
    await click('enter');
    await screen.waitFor({ state: 'visible' });
  };
  await enter();
  assert.ok(await screen.locator('[data-goto="menu-screen"]').isVisible());
  if (width >= 1024) assert.ok(!(await page.locator('#timer-panel-host').isVisible()));
  assert.match(await action('round', 0).textContent(), /0-ой круг.*10-ка/);
  assert.equal(
    await screen.locator('#judging-seats.player-table .player-cell.player-slot').count(),
    10
  );

  await seat(5).click();
  assert.deepEqual(
    await action('mark').evaluateAll((buttons) =>
      buttons.map((btn) => btn.getAttribute('data-id'))
    ),
    [
      'play',
      'suspect',
      'sheriff',
      'wouldVote',
      'certainRed',
      'certainBlack',
      'linked',
      'nominated',
      'blackAmong',
      'check',
      'note',
    ]
  );
  assert.equal(await dialog.getAttribute('aria-hidden'), 'false');
  assert.equal(await dialog.locator('.modal-panel .modal-panel__close-x').count(), 1);
  assert.equal(await action('mark-target').count(), 10);
  assert.equal(await action('mark', 'claim').count(), 0);
  await click('mark-target', 7);
  await click('mark-target', 3);
  await click('add-mark');
  await click('mark', 'certainRed');
  await click('mark-target', 9);
  await click('add-mark');
  await click('mark', 'certainBlack');
  await click('mark-target', 10);
  await click('add-mark');
  await click('mark', 'nominated');
  assert.doesNotMatch(await dialog.textContent(), /Выберите один номер/);
  await click('mark-target', 1);
  await click('add-mark');
  await click('mark', 'check');
  await click('mark-target', 3);
  await click('mark-target', 4);
  await click('add-mark');
  assert.match(
    await dialog.locator('#judging-player-entries').textContent(),
    /3 7↑.*9↑↑.*10↓↓.*1!.*4\?/
  );
  await page.screenshot({ path: path.join(os.tmpdir(), `mafia-judge-player-${width}.png`) });
  await click('step-player', 6);
  await click('mark', 'note');
  await click('mark-target', 7);
  await dialog.getByRole('textbox', { name: 'Заметка об игроке' }).fill('Попросил проверить');
  await click('add-mark');
  assert.match(
    await dialog.locator('#judging-player-entries').textContent(),
    /✎7: Попросил проверить/
  );
  const discipline = dialog.locator('#judging-player-discipline');
  await discipline.getByRole('button', { name: 'Удалить со стола' }).click();
  assert.equal(await page.evaluate(() => window.MafiaApp.getActivePlayerCount()), 9);
  assert.match(await page.locator('#judging-round-log').textContent(), /Удалён: №6/);
  assert.equal(await action('mark-target').count(), 10);
  await discipline.getByRole('button', { name: 'Отменить удаление' }).click();
  assert.deepEqual(
    await page.evaluate(() => [
      window.MafiaApp.getActivePlayerCount(),
      window.MafiaApp.players[5].fouls,
    ]),
    [10, 2]
  );
  assert.doesNotMatch(await page.locator('#judging-round-log').textContent(), /Удалён: №6/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await click('vote');
  assert.equal(await action('nominate', 1).getAttribute('aria-pressed'), 'true');
  await click('nominate', 2);
  await click('vote-count');
  assert.match(await action('candidate', 2).getAttribute('aria-label'), /голосов: 10/);
  for (let id = 1; id <= 5; id++) await click('voter', id);
  assert.match(await action('candidate', 2).getAttribute('aria-label'), /голосов: 5/);
  assert.match(await action('vote-finish').textContent(), /переголосовать/);
  await page.screenshot({ path: path.join(os.tmpdir(), `mafia-judge-ballot-${width}.png`) });
  await click('vote-finish');
  assert.equal(await action('round').count(), 1);
  for (let id = 1; id <= 6; id++) await click('voter', id);
  await click('close');
  await click('tools');
  await click('table');
  assert.ok(
    await page.locator('#game-screen').evaluate((node) => node.classList.contains('active'))
  );
  assert.ok(await page.evaluate(() => window.MafiaApp.activeVoteRound.tieRevote));
  await enter();
  await click('vote');
  assert.match(await action('candidate', 1).getAttribute('aria-label'), /голосов: 6/);
  assert.match(await action('candidate', 2).getAttribute('aria-label'), /голосов: 4/);
  await click('vote-finish');
  assert.match(await action('round', 1).textContent(), /1-ый круг.*9-ка/);

  await click('night');
  assert.equal(await action('shot', 1).count(), 1);
  assert.ok(await action('shot', 1).isEnabled());
  assert.ok(await action('shot', 8).isVisible());
  await click('shot', 0);
  await click('miss-target', 1);
  await click('miss-target', 4);
  assert.ok(await action('night-finish').isEnabled());
  await click('night-finish');
  assert.deepEqual(await page.evaluate(() => window.MafiaApp.gameLog.at(-1).shots), { 8: 1, 9: 4 });
  await click('edit-night');
  await click('miss-target', 0);
  await click('night-finish');
  assert.match(
    await page.locator('#judging-round-log').textContent(),
    /№8 → №1.*№9 → №4.*№10 → не стрелял/
  );
  await seat(5).click();
  assert.ok(await action('mark-target', 1).isEnabled());
  await click('close');
  await click('vote');
  await click('nominate', 1);
  await click('vote-count');
  await click('voter', 1);
  assert.match(await action('candidate', 1).getAttribute('aria-label'), /голосов: 10/);
  await click('vote-finish');
  assert.match(await action('round', 2).textContent(), /2-ой круг.*9-ка/);
  await click('night');
  await click('shot', 8);
  await click('night-finish');
  assert.match(await action('round', 2).textContent(), /8-ка/);
  await click('round', 0);
  assert.match(
    await page.locator('#judging-round-log').textContent(),
    /№1: 5 ← №1, №2, №3, №4, №5.*Переголосование.*№1: 6/
  );
  assert.equal(
    await seat(5).locator('.player-slot-nick').textContent(),
    '3 7↑ · 9↑↑ · 10↓↓ · 1! · 4?'
  );
  assert.equal(
    await seat(5)
      .locator('.player-slot-nick')
      .evaluate((node) => getComputedStyle(node).textOverflow),
    'clip'
  );
  assert.equal(await page.evaluate(() => window.MafiaApp.players[4].nick), 'Пятый');
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(os.tmpdir(), `mafia-judge-table-${width}.png`) });
  assert.ok(await screen.evaluate((node) => node.scrollWidth <= node.clientWidth));
  await page.reload();
  await page.evaluate(() => window.MafiaApp.navigateToScreen('game-screen'));
  await enter();
  assert.match(await action('round', 2).textContent(), /8-ка/);
  assert.deepEqual(
    await page.evaluate(() => {
      const app = window.MafiaApp;
      return [
        app.players[0].eliminationReason,
        app.players[7].eliminationReason,
        app.getFirstShotPlayerIdFromLog(),
      ];
    }),
    ['hang', 'shot', null]
  );
  // Correcting a shot on the ordinary table must not shift or discard earlier rounds.
  await click('tools');
  await click('table');
  await page.evaluate(() => window.MafiaApp.setPlayerEliminationState(8, 'shot'));
  await enter();
  assert.equal(await action('round').count(), 3);
  await click('night');
  await click('shot', 9);
  await click('night-finish');
  assert.equal(await action('round').count(), 3);
  assert.match(await page.locator('#judging-round-log').textContent(), /Отстрел: №9/);
  await click('vote');
  await click('vote-skip');
  await click('night');
  await click('shot', 1);
  await click('night-finish');
  assert.match(await action('round', 3).textContent(), /3-ий круг.*8-ка/);
  assert.match(await page.locator('#judging-round-log').textContent(), /Цель: №1 · уже вне стола/);
  await click('round', 0);
  assert.match(await seat(5).textContent(), /3 7↑.*4\?/);
  // Historical corrections keep following circles intact and can be canceled before saving.
  await click('edit-vote', 1);
  assert.match(await action('candidate', 1).getAttribute('aria-label'), /голосов: 6/);
  await click('voter', 1);
  await click('vote-finish');
  assert.match(await dialog.textContent(), /Поднятие обоих/);
  await click('close');
  assert.match(await page.locator('#judging-round-log').textContent(), /Выбыли по голосованию: №1/);
  await click('edit-vote', 1);
  await click('voter', 1);
  await click('voter', 2);
  await click('vote-finish');
  assert.match(await page.locator('#judging-round-log').textContent(), /Выбыли по голосованию: №2/);
  await click('round', 2);
  await click('edit-night');
  assert.equal(await action('shot', 9).getAttribute('aria-pressed'), 'true');
  await click('shot', 10);
  await click('night-finish');
  assert.match(await page.locator('#judging-round-log').textContent(), /Отстрел: №10/);
  assert.equal(await action('round').count(), 4);
  assert.match(await action('round', 3).textContent(), /8-ка/);
  assert.deepEqual(
    await page.evaluate(() =>
      [1, 2, 9, 10].map((id) => window.MafiaApp.players[id - 1].eliminationReason)
    ),
    [null, 'hang', null, 'shot']
  );
  if (width >= 1024) {
    await page.reload();
    await page.evaluate(() => window.MafiaApp.navigateToScreen('game-screen'));
    await enter();
    await click('round', 2);
    assert.match(await page.locator('#judging-round-log').textContent(), /Отстрел: №10/);
  }
  await screen.locator('[data-goto="menu-screen"]').click();
  assert.ok(
    await page.locator('#menu-screen').evaluate((node) => node.classList.contains('active'))
  );
  await page.evaluate(() => window.MafiaApp.navigateToScreen('summary-screen'));
  assert.equal(
    await page.locator('#summary-screen footer [data-action="scoring-guide-open"]').count(),
    1
  );

  // Narrowing a tie must not open the raise ballot until the same set ties again.
  await page.evaluate(() => {
    window.MafiaApp.resetGameState();
    window.MafiaApp.navigateToScreen('game-screen');
  });
  await enter();
  await click('vote');
  for (const id of [1, 2, 3, 4]) await click('nominate', id);
  await click('vote-count');
  for (const id of [1, 2, 3]) await click('voter', id);
  await click('vote-next', 2);
  for (const id of [4, 5, 6]) await click('voter', id);
  await click('vote-next', 3);
  for (const id of [7, 8, 9]) await click('voter', id);
  await click('vote-finish');
  assert.equal(await action('candidate').count(), 3);
  for (const id of [1, 2, 3, 4]) await click('voter', id);
  await click('vote-next', 2);
  for (const id of [5, 6, 7, 8]) await click('voter', id);
  await click('vote-finish');
  assert.equal(await action('candidate').count(), 2);
  assert.equal(await action('raise-none').count(), 0);
  for (const id of [1, 2, 3, 4, 5]) await click('voter', id);
  assert.match(await action('vote-finish').textContent(), /к подъёму/);
  await click('vote-finish');
  assert.equal(await action('round').count(), 1);
  assert.match(await dialog.textContent(), /Поднятие обоих.*За: 0 из 10 · нужно 6/s);
  await page.screenshot({ path: path.join(os.tmpdir(), `mafia-judge-raise-${width}.png`) });
  const yes = width === 390 ? [] : [1, 2, 3, 4, 5, 6];
  if (yes.length) {
    for (const id of yes.slice(0, 5)) await click('raise-voter', id);
    assert.match(await action('raise-finish').textContent(), /оставили/);
    await click('raise-voter', 6);
    assert.match(await action('raise-finish').textContent(), /подняли/);
    await page.reload();
    await page.evaluate(() => window.MafiaApp.navigateToScreen('game-screen'));
    assert.equal(await page.evaluate(() => window.MafiaApp.activeVoteRound.phase), 'raiseAll');
    await enter();
    await click('vote');
    assert.match(await action('raise-finish').textContent(), /подняли/);
    await click('raise-finish');
  } else {
    await click('raise-none');
  }
  assert.match(await action('round', 1).textContent(), yes.length ? /8-ка/ : /10-ка/);
  await click('round', 0);
  assert.match(
    await page.locator('#judging-round-log').textContent(),
    yes.length
      ? /За: 6 из 10.*Поставили: №1, №2, №3, №4, №5, №6.*Выбыли/
      : /За: 0 из 10.*Никто не выбыл/
  );
  const record = await page.evaluate(() => {
    const app = window.MafiaApp;
    return { types: app.gameLog.map((e) => e.type), voters: app.gameLog.at(-1).raiseAllVoterIds };
  });
  assert.deepEqual(record, {
    types: [
      'vote_tie',
      'vote_tie',
      'vote_tie',
      'vote_raise_all',
      yes.length ? 'vote_hang' : 'vote_no_elimination',
    ],
    voters: yes,
  });
  await click('edit-raise');
  if (yes.length) {
    assert.match(await action('raise-finish').textContent(), /подняли/);
    for (const id of yes) await click('raise-voter', id);
    await click('raise-none');
    assert.match(await action('round', 1).textContent(), /10-ка/);
  } else {
    for (const id of [1, 2, 3, 4, 5, 6]) await click('raise-voter', id);
    await click('raise-finish');
    assert.match(await action('round', 1).textContent(), /8-ка/);
  }
  // Replacing the original tie with a winner removes only its obsolete revotes and raise.
  await click('edit-vote', 0);
  await click('voter', 10);
  await click('vote-finish');
  assert.match(await action('round', 1).textContent(), /9-ка/);
  assert.doesNotMatch(
    await page.locator('#judging-round-log').textContent(),
    /Переголосование|Поднятие/
  );
  // Remove the automatically opened last round without undoing the vote that opened it.
  const removeRound = async () => {
    await menuForRound();
    await click('confirm-remove-round');
    await click('remove-round');
  };
  await click('round', 1);
  await click('tools');
  assert.equal(await action('confirm-remove-round').count(), 0);
  await click('close');
  await removeRound();
  assert.equal(await action('round').count(), 1);
  assert.equal(await page.evaluate(() => window.MafiaApp.getActivePlayerCount()), 9);
  await click('add-round');
  await click('night');
  await click('quick-miss');
  assert.match(await page.locator('#judging-round-log').textContent(), /Мафия промахнулась/);
  await click('edit-night');
  await click('shot', 9);
  await click('night-finish');
  assert.equal(await page.evaluate(() => window.MafiaApp.getActivePlayerCount()), 8);
  await click('add-round');
  await seat(5).click();
  await click('mark', 'check');
  await click('mark-target', 4);
  await click('add-mark');
  await click('close');
  // The next circle can consist entirely of notes, with no night or ballot recorded.
  await click('add-round');
  await click('night');
  await click('night-finish');
  assert.equal(await page.evaluate(() => window.MafiaApp.gameLog.at(-1).type), 'night_skip');
  await click('vote');
  await click('nominate', 5);
  await click('close');
  await click('round', 1);
  await menuForRound();
  await click('confirm-remove-round');
  await click('close');
  assert.equal(await action('round').count(), 4);
  await removeRound();
  assert.equal(await action('round').count(), 3);
  assert.match(await seat(5).textContent(), /4\?/);
  assert.equal(await page.evaluate(() => window.MafiaApp.players[8].eliminationReason), null);
  await page.reload();
  await page.evaluate(() => window.MafiaApp.navigateToScreen('game-screen'));
  await enter();
  assert.equal(await action('round').count(), 3);
  await click('vote');
  assert.equal(await action('nominate', 5).getAttribute('aria-pressed'), 'true');
  await click('close');
  // Hold a different round without switching away from the current ballot.
  const notedTab = action('round', 1);
  await notedTab.scrollIntoViewIfNeeded();
  const bounds = await notedTab.boundingBox();
  const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  if (width < 768) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await action('confirm-clear-notes').waitFor({ state: 'visible' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await action('confirm-clear-notes').waitFor({ state: 'visible' });
    await page.mouse.up();
  }
  assert.match(await dialog.locator('#judging-dialog-context').textContent(), /1-ый круг/);
  await click('confirm-clear-notes');
  await page.keyboard.press('Escape');
  assert.equal(await action('round', 2).getAttribute('aria-current'), 'step');
  assert.ok(await page.evaluate(() => window.MafiaApp.judgingData.notes[1][5].length));
  await removeRound();
  assert.equal(await action('round').count(), 2);
  assert.match(await seat(5).textContent(), /4\?/);
  await seat(5).click();
  await click('mark', 'note');
  await dialog.getByRole('textbox', { name: 'Заметка об игроке' }).fill('Текст к проверке');
  await click('add-mark');
  await click('close');
  await click('round', 0);
  await seat(5).click();
  await click('mark-target', 2);
  await click('add-mark');
  await click('close');
  const beforeClear = await page.evaluate(() => window.MafiaApp.gameLog);
  await action('round', 1).press('Shift+F10');
  await click('confirm-clear-notes');
  await click('clear-notes');
  assert.equal(await action('round', 0).getAttribute('aria-current'), 'step');
  assert.match(await seat(5).textContent(), /2↑/);
  assert.deepEqual(await page.evaluate(() => window.MafiaApp.gameLog), beforeClear);
  await page.reload();
  await page.evaluate(() => window.MafiaApp.navigateToScreen('game-screen'));
  await enter();
  assert.doesNotMatch(await seat(5).textContent(), /4\?|Текст к проверке/);
  await menuForRound();
  assert.ok(await action('confirm-clear-notes').isDisabled());
  await click('close');
  await removeRound();
  assert.equal(await action('round').count(), 1);
  await menuForRound();
  assert.equal(await action('confirm-remove-round').count(), 0);
  assert.ok(await action('confirm-clear-notes').isEnabled());
  await click('close');
  assert.deepEqual(errors, []);
  await context.close();
  console.log(
    `✓ ${width}px: записи, голоса по игрокам, переголосование, промах, смена режима и сохранение`
  );
}

(async function () {
  const chrome = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((file) => file && fs.existsSync(file));
  if (!chrome) throw new Error('Chrome is required for the judging browser test');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: chrome, headless: true });
    const base = `http://127.0.0.1:${server.address().port}/`;
    for (const width of [390, 1440]) await exercise(browser, base, width);
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
