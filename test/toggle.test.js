"use strict";

const { afterEach, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { scriptErrors } = require("../scripts/lib/scene-loader.js");

const {
  PARENT_ID,
  createOptionsBarPanel,
} = require("../scripts/lib/panels.js");

afterEach(() => assert.deepEqual(scriptErrors(), []));

const BUTTON = ".autocam_button";

function load() {
  const panel = createOptionsBarPanel().load();
  return panel;
}

const queries = (panel) => panel.sent.filter((entry) => entry.query);

describe("options bar button", () => {
  it("goes after the last time-controls button, bound to the model it adds", () => {
    const panel = load();
    const inserted = panel.jquery.inserted;
    assert.equal(inserted.length, 1);
    assert.equal(
      inserted[0].selector,
      ".div_ingame_options_bar_cont .div_time_invoke_cont"
    );
    assert.match(inserted[0].html, /class="[^"]*\bautocam_button\b/);
    const binding = /data-bind="([^"]*)"/.exec(inserted[0].html)[1];
    const used = {};
    binding.split(/,\s*(?![^{]*})/).forEach((pair) => {
      const parts = pair.split(":");
      used[parts[0].trim()] = parts.slice(1).join(":").trim();
    });
    assert.equal(used.visible, "autocamAvailable");
    assert.equal(used.css, "{ autocam_on: autocamEnabled }");
    assert.equal(used.click, "autocamToggle");
    assert.equal(used.tooltip, "autocamTooltip");
    const model = panel.ctx.model;
    for (const name of [
      "autocamAvailable",
      "autocamEnabled",
      "autocamTooltip",
    ]) {
      assert.equal(panel.ctx.ko.isObservable(model[name]), true, name);
    }
    assert.equal(typeof model.autocamToggle, "function");
  });

  it("is hidden and off until the root reports its state", () => {
    const panel = load();
    assert.equal(panel.ctx.model.autocamAvailable(), false);
    assert.equal(panel.ctx.model.autocamTooltip(), "Auto Camera: Off");
    panel.state({ available: true, enabled: true, subject: "" });
    assert.equal(panel.ctx.model.autocamAvailable(), true);
    assert.equal(panel.ctx.model.autocamEnabled(), true);
    assert.equal(panel.ctx.model.autocamTooltip(), "Auto Camera: On");
  });

  it("names the subject in the tooltip, escaped, with no style codes", () => {
    const panel = load();
    panel.state({ available: true, enabled: true, subject: "Ada's Commander" });
    assert.equal(
      panel.ctx.model.autocamTooltip(),
      "Auto Camera: Ada&#39;s Commander"
    );
    panel.state({
      available: true,
      enabled: true,
      subject: "<b>[strong]Bo</b>'s Ant",
    });
    assert.equal(
      panel.ctx.model.autocamTooltip(),
      "Auto Camera: &lt;b&gt;&#91;strong]Bo&lt;/b&gt;&#39;s Ant"
    );
    panel.state({ available: true, enabled: false, subject: "Bo's Ant" });
    assert.equal(panel.ctx.model.autocamTooltip(), "Auto Camera: Off");
  });

  it("asks the root to switch on or off when clicked", () => {
    const panel = load();
    panel.ctx.model.autocamToggle();
    assert.deepEqual(panel.sent.slice(-1)[0], {
      to: PARENT_ID,
      message: "autocam.toggle",
      payload: undefined,
    });
  });

  it("asks the root for its state at once, then each second until answered", async () => {
    const panel = load();
    assert.deepEqual(queries(panel), [
      { to: PARENT_ID, query: "autocam.query_state", payload: undefined },
    ]);
    await panel.clock.advance(2000);
    assert.equal(queries(panel).length, 3);
    panel.answer({ available: true, enabled: false, subject: "" });
    await panel.clock.advance(0);
    assert.equal(panel.ctx.model.autocamAvailable(), true);
    await panel.clock.advance(5000);
    assert.equal(queries(panel).length, 3);
  });

  it("stops asking after 15 tries", async () => {
    const panel = load();
    await panel.clock.advance(60000);
    assert.equal(queries(panel).length, 15);
    assert.equal(panel.clock.pending(), 0);
  });

  it("stops asking once the root has pushed its state", async () => {
    const panel = load();
    panel.state({ available: true, enabled: true, subject: "" });
    await panel.clock.advance(5000);
    assert.equal(queries(panel).length, 1);
  });

  it("refreshes its tooltip while the pointer is over it", () => {
    const panel = load();
    const hover = panel.jquery.hovers[0];
    assert.equal(hover.selector, BUTTON);
    panel.state({ available: true, enabled: true, subject: "a" });
    assert.deepEqual(panel.jquery.tooltips, []);

    hover.enter();
    panel.state({ available: true, enabled: true, subject: "b" });
    assert.deepEqual(panel.jquery.tooltips, [
      { selector: BUTTON, command: "show" },
    ]);

    hover.leave();
    panel.state({ available: true, enabled: true, subject: "c" });
    assert.equal(panel.jquery.tooltips.length, 1);
  });

  it("resizes the panel for each state, and ignores an empty message", () => {
    const panel = load();
    panel.state({ available: true, enabled: true, subject: "" });
    assert.equal(panel.api.Panel.resized, 1);
    panel.ctx.handlers["autocam.state"](undefined);
    assert.equal(panel.api.Panel.resized, 1);
    assert.equal(panel.ctx.model.autocamAvailable(), true);
  });
});
