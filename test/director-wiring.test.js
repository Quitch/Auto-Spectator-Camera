"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const { createLiveGame, PREFIX, SPEC } = require("../scripts/lib/live-game.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const ALPHA = 9904;
const BETA = 9905;
const NORTH = [0, 0, 400];
const PAUSED = "Paused while you control the camera";

function start(settings) {
  const game = createLiveGame(Object.assign({ log: true }, settings));
  game.addUnit({ id: 11, army: 0, spec: SPEC.commander, pos: NORTH });
  return game.load();
}

async function watching() {
  const game = start();
  await game.advance(1000);
  assert.equal(game.subject(), "Ada's Commander");
  assert.deepEqual(game.named("track")[0].args, [true]);
  return game;
}

const CAMERA_COMMANDS = [
  "lookAt",
  "focusPlanet",
  "track",
  "trackNext",
  "setMode",
  "setZoom",
  "recallAnchor",
  "alignToPole",
];

describe("state and the on/off switch", () => {
  it("answers the options bar's query with its state", async () => {
    const game = start();
    assert.deepEqual(game.state(), {
      available: true,
      enabled: true,
      subject: "",
    });
    game.model.gameOver(true);
    assert.equal(game.state().available, false);
  });

  it("tells the options bar when its state changes", async () => {
    const game = await watching();
    assert.deepEqual(game.optionsBar.slice(-1)[0], {
      message: "autocam.state",
      payload: { available: true, enabled: true, subject: "Ada's Commander" },
    });
    game.model.isSpectator(false);
    assert.equal(game.optionsBar.slice(-1)[0].payload.available, false);
  });

  it("turns off, remembers it, and hands the camera back", async () => {
    const game = await watching();
    game.toggle();
    assert.equal(game.storage().get(PREFIX + "enabled"), "false");
    assert.equal(game.state().enabled, false);
    await game.advance(500);
    assert.equal(game.subject(), "");
    assert.deepEqual(game.named("track").slice(-1)[0].args, [false]);
    assert.equal(game.log("release")[0].reason, "");
    const calls = game.calls.length;
    await game.advance(5000);
    assert.equal(game.calls.length, calls);

    game.toggle();
    assert.equal(game.storage().get(PREFIX + "enabled"), "true");
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander");
  });

  it("starts off when it was turned off last time", async () => {
    const game = start({ enabled: "false" });
    await game.advance(5000);
    assert.equal(game.state().enabled, false);
    assert.deepEqual(game.calls, []);
  });

  it("works without an options bar", async () => {
    const game = start({ noOptionsBar: true });
    await game.advance(1000);
    game.toggle();
    assert.equal(game.state().enabled, false);
  });
});

describe("when it acts", () => {
  it("does nothing for a player", async () => {
    const game = start({ spectator: false });
    game.events({
      damage: [{ planet: ALPHA, location: NORTH, metal: 900, units: [] }],
    });
    await game.advance(5000);
    assert.deepEqual(game.calls, []);
  });

  for (const [what, change] of [
    ["the game ends", (game) => game.model.gameOver(true)],
    ["the spectator joins a team", (game) => game.model.isSpectator(false)],
    ["the time controls open", (game) => game.model.showTimeControls(true)],
  ]) {
    it(`hands the camera back when ${what}`, async () => {
      const game = await watching();
      change(game);
      await game.advance(500);
      assert.equal(game.subject(), "");
      assert.equal(game.log("release").length, 1);
      const calls = game.calls.length;
      await game.advance(5000);
      assert.equal(game.calls.length, calls);
    });
  }

  it("drops combat and alerts that arrive while it is off", async () => {
    const game = start({ enabled: "false" });
    game.addUnit({ id: 31, spec: SPEC.titan, pos: [400, 0, 0] });
    game.events({
      alerts: [
        {
          type: 0,
          id: 31,
          spec: SPEC.titan,
          army: 101,
          planet: ALPHA,
          location: [400, 0, 0],
        },
      ],
    });
    game.toggle();
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander");
  });
});

