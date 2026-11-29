(function () {
  try {
    var FLUSH_MS = 500;
    var damage = [];
    var alerts = [];
    var timer = null;

    var point = function (location) {
      return location ? [location.x, location.y, location.z] : null;
    };

    var flush = function () {
      timer = null;
      var payload = { damage: damage, alerts: alerts };
      damage = [];
      alerts = [];
      api.Panel.message(api.Panel.parentId, "autocam.events", payload);
    };

    var schedule = function () {
      if (timer === null) {
        timer = setTimeout(flush, FLUSH_MS);
      }
    };

    var recordCombat = function (combat) {
      if (!combat || !combat.damaged_entities || !combat.last_location) {
        return;
      }
      var report = {
        planet: combat.planet_id,
        location: point(combat.last_location),
        metal: 0,
        units: [],
      };
      _.forEach(combat.damaged_entities, function (unit) {
        report.metal += unit.metal_lost || 0;
        report.units.push({
          id: unit.id,
          army: unit.army_idx,
          spec: unit.spec_id,
          health: unit.dead ? 0 : unit.health_frac,
        });
      });
      damage.push(report);
    };

    var recordAlert = function (alert) {
      alerts.push({
        type: alert.watch_type,
        id: alert.id,
        spec: alert.spec_id,
        army: alert.army_id,
        planet: alert.planet_id,
        location: point(alert.location),
        ammo: alert.ammo_count,
        maxAmmo: alert.max_ammo_count,
      });
    };

    var wrap = function (name, record) {
      var stock = handlers[name];
      handlers[name] = function (payload) {
        try {
          if (model.isSpectator()) {
            _.forEach(payload && payload.list, record);
            schedule();
          }
        } catch (e) {
          console.error(
            "Auto Spectator Camera: " + (e.stack || e.message || e)
          );
        }
        if (stock) {
          return stock.apply(this, arguments);
        }
      };
    };

    wrap("combat_list", recordCombat);
    wrap("watch_list", recordAlert);
  } catch (e) {
    console.error("Auto Spectator Camera: " + (e.stack || e.message || e));
  }
})();
