(function () {
  try {
    var QUERY_ATTEMPTS = 15;
    var QUERY_RETRY_MS = 1000;

    var button =
      '<div class="btn_ingame_options btn_std_ix autocam_button" ' +
      "data-bind=\"visible: autocamAvailable, css: { autocam_on: autocamEnabled }, click: autocamToggle, tooltip: autocamTooltip, click_sound: 'default', rollover_sound: 'default'\">" +
      '<svg viewBox="0 0 24 24"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z"/></svg>' +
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
    model.autocamToggle = function () {
      api.Panel.message(api.Panel.parentId, "autocam.toggle");
    };

    var received = false;
    var hovered = false;

    handlers["autocam.state"] = function (payload) {
      if (!payload) {
        return;
      }
      received = true;
      state(payload);
      api.Panel.onBodyResize();
      if (hovered) {
        $(".autocam_button").tooltip("show");
      }
    };

    $(".div_ingame_options_bar_cont .div_time_invoke_cont")
      .last()
      .after(button);
    $(".autocam_button").hover(
      function () {
        hovered = true;
      },
      function () {
        hovered = false;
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
