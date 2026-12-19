"use strict";

// Fakes for the live_game_unit_alert and live_game_options_bar panels. Messages
// to the parent are recorded as JSON, as panel.js:464 and :511 send them.

const { createClock } = require("./fake-clock.js");
const { createContext, loadScene, plain } = require("./scene-loader.js");

const PARENT_ID = 7;
const copy = (value) => (value === undefined ? undefined : plain(value));

// `toParent` receives each message to the parent, to wire panels together.
function fakePanel(sent, onQuery, toParent) {
  return {
    parentId: PARENT_ID,
    resized: 0,
    message(name, message, payload) {
      sent.push({ to: name, message: message, payload: copy(payload) });
      if (toParent && name === PARENT_ID) {
        toParent(message, copy(payload));
      }
    },
    query(name, message, payload) {
      sent.push({ to: name, query: message, payload: copy(payload) });
      return onQuery(message);
    },
    onBodyResize() {
      this.resized += 1;
    },
  };
}

function createUnitAlertPanel(options) {
  const settings = options || {};
  const clock = settings.clock || createClock();
  const sent = [];
  const stockCalls = [];
  const panel = { clock: clock, sent: sent, stockCalls: stockCalls };

  const ctx = createContext(
    (scope) => {
      const handlers = {};
      if (!settings.noStock) {
        // live_game_unit_alert.js:1014 and :1051.
        ["watch_list", "combat_list"].forEach((name) => {
          handlers[name] = function (payload) {
            stockCalls.push({ name: name, payload: payload, self: this });
            return "stock " + name;
          };
        });
      }
      return {
        // live_game_unit_alert.js:54: isSpectator is a computed of the state.
        model: {
          isSpectator: scope.ko.observable(settings.spectator !== false),
        },
        handlers: handlers,
        api: { Panel: fakePanel(sent, null, settings.toParent) },
      };
    },
    { clock: clock }
  );

  return Object.assign(panel, {
    ctx: ctx,
    load() {
      loadScene(ctx, "live_game_unit_alert");
      return panel;
    },
    errors: () => ctx.console.lines.error,
    events: () => sent.filter((entry) => entry.message === "autocam.events"),
  });
}

// The jQuery calls toggle.js makes, recorded; enough of $ for that and no more.
function fakeJquery() {
  const record = { inserted: [], hovers: [], tooltips: [] };
  const $ = (selector) => ({
    last: () => ({
      after: (html) => record.inserted.push({ selector: selector, html: html }),
    }),
    hover: (enter, leave) =>
      record.hovers.push({ selector: selector, enter: enter, leave: leave }),
    tooltip: (command) =>
      record.tooltips.push({ selector: selector, command: command }),
  });
  return { $: $, record: record };
}

function createOptionsBarPanel(options) {
  const settings = options || {};
  const clock = settings.clock || createClock();
  const sent = [];
  const queries = [];
  const jquery = fakeJquery();
  const onQuery =
    settings.onQuery ||
    ((message) =>
      new Promise((resolve) => queries.push({ message: message, resolve })));
  const api = { Panel: fakePanel(sent, onQuery, settings.toParent) };
  const panel = {
    clock: clock,
    sent: sent,
    queries: queries,
    jquery: jquery.record,
    api: api,
  };

  const ctx = createContext(
    () => ({
      model: {},
      handlers: {},
      $: jquery.$,
      api: api,
    }),
    { clock: clock }
  );

  return Object.assign(panel, {
    ctx: ctx,
    load() {
      loadScene(ctx, "live_game_options_bar");
      return panel;
    },
    errors: () => ctx.console.lines.error,
    // The root's answer arrives as JSON (panel.js:497).
    answer(state) {
      queries.splice(0).forEach((query) => query.resolve(copy(state)));
    },
    state: (payload) => ctx.handlers["autocam.state"](copy(payload)),
  });
}

module.exports = {
  PARENT_ID,
  createOptionsBarPanel,
  createUnitAlertPanel,
  fakeJquery,
};
