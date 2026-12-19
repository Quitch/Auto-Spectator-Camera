"use strict";

// advance() fires due timers in order and settles promise callbacks after each.
// node:test's mock.timers cannot replace this: it does not reach a vm context.

const settle = () => new Promise((resolve) => setImmediate(resolve));

function createClock(start) {
  let now = start === undefined ? Date.UTC(2026, 11, 1) : start;
  let nextId = 1;
  const timers = new Map();

  const add = (fn, ms, args, repeat) => {
    const delay = Math.max(0, Number(ms) || 0);
    const id = nextId++;
    timers.set(id, {
      id: id,
      fn: fn,
      args: args,
      at: now + delay,
      every: repeat ? Math.max(1, delay) : 0,
    });
    return id;
  };

  const due = (limit) => {
    let first = null;
    timers.forEach((timer) => {
      if (
        timer.at <= limit &&
        (!first ||
          timer.at < first.at ||
          (timer.at === first.at && timer.id < first.id))
      ) {
        first = timer;
      }
    });
    return first;
  };

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length) {
        super(...args);
      } else {
        super(now);
      }
    }

    static now() {
      return now;
    }
  }

  const globals = {
    Date: FakeDate,
    setTimeout: (fn, ms, ...args) => add(fn, ms, args, false),
    setInterval: (fn, ms, ...args) => add(fn, ms, args, true),
    clearTimeout: (id) => timers.delete(id),
    clearInterval: (id) => timers.delete(id),
  };

  return {
    globals: globals,
    now: () => now,
    pending: () => timers.size,
    settle: settle,
    async advance(ms) {
      const target = now + ms;
      await settle();
      for (let timer = due(target); timer; timer = due(target)) {
        now = timer.at;
        if (timer.every) {
          timer.at += timer.every;
        } else {
          timers.delete(timer.id);
        }
        timer.fn(...timer.args);
        await settle();
      }
      now = target;
      await settle();
    },
  };
}

module.exports = { createClock };
