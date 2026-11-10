(function (app) {
  'use strict';

  function replay(players, events) {
    var seats = players.map(function (player) {
      return player.id;
    });
    var live = seats.slice();
    var rounds = [];
    var reasons = {};

    function next() {
      var round = {
        number: rounds.length,
        seats: rounds.length ? null : seats.slice(),
        beforeNight: live.slice(),
        night: null,
        nightLive: null,
        disqualifications: [],
        ballots: [],
        voteEvents: [],
        raise: null,
        outcome: null,
      };
      rounds.push(round);
      return round;
    }

    var current = next();
    function remove(ids, reason) {
      ids.forEach(function (id) {
        if (!reasons[id]) reasons[id] = reason;
      });
      live = live.filter(function (id) {
        return !ids.includes(id);
      });
    }
    function finish(event, eliminated) {
      if (!current.seats) current.seats = live.slice();
      current.outcome = event;
      remove(eliminated || [], 'hang');
      current = next();
    }
    function openDay(event, deaths) {
      if (
        current.seats &&
        !(current.night && current.night.type === 'night_corrected' && !current.ballots.length)
      ) {
        finish({ type: 'unrecorded' });
      }
      current.night = event;
      current.nightLive = live.slice();
      remove(deaths, 'shot');
      current.seats = live.slice();
    }
    function recordVote(event) {
      current.voteEvents.push({ event: event, live: live.slice() });
    }

    events.forEach(function (event) {
      if (!event) return;
      var type = event.type;
      if (type === 'night_miss' || type === 'night_corrected' || type === 'night_target')
        openDay(event, []);
      else if (type === 'urban_night') openDay(event, (event.result && event.result.deaths) || []);
      else if (type === 'elimination') {
        if (event.reason === 'shot' && event.source !== 'urban_night') {
          openDay(event, [event.playerId]);
        } else if (event.reason === 'hang') {
          recordVote(event);
          finish(event, [event.playerId]);
        } else if (event.reason === 'disqual') {
          current.disqualifications.push(event);
          remove([event.playerId], 'disqual');
        }
      } else if (type === 'vote_raise_all') {
        recordVote(event);
        if (!current.seats) current.seats = live.slice();
        current.raise = event;
      } else if (type === 'vote_tie' || type === 'vote_hang' || type === 'vote_no_elimination') {
        recordVote(event);
        if (!current.seats) current.seats = live.slice();
        if (!event.viaRaiseAll && event.candidateIds && event.candidateIds.length)
          current.ballots.push(event);
        if (type !== 'vote_tie') finish(event, event.eliminatedIds);
      } else if (type === 'vote_skip') {
        recordVote(event);
        finish(event);
      }
    });
    return { rounds: rounds, reasons: reasons };
  }

  function project(players, events) {
    var rounds = replay(players, events).rounds;
    // The ordinary table can change player status independently of the protocol.
    rounds.at(-1).live = players
      .filter(function (p) {
        return !p.eliminationReason;
      })
      .map(function (p) {
        return p.id;
      });
    return rounds;
  }

  // Replace only the affected protocol entries. Other circles and unrelated
  // events keep their positions; the current roster is reconciled against both logs.
  function replace(players, events, original, replacement, dayNum) {
    if (
      !original.length ||
      original.some(function (event) {
        return !events.includes(event);
      })
    )
      return null;
    var slots = new Map(
      original.map(function (event) {
        return [event, []];
      })
    );
    replacement.forEach(function (event, i) {
      var index =
        replacement.length === 1
          ? original.length - 1
          : Math.round((i * (original.length - 1)) / (replacement.length - 1));
      var anchor = original[index];
      slots.get(anchor).push(
        original.includes(event)
          ? event
          : Object.assign({}, event, {
              ts: anchor.ts,
              dayNum: anchor.dayNum ?? dayNum,
              source: 'judging',
            })
      );
    });
    var log = events.flatMap(function (event) {
      return slots.get(event) || [event];
    });
    var before = replay(players, events).reasons;
    var after = replay(players, log).reasons;
    players.forEach(function (p) {
      if (
        before[p.id] !== after[p.id] &&
        (!p.eliminationReason || p.eliminationReason === before[p.id])
      ) {
        p.eliminationReason = after[p.id] || null;
      }
    });
    return log;
  }

  function tally(candidates, live, marks, seats, isRevote) {
    var last = candidates.at(-1);
    var implicit =
      last == null
        ? []
        : live.filter(function (id) {
            return !candidates.includes(marks[id]);
          });
    var byCandidate = candidates.map(function (id) {
      return seats.filter(function (voter) {
        return marks[voter] === id || (id === last && implicit.includes(voter));
      });
    });
    var votes = byCandidate.map(function (ids) {
      return ids.length;
    });
    return {
      byCandidate: byCandidate,
      votes: votes,
      implicit: implicit,
      outcome: candidates.length
        ? app.voteApi.resolve({
            candidateIds: candidates,
            votes: votes,
            poolTotal: votes.reduce(function (a, b) {
              return a + b;
            }, 0),
            isRevote: isRevote,
          })
        : { status: 'pending' },
    };
  }

  app.judgingApi = { project: project, tally: tally, replace: replace };
})(window.MafiaApp);
