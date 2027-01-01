"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const {
  createLiveGame,
  PLANETS,
  SPEC,
} = require("../scripts/lib/live-game.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const NORTH = [0, 0, 400];
const EAST = [400, 0, 0];
const WEST = [-400, 0, 0];

function start(units, settings) {
  const game = createLiveGame(Object.assign({ log: true }, settings));
  (units || []).forEach((unit) => game.addUnit(unit));
  return game.load();
}

// The subjects shown over the next `ms`, in order, without repeats.
async function subjects(game, ms) {
  const seen = [];
  for (let elapsed = 0; elapsed < ms; elapsed += 500) {
    await game.advance(500);
    const subject = game.subject();
    if (subject && seen[seen.length - 1] !== subject) {
      seen.push(subject);
    }
  }
  return seen;
}

const unit = (id, spec, pos, fields) =>
  Object.assign({ id: id, army: 0, spec: spec, pos: pos || NORTH }, fields);
const commander = (id, army, pos) =>
  unit(id, SPEC.commander, pos, { army: army });

describe("unit scan", () => {
  it("lists each undefeated army on each living planet, by planet index", async () => {
    const game = start([], {
      players: [
        { id: 101, name: "Ada" },
        { id: 102, name: "Bo", defeated: true },
        { id: 103, name: "Cy" },
      ],
      planets: [
        ...PLANETS,
        { name: "Gone", id: 9906, index: 3, radius: 300, dead: true },
        { name: "Delta", id: 9907, index: 4, radius: 300, dead: false },
      ],
    });
    await game.advance(500);
    const listed = game.named("getArmyUnits").map((call) => call.args);
    assert.deepEqual(listed, [
      [0, 1],
      [0, 2],
      [0, 4],
      [2, 1],
      [2, 2],
      [2, 4],
    ]);
    await game.advance(3500);
    assert.equal(game.named("getArmyUnits").length, 6);
    await game.advance(500);
    assert.equal(game.named("getArmyUnits").length, 12);
  });

  it("shows each Commander when nothing else is happening", async () => {
    const game = start([commander(11, 0, NORTH)]);
    const seen = await subjects(game, 2000);
    assert.deepEqual(seen, ["Ada's Commander"]);
  });

  it("announces nothing that existed before the first scan", async () => {
    const game = start([
      commander(11, 0, NORTH),
      unit(41, SPEC.factory, EAST),
      unit(42, SPEC.energy, EAST),
      unit(43, SPEC.nuke, WEST, { built: 0.5 }),
      unit(44, SPEC.titan, WEST, { army: 1 }),
    ]);
    const seen = await subjects(game, 20000);
    assert.deepEqual(seen, ["Ada's Commander"]);
  });

  it("announces an army's first unit of a type, and only the first", async () => {
    const game = start([commander(11, 0, NORTH)]);
    await game.advance(1000);
    game.addUnit(unit(41, SPEC.factory, EAST));
    game.addUnit(unit(42, SPEC.factory, offset(EAST, 0, 30)));
    const seen = await subjects(game, 10000);
    assert.deepEqual(seen, ["Ada's Commander", "Ada's first Vehicle Factory"]);
  });

  it("announces a new structure, looking at the two costliest of a scan", async () => {
    const game = start([
      commander(11, 0, NORTH),
      unit(41, SPEC.factory, EAST),
      unit(42, SPEC.energy, EAST),
      unit(43, SPEC.energyAdv, EAST),
    ]);
    await game.advance(1000);
    game.addUnit(unit(51, SPEC.energy, WEST));
    game.addUnit(unit(52, SPEC.factory, WEST));
    game.addUnit(unit(53, SPEC.energyAdv, WEST));
    await game.advance(4000);
    const queried = game.named("getUnitState").flatMap((call) => call.args[0]);
    assert.ok(queried.includes(52) && queried.includes(53));
    assert.ok(!queried.includes(51));
    const seen = await subjects(game, 6000);
    assert.equal(seen.slice(-1)[0], "Ada is building Advanced Energy Plant");
  });

  describe("big projects", () => {
    it("follows a project's progress and shows its completion", async () => {
      const game = start([]);
      await game.advance(1000);
      const nuke = game.addUnit(unit(43, SPEC.nuke, WEST, { built: 0.25 }));
      await game.advance(4000);
      assert.equal(
        game.subject(),
        "Ada is building Nuclear Missile Launcher (25%)"
      );
      nuke.built = 0.6;
      await game.advance(4000);
      assert.equal(
        game.subject(),
        "Ada is building Nuclear Missile Launcher (60%)"
      );
      nuke.built = 1;
      await game.advance(4000);
      assert.equal(game.subject(), "Ada completed Nuclear Missile Launcher");
      assert.equal(game.log("shot").length, 1);
    });

    it("counts a Titan as a project", async () => {
      const game = start([]);
      await game.advance(1000);
      game.addUnit(unit(44, SPEC.titan, WEST, { army: 1, built: 0.1 }));
      assert.deepEqual(await subjects(game, 4000), [
        "Bo is building Ares (10%)",
      ]);
    });

    it("counts a structure of 4,000 metal or more as a project", async () => {
      const game = start([]);
      await game.advance(1000);
      game.addUnit(unit(45, SPEC.jig, [0, 0, 800], { built: 0.3 }));
      assert.deepEqual(await subjects(game, 4000), [
        "Ada is building Jig (30%)",
      ]);
    });

    it("leaves out structures under 4,000 metal", async () => {
      const game = start([unit(41, SPEC.energyAdv, EAST)]);
      await game.advance(1000);
      game.addUnit(unit(43, SPEC.energyAdv, WEST, { built: 0.3 }));
      assert.deepEqual(await subjects(game, 8000), [
        "Ada is building Advanced Energy Plant",
      ]);
    });

    it("shows no completion for a project destroyed while it was built", async () => {
      const game = start([commander(11, 0, NORTH)]);
      await game.advance(1000);
      game.addUnit(unit(43, SPEC.nuke, WEST, { built: 0.5 }));
      await game.advance(8000);
      assert.equal(
        game.subject(),
        "Ada is building Nuclear Missile Launcher (50%)"
      );
      game.kill(43);
      const seen = await subjects(game, 20000);
      assert.ok(
        !seen.some((subject) => /completed/.test(subject)),
        seen.join()
      );
      assert.equal(seen.slice(-1)[0], "Ada's Commander");
    });
  });

  it("announces an army's landing on another planet", async () => {
    const game = start([commander(11, 0, NORTH)]);
    await game.advance(1000);
    game.addUnit(unit(71, SPEC.ant, [0, 0, 300], { planet: 2 }));
    const seen = await subjects(game, 10000);
    assert.deepEqual(seen, ["Ada's Commander", "Ada landed on Beta"]);
    assert.equal(game.lastLookAt().planet_id, 9905);
  });

  it("does not call an army's first planet a landing", async () => {
    const game = start([]);
    await game.advance(1000);
    game.addUnit(commander(21, 1, [0, 0, 300]));
    game.units.get(21).planet = 2;
    const seen = await subjects(game, 10000);
    assert.deepEqual(seen, ["Bo's Commander"]);
  });

  describe("armies on the move", () => {
    const moving = (id, dx, spec) =>
      unit(id, spec || SPEC.ant, offset(NORTH, dx), { vel: [6, 0, 0] });

    it("shows three or more combat units moving together", async () => {
      const game = start([moving(81, 0), moving(82, 10), moving(83, 20)]);
      const seen = await subjects(game, 2000);
      assert.deepEqual(seen, ["Ada's army on the move (3 units)"]);
      assert.deepEqual(game.lastLookAt().location, { x: 10, y: 0, z: 400 });
    });

    it("needs three units in the group", async () => {
      const game = start([moving(81, 0), moving(82, 10)]);
      assert.deepEqual(await subjects(game, 6000), []);
    });

    it("does not count fabricators", async () => {
      const game = start([
        moving(81, 0, SPEC.fabber),
        moving(82, 10, SPEC.fabber),
        moving(83, 20, SPEC.fabber),
      ]);
      assert.deepEqual(await subjects(game, 6000), []);
    });

    it("counts units that moved over 15 m in 12 s without a speed reading", async () => {
      const units = [81, 82, 83].map((id, index) =>
        unit(id, SPEC.ant, offset(NORTH, index * 10))
      );
      const game = start(units);
      assert.deepEqual(await subjects(game, 12000), []);
      units.forEach((entry) => {
        game.units.get(entry.id).pos = offset(entry.pos, 20);
      });
      const seen = await subjects(game, 6000);
      assert.deepEqual(seen, ["Ada's army on the move (3 units)"]);
    });

    it("looks at a sample of at most 120 units", async () => {
      const units = [];
      for (let index = 0; index < 150; index++) {
        units.push(unit(1000 + index, SPEC.ant, offset(NORTH, index % 10)));
      }
      const game = start(units);
      await game.advance(500);
      const queried = game.named("getUnitState")[0].args[0];
      assert.equal(queried.length, 120);
      assert.equal(new Set(queried).size, 120);
    });
  });

  it("restarts a scan the engine has not answered in 20 s", async () => {
    const game = start([commander(11, 0, NORTH)]);
    game.engine.hold("getArmyUnits");
    await game.advance(20000);
    assert.equal(game.named("getArmyUnits").length, 1);
    await game.advance(1000);
    assert.equal(game.named("getArmyUnits").length, 2);
    game.engine.release("getArmyUnits");
    const seen = await subjects(game, 2000);
    assert.deepEqual(seen, ["Ada's Commander"]);
  });

  it("starts cold again after 30 s without a finished scan", async () => {
    const game = start([commander(11, 0, NORTH)]);
    await game.advance(2000);
    game.engine.hold("getArmyUnits");
    await game.advance(38000);
    game.addUnit(unit(41, SPEC.factory, EAST));
    await game.advance(5000);
    game.engine.release("getArmyUnits");
    const seen = await subjects(game, 20000);
    assert.ok(!seen.includes("Ada's first Vehicle Factory"), seen.join());
  });

  it("logs a scan line every 30 s", async () => {
    const game = start([commander(11, 0, NORTH), commander(21, 1, EAST)]);
    game.addUnit(unit(41, SPEC.factory, EAST));
    await game.advance(40000);
    const lines = game.log("scan");
    assert.equal(lines.length, 2);
    assert.deepEqual(Object.keys(lines[0]).sort(), [
      "event",
      "ms",
      "pairs",
      "queried",
      "sim",
      "speed",
      "units",
    ]);
    assert.equal(lines[0].units, 3);
    assert.equal(lines[0].queried, 2);
    assert.equal(lines[0].pairs, 4);
  });
});

function offset(point, dx, dy) {
  return [point[0] + dx, point[1] + (dy || 0), point[2]];
}
