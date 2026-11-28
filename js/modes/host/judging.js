(function (app) {
  'use strict';

  var h = app.h;
  var viewing = null;
  var panel = null;
  var dialog = document.getElementById('judging-dialog');
  var modalOpener = null;
  var deskPlayers = [];
  var deskRound = null;
  var optionButton =
    'py-3 rounded border border-mafia-border bg-mafia-card hover:bg-mafia-blood/30 text-mafia-cream font-semibold tabular-nums cursor-pointer transition-colors';
  var pressedButton =
    'py-3 rounded border border-mafia-gold/60 bg-mafia-blood/40 hover:bg-mafia-blood/45 text-mafia-gold font-semibold tabular-nums cursor-pointer transition-colors';
  var mainButton =
    'px-4 py-2.5 rounded border-2 border-mafia-gold/60 bg-mafia-blood/30 hover:bg-mafia-blood/45 text-mafia-gold font-semibold text-sm uppercase tracking-wider cursor-pointer transition-colors';
  var smallButton =
    'flex h-10 w-10 shrink-0 items-center justify-center rounded border border-mafia-border bg-mafia-card text-xl leading-none text-mafia-cream transition-colors hover:border-mafia-gold/45 hover:text-mafia-gold';
  var marks = {
    play: ['↑', 'Играю'],
    suspect: ['↓', 'Подозреваю'],
    sheriff: ['>', 'Больше шериф', 1],
    wouldVote: ['/ /', 'Голосовал бы'],
    certainRed: ['↑↑', 'Точно красный'],
    certainBlack: ['↓↓', 'Точно чёрный'],
    linked: ['≈', 'Вписан к', 1],
    nominated: ['!', 'Выставил', 1],
    blackAmong: ['+', 'Есть чёрный в'],
    check: ['?', 'Проверка', 1],
    note: ['✎', 'Заметка'],
  };

  function el(id) {
    return document.getElementById(id);
  }
  function text(tag, cls, value) {
    return h(tag, { className: cls }, value);
  }
  function button(label, action, id, opts) {
    opts = opts || {};
    return h(
      'button',
      {
        type: 'button',
        className:
          (opts.icon
            ? smallButton
            : opts.primary
              ? mainButton
              : opts.on || opts.current
                ? pressedButton
                : optionButton) +
          ' min-w-0 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-mafia-gold/45' +
          (opts.cls ? ' ' + opts.cls : ''),
        'data-action': 'judging-' + action,
        'data-id': id,
        disabled: opts.disabled,
        'aria-pressed': opts.on == null ? null : String(opts.on),
        'aria-current': opts.current ? 'step' : null,
        'aria-label': opts.label,
        title: opts.label,
      },
      label
    );
  }

  function player(id) {
    return app.players.find(function (p) {
      return p.id === id;
    });
  }
  function seatIds() {
    return app.players.map(function (p) {
      return p.id;
    });
  }
  function name(id) {
    var p = player(id);
    return '№' + id + (p && p.nick ? ' · ' + p.nick : '');
  }
  function idsLabel(ids) {
    return ids
      .map(function (id) {
        return '№' + id;
      })
      .join(', ');
  }
  function hint(value) {
    return text('p', 'text-xs text-mafia-cream/60', value);
  }
  function group(cls, label, children) {
    return h('div', { className: cls, role: 'group', 'aria-label': label }, children);
  }
  function row(children) {
    return h('div', { className: 'flex flex-wrap gap-2 [&>button]:flex-auto' }, children);
  }
  function primary(label, action, disabled) {
    return button(label, action, null, { primary: true, disabled: disabled });
  }

  function rounds() {
    return app.judgingApi.project(app.players, app.gameLog);
  }
  function current() {
    return rounds().at(-1);
  }
  function selected() {
    var all = rounds();
    return all[viewing] || all.at(-1);
  }
  function revealRound() {
    var tab = el('judging-rounds').querySelector('[aria-current="step"]');
    if (tab) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function store() {
    if (!app.judgingData) app.judgingData = { notes: {}, draft: null };
    return app.judgingData;
  }
  function entries(round, id) {
    var data = app.judgingData;
    var notes = data && data.notes && data.notes[round.number];
    return (notes && notes[id]) || [];
  }
  function writeEntries(round, id, list) {
    var data = store();
    if (!data.notes[round.number]) data.notes[round.number] = {};
    if (list.length) data.notes[round.number][id] = list;
    else delete data.notes[round.number][id];
  }

  function entryLabel(entry) {
    var type = marks[entry.kind];
    var targets = entry.ids
      .slice()
      .sort(function (a, b) {
        return a - b;
      })
      .join(' ');
    if (entry.kind === 'note')
      return '✎' + (targets ? targets + ': ' : ' ') + entry.text.replace(/\s+/g, ' ');
    if (entry.kind === 'wouldVote') return '/' + targets + '/';
    if (entry.kind === 'claim') return 'Ш';
    return targets + (type ? type[0] : '');
  }

  function roundLabel(number) {
    var digit = number % 10;
    var suffix =
      number % 100 >= 11 && number % 100 <= 19
        ? 'ый'
        : digit === 3
          ? 'ий'
          : number === 0 || [2, 6, 7, 8].includes(digit)
            ? 'ой'
            : 'ый';
    return number + '-' + suffix + ' круг';
  }

  function compactEntry(entry) {
    return text('span', 'min-w-0 break-words text-sm text-mafia-cream/90', entryLabel(entry));
  }

  function nightLine(night) {
    if (!night || night.type === 'night_skip') return 'Отстрел не записан';
    if (night.type === 'night_miss') return 'Мафия промахнулась';
    if (night.type === 'night_corrected') return 'Отстрел №' + night.playerId + ' отменён';
    if (night.type === 'night_target') return 'Цель: ' + name(night.playerId) + ' · уже вне стола';
    if (night.type === 'urban_night') {
      var deaths = night.result && night.result.deaths;
      return deaths && deaths.length ? 'Ночью выбыли: ' + idsLabel(deaths) : 'Ночью никто не выбыл';
    }
    return 'Отстрел: ' + name(night.playerId);
  }

  function outcomeLine(outcome) {
    if (outcome.manualAdvance) return 'Итог голосования не записан';
    if (outcome.type === 'vote_skip') return 'Голосование пропущено';
    if (outcome.type === 'unrecorded') return 'Итог голосования не записан';
    if (outcome.outsideWinnerId)
      return 'Больше всего голосов у №' + outcome.outsideWinnerId + ' · уже вне стола';
    if (outcome.raisePassed && outcome.type === 'vote_no_elimination')
      return 'Подъём принят · без выбывания';
    if (outcome.type === 'vote_no_elimination') return 'Никто не выбыл по голосованию';
    return 'Выбыли по голосованию: ' + idsLabel(outcome.eliminatedIds || [outcome.playerId]);
  }

  function raiseTitle(ids) {
    return ids.length === 2 ? 'Поднятие обоих' : 'Поднятие всех';
  }

  function eventHeading(label, action, id, title) {
    return h('div', { className: 'flex items-center justify-between gap-2' }, [
      text('h3', 'font-semibold text-mafia-gold/90', label),
      action ? button('✎', action, id, { icon: true, label: title }) : null,
    ]);
  }

  function renderDesk() {
    var all = rounds();
    var latest = all.at(-1);
    var round = all[viewing] || latest;
    var strip = el('judging-rounds');
    strip.replaceChildren(
      ...all.map(function (item) {
        var count = (item.seats || (item === latest ? latest.live : item.beforeNight)).length;
        var tab = button(
          [
            text('strong', '', roundLabel(item.number)),
            text('span', 'text-xs font-normal text-mafia-cream/75', count + '-ка'),
          ],
          'round',
          item.number,
          { cls: 'grid gap-1 shrink-0 select-none px-3 text-left text-sm', current: item === round }
        );
        bindRoundMenu(tab, item.number);
        return tab;
      })
    );
    strip.appendChild(button('+', 'add-round', null, { icon: true, label: 'Добавить круг' }));
    var live = round === latest ? latest.live : round.seats || round.beforeNight;
    deskRound = round;
    deskPlayers = app.players.map(function (p) {
      var out = !live.includes(p.id);
      return Object.assign({}, p, {
        out: out,
        eliminationReason: out ? p.eliminationReason : null,
      });
    });
    app.playerTable.render('judging');

    var history = [];
    if (round.number) {
      history.push(
        eventHeading(
          nightLine(round.night),
          round.night && round.night.type !== 'urban_night' ? 'edit-night' : null,
          null,
          'Исправить отстрел'
        )
      );
    }
    if (round.night && round.night.shots) {
      history.push(
        h(
          'ul',
          { className: 'list-disc pl-5 marker:text-mafia-gold/60' },
          Object.entries(round.night.shots).map(function (pair) {
            return text('li', '', '№' + pair[0] + ' → ' + (pair[1] ? '№' + pair[1] : 'не стрелял'));
          })
        )
      );
    }
    round.disqualifications.forEach(function (event, index) {
      history.push(
        eventHeading(
          'Удалён: ' + name(event.playerId),
          event.source === 'judging' ? 'undo-disqual' : null,
          index,
          'Отменить удаление №' + event.playerId
        )
      );
    });
    round.ballots.forEach(function (ballot, index) {
      history.push(
        eventHeading(
          index ? 'Переголосование ' + index : 'Голосование',
          'edit-vote',
          index,
          index ? 'Исправить переголосование ' + index : 'Исправить голосование'
        )
      );
      history.push(
        h(
          'ul',
          { className: 'list-disc pl-5 marker:text-mafia-gold/60' },
          ballot.candidateIds.map(function (id, ix) {
            var voters = ballot.voterIdsByCandidate && ballot.voterIdsByCandidate[ix];
            var count = ballot.votes && ballot.votes[ix];
            return h('li', {}, [
              text('strong', '', '№' + id + ': ' + (count == null ? '—' : count)),
              voters && voters.length ? text('span', '', ' ← ' + idsLabel(voters)) : null,
            ]);
          })
        )
      );
      if (!ballot.voterIdsByCandidate)
        history.push(hint('С обычного стола: сохранён только счёт.'));
      if (ballot.abstainedIds && ballot.abstainedIds.length)
        history.push(hint('Без голоса: ' + idsLabel(ballot.abstainedIds)));
    });
    if (round.raise || (round.outcome && round.outcome.viaRaiseAll)) {
      var raised = round.outcome;
      var tied =
        (round.raise && round.raise.tiedIds) ||
        (raised && (raised.tiedIds || raised.candidateIds)) ||
        [];
      history.push(
        eventHeading(
          raiseTitle(tied),
          raised && raised !== round.raise && raised.type !== 'unrecorded' ? 'edit-raise' : null,
          null,
          'Исправить голосование за подъём'
        )
      );
      if (!raised) history.push(hint('Ждём голосование за подъём: ' + idsLabel(tied)));
      else {
        var votes = raised.raiseAllVotes ?? raised.votesCast;
        var pool = raised.raiseAllPoolTotal ?? raised.poolTotal;
        if (votes != null && pool != null)
          history.push(text('p', '', 'За: ' + votes + ' из ' + pool));
        if (raised.raiseAllVoterIds && raised.raiseAllVoterIds.length)
          history.push(hint('Поставили: ' + idsLabel(raised.raiseAllVoterIds)));
        if (raised.raiseAllOutsideVoterIds && raised.raiseAllOutsideVoterIds.length)
          history.push(hint('Отмечены вне стола: ' + idsLabel(raised.raiseAllOutsideVoterIds)));
      }
    }
    if (round.outcome) {
      var outcomeEdit =
        !round.ballots.length &&
        !round.outcome.viaRaiseAll &&
        round.voteEvents.some(function (entry) {
          return entry.event === round.outcome;
        });
      history.push(
        h(
          'div',
          {
            className:
              'flex items-center justify-between gap-2 border-t border-mafia-border pt-2 text-mafia-gold/90',
          },
          [
            text('p', '', outcomeLine(round.outcome)),
            outcomeEdit
              ? button('✎', 'edit-vote', 0, { icon: true, label: 'Исправить голосование' })
              : null,
          ]
        )
      );
    }
    if (!history.length) history.push(hint('Здесь появятся счёт голосования и итог круга.'));
    el('judging-round-log').replaceChildren(...history);

    var pendingNight =
      !round.seats ||
      (round.night && round.night.type === 'night_corrected' && !round.ballots.length);
    var bar = el('judging-action-bar');
    bar.classList.toggle('hidden', round === latest && !!round.outcome);
    if (round === latest && round.outcome) {
      bar.replaceChildren();
      return;
    }
    bar.replaceChildren(
      round !== latest
        ? primary('К текущему кругу', 'latest')
        : primary(
            pendingNight
              ? 'Записать отстрел'
              : round.raise
                ? 'Голосование за подъём'
                : round.ballots.length
                  ? 'Переголосование'
                  : 'Голосование',
            pendingNight ? 'night' : 'vote',
            !latest.live.length
          )
    );
  }

  function keypad(ids, action, label, options) {
    return group(
      'grid grid-cols-5 gap-2 text-sm',
      label,
      ids.map(function (id) {
        var opts = options ? options(id) : {};
        return button(
          opts.content || String(id),
          action,
          id,
          Object.assign({ label: name(id) }, opts)
        );
      })
    );
  }

  function tableKeypad(live, action, label, options) {
    return keypad(seatIds(), action, label, function (id) {
      var opts = options(id);
      if (!live.includes(id)) {
        opts.cls = (opts.cls ? opts.cls + ' ' : '') + 'border-dashed';
        opts.label = (opts.label || name(id)) + ', вне стола';
      }
      return opts;
    });
  }

  function activeRound() {
    return panel && panel.edit ? panel.edit.round : current();
  }

  function bindRoundMenu(tab, number) {
    tab.setAttribute('aria-haspopup', 'dialog');
    tab.setAttribute('aria-keyshortcuts', 'Shift+F10');
    function showMenu(pointerGesture) {
      if (panel || !tab.isConnected || !el('judging-screen').classList.contains('active')) return;
      if (pointerGesture) {
        // A touch release can synthesize a click on the overlay that just opened.
        var gesture = new AbortController();
        var capture = { capture: true, signal: gesture.signal };
        document.addEventListener(
          'pointerdown',
          function () {
            gesture.abort();
          },
          capture
        );
        document.addEventListener(
          'keydown',
          function () {
            gesture.abort();
          },
          capture
        );
        document.addEventListener(
          'click',
          function (event) {
            gesture.abort();
            if (event.detail) {
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          },
          capture
        );
      }
      tab.focus({ preventScroll: true });
      open('roundMenu', { roundNumber: number });
    }
    window.Kit.fx.longpress(tab, function (event) {
      if (event.button === 0 && event.isPrimary) showMenu(true);
    });
    tab.addEventListener('contextmenu', function (event) {
      event.preventDefault();
      showMenu(true);
    });
    tab.addEventListener('keydown', function (event) {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        showMenu();
      }
    });
  }

  function open(kind, details) {
    var wasOpen = dialog.hasAttribute('data-open');
    if (!wasOpen) modalOpener = document.activeElement;
    panel = Object.assign({ kind: kind }, details);
    renderPanel();
    dialog.querySelector('.modal-panel').scrollTop = 0;
    if (!wasOpen) {
      app.modalSetOpen(dialog, true);
      el('judging-screen').inert = true;
      dialog.querySelector('.modal-panel__close-x').focus({ preventScroll: true });
    }
  }

  function close() {
    panel = null;
    if (!dialog.hasAttribute('data-open')) return;
    app.modalSetOpen(dialog, false);
    el('judging-screen').inert = false;
    if (el('judging-screen').classList.contains('active')) {
      var target = modalOpener;
      if (target && !target.isConnected) {
        var openerAction = target.getAttribute('data-action');
        var openerId = target.getAttribute('data-id');
        var openerPlayer = target.getAttribute('data-player-id');
        target = Array.from(el('judging-screen').querySelectorAll('button[data-action]')).find(
          function (button) {
            return (
              button.getAttribute('data-action') === openerAction &&
              button.getAttribute('data-id') === openerId &&
              button.getAttribute('data-player-id') === openerPlayer
            );
          }
        );
      }
      if (!target) {
        target =
          el('judging-action-bar').querySelector('button') ||
          el('judging-rounds').querySelector('[aria-current="step"]');
      }
      if (target) target.focus({ preventScroll: true });
    }
    modalOpener = null;
  }

  function renderPanel() {
    if (!panel) return;
    var before = document.activeElement;
    var action = before && before.getAttribute('data-action');
    var id = before && before.getAttribute('data-id');
    var round =
      panel.roundNumber != null
        ? rounds()[panel.roundNumber]
        : panel.edit
          ? activeRound()
          : selected();
    if (!round) return close();
    el('judging-dialog-context').textContent =
      roundLabel(round.number) + (panel.edit ? ' · правка' : '');
    var title =
      panel.kind === 'player'
        ? name(panel.id)
        : {
            tools: 'Инструменты судьи',
            vote: round.raise
              ? raiseTitle(round.raise.tiedIds)
              : round.ballots.length
                ? 'Переголосование'
                : 'Голосование',
            night: 'Отстрел',
            roundMenu: 'Действия с кругом',
            removeRound: 'Удалить круг с записями?',
            clearNotes: 'Очистить заметки и действия игроков?',
          }[panel.kind];
    el('judging-dialog-title').textContent = title;
    var discipline = el('judging-player-discipline');
    discipline.replaceChildren();
    if (panel.kind === 'player' && !round.outcome) {
      var p = player(panel.id);
      var removalIndex = round.disqualifications.findIndex(function (event) {
        return event.source === 'judging' && event.playerId === panel.id;
      });
      if (p && !p.eliminationReason) {
        discipline.appendChild(
          button(
            app.svgIcon('icon-elim-disqual', 'w-5 h-5 pointer-events-none'),
            'disqualify',
            null,
            { icon: true, label: 'Удалить со стола' }
          )
        );
      } else if (p && p.eliminationReason === 'disqual' && removalIndex >= 0) {
        discipline.appendChild(
          button('↶', 'undo-disqual', removalIndex, { icon: true, label: 'Отменить удаление' })
        );
      }
    }
    var playerNav = el('judging-player-nav');
    if (panel.kind === 'player') {
      var seated = seatIds();
      var adjacent = [
        seated
          .filter(function (id) {
            return id < panel.id;
          })
          .at(-1),
        seated.find(function (id) {
          return id > panel.id;
        }),
      ];
      playerNav.replaceChildren(
        ...adjacent.map(function (id, index) {
          return button(index ? '›' : '‹', 'step-player', id, {
            icon: true,
            disabled: id == null,
            label: (index ? 'Следующий игрок' : 'Предыдущий игрок') + (id == null ? '' : ' №' + id),
          });
        })
      );
    } else playerNav.replaceChildren();
    var body = el('judging-dialog-body');
    var content;
    switch (panel.kind) {
      case 'player':
        content = playerPanel(round);
        break;
      case 'vote':
        content = votePanel(round);
        break;
      case 'night':
        content = nightPanel(round);
        break;
      case 'roundMenu': {
        var hasNotes = app.players.some(function (p) {
          return entries(round, p.id).length;
        });
        content = [
          button('Очистить заметки', 'confirm-clear-notes', null, { disabled: !hasNotes }),
        ];
        if (round.number) content.push(button('Удалить круг', 'confirm-remove-round'));
        break;
      }
      case 'removeRound':
        content = [primary('Удалить', 'remove-round')];
        break;
      case 'clearNotes':
        content = [primary('Очистить', 'clear-notes')];
        break;
      default:
        content = [primary('Вернуться на игровой стол', 'table')];
    }
    body.replaceChildren(...content);
    if (action) {
      var replacement = Array.from(dialog.querySelectorAll('button:not(:disabled)')).find(
        function (btn) {
          return btn.getAttribute('data-action') === action && btn.getAttribute('data-id') === id;
        }
      );
      if (replacement) replacement.focus({ preventScroll: true });
    }
    if (dialog.hasAttribute('data-open') && !dialog.contains(document.activeElement)) {
      dialog.querySelector('.modal-panel__close-x').focus({ preventScroll: true });
    }
  }

  function playerPanel(round) {
    var list = entries(round, panel.id);
    var targets = seatIds();
    var content = [
      group(
        'grid grid-cols-4 gap-2',
        'Тип записи',
        Object.keys(marks).map(function (key) {
          return button(
            [
              text('strong', 'font-display text-lg leading-none', marks[key][0]),
              text(
                'span',
                'w-full text-[11px] leading-tight [overflow-wrap:anywhere] sm:text-xs',
                marks[key][1]
              ),
            ],
            'mark',
            key,
            {
              on: panel.mark === key,
              cls:
                'flex flex-col items-center justify-center gap-1 px-0.5' +
                (key === 'note' ? ' col-span-2' : ''),
            }
          );
        })
      ),
    ];
    if (panel.mark === 'note') {
      content.push(hint('При желании отметьте, кого касается заметка.'));
      content.push(
        keypad(targets, 'mark-target', 'Игроки в записи', function (id) {
          return { on: panel.targets.includes(id) };
        })
      );
      var field = h('textarea', {
        id: 'judging-note',
        rows: 3,
        maxlength: 400,
        className:
          'w-full resize-y rounded border border-mafia-border bg-mafia-card px-2 py-2 text-sm text-mafia-cream/90',
        placeholder: 'Что сделал или сказал игрок?',
        'aria-label': 'Заметка об игроке',
      });
      field.value = panel.note || '';
      field.addEventListener('input', function () {
        panel.note = field.value;
        el('judging-dialog-body').querySelector('[data-action="judging-add-mark"]').disabled =
          !field.value.trim();
      });
      content.push(field);
    } else {
      if (panel.mark === 'blackAmong') content.push(hint('Выберите хотя бы два номера'));
      content.push(
        keypad(targets, 'mark-target', 'Игроки в записи', function (id) {
          return { on: panel.targets.includes(id) };
        })
      );
    }
    var disabled =
      panel.mark === 'note'
        ? !(panel.note || '').trim()
        : panel.targets.length < (panel.mark === 'blackAmong' ? 2 : 1);
    content.push(primary('Записать', 'add-mark', disabled));
    if (list.length) {
      content.push(text('h3', 'font-display text-mafia-gold/90', 'Записи за круг'));
      content.push(
        h(
          'ul',
          { id: 'judging-player-entries', className: 'divide-y divide-mafia-border/60' },
          list.map(function (entry, index) {
            return h('li', { className: 'flex items-center justify-between gap-2 py-1' }, [
              compactEntry(entry),
              button('×', 'remove-mark', index, {
                label: 'Удалить запись: ' + entryLabel(entry),
                icon: true,
              }),
            ]);
          })
        )
      );
    }
    return content;
  }

  function recordedNominees(round) {
    var all = [];
    app.players.forEach(function (p) {
      entries(round, p.id).forEach(function (entry) {
        if (entry.kind === 'nominated') all.push(entry);
      });
    });
    all.sort(function (a, b) {
      return a.ts - b.ts;
    });
    return [
      ...new Set(
        app.nomineeQueue.concat(
          all.map(function (entry) {
            return entry.ids[0];
          })
        )
      ),
    ];
  }

  function draftFor(kind, round) {
    if (panel && panel.edit) return panel.edit.draft;
    var data = store();
    var key = draftKey(kind, round);
    if (!data.draft || data.draft.key !== key) {
      if (kind === 'vote') {
        var last = round.ballots.at(-1);
        var tied = last && last.type === 'vote_tie' ? last.tiedIds : null;
        var candidates = tied ? tied.slice() : recordedNominees(round);
        data.draft = {
          key: key,
          stage: round.raise ? 'raise' : tied ? 'count' : 'candidates',
          candidates: candidates,
          selected: candidates[0],
          votes: {},
          raiseVoters: [],
        };
      } else {
        data.draft = Object.assign({ key: key }, seedNight(round.live));
      }
    }
    return data.draft;
  }

  function draftKey(kind, round) {
    return (
      [kind, round.number, round.ballots.length, round.live.join(',')].join(':') +
      (round.raise ? ':raise' : '')
    );
  }

  function seedNight(live, event) {
    var shots = Object.assign({}, event && event.shots);
    var shooters =
      event && event.shooterIds
        ? event.shooterIds.slice()
        : Object.keys(shots).length
          ? Object.keys(shots).map(Number)
          : app
              .getHostDealtRoles()
              .filter(function (role) {
                return (role.code === 'mafia' || role.code === 'don') && live.includes(role.seatId);
              })
              .map(function (role) {
                return role.seatId;
              });
    return {
      target:
        !event || event.type === 'night_corrected' || event.type === 'night_skip'
          ? null
          : event.type === 'night_miss'
            ? 0
            : event.playerId,
      shooters: shooters,
      shooter:
        shooters.find(function (id) {
          return shots[id] == null;
        }) ?? shooters[0],
      shots: shots,
      editingShooters: !shooters.length,
    };
  }

  function seedBallot(event, candidates) {
    var votes = {};
    var groups = event && event.voterIdsByCandidate;
    if (groups) {
      var implicit = event.implicitVoterIds || [];
      groups.forEach(function (voters, index) {
        voters.forEach(function (id) {
          if (!implicit.includes(id)) votes[id] = event.candidateIds[index];
        });
      });
    }
    return {
      stage: candidates.length ? 'count' : 'candidates',
      candidates: candidates.slice(),
      selected: candidates[0],
      votes: votes,
      countsOnly: !!(event && event.votes && !groups),
    };
  }

  function seedRaise(event) {
    return {
      stage: 'raise',
      raiseVoters: event
        ? (event.raiseAllVoterIds || []).concat(event.raiseAllOutsideVoterIds || [])
        : [],
      countsOnly: !!(event && !event.raiseAllVoterIds),
    };
  }

  function tallyFor(round, draft) {
    return app.judgingApi.tally(
      draft.candidates,
      round.live,
      draft.votes,
      seatIds(),
      !!round.ballots.length
    );
  }

  function raiseTally(round, picked) {
    var yes = picked.filter(function (id) {
      return round.live.includes(id);
    });
    var outside = picked.filter(function (id) {
      return !round.live.includes(id);
    });
    return {
      yes: yes,
      outside: outside,
      result: app.voteApi.resolveRaiseAll(yes.length, round.live.length),
    };
  }

  function raisePanel(round, draft) {
    var tally = raiseTally(round, draft.raiseVoters);
    var content = [
      text('p', 'text-sm text-mafia-gold/90', 'На подъём: ' + idsLabel(round.raise.tiedIds)),
      hint('Отметьте, кто поставил за подъём.'),
      tableKeypad(round.live, 'raise-voter', 'Кто поставил за подъём', function (id) {
        return { on: draft.raiseVoters.includes(id) };
      }),
      text(
        'p',
        'text-sm text-mafia-gold/90',
        'За: ' + tally.yes.length + ' из ' + round.live.length + ' · нужно ' + tally.result.required
      ),
    ];
    if (draft.countsOnly) content.push(hint('В журнале есть только счёт. Укажите, кто поставил.'));
    if (tally.outside.length)
      content.push(
        hint('Отмечены вне стола: ' + idsLabel(tally.outside) + '. В большинстве не учитываются.')
      );
    content.push(
      draft.raiseVoters.length
        ? primary(
            tally.result.status === 'hang' ? 'Записать: подняли' : 'Записать: оставили',
            'raise-finish'
          )
        : primary('Никто не поставил', 'raise-none')
    );
    return content;
  }

  function votePanel(round) {
    var draft = draftFor('vote', round);
    if (round.raise) return raisePanel(round, draft);
    if (draft.stage === 'candidates') {
      return [
        hint('Нажмите на номера в порядке выставления.'),
        tableKeypad(round.live, 'nominate', 'Кого выставили', function (id) {
          return { on: draft.candidates.includes(id) };
        }),
        text(
          'p',
          'font-mono tabular-nums text-sm text-mafia-cream/80',
          draft.candidates.length ? draft.candidates.join(' → ') : 'Кандидатов нет'
        ),
        row([
          primary('Отметить голоса', 'vote-count', !draft.candidates.length),
          button('Пропустить голосование', 'vote-skip'),
        ]),
      ];
    }
    var tally = tallyFor(round, draft);
    var outcome = tally.outcome;
    var chosen = draft.candidates.includes(draft.selected) ? draft.selected : draft.candidates[0];
    var last = draft.candidates.at(-1);
    var next = draft.candidates[draft.candidates.indexOf(chosen) + 1];
    var candidates = draft.candidates.map(function (id, index) {
      return button(
        [text('strong', '', '№' + id), text('span', '', String(tally.votes[index]))],
        'candidate',
        id,
        { on: id === chosen, label: name(id) + ', голосов: ' + tally.votes[index] }
      );
    });
    var content = [
      hint('Выберите кандидата, затем отметьте голосовавших за него.'),
      group(
        'flex flex-wrap gap-2 [&>button]:flex [&>button]:items-center [&>button]:gap-2 [&>button]:px-3 [&>button]:text-sm',
        'За кого голосовали',
        candidates
      ),
      tableKeypad(round.live, 'voter', 'Кто голосовал', function (id) {
        var target = draft.votes[id];
        var assigned = draft.candidates.includes(target);
        var implicit = tally.implicit.includes(id);
        return {
          on: assigned && target === chosen,
          label:
            name(id) +
            (assigned
              ? ', голос за №' + target
              : implicit
                ? ', голос автоматически за №' + last
                : ', голос не отмечен'),
          content: [
            text('strong', '', String(id)),
            text(
              'small',
              'block text-mafia-cream/65',
              assigned ? '→' + target : implicit ? '→' + last : '·'
            ),
          ],
        };
      }),
    ];
    if (draft.countsOnly) content.push(hint('В журнале есть только счёт. Укажите, кто голосовал.'));
    if (outcome.tied) content.push(hint('Ничья: ' + idsLabel(outcome.tied)));
    var label =
      outcome.status === 'revote'
        ? 'Записать и переголосовать'
        : outcome.status === 'raiseAll'
          ? 'Записать и перейти к подъёму'
          : outcome.status === 'hang' && round.live.includes(outcome.seatId)
            ? 'Записать: выбывает №' + outcome.seatId
            : 'Записать голосование';
    var actions = [primary(label, 'vote-finish', outcome.status === 'pending')];
    if (next) actions.push(button('Далее: №' + next, 'vote-next', next));
    if (!round.ballots.length) actions.push(button('Кандидаты', 'vote-back'));
    content.push(row(actions));
    return content;
  }

  function nightPanel(round) {
    var draft = draftFor('night', round);
    var missed = draft.target === 0;
    var content = [
      tableKeypad(round.live, 'shot', 'Кого отстрелили', function (id) {
        return { on: id === draft.target };
      }),
    ];
    if (!missed) {
      content.push(
        h('div', { className: 'flex items-center gap-2' }, [
          button('Промах', 'quick-miss', null, { cls: 'flex-1' }),
          button('…', 'shot', 0, { icon: true, label: 'Указать, кто куда стрелял' }),
        ])
      );
    }
    if (missed) {
      content.push(text('h3', 'font-display text-mafia-gold/90', 'Куда стрелял каждый мафиози'));
      if (!draft.shooters.length || draft.editingShooters) {
        content.push(hint('Укажите, кто из оставшихся за столом играет за мафию.'));
        content.push(
          tableKeypad(round.live, 'shooter-toggle', 'Состав мафии', function (id) {
            return { on: draft.shooters.includes(id) };
          })
        );
        content.push(
          button('Состав готов', 'shooter-ready', null, { disabled: !draft.shooters.length })
        );
      } else {
        content.push(
          group(
            'flex flex-wrap gap-2 [&>button]:flex [&>button]:items-center [&>button]:gap-2 [&>button]:px-3 [&>button]:text-sm',
            'Кто стрелял',
            draft.shooters.map(function (id) {
              var target = draft.shots[id];
              return button(
                [
                  text('strong', '', '№' + id),
                  text(
                    'span',
                    '',
                    target == null ? '—' : target === 0 ? 'не стрелял' : '→ №' + target
                  ),
                ],
                'shooter',
                id,
                { on: draft.shooter === id, label: 'Мафиози ' + name(id) }
              );
            })
          )
        );
        content.push(
          tableKeypad(round.live, 'miss-target', 'Куда стрелял №' + draft.shooter, function (id) {
            return { on: draft.shots[draft.shooter] === id };
          })
        );
        content.push(
          row([
            button('Не стрелял', 'miss-target', 0, { on: draft.shots[draft.shooter] === 0 }),
            button('Уточнить состав', 'shooter-edit'),
          ])
        );
      }
    }
    content.push(
      primary(
        missed
          ? 'Записать промах'
          : draft.target
            ? (round.live.includes(draft.target) ? 'Записать отстрел №' : 'Записать цель №') +
              draft.target
            : 'Пропустить ночь',
        'night-finish'
      )
    );
    return content;
  }

  function beginNightEdit() {
    var round = selected();
    if (!round.night || round.night.type === 'urban_night') return;
    var live = round.nightLive || round.beforeNight;
    open('night', {
      edit: {
        round: Object.assign({}, round, { live: live }),
        original: [round.night],
        draft: seedNight(live, round.night),
      },
    });
  }

  function beginVoteEdit(index, raise) {
    var round = selected();
    var event = raise ? round.outcome : round.ballots[index] || round.outcome;
    var at = round.voteEvents.findIndex(function (entry) {
      return entry.event === event;
    });
    if (at < 0) return;
    var suffix = round.voteEvents.slice(at);
    var candidates = event.candidateIds || (event.playerId ? [event.playerId] : []);
    var earlier = round.voteEvents.slice(0, at).map(function (entry) {
      return entry.event;
    });
    open('vote', {
      edit: {
        round: Object.assign({}, round, {
          live: suffix[0].live,
          raise: raise ? round.raise || { tiedIds: event.tiedIds || candidates } : null,
          ballots: round.ballots.filter(function (ballot) {
            return earlier.includes(ballot);
          }),
        }),
        original: suffix.map(function (entry) {
          return entry.event;
        }),
        saved: suffix,
        replacement: [],
        closed: !!round.outcome,
        draft: raise ? seedRaise(event) : seedBallot(event, candidates),
      },
    });
  }

  function finishEdit(replacement) {
    var edit = panel.edit;
    var kind = panel.kind;
    var before = current();
    if (edit.original.at(-1).holdNextRound && replacement.length) {
      replacement = replacement.slice();
      replacement[replacement.length - 1] = Object.assign({}, replacement.at(-1), {
        holdNextRound: true,
      });
    }
    var log = app.judgingApi.replace(
      app.players,
      app.gameLog,
      edit.original,
      replacement,
      edit.round.number + 1
    );
    if (!log) {
      app.showToast('Запись уже изменилась. Откройте её заново.');
      close();
      return;
    }
    app.gameLog = log;
    var after = current();
    if (kind === 'vote' && edit.round.number === before.number) {
      var latest = after.number === before.number && !after.outcome ? after.ballots.at(-1) : null;
      syncOrdinaryVote(latest || { type: 'vote_skip' }, !!after.raise);
      store().draft = null;
    } else updateLiveRoster(before, after);
    refreshDeskAfterChange();
    close();
  }

  function updateLiveRoster(before, after) {
    if (before.live.join() !== after.live.join()) {
      var data = app.judgingData;
      if (data && data.draft) {
        var draftKind = data.draft.key.split(':')[0];
        if (data.draft.key === draftKey(draftKind, before))
          data.draft.key = draftKey(draftKind, after);
      }
      app.nomineeQueue = app.nomineeQueue.filter(function (id) {
        return after.live.includes(id);
      });
      var ordinary = app.activeVoteRound;
      if (ordinary) {
        var ids = ordinary.raiseCandidateIds || ordinary.candidateIds || [];
        if (
          ids.some(function (id) {
            return !after.live.includes(id);
          })
        )
          app.activeVoteRound = null;
        else {
          ordinary.poolTotal = after.live.length;
          if (
            ordinary.phase === 'counting' &&
            (ordinary.votes || []).reduce(function (total, vote) {
              return total + (vote || 0);
            }, 0) > ordinary.poolTotal
          ) {
            ordinary.votes = ids.map(function () {
              return null;
            });
            ordinary.cursor = 0;
          }
        }
      }
    }
  }

  function addRound() {
    var latest = current();
    viewing = null;
    if (latest.outcome?.holdNextRound) {
      delete latest.outcome.holdNextRound;
      refreshDeskAfterChange();
    } else commit({ type: 'vote_skip', manualAdvance: true });
  }

  function removeSelectedRound() {
    var number = panel.roundNumber;
    var before = current();
    var log = app.judgingApi.removeRound(app.players, app.gameLog, number);
    if (!log) return;
    app.gameLog = log;
    var data = store();
    var notes = {};
    Object.entries(data.notes).forEach(function (pair) {
      var index = Number(pair[0]);
      if (index !== number) notes[index > number ? index - 1 : index] = pair[1];
    });
    data.notes = notes;
    var after = current();
    if (number === before.number) {
      data.draft = null;
      var pending = !after.outcome && after.ballots.at(-1);
      syncOrdinaryVote(pending || { type: 'vote_skip' }, !!after.raise);
    } else if (data.draft) {
      var kind = data.draft.key.split(':')[0];
      if (data.draft.key === draftKey(kind, before)) data.draft.key = draftKey(kind, after);
    }
    updateLiveRoster(before, after);
    if (viewing != null) viewing = Math.min(viewing > number ? viewing - 1 : viewing, after.number);
    refreshDeskAfterChange();
    close();
  }

  function applyDisqualification() {
    var before = current();
    if (
      !panel ||
      panel.kind !== 'player' ||
      selected().number !== before.number ||
      !before.live.includes(panel.id)
    )
      return;
    if (
      app.setPlayerEliminationState(panel.id, 'disqual', {
        source: 'judging',
        dayNum: before.number + 1,
      })
    ) {
      updateLiveRoster(before, current());
      refreshDeskAfterChange();
      renderPanel();
    }
  }

  function undoDisqualification(index) {
    var round = selected();
    var event = round.disqualifications[index];
    if (!event || event.source !== 'judging') return;
    var before = current();
    var log = app.judgingApi.replace(app.players, app.gameLog, [event], [], round.number + 1);
    if (!log) return;
    app.gameLog = log;
    updateLiveRoster(before, current());
    refreshDeskAfterChange();
    if (panel && panel.kind === 'player') renderPanel();
  }

  function sameSeats(a, b) {
    return Array.isArray(a) && Array.isArray(b) && a.join() === b.join();
  }

  function advanceVoteEdit(event, raise) {
    var edit = panel.edit;
    var index = edit.replacement.length;
    var old = edit.original[index];
    var following = edit.original[index + 1];
    edit.replacement.push(event);
    if (event.type !== 'vote_tie') return finishEdit(edit.replacement);
    if (
      old &&
      old.type === 'vote_tie' &&
      sameSeats(old.tiedIds, event.tiedIds) &&
      raise === !!(following && following.type === 'vote_raise_all')
    ) {
      return finishEdit(edit.replacement.concat(edit.original.slice(index + 1)));
    }
    var marker = raise ? makeRaiseMarker(event, edit.round.live.length) : null;
    if (marker) edit.replacement.push(marker);
    if (!edit.closed) return finishEdit(edit.replacement);
    var previousStage = edit.saved[edit.replacement.length];
    var savedEvent = previousStage && previousStage.event;
    edit.round.ballots.push(event);
    edit.round.raise = marker;
    if (previousStage) edit.round.live = previousStage.live;
    edit.draft = raise
      ? seedRaise(
          savedEvent && savedEvent.viaRaiseAll && sameSeats(savedEvent.tiedIds, event.tiedIds)
            ? savedEvent
            : null
        )
      : seedBallot(
          savedEvent && !savedEvent.viaRaiseAll && sameSeats(savedEvent.candidateIds, event.tiedIds)
            ? savedEvent
            : null,
          event.tiedIds
        );
    renderPanel();
    dialog.querySelector('.modal-panel').scrollTop = 0;
  }

  function makeRaiseMarker(event, poolTotal) {
    return {
      type: 'vote_raise_all',
      ts: event.ts,
      dayNum: event.dayNum,
      source: event.source,
      tiedIds: event.tiedIds.slice(),
      poolTotal: poolTotal,
    };
  }

  function commit(event, eliminated, raise) {
    event.ts = Date.now();
    event.dayNum = current().number + 1;
    event.source = 'judging';
    app.gameLog.push(event);
    if (raise) app.gameLog.push(makeRaiseMarker(event, current().live.length));
    (eliminated || []).forEach(function (id) {
      var p = player(id);
      if (p && !p.eliminationReason)
        p.eliminationReason = event.type === 'elimination' ? 'shot' : 'hang';
    });
    syncOrdinaryVote(event, raise);
    store().draft = null;
    refreshDeskAfterChange();
  }

  function syncOrdinaryVote(event, raise) {
    var closedDay =
      event.type === 'vote_skip' ||
      event.type === 'vote_hang' ||
      event.type === 'vote_no_elimination';
    if (closedDay) {
      app.nomineeQueue = [];
      app.activeVoteRound = null;
    } else if (event.type === 'vote_tie') {
      var live = current().live;
      var ordinary = event.tiedIds.every(function (id) {
        return live.includes(id);
      });
      app.nomineeQueue = ordinary ? event.tiedIds.slice() : [];
      app.activeVoteRound = !ordinary
        ? null
        : raise
          ? { phase: 'raiseAll', raiseCandidateIds: event.tiedIds.slice(), poolTotal: live.length }
          : Object.assign(app.voteApi.createRound(event.tiedIds, live.length, true), {
              phase: 'counting',
              baseVotingOrder: event.tiedIds.slice(),
              tieRevote: true,
            });
    }
  }

  function refreshDeskAfterChange() {
    app.saveState();
    if (app.refreshNomineeQueueUi) app.refreshNomineeQueueUi();
    if (app.renderPlayers) app.renderPlayers();
    renderDesk();
    revealRound();
  }

  function voteResult() {
    var round = activeRound();
    var draft = draftFor('vote', round);
    var tally = tallyFor(round, draft);
    var outcome = tally.outcome;
    if (round.raise || draft.stage !== 'count' || outcome.status === 'pending') return;
    var tied = outcome.tied || [];
    var leader = outcome.status === 'hang' ? outcome.seatId : null;
    var winner = round.live.includes(leader) ? [leader] : [];
    var event = {
      type: tied.length ? 'vote_tie' : winner.length ? 'vote_hang' : 'vote_no_elimination',
      candidateIds: draft.candidates.slice(),
      votes: tally.votes,
      voterIdsByCandidate: tally.byCandidate,
      implicitVoterIds: tally.implicit,
      tiedIds: tied,
      eliminatedIds: winner,
      outsideWinnerId: leader && !winner.length ? leader : undefined,
      tieRevote: !!round.ballots.length,
      isRevote: !!round.ballots.length,
    };
    if (panel.edit) return advanceVoteEdit(event, outcome.status === 'raiseAll');
    commit(event, winner, outcome.status === 'raiseAll');
    if (tied.length) {
      renderPanel();
      dialog.querySelector('.modal-panel').scrollTop = 0;
    } else close();
  }

  function raiseResult(none) {
    var round = activeRound();
    if (!round.raise) return;
    var draft = draftFor('vote', round);
    var tally = raiseTally(round, none ? [] : draft.raiseVoters);
    var ids = round.raise.tiedIds;
    var eliminated =
      tally.result.status === 'hang'
        ? ids.filter(function (id) {
            return round.live.includes(id);
          })
        : [];
    var event = {
      type: eliminated.length ? 'vote_hang' : 'vote_no_elimination',
      viaRaiseAll: true,
      raisePassed: tally.result.status === 'hang',
      candidateIds: ids.slice(),
      tiedIds: ids.slice(),
      eliminatedIds: eliminated,
      raiseAllVotes: tally.yes.length,
      raiseAllPoolTotal: round.live.length,
      votesCast: tally.yes.length,
      poolTotal: round.live.length,
      raiseAllVoterIds: tally.yes,
      raiseAllOutsideVoterIds: tally.outside,
    };
    if (panel.edit) return finishEdit(panel.edit.replacement.concat(event));
    commit(event, eliminated);
    close();
  }

  function refreshDraft() {
    if (!panel.edit) app.saveState();
    renderPanel();
  }

  var actions = {
    enter: function () {
      if (app.players.length !== 10) {
        app.showToast('Судейство рассчитано на стол из 10 игроков.');
        return;
      }
      if (app.timerRunning) app.toggleTimer();
      app.hideHostToolsModal();
      viewing = null;
      app.navigateToScreen('judging-screen');
      revealRound();
    },
    tools: function () {
      open('tools');
    },
    'add-round': addRound,
    'confirm-remove-round': function () {
      open('removeRound', { roundNumber: panel.roundNumber });
    },
    'remove-round': removeSelectedRound,
    'confirm-clear-notes': function () {
      open('clearNotes', { roundNumber: panel.roundNumber });
    },
    'clear-notes': function () {
      delete store().notes[panel.roundNumber];
      app.saveState();
      renderDesk();
      close();
    },
    table: function () {
      close();
      app.navigateToScreen('game-screen');
    },
    close: function () {
      close();
    },
    dismiss: function () {
      close();
    },
    round: function (id) {
      if (panel) return;
      viewing = Number(id);
      renderDesk();
    },
    latest: function () {
      viewing = null;
      renderDesk();
      revealRound();
    },
    player: function (id) {
      open('player', { id: Number(id), mark: 'play', targets: [], note: '' });
    },
    'step-player': function (id) {
      var next = Number(id);
      var direction = next > panel.id ? 1 : 0;
      open('player', { id: next, mark: panel.mark, targets: [], note: '' });
      var nextButton = el('judging-player-nav').children[direction];
      (nextButton && !nextButton.disabled
        ? nextButton
        : dialog.querySelector('[data-action="judging-close"]')
      ).focus({ preventScroll: true });
    },
    mark: function (kind) {
      panel.mark = kind;
      panel.targets = [];
      renderPanel();
    },
    'mark-target': function (id) {
      id = Number(id);
      if (panel.targets.includes(id))
        panel.targets = panel.targets.filter(function (n) {
          return n !== id;
        });
      else if (marks[panel.mark][2] === 1) panel.targets = [id];
      else panel.targets.push(id);
      renderPanel();
    },
    'add-mark': function () {
      var round = selected();
      var list = entries(round, panel.id);
      var entry = {
        kind: panel.mark,
        ids: panel.targets.slice(),
        text: panel.mark === 'note' ? panel.note.trim() : '',
        ts: Date.now(),
      };
      writeEntries(round, panel.id, list.concat(entry));
      panel.targets = [];
      if (panel.mark === 'note') panel.note = '';
      refreshDraft();
      renderDesk();
    },
    'remove-mark': function (id) {
      var round = selected();
      writeEntries(
        round,
        panel.id,
        entries(round, panel.id).filter(function (_, i) {
          return i !== Number(id);
        })
      );
      refreshDraft();
      renderDesk();
    },
    vote: function () {
      viewing = null;
      open('vote');
    },
    night: function () {
      viewing = null;
      open('night');
    },
    'edit-night': function () {
      beginNightEdit();
    },
    'edit-vote': function (id) {
      beginVoteEdit(Number(id), false);
    },
    'edit-raise': function () {
      beginVoteEdit(0, true);
    },
    disqualify: function () {
      applyDisqualification();
    },
    'undo-disqual': function (id) {
      undoDisqualification(Number(id));
    },
    'vote-count': function () {
      var draft = draftFor('vote', activeRound());
      draft.stage = 'count';
      if (!draft.candidates.includes(draft.selected)) draft.selected = draft.candidates[0];
      refreshDraft();
    },
    'vote-back': function () {
      draftFor('vote', activeRound()).stage = 'candidates';
      refreshDraft();
    },
    nominate: function (id) {
      id = Number(id);
      var draft = draftFor('vote', activeRound());
      if (draft.candidates.includes(id)) {
        draft.candidates = draft.candidates.filter(function (candidate) {
          return candidate !== id;
        });
        Object.keys(draft.votes).forEach(function (voter) {
          if (draft.votes[voter] === id) delete draft.votes[voter];
        });
      } else draft.candidates.push(id);
      refreshDraft();
    },
    candidate: function (id) {
      draftFor('vote', activeRound()).selected = Number(id);
      refreshDraft();
    },
    'vote-next': function (id) {
      draftFor('vote', activeRound()).selected = Number(id);
      refreshDraft();
    },
    voter: function (id) {
      var draft = draftFor('vote', activeRound());
      if (!draft.candidates.includes(draft.selected)) draft.selected = draft.candidates[0];
      if (draft.votes[id] === draft.selected) delete draft.votes[id];
      else draft.votes[id] = draft.selected;
      refreshDraft();
    },
    'vote-finish': function () {
      voteResult();
    },
    'raise-voter': function (id) {
      id = Number(id);
      var draft = draftFor('vote', activeRound());
      if (draft.raiseVoters.includes(id))
        draft.raiseVoters = draft.raiseVoters.filter(function (voter) {
          return voter !== id;
        });
      else draft.raiseVoters.push(id);
      refreshDraft();
    },
    'raise-none': function () {
      raiseResult(true);
    },
    'raise-finish': function () {
      raiseResult(false);
    },
    'vote-skip': function () {
      if (panel.edit) return finishEdit([{ type: 'vote_skip' }]);
      commit({ type: 'vote_skip' });
      close();
    },
    shot: function (id) {
      draftFor('night', activeRound()).target = Number(id);
      refreshDraft();
    },
    'quick-miss': function () {
      var event = { type: 'night_miss' };
      if (panel.edit) return finishEdit([event]);
      commit(event);
      close();
    },
    'shooter-edit': function () {
      draftFor('night', activeRound()).editingShooters = true;
      refreshDraft();
    },
    'shooter-ready': function () {
      var draft = draftFor('night', activeRound());
      draft.editingShooters = false;
      if (!draft.shooters.includes(draft.shooter)) draft.shooter = draft.shooters[0];
      refreshDraft();
    },
    'shooter-toggle': function (id) {
      id = Number(id);
      var draft = draftFor('night', activeRound());
      if (draft.shooters.includes(id)) {
        draft.shooters = draft.shooters.filter(function (n) {
          return n !== id;
        });
        delete draft.shots[id];
      } else draft.shooters.push(id);
      refreshDraft();
    },
    shooter: function (id) {
      draftFor('night', activeRound()).shooter = Number(id);
      refreshDraft();
    },
    'miss-target': function (id) {
      var draft = draftFor('night', activeRound());
      draft.shots[draft.shooter] = Number(id);
      var missing = draft.shooters.find(function (shooter) {
        return draft.shots[shooter] == null;
      });
      if (missing != null) draft.shooter = missing;
      refreshDraft();
    },
    'night-finish': function () {
      var round = activeRound();
      var draft = draftFor('night', round);
      var event;
      var eliminated;
      if (round.live.includes(draft.target)) {
        event = { type: 'elimination', reason: 'shot', playerId: draft.target };
        eliminated = [draft.target];
      } else if (player(draft.target)) {
        event = { type: 'night_target', playerId: draft.target };
      } else if (draft.target === 0) {
        event = {
          type: 'night_miss',
          shots: Object.assign({}, draft.shots),
          shooterIds: draft.shooters.slice(),
        };
      } else if (draft.target == null) {
        event = { type: 'night_skip' };
      } else return;
      if (panel.edit) return finishEdit([event]);
      commit(event, eliminated);
      close();
    },
  };

  app.uiActionHandlers = app.uiActionHandlers || {};
  Object.keys(actions).forEach(function (key) {
    app.uiActionHandlers['judging-' + key] = function (btn) {
      actions[key](btn.getAttribute('data-id'));
    };
  });
  dialog.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      var items = dialog.querySelectorAll('button:not(:disabled), textarea');
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  app.onNavigated(function (id) {
    document.body.classList.toggle('judging-active', id === 'judging-screen');
    if (id !== 'judging-screen') close();
  });
  app.playerTable.register('judging', {
    targetId: 'judging-seats',
    isActive: function () {
      return el('judging-screen').classList.contains('active');
    },
    getPlayers: function () {
      return deskPlayers;
    },
    isOut: function (p) {
      return p.out;
    },
    isNominated: function (id) {
      return !!deskRound && !deskRound.outcome && recordedNominees(deskRound).includes(id);
    },
    getSlotNote: function (p) {
      return entries(deskRound, p.id).map(entryLabel).join(' · ');
    },
    openPlayer: actions.player,
  });
  app.registerScreenRenderer('judging-screen', renderDesk);
})(window.MafiaApp);
