"use strict";

// Fakes for the live_game root scene that director.js runs in, over a small world
// of units the fake engine answers from.

const { createClock } = require("./fake-clock.js");
const { createContext, loadScene, plain } = require("./scene-loader.js");

const PREFIX = "com.quitch.qautospectatorcamera.";
const LOG_PREFIX = "Auto Spectator Camera: ";

const SPEC = {
  commander: "/pa/units/commanders/imperial_delta/imperial_delta.json",
  ant: "/pa/units/land/tank_light_laser/tank_light_laser.json",
  fabber: "/pa/units/land/fabrication_bot/fabrication_bot.json",
  factory: "/pa/units/land/vehicle_factory/vehicle_factory.json",
  energy: "/pa/units/land/energy_plant/energy_plant.json",
  energyAdv: "/pa/units/land/energy_plant_adv/energy_plant_adv.json",
  jig: "/pa/units/orbital/mining_platform/mining_platform.json",
  nuke: "/pa/units/land/nuke_launcher/nuke_launcher.json",
  antinuke: "/pa/units/land/anti_nuke_launcher/anti_nuke_launcher.json",
  titan: "/pa/units/land/titan_vehicle/titan_vehicle.json",
  fighter: "/pa/units/orbital/orbital_fighter/orbital_fighter.json",
};

const types = (...names) => names.map((name) => "UNITTYPE_" + name);

// name, cost, and types are stock display_name, build_metal_cost, and unit_types.
// dps is made up: the mod only asks whether it is above 0.
const UNIT_SPECS = {
  [SPEC.commander]: {
    name: "Delta Commander",
    cost: 25000,
    types: types("Commander", "Construction", "Mobile", "Offense", "Land"),
    dps: 200,
  },
  [SPEC.ant]: {
    name: "Ant",
    cost: 150,
    types: types("Tank", "Mobile", "Offense", "Land", "Basic"),
    dps: 30,
  },
  [SPEC.fabber]: {
    name: "!LOC:Fabrication Bot",
    cost: 150,
    types: types("Fabber", "Construction", "Bot", "Mobile", "Land", "Basic"),
    dps: 0,
  },
  [SPEC.factory]: {
    name: "!LOC:Vehicle Factory",
    cost: 600,
    structure: true,
    types: types("Factory", "Construction", "Land", "Structure", "Important"),
  },
  [SPEC.energy]: {
    name: "!LOC:Energy Plant",
    cost: 400,
    structure: true,
    types: types("Structure", "EnergyProduction", "Basic", "Economy"),
  },
  [SPEC.energyAdv]: {
    name: "!LOC:Advanced Energy Plant",
    cost: 2800,
    structure: true,
    types: types("Structure", "EnergyProduction", "Advanced", "Economy"),
  },
  [SPEC.jig]: {
    name: "Jig",
    cost: 4000,
    structure: true,
    types: types("Orbital", "EnergyProduction", "MetalProduction", "Structure"),
  },
  [SPEC.nuke]: {
    name: "!LOC:Nuclear Missile Launcher",
    cost: 14400,
    structure: true,
    types: types(
      "Land",
      "Structure",
      "Offense",
      "Nuke",
      "Factory",
      "Important"
    ),
  },
  [SPEC.antinuke]: {
    name: "!LOC:Anti-Nuke Launcher",
    cost: 12000,
    structure: true,
    types: types("Land", "Structure", "Defense", "NukeDefense", "Factory"),
  },
  [SPEC.titan]: {
    name: "Ares",
    cost: 30000,
    titan: true,
    types: types("Tank", "Mobile", "Offense", "Land", "Titan", "Important"),
    dps: 900,
  },
  [SPEC.fighter]: {
    name: "Avenger",
    cost: 300,
    types: types("Mobile", "Offense", "Orbital", "Fighter", "Basic"),
    dps: 40,
  },
};