describe("manual control", () => {
  for (const input of ["mousedown", "wheel", "keydown"]) {
    it(`pauses for 20 s after a ${input} in the game view`, async () => {
      const game = await watching();
      game.ctx.document.dispatch(input);
      await game.advance(500);
      assert.equal(game.subject(), PAUSED);
      assert.deepEqual(game.named("track").slice(-1)[0].args, [false]);
      const calls = game.cameraCalls().length;
      await game.advance(19000);
      assert.equal(game.cameraCalls().length, calls);
      await game.advance(1500);
      assert.equal(game.subject(), "Ada's Commander");
    });
  }

  it("counts the pause from the last input", async () => {
    const game = await watching();
    game.ctx.document.dispatch("mousedown");
    await game.advance(15000);
    game.ctx.document.dispatch("keydown");
    await game.advance(15000);
    assert.equal(game.subject(), PAUSED);
    await game.advance(6000);
    assert.equal(game.subject(), "Ada's Commander");
  });

  it("listens in the capture phase, before stock handlers can stop the event", () => {
    const game = start();
    const listeners = game.ctx.document.listeners;
    assert.deepEqual(
      listeners.map((entry) => [entry.type, entry.capture]),
      [
        ["mousedown", true],
        ["wheel", true],
        ["keydown", true],
      ]
    );
  });

  it("pauses when other code moves the main camera", async () => {
    for (const name of CAMERA_COMMANDS) {
      const game = await watching();
      game.ctx.api.camera[name]("arg", 2);
      assert.deepEqual(game.named(name).slice(-1)[0].args, ["arg", 2]);
      await game.advance(500);
      assert.equal(game.subject(), PAUSED, name);
    }
  });

  it("passes stock camera calls through, and ignores those made on a PiP", async () => {
    const game = await watching();
    game.holodecks.pip.focus();
    assert.equal(game.ctx.api.camera.setZoom("air", true), "stock setZoom");
    assert.deepEqual(game.named("setZoom")[0], {
      name: "setZoom",
      args: ["air", true],
      focused: "pip_0",
      at: game.clock.now(),
    });
    await game.advance(500);
    assert.equal(game.subject(), "Ada's Commander");
  });

  it("pauses when the camera is grabbed, and passes the report on", async () => {
    const game = await watching();
    const moving = { holodeck_id: 0, isPanning: true, isGrabbed: false };
    assert.equal(
      game.ctx.handlers.camera_movement(moving),
      "stock camera_movement"
    );
    await game.advance(500);
    assert.equal(game.subject(), "Ada's Commander");

    const grabbed = { holodeck_id: 0, isGrabbed: true };
    game.ctx.handlers.camera_movement(grabbed);
    await game.advance(500);
    assert.equal(game.subject(), PAUSED);
    assert.deepEqual(
      game.stockCalls
        .filter((call) => call.name === "camera_movement")
        .map((call) => call.args),
      [[moving], [grabbed]]
    );
  });

  it("resumes at once when switched back on during a pause", async () => {
    const game = await watching();
    game.ctx.document.dispatch("mousedown");
    await game.advance(500);
    game.toggle();
    game.toggle();
    await game.advance(1000);
    assert.equal(game.subject(), "Ada's Commander");
  });
});

describe("diagnostic log", () => {
  it("writes nothing unless the log key is set", async () => {
    const game = createLiveGame();
    game.addUnit({ id: 11, army: 0, spec: SPEC.commander, pos: NORTH });
    game.load();
    await game.advance(5000);
    assert.equal(game.subject(), "Ada's Commander");
    assert.deepEqual(game.ctx.console.lines.log, []);
  });

  it("describes each shot and the one it replaced", async () => {
    const game = await watching();
    game.model.simSpeedMultiplier(2);
    game.time({ view: 0, current_time: 40, end_time: 40.6 });
    game.addUnit({ id: 31, spec: SPEC.titan, planet: 2, pos: [0, 0, 300] });
    game.events({
      alerts: [
        {
          type: 0,
          id: 31,
          spec: SPEC.titan,
          army: 101,
          planet: BETA,
          location: [0, 0, 300],
        },
      ],
    });
    await game.advance(7000);
    const shots = game.log("shot");
    assert.equal(shots.length, 2);
    assert.deepEqual(shots[0], {
      event: "shot",
      kind: "commander",
      label: "Ada's Commander",
      value: 20,
      planet: ALPHA,
      radius: 55,
      orbit: false,
      left: null,
      sim: 0,
      speed: 1,
    });
    assert.deepEqual(
      Object.keys(shots[1]).sort(),
      Object.keys(shots[0]).sort()
    );
    assert.equal(shots[1].kind, "alert");
    assert.equal(shots[1].planet, BETA);
    assert.equal(shots[1].sim, 41);
    assert.equal(shots[1].speed, 2);
    assert.deepEqual(shots[1].left, {
      kind: "commander",
      seconds: 6,
      seen: null,
      nearby: null,
      lost: false,
      engine: true,
    });
  });

  it("records how much of the damage was in view", async () => {
    const game = start();
    const units = [
      { id: 51, army: 0, spec: SPEC.ant, health: 0.5 },
      { id: 52, army: 1, spec: SPEC.ant, health: 0.5 },
    ];
    game.addUnit({ id: 51, army: 0, spec: SPEC.ant, pos: NORTH });
    game.addUnit({ id: 52, army: 1, spec: SPEC.ant, pos: NORTH });
    game.addUnit({
      id: 53,
      army: 0,
      spec: SPEC.ant,
      planet: 2,
      pos: [0, 0, 300],
    });
    game.addUnit({ id: 54, army: 0, spec: SPEC.ant, pos: [280, 0, 285] });
    for (let second = 0; second < 4; second++) {
      game.events({
        damage: [
          { planet: ALPHA, location: NORTH, metal: 199, units: units },
          {
            planet: ALPHA,
            location: [280, 0, 285],
            metal: 99,
            units: [{ id: 54, army: 0, spec: SPEC.ant, health: 0.5 }],
          },
          {
            planet: BETA,
            location: [0, 0, 300],
            metal: 99,
            units: [{ id: 53, army: 0, spec: SPEC.ant, health: 0.5 }],
          },
        ],
      });
      await game.advance(1000);
    }
    assert.equal(game.subject(), "Battle: Ada vs Bo");
    game.toggle();
    await game.advance(500);
    const left = game.log("release")[0].left;
    assert.equal(left.kind, "battle");
    assert.equal(left.seen, 50);
    assert.equal(left.nearby, 75);
  });
});
