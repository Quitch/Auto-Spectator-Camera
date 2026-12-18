"use strict";

const { afterEach, it } = require("node:test");
const assert = require("node:assert/strict");

const { createClock } = require("../scripts/lib/fake-clock.js");
const { createLiveGame, SPEC } = require("../scripts/lib/live-game.js");
const {
  createOptionsBarPanel,
  createUnitAlertPanel,
} = require("../scripts/lib/panels.js");
const { plain, scriptErrors } = require("../scripts/lib/scene-loader.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const NORTH = [0, 0, 400];

it("carries a fight from the alert panel to the camera and the button's tooltip", async () => {
  const clock = createClock();
  const panels = {};
  const toRoot = (message, payload) =>
    panels.root.ctx.handlers[message](payload);
  panels.root = createLiveGame({
    clock: clock,
    toOptionsBar: (message, payload) =>
      panels.bar.ctx.handlers[message](payload),
  });
  panels.root.addUnit({ id: 51, army: 0, spec: SPEC.ant, pos: NORTH });
  panels.root.addUnit({ id: 52, army: 1, spec: SPEC.ant, pos: NORTH });
  panels.root.load();
  panels.alerts = createUnitAlertPanel({
    clock: clock,
    toParent: toRoot,
  }).load();
  panels.bar = createOptionsBarPanel({
    clock: clock,
    toParent: toRoot,
    onQuery: (message) =>
      Promise.resolve(plain(panels.root.ctx.handlers[message]())),
  }).load();
  const tooltip = () => panels.bar.ctx.model.autocamTooltip();

  await clock.advance(100);
  assert.equal(tooltip(), "Auto Camera: On");

  panels.alerts.ctx.handlers.combat_list({
    list: [
      {
        combat_id: 4,
        planet_id: 9904,
        last_location: { x: 0, y: 0, z: 400 },
        metal_lost: 300,
        damaged_entities: [
          {
            id: 51,
            spec_id: SPEC.ant,
            army_idx: 0,
            health_frac: 0.5,
            dead: false,
            metal_lost: 150,
          },
          {
            id: 52,
            spec_id: SPEC.ant,
            army_idx: 1,
            health_frac: 0.2,
            dead: false,
            metal_lost: 150,
          },
        ],
      },
    ],
  });
  await clock.advance(1500);
  assert.deepEqual(panels.root.lastLookAt().location, { x: 0, y: 0, z: 400 });
  assert.equal(tooltip(), "Auto Camera: Battle: Ada vs Bo");

  panels.bar.ctx.model.autocamToggle();
  await clock.advance(500);
  assert.equal(tooltip(), "Auto Camera: Off");
  assert.equal(panels.bar.ctx.model.autocamEnabled(), false);
  assert.deepEqual(panels.root.named("track").slice(-1)[0].args, [false]);
});
