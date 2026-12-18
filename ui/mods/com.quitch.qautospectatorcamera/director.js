(function () {
  try {
    var STORAGE_KEY = "com.quitch.qautospectatorcamera.enabled";
    var LOG_KEY = "com.quitch.qautospectatorcamera.log";
    var PIP_KEY = "com.quitch.qautospectatorcamera.pip";
    var SCAN_LOG_MS = 30000;
    var NEARBY_DISTANCE = 320;

    var TICK_MS = 500;
    var SCAN_MS = 4000;
    var SCAN_TIMEOUT_MS = 20000;
    var SCAN_STALE_MS = 30000;
    var POSITION_TTL_MS = 120000;
    var MANUAL_HOLD_MS = 20000;

    var MIN_DWELL_MS = 6000;
    var INTERRUPT_DWELL_MS = 2500;
    var MAX_DWELL_MS = 22000;
    var SWITCH_RATIO = 1.25;
    var VARIETY_RATIO = 0.6;
    var INTERRUPT_RATIO = 1.5;
    var PLANET_SWITCH_FACTOR = 0.85;
    var FATIGUE_SECONDS = 35;
    var FATIGUE_HALF_LIFE_S = 30;
    var ZONE_SIZE = 200;

    var COMBAT_WINDOW_MS = 12000;
    var COMBAT_TTL_MS = 10000;
    var CLUSTER_DISTANCE = 100;
    var CLUSTER_BASE_WEIGHT = 20;
    var CLUSTER_HALF_LIFE_MS = 3000;
    var CLUSTER_RECENT_MS = 6000;
    var MIN_BATTLE_RADIUS = 180;
    var MAX_BATTLE_RADIUS = 240;
    var MERGE_DISTANCE = 160;
    var MERGE_SHARE = 0.35;
    var MERGE_CAP = 60;
    var MERGE_GROW_SHARE = 0.5;
    var MERGE_GROW_LIMIT = 1.6;

    var FOLLOW_MS = 2000;
    var TRACK_MS = 1000;
    var ENGAGE_MS = 2000;
    var CORE_LIMIT = 6;
    var ENGAGE_RETRY_MS = 10000;
    var TRACK_SLACK = 0.06;
    var ANCHOR_LIMIT = 24;
    var ANCHOR_REACH = 260;
    var ANCHOR_PAD = 40;
    var MAX_TRACK_RADIUS = 240;
    var CUE_TIMEOUT_MS = 3000;
    var PIP_SETTLE_MS = 500;
    var PIP_SLACK = 15;
    var PIP_ZOOM_OUT = 3;
    var PIP_TRACK_MS = 400;
    var PIP_DWELL_MS = 10000;
    var PIP_SWITCH_RATIO = 1.5;
    var EMPTY_MS = 4000;
    var SEEK_SECONDS = 20;
    var SKIP_SECONDS = 5;
    var ZOOM_SETTLE_MS = 600;
    var ZOOM_CHECK_MS = 300;
    var ZOOM_CHECKS = 24;
    var ZOOM_TOLERANCE = 0.15;
    var ZOOM_OUT_BELOW = 0.87;
    var ZOOM_IN_ABOVE = 2.2;
    var HOME_VIEW_WIDTH = 480;
    var ZOOM_STEADY = 0.03;
    var ZOOM_GAIN = 0.125;
    var ZOOM_POWER = 1.9;
    var ZOOM_MAX_STEP = 3;
    var VIEW_WIDTH_PER_RADIUS = 2.5;
    var MIN_VIEW_WIDTH = 240;
    var MAX_VIEW_WIDTH = 600;
    var SURFACE_VIEW_WIDTH = 200;
    var ORBIT_ALTITUDE = 1.25;

    var MOVE_WINDOW_MS = 12000;
    var MOVE_DISTANCE = 15;
    var MOVE_SPEED = 2;
    var MOVE_CELL = 120;
    var MOVER_SAMPLE = 120;
    var PROJECT_COST = 4000;

    var CAMERA_COMMANDS = [
      "lookAt",
      "focusPlanet",
      "track",
      "trackNext",
      "setMode",
      "setZoom",
      "recallAnchor",
      "alignToPole",
    ];

    var WATCH = {
      ready: 0,
      damage: 1,
      death: 2,
      ping: 3,
      projectile: 5,
      targetDestroyed: 7,
      alliedDeath: 8,
      arrival: 10,
      ammo: 14,
    };

    var enabled = ko.observable(localStorage.getItem(STORAGE_KEY) !== "false");
    var subject = ko.observable("");
    var logging = localStorage.getItem(LOG_KEY) === "true";

    var shots = {};
    var damage = [];
    var armies = {};
    var projects = {};
    var lastPositions = {};
    var fatigue = {};
    var ammoFull = {};

    var current = null;
    var currentSince = 0;
    var lastFollow = 0;
    var lastTrack = 0;
    var nextEngage = 0;
    var followed = null;
    var engaged = false;
    var cueing = 0;
    var pipEnabled = ko.observable(localStorage.getItem(PIP_KEY) === "true");
    var pipOpenedAt = 0;
    var pipFramed = null;
    var pipHoldUntil = 0;
    var deckToken = 0;
    var deckPending = null;
    var deckSkip = {};
    var pipArmed = false;
    var pipOpened = false;
    var deck = null;
    var deckSince = 0;
    var deckAimed = [0, 0, 0];
    var deckCueing = 0;
    var lastDeckTrack = 0;
    var aimed = [0, 0, 0];
    var empty = {};
    var lastTick = Date.now();
    var holdUntil = 0;
    var cameraToken = 0;
    var directing = false;
    var framedWidth = 0;
    var scanStarted = 0;
    var scanFinished = 0;
    var scanBusy = false;
    var warm = false;
    var simTime = 0;
    var viewTime = 0;
    var viewMark = { wall: 0, time: 0 };
    var backSteps = 0;
    var epoch = 0;
    var lastTally = 0;
    var lastScanLog = 0;
    var aim = { seen: 0, nearby: 0, all: 0 };
    var scanUnits = 0;
    var scanQueries = 0;

    var worldView = api.getWorldView(0);

    var distance = function (a, b) {
      var x = a[0] - b[0];
      var y = a[1] - b[1];
      var z = a[2] - b[2];
      return Math.sqrt(x * x + y * y + z * z);
    };

    var clamp = function (value, low, high) {
      return Math.max(low, Math.min(high, value));
    };

    var log2 = function (value) {
      return Math.log(value) / Math.LN2;
    };

    var centroid = function (points) {
      var sum = [0, 0, 0];
      _.forEach(points, function (point) {
        sum[0] += point[0];
        sum[1] += point[1];
        sum[2] += point[2];
      });
      return [
        sum[0] / points.length,
        sum[1] / points.length,
        sum[2] / points.length,
      ];
    };

    var spread = function (points, centre) {
      return _.reduce(
        points,
        function (furthest, point) {
          return Math.max(furthest, distance(point, centre));
        },
        0
      );
    };

    var specInfo = function (spec) {
      return (model.unitSpecs && model.unitSpecs[spec]) || {};
    };

    var hasType = function (info, type) {
      return _.includes(info.types, "UNITTYPE_" + type);
    };

    var unitName = function (info) {
      return loc(info.name || "") || "unit";
    };

    var playerName = function (armyIndex) {
      var player = model.players()[armyIndex];
      return player ? player.name : "";
    };

    var armyIndexFromId = function (armyId) {
      return _.findIndex(model.players(), "id", armyId);
    };

    var planets = function () {
      var state = model.planetListState();
      return _.filter(state && state.planets, function (planet) {
        return _.isNumber(planet.id) && !planet.dead;
      });
    };

    var record = function (entry) {
      if (!logging) {
        return;
      }
      entry.sim = Math.round(simTime);
      entry.speed = model.simSpeedMultiplier();
      console.log("Auto Spectator Camera: " + JSON.stringify(entry));
    };

    var active = function () {
      return (
        enabled() &&
        model.isSpectator() &&
        !model.gameOver() &&
        (model.viewReplay() || !model.showTimeControls())
      );
    };

    var offer = function (key, fields, time) {
      var shot = shots[key] || { key: key };
      _.assign(shot, fields);
      shot.time = time || Date.now();
      shots[key] = shot;
    };

    // Combat

    var onDamage = function (report) {
      var point = {
        time: Date.now(),
        planet: report.planet,
        location: report.location,
        metal: report.metal,
        armies: [],
        ids: [],
      };
      _.forEach(report.units, function (unit) {
        var info = specInfo(unit.spec);
        point.armies.push(unit.army);
        if (unit.health > 0) {
          point.ids.push(unit.id);
        }
        if (hasType(info, "Commander")) {
          point.commander = { army: unit.army, health: unit.health };
        }
        if (info.titan) {
          point.titan = true;
        }
      });
      damage.push(point);
    };

    var battles = function (now) {
      var clusters = [];
      _.forEachRight(damage, function (point) {
        var age = now - point.time;
        var weight =
          (point.metal + CLUSTER_BASE_WEIGHT) *
          Math.pow(0.5, age / CLUSTER_HALF_LIFE_MS);
        var cluster = _.find(clusters, function (candidate) {
          return (
            candidate.planet === point.planet &&
            distance(candidate.location, point.location) < CLUSTER_DISTANCE
          );
        });
        if (!cluster) {
          cluster = {
            planet: point.planet,
            time: point.time,
            location: point.location,
            points: [],
            weight: 0,
            metal: 0,
            armies: [],
            anchors: [],
          };
          clusters.push(cluster);
        }
        cluster.location = _.map(cluster.location, function (value, axis) {
          return (
            (value * cluster.weight + point.location[axis] * weight) /
            (cluster.weight + weight)
          );
        });
        cluster.weight += weight;
        cluster.metal += point.metal;
        if (age <= CLUSTER_RECENT_MS || !cluster.points.length) {
          cluster.points.push(point.location);
        }
        cluster.armies = _.union(cluster.armies, point.armies);
        cluster.anchors = _.union(cluster.anchors, point.ids);
        cluster.commander = cluster.commander || point.commander;
        cluster.titan = cluster.titan || point.titan;
      });
      return clusters;
    };

    var scoreCombats = function (now) {
      damage = _.filter(damage, function (point) {
        return now - point.time <= COMBAT_WINDOW_MS;
      });
      shots = _.omit(shots, function (shot) {
        return shot.battle;
      });
      _.forEach(battles(now), function (battle, index) {
        var score = 45 + 22 * log2(1 + battle.metal / 150);
        var critical = false;
        var fighters = _.map(battle.armies.sort(), playerName);
        var label =
          fighters.length > 1
            ? "Battle: " + fighters.join(" vs ")
            : fighters[0] + " under attack";
        if (battle.titan) {
          score += 25;
        }
        if (battle.commander) {
          score += 50;
          label = playerName(battle.commander.army) + "'s Commander under fire";
          if (battle.commander.health < 0.4) {
            score += 50;
            critical = true;
          }
        }
        offer(
          "battle:" + index,
          {
            battle: true,
            planet: battle.planet,
            location: battle.location,
            origin: battle.location,
            anchors: battle.anchors.slice(0, ANCHOR_LIMIT),
            radius: clamp(
              spread(battle.points, battle.location) + 30,
              MIN_BATTLE_RADIUS,
              MAX_BATTLE_RADIUS
            ),
            score: score,
            ttl: COMBAT_TTL_MS,
            critical: critical,
            label: label,
          },
          battle.time
        );
      });
    };

    // Alerts

    var damageAlert = function (unit) {
      if (!unit.commander && !unit.info.titan) {
        return null;
      }
      return {
        score: unit.commander ? 95 : 80,
        label: unit.owner + "'s " + unit.name + " under fire",
      };
    };

    var deathScore = function (unit) {
      if (unit.commander) {
        return 170;
      }
      return unit.info.titan ? 130 : 60;
    };

    var deathAlert = function (unit) {
      return {
        anchors: [],
        score: deathScore(unit),
        critical: unit.commander,
        ttl: unit.commander ? 12000 : 8000,
        label: unit.owner + "'s " + unit.name + " destroyed",
      };
    };

    var readyAlert = function (unit) {
      if (!unit.info.titan) {
        return null;
      }
      return {
        score: 130,
        ttl: 12000,
        label: unit.owner + " completed " + unit.name,
      };
    };

    var projectileAlert = function (unit) {
      return {
        score: 150,
        critical: true,
        ttl: 14000,
        radius: 120,
        label: unit.owner + " launched " + unit.name,
      };
    };

    var arrivalAlert = function (unit) {
      return {
        score: unit.commander ? 90 : 65,
        ttl: 12000,
        label: unit.owner + "'s " + unit.name + " arrived",
      };
    };

    var ammoAlert = function (unit, alert) {
      if (!hasType(unit.info, "Nuke") || !hasType(unit.info, "Structure")) {
        return null;
      }
      if (alert.ammo >= alert.maxAmmo) {
        if (ammoFull[alert.id]) {
          return null;
        }
        ammoFull[alert.id] = true;
        return {
          score: 85,
          label: unit.owner + "'s " + unit.name + " is armed",
        };
      }
      delete ammoFull[alert.id];
      return null;
    };

    var alertShot = function (alert, unit) {
      switch (alert.type) {
        case WATCH.damage:
          return damageAlert(unit);
        case WATCH.death:
        case WATCH.alliedDeath:
        case WATCH.targetDestroyed:
          return deathAlert(unit);
        case WATCH.ready:
          return readyAlert(unit);
        case WATCH.projectile:
          return projectileAlert(unit);
        case WATCH.arrival:
          return arrivalAlert(unit);
        case WATCH.ammo:
          return ammoAlert(unit, alert);
        case WATCH.ping:
          return { score: 60, label: "Ping" };
        default:
          return null;
      }
    };

    var onAlert = function (alert) {
      if (!alert.location) {
        return;
      }
      var info = specInfo(alert.spec);
      var fields = alertShot(alert, {
        info: info,
        owner: playerName(armyIndexFromId(alert.army)),
        name: unitName(info),
        commander: hasType(info, "Commander"),
      });
      if (!fields) {
        return;
      }
      offer(
        "alert:" + alert.type + ":" + alert.id,
        _.assign(
          {
            planet: alert.planet,
            location: alert.location,
            anchors: [alert.id],
            radius: 80,
            ttl: 10000,
          },
          fields
        )
      );
    };

    // Unit scan

    var milestoneScore = function (info) {
      if (info.titan) {
        return 125;
      }
      var score = 36 + 16 * log2(Math.max(info.cost || 0, 75) / 300);
      if (hasType(info, "Factory") || hasType(info, "Important")) {
        score += 10;
      }
      return clamp(score, 15, 105);
    };

    var isProject = function (info) {
      return info.titan || (info.structure && info.cost >= PROJECT_COST);
    };

    var isMover = function (info) {
      return (
        hasType(info, "Mobile") &&
        !hasType(info, "Commander") &&
        !hasType(info, "Fabber") &&
        (info.dps > 0 || hasType(info, "Offense") || hasType(info, "Transport"))
      );
    };

    var offerProject = function (unit) {
      var id = unit.query.id;
      var project = projects[id];
      if (!unit.position) {
        delete projects[id];
        return;
      }
      var built = unit.state.built_frac;
      if (built !== undefined && built < 1) {
        project.building = true;
        offer("project:" + id, {
          planet: unit.pair.planet.id,
          anchors: [id],
          location: unit.position,
          radius: 70,
          score: 40 + 45 * built + (unit.info.titan ? 25 : 0),
          ttl: SCAN_MS * 2.5,
          label:
            unit.owner +
            " is building " +
            unit.name +
            " (" +
            Math.round(built * 100) +
            "%)",
        });
        return;
      }
      if (project.building) {
        offer("project:" + id, {
          planet: unit.pair.planet.id,
          anchors: [id],
          location: unit.position,
          radius: 80,
          score: unit.info.titan ? 140 : 105,
          ttl: 12000,
          label: unit.owner + " completed " + unit.name,
        });
      }
      delete projects[id];
    };

    var offerCommander = function (unit) {
      offer("commander:" + unit.pair.army, {
        planet: unit.pair.planet.id,
        anchors: [unit.query.id],
        location: unit.position,
        radius: 55,
        score: 20,
        ttl: SCAN_MS * 2.5,
        label: unit.owner + "'s Commander",
      });
    };

    var offerFirst = function (unit) {
      offer("first:" + unit.pair.army + ":" + unit.query.spec, {
        planet: unit.pair.planet.id,
        anchors: [unit.query.id],
        location: unit.position,
        radius: 55,
        score: milestoneScore(unit.info),
        ttl: 14000,
        label: unit.owner + "'s first " + unit.name,
      });
    };

    var offerBuilt = function (unit) {
      offer("built:" + unit.query.id, {
        planet: unit.pair.planet.id,
        anchors: [unit.query.id],
        location: unit.position,
        radius: 55,
        score: clamp(24 + 6 * log2(Math.max(unit.info.cost, 75) / 150), 18, 60),
        ttl: 9000,
        label: unit.owner + " is building " + unit.name,
      });
    };

    var offerLanding = function (unit) {
      offer("landing:" + unit.pair.army + ":" + unit.pair.planet.id, {
        planet: unit.pair.planet.id,
        anchors: [unit.query.id],
        location: unit.position,
        radius: 90,
        score: 85,
        ttl: 15000,
        label: unit.owner + " landed on " + unit.pair.planet.name,
      });
    };

    var offerSighting = function (unit) {
      var query = unit.query;
      if (query.commander) {
        offerCommander(unit);
      }
      if (query.first) {
        offerFirst(unit);
      } else if (query.built) {
        offerBuilt(unit);
      }
      if (query.landing) {
        offerLanding(unit);
      }
    };

    var isMoving = function (unit, now) {
      var id = unit.query.id;
      var previous = lastPositions[id];
      var speed = unit.state.vel ? distance(unit.state.vel, [0, 0, 0]) : 0;
      var moved =
        previous &&
        now - previous.time >= MOVE_WINDOW_MS &&
        distance(previous.position, unit.position) > MOVE_DISTANCE;
      if (!previous || now - previous.time >= MOVE_WINDOW_MS) {
        lastPositions[id] = { position: unit.position, time: now };
      }
      return speed > MOVE_SPEED || moved;
    };

    var processStates = function (pair, queries, states, now) {
      var owner = playerName(pair.army);
      var movers = [];

      _.forEach(queries, function (query, index) {
        var state = states && states[index];
        var info = specInfo(query.spec);
        var unit = {
          pair: pair,
          query: query,
          state: state,
          position: state && state.pos,
          info: info,
          name: unitName(info),
          owner: owner,
        };

        if (query.project) {
          if (!projects[query.id]) {
            return;
          }
          offerProject(unit);
        }
        if (!unit.position) {
          return;
        }
        offerSighting(unit);
        if (query.mover && isMoving(unit, now)) {
          movers.push({
            id: query.id,
            position: unit.position,
            cost: info.cost || 0,
          });
        }
      });

      if (!movers.length) {
        return;
      }
      var cells = _.groupBy(movers, function (mover) {
        return _.map(mover.position, function (value) {
          return Math.round(value / MOVE_CELL);
        }).join(":");
      });
      var best = _.max(_.values(cells), function (cell) {
        return _.sum(cell, "cost");
      });
      if (best.length < 3) {
        return;
      }
      var positions = _.map(best, "position");
      var centre = centroid(positions);
      offer("move:" + pair.army + ":" + pair.planet.id, {
        planet: pair.planet.id,
        anchors: _.map(best, "id").slice(0, ANCHOR_LIMIT),
        location: centre,
        radius: clamp(spread(positions, centre) + 40, 60, 200),
        score: clamp(28 + 12 * log2(1 + _.sum(best, "cost") / 600), 28, 75),
        ttl: SCAN_MS * 2.5,
        label: owner + "'s army on the move (" + best.length + " units)",
      });
    };

    var rebase = function () {
      armies = {};
      projects = {};
      lastPositions = {};
      shots = {};
      warm = false;
      epoch += 1;
      if (current) {
        release("");
      }
    };

    var watchTime = function (time) {
      var now = Date.now();
      var step = time - viewTime;
      viewTime = time;
      if (step === 0) {
        return;
      }
      var back = step < 0;
      var skipped = back
        ? step < -SKIP_SECONDS
        : time - viewMark.time > SEEK_SECONDS;
      var turned = back ? backSteps === 0 : backSteps > 0;
      if (skipped || turned) {
        rebase();
      }
      if (skipped || back || now - viewMark.wall >= 1000) {
        viewMark = { wall: now, time: time };
      }
      if (!back) {
        backSteps = 0;
      } else if (!skipped) {
        backSteps += 1;
      }
    };

    var scanPair = function (pair, done) {
      var born = epoch;
      worldView
        .getArmyUnits(pair.army, pair.planet.index)
        .then(function (units) {
          if (born !== epoch) {
            done();
            return;
          }
          var now = Date.now();
          var total = _.sum(units, "length");
          scanUnits += total;
          var army = armies[pair.army];
          if (!army) {
            army = { specs: {}, ids: {}, planets: {} };
            armies[pair.army] = army;
          }
          var queries = [];
          var built = [];
          var moverIds = [];

          if (total && !army.planets[pair.planet.id]) {
            if (warm && !_.isEmpty(army.planets)) {
              var firstSpec = _.findKey(units, "length");
              queries.push({
                id: units[firstSpec][0],
                spec: firstSpec,
                landing: true,
              });
            }
            army.planets[pair.planet.id] = true;
          }

          _.forEach(units, function (ids, spec) {
            var info = specInfo(spec);
            var firstOfSpec = !army.specs[spec] && ids.length > 0;
            var commander = hasType(info, "Commander");
            var mover = isMover(info);
            if (firstOfSpec) {
              army.specs[spec] = true;
            }
            _.forEach(ids, function (id, index) {
              var fresh = !army.ids[id];
              army.ids[id] = true;
              if (commander) {
                queries.push({ id: id, spec: spec, commander: true });
                return;
              }
              if (mover) {
                moverIds.push({ id: id, spec: spec, mover: true });
              }
              if (!fresh || !warm) {
                return;
              }
              if (isProject(info)) {
                projects[id] = { spec: spec, pair: pair };
              } else if (firstOfSpec && index === 0) {
                queries.push({ id: id, spec: spec, first: true });
              } else if (info.structure) {
                built.push({
                  id: id,
                  spec: spec,
                  built: true,
                  cost: info.cost,
                });
              }
            });
          });

          _.forEach(projects, function (project, id) {
            if (
              project.pair.army === pair.army &&
              project.pair.planet.id === pair.planet.id
            ) {
              queries.push({
                id: Number(id),
                spec: project.spec,
                project: true,
              });
            }
          });

          queries = queries
            .concat(_.sortBy(built, "cost").slice(-2))
            .concat(_.sample(moverIds, MOVER_SAMPLE));

          scanQueries += queries.length;
          if (!queries.length) {
            done();
            return;
          }
          worldView.getUnitState(_.map(queries, "id")).then(function (states) {
            try {
              if (born === epoch) {
                processStates(pair, queries, states, now);
              }
            } catch (e) {
              console.error(
                "Auto Spectator Camera: " + (e.stack || e.message || e)
              );
            }
            done();
          });
        });
    };

    var scan = function () {
      var now = Date.now();
      if (scanBusy && now - scanStarted < SCAN_TIMEOUT_MS) {
        return;
      }
      if (now - scanFinished > SCAN_STALE_MS) {
        warm = false;
      }
      scanBusy = true;
      scanStarted = now;
      var started = scanStarted;
      var scanEpoch = epoch;
      scanUnits = 0;
      scanQueries = 0;
      var pairs = [];
      _.forEach(model.players(), function (player, armyIndex) {
        if (player.defeated) {
          return;
        }
        _.forEach(planets(), function (planet) {
          pairs.push({ army: armyIndex, planet: planet });
        });
      });
      var pairCount = pairs.length;
      var next = function () {
        if (started !== scanStarted) {
          return;
        }
        var pair = pairs.shift();
        if (!pair) {
          lastPositions = _.omit(lastPositions, function (entry) {
            return now - entry.time > POSITION_TTL_MS;
          });
          warm = scanEpoch === epoch && backSteps === 0;
          scanFinished = Date.now();
          scanBusy = false;
          if (scanFinished - lastScanLog >= SCAN_LOG_MS) {
            lastScanLog = scanFinished;
            record({
              event: "scan",
              ms: scanFinished - started,
              units: scanUnits,
              queried: scanQueries,
              pairs: pairCount,
            });
          }
          return;
        }
        scanPair(pair, next);
      };
      next();
    };

    // Shot selection

    var zone = function (shot) {
      return (
        shot.planet +
        ":" +
        _.map(shot.location, function (value) {
          return Math.round(value / ZONE_SIZE);
        }).join(":")
      );
    };

    var sameSubject = function (a, b) {
      return (
        a.planet === b.planet &&
        (_.intersection(a.anchors, b.anchors).length > 0 ||
          distance(a.location, b.location) <
            Math.max(MERGE_DISTANCE, a.radius, b.radius))
      );
    };

    var emptyKey = function (shot) {
      return shot.battle ? "battle:" + zone(shot) : shot.key;
    };

    var candidates = function (now) {
      var live = [];
      var worlds = _.map(planets(), "id");
      _.forEach(shots, function (shot, key) {
        var age = now - shot.time;
        if (age > shot.ttl || !_.includes(worlds, shot.planet)) {
          delete shots[key];
          return;
        }
        if (empty[emptyKey(shot)] > now) {
          return;
        }
        var freshness =
          age < shot.ttl / 2
            ? 1
            : 1 - (0.6 * (age - shot.ttl / 2)) / (shot.ttl / 2);
        var tired = (fatigue[zone(shot)] || 0) / FATIGUE_SECONDS;
        var value =
          (shot.score * freshness) / (1 + (shot.critical ? tired / 3 : tired));
        var planetFactor =
          current && shot.planet !== current.planet ? PLANET_SWITCH_FACTOR : 1;
        live.push(
          _.assign({}, shot, {
            value: value * planetFactor,
            rank: value,
            floor: shot.radius,
          })
        );
      });

      live = _.sortBy(live, "value").reverse();
      var merged = [];
      _.forEach(live, function (shot) {
        var host = _.find(merged, function (other) {
          return sameSubject(other, shot);
        });
        if (!host) {
          shot.bonus = 0;
          shot.rankBonus = 0;
          shot.reach = shot.radius * MERGE_GROW_LIMIT;
          merged.push(shot);
          return;
        }
        var bonus = Math.min(MERGE_CAP - host.bonus, shot.value * MERGE_SHARE);
        var rankBonus = Math.min(
          MERGE_CAP - host.rankBonus,
          shot.rank * MERGE_SHARE
        );
        host.bonus += bonus;
        host.value += bonus;
        host.rankBonus += rankBonus;
        host.rank += rankBonus;
        if (shot.value >= host.value * MERGE_GROW_SHARE) {
          host.radius = clamp(
            distance(host.location, shot.location) + shot.radius * 0.5,
            host.radius,
            host.reach
          );
        }
        host.critical = host.critical || shot.critical;
      });
      return _.sortBy(merged, "value").reverse();
    };

    // Camera

    var direct = function (action) {
      var focused = api.Holodeck.focused;
      if (focused !== model.holodeck) {
        model.holodeck.focus();
      }
      directing = true;
      try {
        action();
      } finally {
        directing = false;
      }
      if (focused && focused !== model.holodeck) {
        focused.focus();
      }
    };

    var viewWidth = function (shot) {
      return clamp(
        shot.radius * VIEW_WIDTH_PER_RADIUS,
        MIN_VIEW_WIDTH,
        MAX_VIEW_WIDTH
      );
    };

    var measureWidth = function () {
      var width = window.innerWidth;
      var height = window.innerHeight;
      return model.holodeck
        .raycastTerrain([
          [width / 2, height / 2],
          [width * 0.375, height / 2],
          [width * 0.625, height / 2],
        ])
        .then(function (hits) {
          var centre = hits && hits[0] && hits[0].pos;
          if (!centre) {
            return null;
          }
          var sides = _.compact([
            hits[1] && hits[1].pos && distance(centre, hits[1].pos),
            hits[2] && hits[2].pos && distance(centre, hits[2].pos),
          ]);
          return sides.length ? (_.sum(sides) / sides.length) * 8 : null;
        });
    };

    var zoomGoal = function (width, wanted) {
      if (width < wanted * ZOOM_OUT_BELOW) {
        return wanted;
      }
      var home = Math.max(wanted, HOME_VIEW_WIDTH);
      if (width > wanted * ZOOM_IN_ABOVE && width > home / ZOOM_OUT_BELOW) {
        return home;
      }
      return null;
    };

    var frame = function (wanted, token, check, previous, goal) {
      if (token !== cameraToken) {
        return;
      }
      if (check >= ZOOM_CHECKS) {
        record({ event: "zoom", fit: false, wanted: Math.round(wanted) });
        return;
      }
      measureWidth().then(function (width) {
        if (token !== cameraToken) {
          return;
        }
        var steady =
          width &&
          previous &&
          Math.abs(Math.log(width / previous)) < ZOOM_STEADY;
        if (steady) {
          goal = goal || zoomGoal(width, wanted);
          var error = goal ? Math.log(width / goal) : 0;
          if (Math.abs(error) < ZOOM_TOLERANCE) {
            record({
              event: "zoom",
              fit: true,
              wanted: Math.round(wanted),
              width: Math.round(width),
              checks: check,
              changed: !!goal,
            });
            return;
          }
          var size = clamp(
            Math.pow(Math.abs(error) / ZOOM_GAIN, 1 / ZOOM_POWER),
            0.3,
            ZOOM_MAX_STEP
          );
          direct(function () {
            api.camera.zoom(error > 0 ? size : -size);
          });
          width = null;
        }
        setTimeout(function () {
          frame(wanted, token, check + 1, width, goal);
        }, ZOOM_CHECK_MS);
      });
    };

    var fit = function (wanted) {
      framedWidth = wanted;
      cameraToken += 1;
      var token = cameraToken;
      setTimeout(function () {
        frame(wanted, token, 0, null, null);
      }, ZOOM_SETTLE_MS);
    };

    var inOrbit = function (shot) {
      var planet = _.find(planets(), "id", shot.planet);
      return (
        !!planet &&
        distance(shot.location, [0, 0, 0]) > planet.radius * ORBIT_ALTITUDE
      );
    };

    var lookAt = function (shot, cut) {
      var focus = api.camera.getFocus(model.holodeck.id);
      var samePlanet = focus.planetId() === shot.planet;
      var wanted = viewWidth(shot);
      var target = {
        planet_id: shot.planet,
        location: {
          x: shot.location[0],
          y: shot.location[1],
          z: shot.location[2],
        },
      };
      var orbit = inOrbit(shot);
      if (orbit) {
        target.zoom = "orbital";
      } else if (
        cut &&
        (!samePlanet || focus.zoomLevel() === "celestial" || !framedWidth)
      ) {
        target.zoom = wanted <= SURFACE_VIEW_WIDTH ? "surface" : "air";
      } else {
        target.zoom = "current";
      }
      direct(function () {
        api.camera.lookAt(target, samePlanet);
      });
      aimed = shot.location;
      if (orbit) {
        cameraToken += 1;
        framedWidth = 0;
        return;
      }

      if (cut || Math.abs(Math.log(wanted / framedWidth)) > 0.35) {
        fit(wanted);
      }
    };

    var share = function (count) {
      return aim.all ? Math.round((100 * count) / aim.all) : null;
    };

    var leave = function (now) {
      var left = {
        kind: current.key.split(":")[0],
        seconds: Math.round((now - currentSince) / 1000),
        seen: share(aim.seen),
        nearby: share(aim.nearby),
        lost: !!current.lost,
        engine: engaged,
      };
      aim = { seen: 0, nearby: 0, all: 0 };
      return left;
    };

    var tally = function (now) {
      var reach = (current.radius * VIEW_WIDTH_PER_RADIUS) / 2;
      _.forEach(damage, function (point) {
        if (point.time <= lastTally) {
          return;
        }
        var weight = point.metal + 1;
        var away =
          point.planet === current.planet
            ? distance(point.location, current.location)
            : Infinity;
        aim.all += weight;
        aim.seen += away <= reach ? weight : 0;
        aim.nearby += away <= NEARBY_DISTANCE ? weight : 0;
      });
      lastTally = now;
    };

    var show = function (shot, now) {
      record({
        event: "shot",
        kind: shot.key.split(":")[0],
        label: shot.label,
        value: Math.round(shot.value),
        planet: shot.planet,
        radius: Math.round(shot.radius),
        orbit: inOrbit(shot),
        left: current ? leave(now) : null,
      });
      current = shot;
      currentSince = now;
      lastFollow = now;
      lastTrack = now;
      subject(shot.label);
      disengage();
      engaged = false;
      lookAt(shot, true);
      engage(shot, now);
    };

    var locate = function (shot, done) {
      if (_.isEmpty(shot.anchors)) {
        done(true);
        return;
      }
      var anchors = shot.anchors;
      worldView.getUnitState(anchors).then(function (states) {
        if (_.isEmpty(shot.anchors)) {
          done(true);
          return;
        }
        var alive = [];
        _.forEach(states, function (state, index) {
          if (state && state.pos) {
            alive.push({ id: anchors[index], position: state.pos });
          }
        });
        var near = shot.battle
          ? _.filter(alive, function (unit) {
              return distance(unit.position, shot.origin) <= ANCHOR_REACH;
            })
          : alive;
        if (near.length) {
          var positions = _.map(near, "position");
          var centre = centroid(positions);
          shot.location = centre;
          shot.radius = clamp(
            spread(positions, centre) + ANCHOR_PAD,
            Math.max(shot.floor, shot.radius),
            Math.max(shot.floor, MAX_TRACK_RADIUS)
          );
          shot.core = _.map(
            _.sortBy(near, function (unit) {
              return distance(unit.position, centre);
            }).slice(0, CORE_LIMIT),
            "id"
          );
        } else if (alive.length) {
          shot.location = shot.origin;
          shot.radius = shot.floor;
          shot.core = [];
        }
        done(alive.length > 0);
      });
    };

    var disengage = function () {
      if (followed) {
        direct(function () {
          api.camera.track(false);
        });
        aimed = [0, 0, 0];
      }
      followed = null;
    };

    var following = function () {
      return !!followed && model.holodeck.cameraTracking();
    };

    var engage = function (shot, now) {
      nextEngage = now + ENGAGE_MS;
      if (_.isEmpty(shot.core) || inOrbit(shot)) {
        return;
      }
      if (model.hasSelection()) {
        disengage();
        return;
      }
      var anchors = shot.core;
      api.select.unitsById(anchors).then(function (selected) {
        if (!selected) {
          nextEngage = Date.now() + ENGAGE_RETRY_MS;
          return;
        }
        if (shot === current) {
          direct(function () {
            api.camera.track(true);
          });
          followed = anchors;
          engaged = true;
        }
        api.select.empty();
      });
    };

    var reframe = function (shot) {
      if (following()) {
        if (
          framedWidth > 0 &&
          Math.abs(Math.log(viewWidth(shot) / framedWidth)) > 0.35
        ) {
          fit(viewWidth(shot));
        }
        return;
      }
      var moved =
        distance(shot.location, aimed) > viewWidth(shot) * TRACK_SLACK;
      var resized =
        framedWidth > 0 &&
        Math.abs(Math.log(viewWidth(shot) / framedWidth)) > 0.35;
      if (moved || resized) {
        lookAt(shot, false);
      }
    };

    var track = function (now) {
      var shot = current;
      lastTrack = now;
      locate(shot, function (found) {
        if (shot !== current) {
          return;
        }
        shot.lost = !found;
        if (found) {
          reframe(shot);
          if (
            Date.now() >= nextEngage &&
            (!following() ||
              _.intersection(followed, shot.core).length < followed.length / 2)
          ) {
            engage(shot, Date.now());
          }
        } else {
          empty[emptyKey(shot)] = Date.now() + EMPTY_MS;
        }
      });
    };

    var cue = function (shot) {
      var born = epoch;
      cueing = Date.now();
      locate(shot, function (found) {
        var now = Date.now();
        cueing = 0;
        if (!found) {
          empty[emptyKey(shot)] = now + EMPTY_MS;
        } else if (born === epoch && active() && now >= holdUntil) {
          show(shot, now);
        }
      });
    };

    var follow = function (shot, now) {
      if (shot.planet !== current.planet) {
        cue(shot);
        return;
      }
      _.assign(
        current,
        _.pick(shot, [
          "key",
          "battle",
          "anchors",
          "origin",
          "floor",
          "value",
          "critical",
        ])
      );
      if (
        _.isEmpty(current.anchors) &&
        (followed || !_.isEmpty(current.core))
      ) {
        current.core = [];
        disengage();
        lastFollow = 0;
      }
      if (shot.label !== current.label) {
        current.label = shot.label;
        subject(shot.label);
      }
      var tracked = !_.isEmpty(current.anchors) && !current.lost;
      if (!tracked && now - lastFollow >= FOLLOW_MS) {
        current.location = shot.location;
        current.radius = Math.max(current.radius, shot.radius);
        lastFollow = now;
        reframe(current);
      }
    };

    // Picture in picture

    var pip = function () {
      return model.pips[0];
    };

    var pipUnclaimed = function () {
      return !model.pipMirrorMode() && !model.pipAlertMode();
    };

    var pipFree = function () {
      return pipEnabled() && model.pips.length > 0 && pipUnclaimed();
    };

    var pipOn = function () {
      return pipFree() && model.showPips();
    };

    var openPip = function () {
      if (!pipFree()) {
        return;
      }
      pipArmed = true;
      if (!model.showPips()) {
        model.showPips(true);
        pipOpened = true;
        pipOpenedAt = Date.now();
        pipFramed = null;
      }
    };

    var cancelCue = function () {
      deckPending = null;
      deckCueing = 0;
      deckToken += 1;
    };

    var dropDeck = function () {
      cancelCue();
      deck = null;
      pipFramed = null;
    };

    var pipManual = function () {
      pipHoldUntil = Date.now() + MANUAL_HOLD_MS;
      pipOpened = false;
      dropDeck();
    };

    var closePip = function () {
      dropDeck();
      pipArmed = false;
      if (pipOpened && pipUnclaimed()) {
        model.showPips(false);
      }
      pipOpened = false;
    };

    var inPip = function (action) {
      var focused = api.Holodeck.focused;
      pip().focus();
      directing = true;
      try {
        action();
      } finally {
        directing = false;
      }
      if (focused && focused !== pip()) {
        focused.focus();
      }
    };

    var aimPip = function (shot, cut) {
      var orbit = inOrbit(shot);
      var reframe = !orbit && pipFramed !== shot.planet;
      var zoom = "current";
      if (orbit) {
        zoom = "orbital";
      } else if (reframe) {
        zoom = "air";
      }
      var target = {
        planet_id: shot.planet,
        location: {
          x: shot.location[0],
          y: shot.location[1],
          z: shot.location[2],
        },
        zoom: zoom,
      };
      inPip(function () {
        if (cut) {
          api.camera.track(false);
        }
        api.camera.lookAt(target, !cut);
        if (reframe) {
          api.camera.zoom(-PIP_ZOOM_OUT);
        }
      });
      pipFramed = orbit ? null : shot.planet;
      deckAimed = shot.location;
    };

    var cueDeck = function (shot, now) {
      deckCueing = now;
      deckToken += 1;
      deckPending = shot;
      var token = deckToken;
      var key = emptyKey(shot);
      locate(shot, function (found) {
        if (token !== deckToken) {
          return;
        }
        deckCueing = 0;
        deckPending = null;
        if (!found) {
          empty[emptyKey(shot)] = Date.now() + EMPTY_MS;
          return;
        }
        if (!pipOn() || !active() || !current || Date.now() < holdUntil) {
          return;
        }
        if (sameSubject(shot, current)) {
          deckSkip[key] = Date.now() + EMPTY_MS;
          return;
        }
        deck = shot;
        deckSince = Date.now();
        lastDeckTrack = deckSince;
        aimPip(shot, true);
        record({
          event: "pip",
          kind: shot.key.split(":")[0],
          label: shot.label,
          value: Math.round(shot.rank),
        });
      });
    };

    var trackDeck = function (now) {
      var shot = deck;
      lastDeckTrack = now;
      locate(shot, function (found) {
        if (shot !== deck) {
          return;
        }
        if (!found) {
          dropDeck();
        } else if (distance(shot.location, deckAimed) > PIP_SLACK) {
          aimPip(shot, false);
        }
      });
    };

    var updateDeck = function (ranked, now, cut) {
      if (!pipOn()) {
        dropDeck();
        return;
      }
      if (cut && deckPending && sameSubject(deckPending, cut)) {
        cancelCue();
      }
      deckSkip = _.omit(deckSkip, function (until) {
        return until <= now;
      });
      if (
        now < pipHoldUntil ||
        now - pipOpenedAt < PIP_SETTLE_MS ||
        now - deckCueing < CUE_TIMEOUT_MS
      ) {
        return;
      }
      var others = _.sortBy(
        _.filter(ranked, function (shot) {
          return (
            !sameSubject(shot, current) &&
            !(cut && sameSubject(shot, cut)) &&
            (deckSkip[emptyKey(shot)] || 0) <= now
          );
        }),
        "rank"
      ).reverse();
      var top = others[0];
      var same =
        deck &&
        _.find(others, function (shot) {
          return sameSubject(shot, deck);
        });
      if (!same) {
        dropDeck();
        if (top) {
          cueDeck(top, now);
        }
        return;
      }
      _.assign(
        deck,
        _.pick(same, [
          "key",
          "battle",
          "anchors",
          "origin",
          "floor",
          "value",
          "rank",
          "critical",
          "label",
        ])
      );
      if (_.isEmpty(deck.anchors)) {
        deck.location = same.location;
        deck.radius = same.radius;
      }
      if (
        top !== same &&
        now - deckSince >= PIP_DWELL_MS &&
        top.rank > same.rank * PIP_SWITCH_RATIO
      ) {
        cueDeck(top, now);
      } else if (now - lastDeckTrack >= PIP_TRACK_MS) {
        trackDeck(now);
      }
    };

    var release = function (reason) {
      record({ event: "release", reason: reason, left: leave(Date.now()) });
      disengage();
      closePip();
      current = null;
      cameraToken += 1;
      framedWidth = 0;
      subject(reason);
    };

    var advance = function (ranked, best, now) {
      var same = _.find(ranked, function (shot) {
        return sameSubject(shot, current);
      });
      if (same === best) {
        follow(best, now);
        return null;
      }

      var dwell = now - currentSince;
      var currentValue = same && !current.lost ? same.value : 0;
      var gone = current.lost && dwell >= INTERRUPT_DWELL_MS;
      var interrupt =
        best.critical &&
        dwell >= INTERRUPT_DWELL_MS &&
        best.value > currentValue * INTERRUPT_RATIO;
      var better =
        dwell >= MIN_DWELL_MS && best.value > currentValue * SWITCH_RATIO;
      var variety =
        dwell >= MAX_DWELL_MS && best.value > currentValue * VARIETY_RATIO;

      if (interrupt || better || variety || gone) {
        cue(best);
        return best;
      }
      if (same) {
        follow(same, now);
      }
      return null;
    };

    var tick = function () {
      var now = Date.now();
      var elapsedSeconds = (now - lastTick) / 1000;
      lastTick = now;

      _.forEach(fatigue, function (seconds, key) {
        var decayed =
          seconds * Math.pow(0.5, elapsedSeconds / FATIGUE_HALF_LIFE_S);
        if (decayed < 0.5) {
          delete fatigue[key];
        } else {
          fatigue[key] = decayed;
        }
      });

      if (!active()) {
        if (current) {
          release("");
        }
        return;
      }

      if (now - scanStarted >= SCAN_MS) {
        scan();
      }
      scoreCombats(now);

      if (now < holdUntil) {
        if (current) {
          release("Paused while you control the camera");
        }
        return;
      }

      if (now - cueing < CUE_TIMEOUT_MS) {
        return;
      }
      empty = _.omit(empty, function (until) {
        return until <= now;
      });

      var ranked = candidates(now);
      var best = ranked[0];
      if (!current) {
        if (best) {
          cue(best);
        }
        return;
      }
      if (now - lastTrack >= TRACK_MS) {
        track(now);
      }
      if (!pipArmed) {
        openPip();
      }
      if (!best) {
        updateDeck(ranked, now, null);
        return;
      }
      fatigue[zone(current)] = (fatigue[zone(current)] || 0) + elapsedSeconds;
      if (logging) {
        tally(now);
      }
      updateDeck(ranked, now, advance(ranked, best, now));
    };

    // Wiring

    var state = ko.computed(function () {
      return {
        available: model.isSpectator() && !model.gameOver(),
        enabled: enabled(),
        subject: subject(),
        pip: pipEnabled(),
      };
    });
    state.subscribe(function (value) {
      if (api.panels.options_bar) {
        api.panels.options_bar.message("autocam.state", value);
      }
    });

    handlers["autocam.query_state"] = function () {
      return state();
    };
    handlers["autocam.toggle"] = function () {
      enabled(!enabled());
      localStorage.setItem(STORAGE_KEY, enabled() ? "true" : "false");
      holdUntil = 0;
      pipHoldUntil = 0;
    };
    handlers["autocam.pip"] = function () {
      pipEnabled(!pipEnabled());
      localStorage.setItem(PIP_KEY, pipEnabled() ? "true" : "false");
      pipHoldUntil = 0;
      closePip();
    };
    handlers["autocam.events"] = function (payload) {
      if (!active()) {
        return;
      }
      _.forEach(payload.damage, onDamage);
      _.forEach(payload.alerts, onAlert);
    };

    var manual = function () {
      holdUntil = Date.now() + MANUAL_HOLD_MS;
    };
    document.addEventListener("mousedown", manual, true);
    document.addEventListener("wheel", manual, true);
    document.addEventListener("keydown", manual, true);

    _.forEach(CAMERA_COMMANDS, function (name) {
      var stock = api.camera[name];
      api.camera[name] = function () {
        if (!directing && api.Holodeck.focused === model.holodeck) {
          manual();
        } else if (!directing && api.Holodeck.focused === pip()) {
          pipManual();
        }
        return stock.apply(this, arguments);
      };
    });

    var stockSwap = api.camera.swapCamera;
    api.camera.swapCamera = function () {
      manual();
      pipManual();
      return stockSwap.apply(this, arguments);
    };
    var stockCopyToPip = model.copyToPip;
    model.copyToPip = function () {
      pipManual();
      return stockCopyToPip.apply(this, arguments);
    };
    model.showPips.subscribe(function (shown) {
      if (!shown) {
        pipOpened = false;
      }
    });

    var stockTime = handlers.time;
    handlers.time = function (payload) {
      if (payload && payload.view === 0) {
        simTime = payload.end_time;
        if (model.viewReplay()) {
          watchTime(payload.current_time);
        }
      }
      if (stockTime) {
        return stockTime.apply(this, arguments);
      }
    };

    var stockMovement = handlers.camera_movement;
    handlers.camera_movement = function (report) {
      if (report && report.isGrabbed) {
        manual();
      }
      if (stockMovement) {
        return stockMovement.apply(this, arguments);
      }
    };

    setInterval(function () {
      try {
        tick();
      } catch (e) {
        console.error("Auto Spectator Camera: " + (e.stack || e.message || e));
      }
    }, TICK_MS);
  } catch (e) {
    console.error("Auto Spectator Camera: " + (e.stack || e.message || e));
  }
})();
