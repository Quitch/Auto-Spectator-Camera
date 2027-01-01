"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const { createLiveGame, SPEC } = require("../scripts/lib/live-game.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const ALPHA = 9904;
const BETA = 9905;
const NORTH = [0, 0, 400];
const EAST = [400, 0, 0];
const WEST = [-400, 0, 0];

const offset = (point, dx, dy) => [
  point[0] + dx,
  point[1] + (dy || 0),
  point[2],
];
const hit = (id, army, health, spec) => ({
  id: id,
  army: army,
  spec: spec || SPEC.ant,
  health: health === undefined ? 0.6 : health,
});
const report = (location, metal, units, planet) => ({
  planet: planet || ALPHA,
  location: location,
  metal: metal,
  units: units,
});
const alert = (fields) =>
  Object.assign({ id: 31, army: 101, planet: ALPHA, location: EAST }, fields);

const ant = (id, army, pos) => ({
  id: id,
  army: army,
  spec: SPEC.ant,
  pos: pos,
});
const commander = (id, army, pos) => ({
  id: id,
  army: army,
  spec: SPEC.commander,
  pos: pos,
});

function start(units, settings) {
  const game = createLiveGame(Object.assign({ log: true }, settings));
  (units || []).forEach((unit) => game.addUnit(unit));
  return game.load();
}

// Advances in ticks until the subject changes; the time since `since`, or
// Infinity.
async function untilCut(game, since, limit, each) {
  const watching = game.subject();
  for (let elapsed = 0; elapsed < limit; elapsed += 500) {
    if (each) {
      each();
    }
    await game.advance(500);
    if (game.subject() !== watching) {
      return game.clock.now() - since;
    }
  }
  return Infinity;
}

const shownAt = (game) => game.named("lookAt").slice(-1)[0].at;

describe("cutting between shots", () => {
  it("stays at least 6 s before cutting to something better", async () => {
    const game = start([
      commander(11, 0, NORTH),
      { id: 31, spec: SPEC.titan, pos: EAST },
    ]);
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander");
    const since = shownAt(game);
    game.events({ alerts: [alert({ type: 0, spec: SPEC.titan })] });
    const after = await untilCut(game, since, 10000);
    assert.equal(game.subject(), "Ada completed Ares");
    assert.ok(after >= 6000 && after < 6500, "cut after " + after);
  });

  it("lets a Commander's death interrupt after 2.5 s", async () => {
    const game = start([commander(11, 0, NORTH)]);
    await game.advance(1000);
    const since = shownAt(game);
    game.events({
      alerts: [alert({ type: 2, army: 102, spec: SPEC.commander })],
    });
    const after = await untilCut(game, since, 10000);
    assert.equal(game.subject(), "Bo's Delta Commander destroyed");
    assert.ok(after >= 2500 && after < 3000, "cut after " + after);
  });

  it("moves on after 22 s to a shot that is comparable but not clearly better", async () => {
    const game = start([commander(11, 0, NORTH), commander(21, 1, EAST)]);
    const fight = (location, id, army, metal) =>
      report(location, metal, [hit(id, army, 0.3, SPEC.commander)]);
    game.events({ damage: [fight(NORTH, 11, 0, 50)] });
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander under fire");
    const since = shownAt(game);
    const after = await untilCut(game, since, 30000, () =>
      game.events({
        damage: [fight(NORTH, 11, 0, 50), fight(EAST, 21, 1, 55)],
      })
    );
    assert.equal(game.subject(), "Bo's Commander under fire");
    assert.ok(after >= 22000 && after < 22500, "cut after " + after);
  });

  it("moves on 2.5 s after every unit in the shot has died", async () => {
    const game = start([
      commander(11, 0, WEST),
      ant(51, 0, NORTH),
      ant(52, 1, NORTH),
    ]);
    game.events({ damage: [report(NORTH, 3000, [hit(51, 0), hit(52, 1)])] });
    await game.advance(1000);
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    const since = shownAt(game);
    game.kill(51);
    game.kill(52);
    const after = await untilCut(game, since, 10000);
    assert.equal(game.subject(), "Ada's Commander");
    assert.ok(after >= 2500 && after < 3500, "cut after " + after);
    assert.equal(game.log("shot")[1].left.lost, true);
  });

  it("waits up to 3 s for the engine to place a shot's units before trying again", async () => {
    const game = start([{ id: 31, spec: SPEC.nuke, pos: EAST }]);
    await game.advance(500);
    game.engine.hold("getUnitState");
    game.events({ alerts: [alert({ type: 5, spec: SPEC.nuke })] });
    await game.advance(500);
    const asked = game.named("getUnitState").length;
    await game.advance(2500);
    assert.equal(game.named("getUnitState").length, asked);
    await game.advance(500);
    assert.equal(game.named("getUnitState").length, asked + 1);
    game.engine.release("getUnitState");
    await game.advance(500);
    assert.equal(game.subject(), "Ada launched Nuclear Missile Launcher");
  });

  it("does not cut to a shot whose units are all dead", async () => {
    const game = start([{ id: 31, spec: SPEC.titan, pos: EAST, dead: true }]);
    game.events({ alerts: [alert({ type: 1, spec: SPEC.titan })] });
    await game.advance(3000);
    assert.deepEqual(game.lookAts(), []);
    assert.ok(game.named("getUnitState").length > 0);
  });
});

