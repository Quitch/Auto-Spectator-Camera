"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const { createLiveGame, SPEC } = require("../scripts/lib/live-game.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const ALPHA = 9904;
const HERE = [120, -40, 380];

// watch_type values from director.js WATCH, as stock live_game_unit_alert.js
// reads them from constants.event_type.
const TYPE = {
  ready: 0,
  damage: 1,
  death: 2,
  ping: 3,
  sight: 4,
  projectile: 5,
  targetDestroyed: 7,
  alliedDeath: 8,
  arrival: 10,
  energy: 13,
  ammo: 14,
};

// An alert as collector.js forwards it: army is the player id.
const alert = (fields) =>
  Object.assign({ id: 31, army: 101, planet: ALPHA, location: HERE }, fields);

async function showAlerts(alerts, units) {
  const game = createLiveGame();
  (units || []).forEach((unit) => game.addUnit(unit));
  game.load();
  game.events({ alerts: alerts });
  await game.advance(1500);
  return game;
}

const unitAt = (id, spec, army) => ({
  id: id,
  spec: spec,
  army: army || 0,
  pos: HERE,
});

describe("alerts", () => {
  it("shows a Commander under fire", async () => {
    const game = await showAlerts(
      [alert({ type: TYPE.damage, spec: SPEC.commander })],
      [unitAt(31, SPEC.commander)]
    );
    assert.equal(game.subject(), "Ada's Delta Commander under fire");
    assert.deepEqual(game.lastLookAt().location, { x: 120, y: -40, z: 380 });
    assert.equal(game.lastLookAt().planet_id, ALPHA);
  });

  it("shows a Titan under fire, naming its owner by player id", async () => {
    const game = await showAlerts(
      [alert({ type: TYPE.damage, army: 102, spec: SPEC.titan })],
      [unitAt(31, SPEC.titan, 1)]
    );
    assert.equal(game.subject(), "Bo's Ares under fire");
  });

  it("ignores damage to any other unit", async () => {
    const game = await showAlerts(
      [alert({ type: TYPE.damage, spec: SPEC.ant })],
      [unitAt(31, SPEC.ant)]
    );
    assert.deepEqual(game.lookAts(), []);
    assert.equal(game.subject(), "");
  });

  for (const type of ["death", "targetDestroyed", "alliedDeath"]) {
    it(`shows where a unit was destroyed (${type})`, async () => {
      const game = await showAlerts([
        alert({ type: TYPE[type], spec: SPEC.ant }),
      ]);
      assert.equal(game.subject(), "Ada's Ant destroyed");
      assert.deepEqual(game.lastLookAt().location, { x: 120, y: -40, z: 380 });
      assert.deepEqual(game.named("select.unitsById"), []);
    });
  }

  it("shows a completed Titan, and no other completed unit", async () => {
    const titan = await showAlerts(
      [alert({ type: TYPE.ready, spec: SPEC.titan })],
      [unitAt(31, SPEC.titan)]
    );
    assert.equal(titan.subject(), "Ada completed Ares");

    const factory = await showAlerts(
      [alert({ type: TYPE.ready, spec: SPEC.factory })],
      [unitAt(31, SPEC.factory)]
    );
    assert.deepEqual(factory.lookAts(), []);
  });

  it("shows a launch", async () => {
    const game = await showAlerts(
      [alert({ type: TYPE.projectile, spec: SPEC.nuke })],
      [unitAt(31, SPEC.nuke)]
    );
    assert.equal(game.subject(), "Ada launched Nuclear Missile Launcher");
  });

  it("shows a ping", async () => {
    const game = await showAlerts(
      [alert({ type: TYPE.ping, spec: SPEC.ant })],
      [unitAt(31, SPEC.ant)]
    );
    assert.equal(game.subject(), "Ping");
  });

  it("shows an arrival, a Commander's ahead of any other unit's", async () => {
    const game = await showAlerts(
      [
        alert({ type: TYPE.arrival, id: 32, spec: SPEC.ant }),
        alert({
          type: TYPE.arrival,
          id: 31,
          army: 102,
          spec: SPEC.commander,
          location: [-300, 0, 260],
        }),
      ],
      [unitAt(32, SPEC.ant), unitAt(31, SPEC.commander, 1)]
    );
    assert.equal(game.subject(), "Bo's Delta Commander arrived");
  });

  it("ignores sight and energy alerts and alerts without a location", async () => {
    const game = await showAlerts(
      [
        alert({ type: TYPE.sight, spec: SPEC.ant }),
        alert({ type: TYPE.energy, spec: SPEC.energy }),
        alert({ type: TYPE.death, spec: SPEC.ant, location: null }),
      ],
      [unitAt(31, SPEC.ant)]
    );
    assert.deepEqual(game.lookAts(), []);
  });

  describe("ammo", () => {
    const ammo = (count, max, spec) =>
      alert({
        type: TYPE.ammo,
        spec: spec || SPEC.nuke,
        ammo: count,
        maxAmmo: max,
      });

    it("shows a nuclear launcher once it is armed", async () => {
      const game = await showAlerts([ammo(1, 1)], [unitAt(31, SPEC.nuke)]);
      assert.equal(game.subject(), "Ada's Nuclear Missile Launcher is armed");
    });

    it("ignores a launcher that is not full, and one that is not a nuke", async () => {
      const game = await showAlerts(
        [ammo(0, 1), Object.assign(ammo(1, 1, SPEC.antinuke), { id: 32 })],
        [unitAt(31, SPEC.nuke), unitAt(32, SPEC.antinuke)]
      );
      assert.deepEqual(game.lookAts(), []);
    });

    it("announces a launcher again only after it has fired", async () => {
      const game = await showAlerts([ammo(1, 1)], [unitAt(31, SPEC.nuke)]);
      await game.advance(12000);
      const elsewhere = [-300, 0, 260];
      game.events({
        alerts: [
          alert({
            type: TYPE.death,
            id: 40,
            spec: SPEC.ant,
            location: elsewhere,
          }),
        ],
      });
      await game.advance(1000);
      assert.equal(game.subject(), "Ada's Ant destroyed");

      game.events({ alerts: [ammo(1, 1)] });
      await game.advance(7000);
      assert.equal(game.subject(), "Ada's Ant destroyed");

      game.events({ alerts: [ammo(0, 1)] });
      game.events({ alerts: [ammo(1, 1)] });
      await game.advance(1000);
      assert.equal(game.subject(), "Ada's Nuclear Missile Launcher is armed");
      assert.deepEqual(game.lastLookAt().location, { x: 120, y: -40, z: 380 });
    });
  });
});
