"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const { PARENT_ID, createUnitAlertPanel } = require("../scripts/lib/panels.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const ANT = "/pa/units/land/tank_light_laser/tank_light_laser.json";
const NUKE = "/pa/units/land/nuke_launcher/nuke_launcher.json";

// A combat_list entry with the fields the engine sends (see
// live_game_unit_alert.js:771-890).
const combat = (fields) =>
  Object.assign(
    {
      combat_id: 4,
      planet_id: 9904,
      last_location: { x: 1, y: 2, z: 3 },
      average_location: { x: 0, y: 0, z: 0 },
      last_event_time: 61,
      lifespan: 6,
      units_lost: 1,
      metal_lost: 300,
      damaged_entities: [
        {
          id: 51,
          spec_id: ANT,
          army_idx: 0,
          health_frac: 0.4,
          built_frac: 1,
          dead: false,
          metal_lost: 0,
        },
        {
          id: 52,
          spec_id: ANT,
          army_idx: 1,
          health_frac: 0,
          built_frac: 1,
          dead: true,
          metal_lost: 150,
        },
      ],
    },
    fields
  );

const watch = (fields) =>
  Object.assign(
    {
      id: 31,
      watch_type: 14,
      spec_id: NUKE,
      army_id: 101,
      planet_id: 9904,
      location: { x: 4, y: 5, z: 6 },
      ammo_count: 1,
      max_ammo_count: 1,
      unit_types: ["UNITTYPE_Nuke", "UNITTYPE_Structure"],
    },
    fields
  );

function load(settings) {
  return createUnitAlertPanel(settings).load();
}

describe("collector", () => {
  it("sends a spectator's combat to the root panel, 500 ms after the first", async () => {
    const panel = load();
    panel.ctx.handlers.combat_list({ list: [combat()] });
    await panel.clock.advance(499);
    assert.deepEqual(panel.events(), []);
    await panel.clock.advance(1);
    assert.deepEqual(panel.sent, [
      {
        to: PARENT_ID,
        message: "autocam.events",
        payload: {
          damage: [
            {
              planet: 9904,
              location: [1, 2, 3],
              metal: 150,
              units: [
                { id: 51, army: 0, spec: ANT, health: 0.4 },
                { id: 52, army: 1, spec: ANT, health: 0 },
              ],
            },
          ],
          alerts: [],
        },
      },
    ]);
  });

  it("sends a spectator's alerts with the player id as the army", async () => {
    const panel = load();
    panel.ctx.handlers.watch_list({ list: [watch()] });
    await panel.clock.advance(500);
    assert.deepEqual(panel.events()[0].payload, {
      damage: [],
      alerts: [
        {
          type: 14,
          id: 31,
          spec: NUKE,
          army: 101,
          planet: 9904,
          location: [4, 5, 6],
          ammo: 1,
          maxAmmo: 1,
        },
      ],
    });
  });

  it("reports a destroyed unit at zero health, whatever health it last had", async () => {
    const panel = load();
    const entities = combat().damaged_entities;
    entities[1].health_frac = 0.2;
    panel.ctx.handlers.combat_list({
      list: [combat({ damaged_entities: entities })],
    });
    await panel.clock.advance(500);
    const units = panel.events()[0].payload.damage[0].units;
    assert.deepEqual(
      units.map((unit) => unit.health),
      [0.4, 0]
    );
  });

  it("keeps an alert without a location, with a null location", async () => {
    const panel = load();
    panel.ctx.handlers.watch_list({ list: [watch({ location: undefined })] });
    await panel.clock.advance(500);
    assert.equal(panel.events()[0].payload.alerts[0].location, null);
  });

  it("batches everything from one 500 ms window into one message", async () => {
    const panel = load();
    panel.ctx.handlers.combat_list({ list: [combat()] });
    await panel.clock.advance(200);
    panel.ctx.handlers.watch_list({ list: [watch(), watch({ id: 32 })] });
    panel.ctx.handlers.combat_list({ list: [combat({ planet_id: 9905 })] });
    await panel.clock.advance(300);
    assert.equal(panel.events().length, 1);
    const payload = panel.events()[0].payload;
    assert.deepEqual(
      payload.damage.map((report) => report.planet),
      [9904, 9905]
    );
    assert.deepEqual(
      payload.alerts.map((entry) => entry.id),
      [31, 32]
    );

    panel.ctx.handlers.watch_list({ list: [watch({ id: 33 })] });
    await panel.clock.advance(500);
    assert.equal(panel.events().length, 2);
    assert.deepEqual(panel.events()[1].payload.damage, []);
    assert.deepEqual(
      panel.events()[1].payload.alerts.map((entry) => entry.id),
      [33]
    );
  });

  it("skips an empty combat and one without a location", async () => {
    const panel = load();
    panel.ctx.handlers.combat_list({
      list: [
        combat({ damaged_entities: undefined }),
        combat({ last_location: undefined }),
        null,
      ],
    });
    await panel.clock.advance(500);
    assert.deepEqual(panel.events()[0].payload.damage, []);
  });

  it("sends nothing for a player", async () => {
    const panel = load({ spectator: false });
    panel.ctx.handlers.combat_list({ list: [combat()] });
    panel.ctx.handlers.watch_list({ list: [watch()] });
    await panel.clock.advance(1000);
    assert.deepEqual(panel.sent, []);
    assert.equal(panel.stockCalls.length, 2);
  });

  it("passes each message on to the stock handler and returns its result", () => {
    for (const spectator of [true, false]) {
      const panel = load({ spectator });
      const payload = { list: [combat()] };
      const owner = { name: "caller" };
      const result = panel.ctx.handlers.combat_list.call(owner, payload);
      assert.equal(result, "stock combat_list");
      assert.equal(panel.stockCalls[0].payload, payload);
      assert.equal(panel.stockCalls[0].self, owner);
      assert.equal(
        panel.ctx.handlers.watch_list({ list: [] }),
        "stock watch_list"
      );
    }
  });

  it("works when the scene has no stock handler", async () => {
    const panel = load({ noStock: true });
    assert.equal(
      panel.ctx.handlers.combat_list({ list: [combat()] }),
      undefined
    );
    await panel.clock.advance(500);
    assert.equal(panel.events().length, 1);
  });

  it("logs a message it cannot read, and still passes it on", async () => {
    const panel = load();
    const result = panel.ctx.handlers.watch_list({ list: [null] });
    assert.equal(result, "stock watch_list");
    assert.equal(panel.errors().length, 1);
    assert.match(panel.errors()[0], /^Auto Spectator Camera: /);
    panel.errors().splice(0);
  });
});