describe("following the subject", () => {
  const crowd = () => {
    const units = [];
    for (let index = 0; index < 8; index++) {
      units.push(ant(51 + index, index % 2, offset(NORTH, index * 12)));
    }
    return units;
  };
  const crowdFight = (game) =>
    game.events({
      damage: [
        report(
          NORTH,
          500,
          crowd().map((unit) => hit(unit.id, unit.army))
        ),
      ],
    });

  it("tracks the six units nearest the centre with the game's tracking", async () => {
    const game = start(crowd());
    crowdFight(game);
    await game.advance(1000);
    const names = game.calls
      .map((call) => call.name)
      .filter((name) => /select|track/.test(name));
    assert.deepEqual(names.slice(0, 3), [
      "select.unitsById",
      "track",
      "select.empty",
    ]);
    assert.deepEqual(game.named("track")[0].args, [true]);
    const picked = game.named("select.unitsById")[0].args[0];
    assert.deepEqual(picked.slice().sort(), [52, 53, 54, 55, 56, 57]);
    assert.equal(game.holodecks.main.cameraTracking(), true);
  });

  it("re-centres each second when the game refuses the selection, and retries it after 10 s", async () => {
    const game = start([commander(11, 0, NORTH)]);
    game.selectable = false;
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander");
    assert.deepEqual(game.named("track"), []);
    const first = game.named("select.unitsById")[0].at;

    for (let second = 1; second <= 12; second++) {
      const walked = [
        400 * Math.sin(second / 10),
        0,
        400 * Math.cos(second / 10),
      ];
      game.units.get(11).pos = walked;
      await game.advance(1000);
      assert.deepEqual(game.lastLookAt().location, {
        x: walked[0],
        y: walked[1],
        z: walked[2],
      });
    }
    const zooms = game.lookAts().map((target) => target.zoom);
    assert.deepEqual([...new Set(zooms.slice(1))], ["current"]);
    const tries = game.named("select.unitsById").map((call) => call.at - first);
    assert.ok(tries.length >= 2);
    assert.ok(tries[1] >= 10000, "retried after " + tries[1]);
    assert.equal(game.log("shot").length, 1);
  });

  it("leaves the spectator's own selection alone", async () => {
    const game = start(crowd());
    game.model.hasSelection(true);
    crowdFight(game);
    await game.advance(5000);
    assert.deepEqual(game.named("select.unitsById"), []);
    assert.deepEqual(game.named("select.empty"), []);
  });

  it("re-frames a group that spreads out while the game tracks it", async () => {
    const moving = (id, dx) => ({
      id: id,
      army: 0,
      spec: SPEC.ant,
      pos: offset(NORTH, dx),
      vel: [6, 0, 0],
    });
    const game = start([moving(81, -10), moving(82, 0), moving(83, 10)]);
    await game.advance(3000);
    assert.equal(game.subject(), "Ada's army on the move (3 units)");
    assert.equal(game.holodecks.main.cameraTracking(), true);
    assert.deepEqual(game.named("zoom"), []);
    const looks = game.lookAts().length;

    game.units.get(81).pos = offset(NORTH, -220);
    game.units.get(83).pos = offset(NORTH, 220);
    await game.advance(3000);
    assert.ok(game.named("zoom").length > 0);
    assert.ok(game.named("zoom").every((call) => call.args[0] < 0));
    assert.equal(game.lookAts().length, looks);
    assert.equal(game.log("zoom").slice(-1)[0].wanted, 600);
  });

  it("stops the game's tracking when a death joins the shot, and stays on the spot", async () => {
    const game = start(crowd());
    crowdFight(game);
    await game.advance(1000);
    assert.equal(game.holodecks.main.cameraTracking(), true);
    game.events({
      alerts: [
        alert({ type: 2, spec: SPEC.commander, location: offset(NORTH, 40) }),
      ],
    });
    await game.advance(3000);
    assert.equal(game.subject(), "Ada's Delta Commander destroyed");
    assert.equal(game.log("shot").length, 1);
    assert.deepEqual(game.named("track").slice(-1)[0].args, [false]);
    assert.equal(game.named("select.unitsById").length, 1);
    assert.deepEqual(game.lastLookAt().location, { x: 40, y: 0, z: 400 });
  });

  it("stops the game's tracking when the shot changes", async () => {
    const game = start([...crowd(), { id: 31, spec: SPEC.titan, pos: EAST }]);
    crowdFight(game);
    await game.advance(1000);
    game.events({ alerts: [alert({ type: 2, spec: SPEC.commander })] });
    await game.advance(4000);
    assert.equal(game.subject(), "Ada's Delta Commander destroyed");
    const tracks = game.named("track").map((call) => call.args[0]);
    assert.deepEqual(tracks, [true, false]);
    const stop = game.named("track")[1].at;
    assert.ok(game.named("lookAt").some((call) => call.at === stop));
  });
});

