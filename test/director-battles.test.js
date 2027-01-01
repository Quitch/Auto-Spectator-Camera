"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const { createLiveGame, SPEC } = require("../scripts/lib/live-game.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const ALPHA = 9904;
const NORTH = [0, 0, 400];
const EAST = [400, 0, 0];

const offset = (point, dx, dy) => [
  point[0] + dx,
  point[1] + (dy || 0),
  point[2],
];

// A combat report as collector.js forwards it: army is an index into players().
const hit = (id, army, health, spec) => ({
  id: id,
  army: army,
  spec: spec || SPEC.ant,
  health: health === undefined ? 0.6 : health,
});
const report = (location, metal, units) => ({
  planet: ALPHA,
  location: location,
  metal: metal,
  units: units,
});

function battleGame(units) {
  const game = createLiveGame({ log: true });
  (units || []).forEach((unit) => game.addUnit(unit));
  return game.load();
}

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

describe("battles", () => {
  it("frames a fight between two armies at 450 m or wider", async () => {
    const game = battleGame([ant(51, 0, NORTH), ant(52, 1, offset(NORTH, 30))]);
    game.events({
      damage: [report(NORTH, 300, [hit(51, 0), hit(52, 1)])],
    });
    await game.advance(3000);
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    assert.equal(game.lastLookAt().planet_id, ALPHA);
    assert.ok(game.view.width >= 450, "view " + game.view.width);
    assert.equal(game.log("zoom")[0].wanted, 450);
  });

  it("joins damage less than 100 m apart into one battle", async () => {
    const near = offset(NORTH, 60);
    const game = battleGame([ant(51, 0, NORTH), ant(52, 1, near)]);
    game.events({
      damage: [
        report(NORTH, 200, [hit(51, 0)]),
        report(near, 100, [hit(52, 1)]),
      ],
    });
    await game.advance(1000);
    assert.equal(game.subject(), "Battle: Ada vs Bo");
  });

  it("keeps damage farther apart as separate battles and shows the costlier", async () => {
    const far = offset(NORTH, 150);
    const game = battleGame([ant(51, 0, NORTH), ant(52, 1, far)]);
    game.events({
      damage: [
        report(NORTH, 100, [hit(51, 0)]),
        report(far, 900, [hit(52, 1)]),
      ],
    });
    await game.advance(1000);
    assert.equal(game.subject(), "Bo under attack");
    assert.equal(game.lastLookAt().location.x, far[0]);
  });

  it("prefers a fight with a Titan in it to an equal one without", async () => {
    const game = battleGame([
      ant(51, 0, NORTH),
      { id: 61, army: 1, spec: SPEC.titan, pos: EAST },
    ]);
    game.events({
      damage: [
        report(NORTH, 300, [hit(51, 0)]),
        report(EAST, 300, [hit(61, 1, 0.9, SPEC.titan)]),
      ],
    });
    await game.advance(1000);
    assert.equal(game.subject(), "Bo under attack");
    assert.equal(game.lastLookAt().location.x, EAST[0]);
  });

  it("names a Commander in the fight", async () => {
    const game = battleGame([commander(11, 0, NORTH), ant(52, 1, NORTH)]);
    game.events({
      damage: [report(NORTH, 0, [hit(11, 0, 0.9, SPEC.commander), hit(52, 1)])],
    });
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander under fire");
  });

  it("anchors a battle to the units still alive in it", async () => {
    const game = battleGame([ant(51, 0, NORTH), ant(52, 1, offset(NORTH, 40))]);
    game.events({
      damage: [report(NORTH, 300, [hit(51, 0, 0), hit(52, 1)])],
    });
    await game.advance(1000);
    assert.deepEqual(game.named("select.unitsById")[0].args[0], [52]);
  });

  it("stays on a running battle while smaller fights come and go", async () => {
    const side = offset(NORTH, -300);
    const game = battleGame([
      ant(51, 0, NORTH),
      ant(52, 1, NORTH),
      ant(53, 0, side),
    ]);
    for (let second = 0; second < 15; second++) {
      game.events({ damage: [report(NORTH, 400, [hit(51, 0), hit(52, 1)])] });
      if (second % 3 === 1) {
        game.events({ damage: [report(side, 10, [hit(53, 0)])] });
      }
      await game.advance(1000);
    }
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    assert.equal(game.log("shot").length, 1);
  });

  it("widens the view to fit a spread-out fight, up to 600 m", async () => {
    const game = battleGame([
      ant(51, 0, offset(NORTH, -200)),
      ant(52, 1, offset(NORTH, 200)),
      ant(53, 1, offset(NORTH, 0, 200)),
    ]);
    game.events({
      damage: [report(NORTH, 300, [hit(51, 0), hit(52, 1), hit(53, 1)])],
    });
    await game.advance(6000);
    assert.ok(game.named("zoom").length > 0);
    assert.ok(
      game.view.width > 520 && game.view.width <= 600 * 1.15,
      "view " + game.view.width
    );
  });

  it("scores a battle by the metal lost in the last 12 s", async () => {
    const game = battleGame([
      ant(51, 0, NORTH),
      ant(52, 1, NORTH),
      ant(53, 0, EAST),
      ant(54, 1, EAST),
    ]);
    game.events({ damage: [report(NORTH, 3000, [hit(51, 0), hit(52, 1)])] });
    await game.advance(500);
    assert.equal(game.lastLookAt().location.z, NORTH[2]);
    const burst = game.clock.now() - 500;
    let cut = Infinity;
    for (let step = 0; step < 30 && cut === Infinity; step++) {
      game.events({
        damage: [
          report(NORTH, 0, [hit(51, 0), hit(52, 1)]),
          report(EAST, 50, [hit(53, 0), hit(54, 1)]),
        ],
      });
      await game.advance(500);
      if (game.lastLookAt().location.x === EAST[0]) {
        cut = game.clock.now() - burst;
      }
    }
    assert.ok(cut > 12000 && cut <= 13000, "cut after " + cut);
  });

  it("leaves a battle once its damage has stopped", async () => {
    const game = battleGame([
      commander(11, 0, EAST),
      ant(51, 0, NORTH),
      ant(52, 1, NORTH),
    ]);
    await game.advance(2000);
    assert.equal(game.subject(), "Ada's Commander");

    game.events({ damage: [report(NORTH, 600, [hit(51, 0), hit(52, 1)])] });
    await game.advance(8000);
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    await game.advance(4500);
    assert.equal(game.subject(), "Ada's Commander");
  });

  describe("a Commander at low health", () => {
    async function underFire(health) {
      const game = battleGame([
        commander(11, 0, NORTH),
        commander(21, 1, EAST),
        ant(52, 0, EAST),
      ]);
      await game.advance(1000);
      const watching = game.subject();
      const shown = game.clock.now();
      const target = watching === "Ada's Commander" ? [21, 1] : [11, 0];
      const at = target[0] === 21 ? EAST : NORTH;
      for (let step = 0; step < 16; step++) {
        game.events({
          damage: [
            report(at, 40, [hit(target[0], target[1], health, SPEC.commander)]),
          ],
        });
        await game.advance(500);
        if (game.subject() !== watching) {
          return game.clock.now() - shown;
        }
      }
      return Infinity;
    }

    it("interrupts the current shot after 2.5 s", async () => {
      const after = await underFire(0.3);
      assert.ok(after >= 2500 && after < 6000, "cut after " + after);
    });

    it("waits the full 6 s when the Commander is not in danger", async () => {
      const after = await underFire(0.8);
      assert.ok(after >= 6000 && after < 7000, "cut after " + after);
    });
  });

  describe("zone fatigue", () => {
    const UP = [0, 400, 0];
    const at = (game) => {
      const location = game.lastLookAt().location;
      if (location.x > 200) {
        return "east";
      }
      return location.y > 200 ? "up" : "north";
    };

    it("moves on after 22 s from a critical battle to one just as big elsewhere", async () => {
      const game = battleGame([
        commander(11, 0, NORTH),
        commander(21, 1, EAST),
        ant(52, 1, NORTH),
        ant(53, 0, EAST),
      ]);
      let shown = null;
      let cut = Infinity;
      for (let step = 0; step < 100 && cut === Infinity; step++) {
        game.events({
          damage: [
            report(NORTH, 60, [hit(11, 0, 0.3, SPEC.commander), hit(52, 1)]),
            report(EAST, 50, [hit(21, 1, 0.3, SPEC.commander), hit(53, 0)]),
          ],
        });
        await game.advance(500);
        if (shown === null) {
          assert.equal(at(game), "north");
          shown = game.clock.now();
        } else if (at(game) === "east") {
          cut = game.clock.now() - shown;
        }
      }
      // North scores 1-3% higher, so a few seconds of fatigue put east ahead;
      // the variety rule then cuts at the first tick of 22 s on screen.
      assert.ok(cut >= 22000 && cut <= 22500, "cut after " + cut);
    });

    async function returnAfter(awaySeconds) {
      const game = battleGame([
        commander(11, 0, UP),
        ant(51, 0, NORTH),
        ant(52, 1, NORTH),
        ant(53, 0, EAST),
        ant(54, 1, EAST),
      ]);
      for (let step = 0; step < 80; step++) {
        game.events({ damage: [report(NORTH, 50, [hit(51, 0), hit(52, 1)])] });
        await game.advance(500);
      }
      await game.advance(awaySeconds * 1000);
      assert.equal(at(game), "up");
      for (let step = 0; step < 30; step++) {
        game.events({
          damage: [
            report(NORTH, 30, [hit(51, 0), hit(52, 1)]),
            report(EAST, 20, [hit(53, 0), hit(54, 1)]),
          ],
        });
        await game.advance(500);
        if (at(game) !== "up") {
          return at(game);
        }
      }
      return "up";
    }

    it("passes over a zone it has just watched for 40 s for a slightly smaller fight", async () => {
      assert.equal(await returnAfter(25), "east");
    });

    it("lets that zone win again once its fatigue has decayed", async () => {
      assert.equal(await returnAfter(200), "north");
    });
  });
});
