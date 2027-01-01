"use strict";

// Runs shipped scene scripts the way a PA scene does. Each context is one scene's
// global scope: a top-level var or function becomes a global, and lodash 3.9.3 and
// knockout 3.5.1 (the versions PA ships, ui/boot.json) are loaded into the same
// scope. Objects a script builds belong to the context's realm, so pass them
// through plain() before assert.deepEqual.

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const COUI_PREFIX = "coui://";

function libraryScript(name) {
  const file = require.resolve(name);
  return new vm.Script(fs.readFileSync(file, "utf8"), { filename: file });
}

const lodash = libraryScript("lodash");
const knockout = libraryScript("knockout");
const created = [];

function modinfo() {
  return JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "modinfo.json"), "utf8")
  );
}

function couiToFsPath(entry) {
  if (!entry.startsWith(COUI_PREFIX)) {
    throw new Error("scene-loader: not a coui:// entry: " + entry);
  }
  return path.resolve(REPO_ROOT, entry.slice(COUI_PREFIX.length));
}

// PA keeps only the first console argument per line, and so does this.
function fakeConsole() {
  const lines = { log: [], error: [], warn: [] };
  return {
    lines: lines,
    log: (first) => lines.log.push(String(first)),
    error: (first) => lines.error.push(String(first)),
    warn: (first) => lines.warn.push(String(first)),
  };
}

// Stock loc() (ui/main/shared/js/localization.js:26) in English: a "!LOC:" string
// gives its text, any other value passes through.
function fakeLoc(text) {
  const tag = "!LOC:";
  return typeof text === "string" && text.startsWith(tag)
    ? text.slice(tag.length).trim()
    : text;
}

// `stubs` are the engine globals, or a function that builds them with the context's
// ko. Undefined leaves one absent. The clock goes in before lodash captures timers.
function createContext(stubs, options) {
  const clock = options && options.clock;
  const ctx = {
    console: fakeConsole(),
    loc: fakeLoc,
  };
  if (clock) {
    Object.assign(ctx, clock.globals);
  }
  ctx.window = ctx;
  vm.createContext(ctx);
  lodash.runInContext(ctx);
  knockout.runInContext(ctx);
  created.push(ctx);
  const given = typeof stubs === "function" ? stubs(ctx) : stubs;
  Object.keys(given || {}).forEach((name) => {
    if (given[name] === undefined) {
      delete ctx[name];
    } else {
      ctx[name] = given[name];
    }
  });
  return ctx;
}

function loadFile(ctx, entry) {
  const fsPath = entry.startsWith(COUI_PREFIX)
    ? couiToFsPath(entry)
    : path.join(REPO_ROOT, entry);
  vm.runInContext(fs.readFileSync(fsPath, "utf8"), ctx, { filename: fsPath });
  return ctx;
}

// The scene's scripts in modinfo.json order. Stylesheets are skipped.
function loadScene(ctx, scene) {
  const files = modinfo().scenes[scene];
  if (!files) {
    throw new Error("scene-loader: modinfo.json has no scene " + scene);
  }
  files
    .filter((entry) => entry.endsWith(".js"))
    .forEach((entry) => loadFile(ctx, entry));
  return ctx;
}

// Every console.error since the last call. The scripts catch and log their own
// exceptions, so check this after each test.
function scriptErrors() {
  const errors = created.flatMap((ctx) => ctx.console.lines.error);
  created.length = 0;
  return errors;
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

module.exports = {
  REPO_ROOT,
  createContext,
  fakeConsole,
  fakeLoc,
  loadFile,
  loadScene,
  modinfo,
  plain,
  scriptErrors,
};