describe("zoom", () => {
  it("stays at the air preset for a small subject", async () => {
    const game = start([commander(11, 0, NORTH)]);
    await game.advance(4000);
    assert.equal(game.lastLookAt().zoom, "air");
    assert.deepEqual(game.named("zoom"), []);
    const zoom = game.log("zoom")[0];
    assert.equal(zoom.fit, true);
    assert.equal(zoom.changed, false);
    assert.equal(zoom.wanted, 240);
  });

  async function wideBattle() {
    const game = start([
      commander(11, 0, EAST),
      ant(51, 0, offset(NORTH, -200)),
      ant(52, 1, offset(NORTH, 200)),
    ]);
    game.events({ damage: [report(NORTH, 3000, [hit(51, 0), hit(52, 1)])] });
    await game.advance(5000);
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    assert.ok(
      Math.abs(game.view.width - 600) < 600 * 0.15,
      "view " + game.view.width
    );
    return game;
  }

  it("never tightens while a shot lasts", async () => {
    const game = await wideBattle();
    const zooms = game.named("zoom").length;
    game.units.get(51).pos = NORTH;
    game.units.get(52).pos = NORTH;
    for (let second = 0; second < 8; second++) {
      game.events({ damage: [report(NORTH, 50, [hit(51, 0), hit(52, 1)])] });
      await game.advance(1000);
    }
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    assert.equal(game.named("zoom").length, zooms);
  });

  it("returns to the resting width for a subject that needs less than half the view", async () => {
    const game = await wideBattle();
    game.kill(51);
    game.kill(52);
    await game.advance(6000);
    assert.equal(game.subject(), "Ada's Commander");
    assert.equal(game.lastLookAt().zoom, "current");
    assert.ok(game.named("zoom").slice(-1)[0].args[0] > 0);
    assert.ok(
      Math.abs(game.view.width - 480) < 480 * 0.15,
      "view " + game.view.width
    );
    assert.equal(game.log("zoom").slice(-1)[0].changed, true);
  });

  it("keeps the wide view for a subject that needs more than half of it", async () => {
    const game = await wideBattle();
    game.addUnit({ id: 31, spec: SPEC.nuke, pos: WEST });
    game.kill(51);
    game.kill(52);
    game.events({
      alerts: [alert({ type: 5, spec: SPEC.nuke, location: WEST })],
    });
    await game.advance(6000);
    assert.equal(game.subject(), "Ada launched Nuclear Missile Launcher");
    const zoom = game.log("zoom").slice(-1)[0];
    assert.equal(zoom.wanted, 300);
    assert.equal(zoom.changed, false);
    assert.ok(game.view.width > 520, "view " + game.view.width);
  });

  it("shows a subject in orbit from orbital zoom, without the game's tracking", async () => {
    const game = start([
      { id: 71, army: 0, spec: SPEC.fighter, pos: [0, 0, 800] },
    ]);
    game.events({
      alerts: [
        alert({ type: 1, id: 71, spec: SPEC.titan, location: [0, 0, 800] }),
      ],
    });
    await game.advance(3000);
    assert.equal(game.lastLookAt().zoom, "orbital");
    assert.deepEqual(game.named("raycastTerrain"), []);
    assert.deepEqual(game.named("select.unitsById"), []);
    assert.equal(game.log("shot")[0].orbit, true);
  });

  it("names a zoom only when it cuts to another planet", async () => {
    const game = start([
      commander(11, 0, NORTH),
      { id: 31, spec: SPEC.titan, pos: EAST },
      { id: 32, spec: SPEC.titan, planet: 2, pos: [0, 0, 300] },
    ]);
    await game.advance(1000);
    game.events({ alerts: [alert({ type: 0, spec: SPEC.titan })] });
    await game.advance(7000);
    game.events({
      alerts: [
        alert({
          type: 0,
          id: 32,
          spec: SPEC.titan,
          planet: BETA,
          location: [0, 0, 300],
        }),
      ],
    });
    await game.advance(7000);
    const cuts = game.log("shot").map((shot) => shot.planet);
    assert.deepEqual(cuts, [ALPHA, ALPHA, BETA]);
    const looks = game.lookAts();
    const second = looks.findIndex((target) => target.location.x === EAST[0]);
    const third = looks.findIndex((target) => target.planet_id === BETA);
    assert.equal(looks[0].zoom, "air");
    assert.equal(looks[second].zoom, "current");
    assert.equal(looks[third].zoom, "air");
  });

  it("drops a measure that arrives after the next cut", async () => {
    const game = start([
      commander(11, 0, EAST),
      ant(51, 0, offset(NORTH, -200)),
      ant(52, 1, offset(NORTH, 200)),
    ]);
    game.events({ damage: [report(NORTH, 3000, [hit(51, 0), hit(52, 1)])] });
    await game.advance(500);
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    await game.advance(800);
    assert.equal(game.named("raycastTerrain").length, 1);
    game.engine.hold("raycastTerrain");
    await game.advance(300);
    assert.equal(game.named("raycastTerrain").length, 2);
    game.kill(51);
    game.kill(52);
    await game.advance(2500);
    assert.equal(game.subject(), "Ada's Commander");
    game.engine.release("raycastTerrain");
    await game.advance(3000);
    assert.deepEqual(game.named("zoom"), []);
    assert.deepEqual(
      game.log("zoom").map((line) => line.wanted),
      [240]
    );
  });

  it("stops framing after 24 measures when the ground is out of view", async () => {
    const game = start([commander(11, 0, NORTH)]);
    game.sky = true;
    await game.advance(15000);
    assert.equal(game.named("raycastTerrain").length, 24);
    assert.deepEqual(game.named("zoom"), []);
    assert.deepEqual(game.log("zoom"), [
      { event: "zoom", fit: false, wanted: 240, sim: 0, speed: 1 },
    ]);
  });
});

describe("camera calls", () => {
  it("are made on the main view and give the focus back", async () => {
    const game = start([commander(11, 0, NORTH)], { focused: "pip" });
    await game.advance(3000);
    assert.equal(game.lookAts().length, 1);
    for (const call of game.calls.filter((entry) =>
      /^(lookAt|track|zoom)$/.test(entry.name)
    )) {
      assert.equal(call.focused, "primary");
    }
    assert.equal(game.Holodeck.focused, game.holodecks.pip);
    assert.equal(game.subject(), "Ada's Commander");
  });
});