const PLAYERS = [
  { id: 101, name: "Ada" },
  { id: 102, name: "Bo" },
];

// model.planetListState().planets is ko.toJS of the CelestialViewModels
// (live_game.js:159-179, :4065): the sun is listed and has no id.
const PLANETS = [
  { name: "Sun", isSun: true, index: 0, radius: 5000, dead: false },
  { name: "Alpha", id: 9904, index: 1, radius: 400, dead: false },
  { name: "Beta", id: 9905, index: 2, radius: 300, dead: false },
];

// surface, air, and the zoom(d) response (log width moves 0.125 |d|^1.9) were
// measured in game on 2026-11-29; orbital and celestial are placeholders.
const PRESET_WIDTH = { surface: 136, air: 490, orbital: 3000, celestial: 8000 };
const ZOOM_RESPONSE = (delta) =>
  Math.exp(-Math.sign(delta) * 0.125 * Math.pow(Math.abs(delta), 1.9));

const copy = (value) => (value === undefined ? undefined : plain(value));

function fakeStorage(items) {
  const map = new Map(Object.entries(items || {}));
  return {
    map: map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function fakeDocument() {
  const listeners = [];
  return {
    listeners: listeners,
    addEventListener: (type, fn, capture) =>
      listeners.push({ type: type, fn: fn, capture: capture }),
    dispatch: (type) =>
      listeners
        .filter((entry) => entry.type === type)
        .forEach((entry) => entry.fn({ type: type })),
  };
}

// Replies come asynchronously as JSON copies (worldview.js:23, :31, holodeck.js:343).
// hold(name) keeps a call's replies until release(name).
function fakeEngine() {
  const held = {};
  return {
    reply(name, value) {
      const answer = copy(value);
      if (held[name]) {
        return new Promise((resolve) => held[name].push(() => resolve(answer)));
      }
      return Promise.resolve(answer);
    },
    hold(name) {
      held[name] = held[name] || [];
    },
    release(name) {
      const waiting = held[name] || [];
      delete held[name];
      waiting.forEach((resolve) => resolve());
      return waiting.length;
    },
  };
}

function createLiveGame(options) {
  const settings = options || {};
  const clock = settings.clock || createClock();
  const engine = fakeEngine();
  const calls = [];
  const optionsBar = [];
  const stockCalls = [];
  const units = new Map();
  const view = { width: PRESET_WIDTH.air, planet: -1, preset: "air" };
  let selection = [];

  const game = {
    clock: clock,
    engine: engine,
    calls: calls,
    optionsBar: optionsBar,
    stockCalls: stockCalls,
    units: units,
    view: view,
    selectable: true,
    sky: false,
  };

  const ctx = createContext(
    (scope) => {
      const ko = scope.ko;
      const holodecks = {};
      const Holodeck = { focused: null };

      const record = (name, args) =>
        calls.push({
          name: name,
          args: copy(Array.prototype.slice.call(args)),
          focused: Holodeck.focused && Holodeck.focused.name,
          at: clock.now(),
        });

      // holodeck.js:278: focus() makes this the focused holodeck.
      const makeHolodeck = (id, name) => {
        const holodeck = {
          id: id,
          name: name,
          cameraTracking: ko.observable(false),
          focus() {
            Holodeck.focused = holodeck;
          },
          // holodeck.js:329: a hit is {pos}, or {} where the ray meets no ground.
          raycastTerrain(points) {
            record("raycastTerrain", [points]);
            const reach = view.width / 8;
            const hits = game.sky
              ? points.map(() => ({}))
              : [
                  { pos: [0, 0, 400] },
                  { pos: [-reach, 0, 400] },
                  { pos: [reach, 0, 400] },
                ];
            return engine.reply("raycastTerrain", hits);
          },
        };
        holodecks[id] = holodeck;
        return holodeck;
      };
      const main = makeHolodeck(0, "primary");
      const pip = makeHolodeck(1, "pip_0");
      Holodeck.focused = settings.focused === "pip" ? pip : main;

      const foci = {};
      // camera.js:55: one focus per holodeck, planetId -1 and celestial at start.
      const getFocus = (id) => {
        if (!foci[id]) {
          foci[id] = {
            planetId: ko.observable(-1),
            zoomLevel: ko.observable("celestial"),
          };
        }
        return foci[id];
      };

      // A camera command acts on the focused holodeck; only the primary one has a
      // view here.
      const onMain = () => Holodeck.focused === main;
      const camera = {
        getFocus: getFocus,
        lookAt(target) {
          record("lookAt", arguments);
          if (!onMain()) {
            return;
          }
          view.planet = target.planet_id;
          getFocus(main.id).planetId(target.planet_id);
          if (target.zoom !== "current") {
            // lookAt without a zoom key returns to the last named preset.
            view.preset = PRESET_WIDTH[target.zoom] ? target.zoom : view.preset;
            view.width = PRESET_WIDTH[view.preset];
            getFocus(main.id).zoomLevel(view.preset);
          }
        },
        zoom(delta) {
          record("zoom", arguments);
          if (onMain()) {
            view.width *= ZOOM_RESPONSE(delta);
          }
        },
        // camera.js:504: track(true) follows the current selection, and the
        // tracking state comes back as holodeck.cameraTracking (camera.js:299).
        track(enable) {
          record("track", arguments);
          if (onMain()) {
            main.cameraTracking(!!enable && selection.length > 0);
          }
        },
      };
      [
        "focusPlanet",
        "trackNext",
        "setMode",
        "setZoom",
        "recallAnchor",
        "alignToPole",
      ].forEach((name) => {
        camera[name] = function () {
          record(name, arguments);
          return "stock " + name;
        };
      });

      // select.js:88 returns the engine's select.byIds answer: false while the
      // engine refuses a selection (seen in game without recent mouse input).
      const select = {
        unitsById(ids) {
          record("select.unitsById", arguments);
          if (game.selectable) {
            selection = ids.slice();
          }
          return engine.reply("select", game.selectable);
        },
        empty() {
          record("select.empty", arguments);
          selection = [];
          return engine.reply("select.empty", true);
        },
      };

      const living = (unit) => unit && !unit.dead;
      // worldview.js:16-34: {spec: [ids]} per army and planet index; one state per
      // id, {} if dead or unknown, vel only while moving, built_frac only while built.
      const worldView = {
        getArmyUnits(army, planetIndex) {
          record("getArmyUnits", arguments);
          const found = {};
          units.forEach((unit) => {
            if (
              living(unit) &&
              unit.army === army &&
              unit.planet === planetIndex
            ) {
              found[unit.spec] = found[unit.spec] || [];
              found[unit.spec].push(unit.id);
            }
          });
          return engine.reply("getArmyUnits", found);
        },
        getUnitState(ids) {
          record("getUnitState", arguments);
          return engine.reply(
            "getUnitState",
            ids.map((id) => {
              const unit = units.get(id);
              if (!living(unit)) {
                return {};
              }
              const state = {
                planet: unit.planet,
                unit_spec: unit.spec,
                army: unit.army,
                pos: unit.pos,
              };
              if (unit.vel) {
                state.vel = unit.vel;
              }
              if (unit.built !== undefined && unit.built < 1) {
                state.built_frac = unit.built;
              }
              return state;
            })
          );
        },
      };

      const players = (settings.players || PLAYERS).map((player) =>
        Object.assign({ defeated: false }, player)
      );

      // live_game.js: isSpectator (:1630) and hasSelection (:2182) are computeds
      // there; plain observables stand in for what they compute.
      const model = {
        isSpectator: ko.observable(settings.spectator !== false),
        gameOver: ko.observable(false),
        viewReplay: ko.observable(!!settings.replay),
        showTimeControls: ko.observable(false),
        players: ko.observableArray(players),
        planetListState: ko.observable({
          planets: plain(settings.planets || PLANETS),
        }),
        unitSpecs: plain(UNIT_SPECS),
        simSpeedMultiplier: ko.observable(1),
        hasSelection: ko.observable(false),
        holodeck: main,
      };

      const handlers = {
        time() {
          stockCalls.push({ name: "time", args: copy([...arguments]) });
          return "stock time";
        },
        camera_movement() {
          stockCalls.push({
            name: "camera_movement",
            args: copy([...arguments]),
          });
          return "stock camera_movement";
        },
      };

      const optionsBarPanel = {
        // panel.js:469: a panel message carries JSON.
        message(message, payload) {
          optionsBar.push({ message: message, payload: copy(payload) });
          if (settings.toOptionsBar) {
            settings.toOptionsBar(message, copy(payload));
          }
        },
      };

      Object.assign(game, {
        model: model,
        handlers: handlers,
        holodecks: { main: main, pip: pip },
        Holodeck: Holodeck,
        mainFocus: () => getFocus(main.id),
      });

      const storage = {};
      if (settings.enabled !== undefined) {
        storage[PREFIX + "enabled"] = settings.enabled;
      }
      if (settings.log) {
        storage[PREFIX + "log"] = "true";
      }

      return {
        model: model,
        handlers: handlers,
        api: {
          camera: camera,
          select: select,
          Holodeck: Holodeck,
          holodecks: holodecks,
          getWorldView: () => worldView,
          panels: settings.noOptionsBar ? {} : { options_bar: optionsBarPanel },
        },
        localStorage: fakeStorage(storage),
        document: fakeDocument(),
        innerWidth: 1280,
        innerHeight: 720,
      };
    },
    { clock: clock }
  );
  game.ctx = ctx;

  Object.assign(game, {
    load() {
      loadScene(ctx, "live_game");
      return game;
    },
    advance: (ms) => clock.advance(ms),
    errors: () => ctx.console.lines.error,
    state: () => plain(ctx.handlers["autocam.query_state"]()),
    subject: () => ctx.handlers["autocam.query_state"]().subject,
    toggle: () => ctx.handlers["autocam.toggle"](),
    // panel.js:464: the collector's payload reaches the root as JSON.
    events(payload) {
      ctx.handlers["autocam.events"](
        copy(Object.assign({ damage: [], alerts: [] }, payload))
      );
    },
    time: (payload) => ctx.handlers.time(payload),
    addUnit(unit) {
      const entry = Object.assign({ army: 0, planet: 1, dead: false }, unit);
      units.set(entry.id, entry);
      return entry;
    },
    kill(id) {
      units.get(id).dead = true;
    },
    named: (name) => calls.filter((call) => call.name === name),
    // Calls that move the camera or the selection, not the engine queries.
    cameraCalls: () =>
      calls.filter(
        (call) =>
          !/^(getArmyUnits|getUnitState|raycastTerrain)$/.test(call.name)
      ),
    lookAts: () =>
      calls
        .filter((call) => call.name === "lookAt")
        .map((call) => call.args[0]),
    lastLookAt() {
      const all = game.lookAts();
      return all[all.length - 1];
    },
    callsSince: (time) => calls.filter((call) => call.at >= time),
    log(event) {
      return ctx.console.lines.log
        .filter((line) => line.startsWith(LOG_PREFIX))
        .map((line) => JSON.parse(line.slice(LOG_PREFIX.length)))
        .filter((entry) => !event || entry.event === event);
    },
    storage: () => ctx.localStorage.map,
  });
  return game;
}

module.exports = {
  LOG_PREFIX,
  PLANETS,
  PLAYERS,
  PREFIX,
  PRESET_WIDTH,
  SPEC,
  UNIT_SPECS,
  createLiveGame,
  fakeDocument,
  fakeEngine,
  fakeStorage,
};
