"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const { createLiveGame, SPEC } = require("../scripts/lib/live-game.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const NORTH = [0, 0, 400];
const EAST = [400, 0, 0];

function replay(units) {
  const game = createLiveGame({ log: true, replay: true });
  game.model.showTimeControls(true);
  (units || []).forEach((unit) => game.addUnit(unit));
  game.addUnit({ id: 11, army: 0, spec: SPEC.commander, pos: NORTH });
  return game.load();
}

// The engine's time message as stock handlers.time reads it (live_game.js:4839),
// sent each second.
async function play(game, from, step, seconds) {
  let time = from;
  for (let second = 0; second < seconds; second++) {
    time += step;
    game.time({ view: 0, current_time: time, end_time: 900 });
    await game.advance(1000);
  }
  return time;
}

const seek = (game, time) =>
  game.time({ view: 0, current_time: time, end_time: 900 });

describe("replays", () => {
  it("runs with the time controls open", async () => {
    const game = replay();
    await play(game, 0, 1, 3);
    assert.equal(game.subject(), "Ada's Commander");
  });

  it("keeps the shot through normal playback", async () => {
    const game = replay();
    await play(game, 0, 1, 15);
    assert.equal(game.log("release").length, 0);
    assert.equal(game.log("shot").length, 1);
  });

  it("starts afresh after a skip forward of more than 20 s", async () => {
    const game = replay([
      { id: 41, army: 0, spec: SPEC.factory, pos: EAST },
      { id: 42, army: 0, spec: SPEC.energy, pos: EAST },
    ]);
    const time = await play(game, 0, 1, 10);
    seek(game, time + 30);
    assert.equal(game.subject(), "");
    assert.deepEqual(game.log("release")[0].reason, "");
    await play(game, time + 30, 1, 15);
    const shots = game.log("shot").map((shot) => shot.label);
    assert.deepEqual(shots, ["Ada's Commander", "Ada's Commander"]);
  });

  it("does not start afresh for a skip forward of 20 s or less", async () => {
    const game = replay();
    const time = await play(game, 0, 1, 10);
    seek(game, time + 15);
    await game.advance(1000);
    assert.equal(game.log("release").length, 0);
  });

  it("starts afresh after a skip back of more than 5 s", async () => {
    const game = replay();
    const time = await play(game, 0, 1, 10);
    seek(game, time - 6);
    assert.equal(game.log("release").length, 1);
  });

  it("starts afresh when playback changes direction", async () => {
    const game = replay();
    let time = await play(game, 0, 1, 10);
    time = await play(game, time, -1, 1);
    assert.equal(game.log("release").length, 1);
    time = await play(game, time, -1, 10);
    assert.equal(game.log("release").length, 1);
    await play(game, time, 1, 1);
    assert.equal(game.log("release").length, 2);
  });

  it("does not start afresh when reverse playback is paused", async () => {
    const game = replay();
    let time = await play(game, 0, 1, 10);
    time = await play(game, time, -1, 6);
    assert.equal(game.log("release").length, 1);
    assert.equal(game.subject(), "Ada's Commander");
    await play(game, time, 0, 5);
    await play(game, time, -1, 3);
    assert.equal(game.log("release").length, 1);
  });

  it("makes no unit query from a unit list that arrives after a skip", async () => {
    const game = replay();
    const time = await play(game, 0, 1, 4);
    game.engine.hold("getArmyUnits");
    await game.advance(1000);
    seek(game, time + 60);
    const queries = game.named("getUnitState").length;
    assert.ok(game.engine.release("getArmyUnits") > 0);
    await game.advance(0);
    assert.equal(game.named("getUnitState").length, queries);
  });

  it("announces nothing while playing backwards", async () => {
    const game = replay();
    let time = await play(game, 0, 1, 10);
    time = await play(game, time, -1, 2);
    game.addUnit({ id: 41, army: 0, spec: SPEC.factory, pos: EAST });
    const before = game.log("shot").length;
    await play(game, time, -1, 15);
    const labels = game
      .log("shot")
      .slice(before)
      .map((shot) => shot.label);
    assert.ok(!labels.includes("Ada's first Vehicle Factory"), labels.join());
  });

  it("drops a scan's unit states that arrive after a skip", async () => {
    const game = replay();
    const time = await play(game, 0, 1, 2);
    assert.equal(game.subject(), "Ada's Commander");
    game.engine.hold("getUnitState");
    await game.advance(3000);
    seek(game, time + 60);
    assert.ok(game.engine.release("getUnitState") > 0);
    await game.advance(1000);
    assert.equal(game.subject(), "");
    await game.advance(3000);
    assert.equal(game.subject(), "Ada's Commander");
  });

  it("ignores time from other views, and outside replays only reads the sim time", async () => {
    const game = createLiveGame({ log: true });
    game.addUnit({ id: 11, army: 0, spec: SPEC.commander, pos: NORTH });
    game.load();
    game.time({ view: 1, current_time: 5, end_time: 77 });
    game.time({ view: 0, current_time: 500, end_time: 123.4 });
    await game.advance(1000);
    assert.equal(game.log("shot")[0].sim, 123);
    assert.equal(game.log("release").length, 0);
    assert.deepEqual(
      game.stockCalls.filter((call) => call.name === "time").length,
      2
    );
  });
});
