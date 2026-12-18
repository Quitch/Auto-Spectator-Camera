(function () {
  try {
    var QUERY_ATTEMPTS = 15;
    var QUERY_RETRY_MS = 1000;

    var button =
      '<div class="btn_ingame_options btn_std_ix autocam_button" ' +
      "data-bind=\"visible: autocamAvailable, css: { autocam_on: autocamEnabled }, click: autocamToggle, tooltip: autocamTooltip, click_sound: 'default', rollover_sound: 'default'\">" +
      '<svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>' +
      "</div>";

    var pipButton =
      '<div class="btn_ingame_options btn_std_ix autocam_pip_button" ' +
      "data-bind=\"visible: autocamAvailable() && autocamEnabled(), css: { autocam_on: autocamPip }, click: autocamPipToggle, tooltip: autocamPipTooltip, click_sound: 'default', rollover_sound: 'default'\">" +
      '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2v10h16V7H4zm8 4h7v5h-7v-5z"/></svg>' +
      "</div>";

    var state = ko.observable({});

    model.autocamAvailable = ko.computed(function () {
      return !!state().available;
    });
    model.autocamEnabled = ko.computed(function () {
      return !!state().enabled;
    });
    model.autocamTooltip = ko.computed(function () {
      if (!model.autocamEnabled()) {
        return "Auto Camera: Off";
      }
      var label = _.escape(state().subject || "On").replace(/\[/g, "&#91;");
      return "Auto Camera: " + label;
    });
    model.autocamPip = ko.computed(function () {
      return !!state().pip;
    });
    model.autocamPipTooltip = ko.computed(function () {
      return "Auto Camera PiP: " + (model.autocamPip() ? "On" : "Off");
    });
    model.autocamPipToggle = function () {
      api.Panel.message(api.Panel.parentId, "autocam.pip");
    };
    model.autocamToggle = function () {
      api.Panel.message(api.Panel.parentId, "autocam.toggle");
    };

    var received = false;
    var hovered = null;

    handlers["autocam.state"] = function (payload) {
      if (!payload) {
        return;
      }
      received = true;
      state(payload);
      api.Panel.onBodyResize();
      if (hovered) {
        $(hovered).tooltip("show");
      }
    };

    $(".div_ingame_options_bar_cont .div_time_invoke_cont")
      .last()
      .after(button);
    $(".autocam_button").after(pipButton);
    $(".autocam_button, .autocam_pip_button").hover(
      function () {
        hovered = this;
      },
      function () {
        hovered = null;
      }
    );

    var attempts = 0;
    var ask = function () {
      attempts += 1;
      if (received || attempts > QUERY_ATTEMPTS) {
        return;
      }
      api.Panel.query(api.Panel.parentId, "autocam.query_state").then(
        handlers["autocam.state"]
      );
      setTimeout(ask, QUERY_RETRY_MS);
    };
    ask();
  } catch (e) {
    console.error("Auto Spectator Camera: " + (e.stack || e.message || e));
  }
})();
