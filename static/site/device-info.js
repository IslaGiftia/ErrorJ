(function () {
  "use strict";

  var cached = null;
  var pending = null;

  function cleanModel(value) {
    return String(value || "")
      .replace(/\s+Build\/.*$/i, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
  }

  function modelFromUserAgent(userAgent) {
    var text = String(userAgent || "");
    var patterns = [
      /Android[^;)]*;\s*([^;()]+?)\s+Build\//i,
      /Android[^;)]*;\s*([^;()]+?)\s*[;)]/i,
    ];
    for (var i = 0; i < patterns.length; i += 1) {
      var match = text.match(patterns[i]);
      if (!match) continue;
      var model = cleanModel(match[1]);
      if (model && !/^(android|unknown|mobile|k|web)$/i.test(model)) {
        return model;
      }
    }
    return "";
  }

  function collect() {
    if (cached) return Promise.resolve(cached);
    if (pending) return pending;
    var userAgent = navigator.userAgent || "";
    var hinted = navigator.userAgentData;
    if (hinted && typeof hinted.getHighEntropyValues === "function") {
      pending = hinted
        .getHighEntropyValues(["model"])
        .then(function (values) {
          var model = cleanModel(values && values.model);
          if (model) {
            cached = { device_model: model };
            return cached;
          }
          cached = { device_model: modelFromUserAgent(userAgent) };
          return cached;
        })
        .catch(function () {
          cached = { device_model: modelFromUserAgent(userAgent) };
          return cached;
        });
      return pending;
    }
    cached = { device_model: modelFromUserAgent(userAgent) };
    return Promise.resolve(cached);
  }

  window.ErrorDeviceInfo = { collect: collect };
})();
