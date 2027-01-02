(function () {
  "use strict";

  var mapEl = document.getElementById("map");
  if (!mapEl || typeof L === "undefined") return;

  function $(id) {
    return document.getElementById(id);
  }

  var mapPhotoLimit = { max_count: 9, max_file_bytes: 8 * 1024 * 1024 };

  function mapPhotoLabel() {
    return window.ErrorUploadLimits
      ? window.ErrorUploadLimits.label(mapPhotoLimit.max_file_bytes)
      : "8MB";
  }

  function applyUploadLimits() {
    if (!window.ErrorUploadLimits) return;
    var limits = window.ErrorUploadLimits.get("map_photo");
    mapPhotoLimit.max_count = Number(limits.max_count) || mapPhotoLimit.max_count;
    mapPhotoLimit.max_file_bytes =
      Number(limits.max_file_bytes) || mapPhotoLimit.max_file_bytes;
    var hint = $("placePhotoHint");
    if (hint) {
      hint.textContent =
        "最多 " + mapPhotoLimit.max_count + " 张，单张不超过 " +
        mapPhotoLabel() + "，保存后上传。";
    }
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function lum(hex) {
    var n = parseInt(String(hex || "#0969da").replace("#", ""), 16);
    if (isNaN(n)) return 1;
    var rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  }

  // ---------- WGS84 / GCJ02 / BD09 ----------
  var Geo = (function () {
    var PI = Math.PI;
    var A = 6378245.0;
    var EE = 0.00669342162296594323;
    var X_PI = (PI * 3000.0) / 180.0;

    function outOfChina(lat, lng) {
      return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
    }

    function transformLat(x, y) {
      var ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
      ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
      ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
      ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
      return ret;
    }

    function transformLng(x, y) {
      var ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
      ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
      ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
      ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
      return ret;
    }

    function wgs84ToGcj02(lat, lng) {
      if (outOfChina(lat, lng)) return [lat, lng];
      var dLat = transformLat(lng - 105.0, lat - 35.0);
      var dLng = transformLng(lng - 105.0, lat - 35.0);
      var radLat = (lat / 180.0) * PI;
      var magic = Math.sin(radLat);
      magic = 1 - EE * magic * magic;
      var sqrtMagic = Math.sqrt(magic);
      dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
      dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
      return [lat + dLat, lng + dLng];
    }

    function gcj02ToWgs84(lat, lng) {
      if (outOfChina(lat, lng)) return [lat, lng];
      var wLat = lat;
      var wLng = lng;
      for (var i = 0; i < 3; i++) {
        var converted = wgs84ToGcj02(wLat, wLng);
        wLat += lat - converted[0];
        wLng += lng - converted[1];
      }
      return [wLat, wLng];
    }

    function gcj02ToBd09(lat, lng) {
      var z = Math.sqrt(lng * lng + lat * lat) + 0.00002 * Math.sin(lat * X_PI);
      var theta = Math.atan2(lat, lng) + 0.000003 * Math.cos(lng * X_PI);
      return [z * Math.sin(theta) + 0.006, z * Math.cos(theta) + 0.0065];
    }

    function bd09ToGcj02(lat, lng) {
      var x = lng - 0.0065;
      var y = lat - 0.006;
      var z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * X_PI);
      var theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * X_PI);
      return [z * Math.sin(theta), z * Math.cos(theta)];
    }

    return {
      toGcj: wgs84ToGcj02,
      fromGcj: gcj02ToWgs84,
      gcjToBd: gcj02ToBd09,
      bdToWgs: function (lat, lng) {
        var gcj = bd09ToGcj02(lat, lng);
        return gcj02ToWgs84(gcj[0], gcj[1]);
      }
    };
  })();

  var POI_STORAGE_KEY = "errorMapMerchantPois";

  function savedPoiEnabled() {
    try {
      return localStorage.getItem(POI_STORAGE_KEY) === "1";
    } catch (err) {
      return false;
    }
  }

  // ---------- state ----------
  var state = {
    categories: [],
    places: [],
    canManage: false,
    canAdd: false,
    canFilterOwner: false,
    myUserId: "",
    signedIn: false,
    categoryFilter: null,
    // 分类树里哪些节点是展开的（默认全折叠，只露一级分类）
    expandedKeys: new Set(),
    expandedTops: new Set(),
    keyword: "",
    ownerFilter: "",
    markers: {},
    gcj: false,
    placing: false,
    editingId: null,
    activeId: null,
    status: "",
    rating: 0,
    photoFiles: [],
    photoUrls: [],
    searchOpen: false,
    searchBusy: false,
    searchResults: [],
    searchPick: null,
    poiEnabled: savedPoiEnabled(),
    poiBusy: false,
    poiResults: [],
    poiLastKey: "",
    poiTimer: null,
    poiErrorShown: false
  };

  var VIEW_KEY = "errorMapView";

  function loadSavedView() {
    try {
      var raw = localStorage.getItem(VIEW_KEY);
      if (!raw) return null;
      var view = JSON.parse(raw);
      if (typeof view.lat === "number" && typeof view.lng === "number") {
        return { lat: view.lat, lng: view.lng, zoom: Number(view.zoom) || 12 };
      }
    } catch (err) {}
    return null;
  }

  var isHomePreview = /(?:^|[?&])home_preview=1(?:&|$)/.test(location.search);

  function saveView() {
    if (isHomePreview) return;
    var center = dataLatLng(map.getCenter().lat, map.getCenter().lng);
    try {
      localStorage.setItem(
        VIEW_KEY,
        JSON.stringify({ lat: center[0], lng: center[1], zoom: map.getZoom() })
      );
    } catch (err) {}
  }

  function displayLatLng(lat, lng) {
    return state.gcj ? Geo.toGcj(lat, lng) : [lat, lng];
  }

  function dataLatLng(lat, lng) {
    return state.gcj ? Geo.fromGcj(lat, lng) : [lat, lng];
  }

  // ---------- tile layers ----------
  var OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

  function amapUrl(style, subdomains) {
    return (
      "https://web" +
      (style === 6 ? "st" : "rd") +
      "0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=" +
      style +
      "&x={x}&y={y}&z={z}"
    );
  }

  var BASE_LAYERS = {
    amap: {
      name: "高德矢量",
      tag: "浅色",
      dot: "#f0e2c3",
      gcj: true,
      zoomCap: 20,
      layer: L.tileLayer(amapUrl(8), {
        subdomains: "1234",
        minZoom: 3,
        maxZoom: 20,
        maxNativeZoom: 18,
        attribution: "&copy; 高德地图"
      })
    },
    amapSat: {
      name: "高德卫星",
      tag: "卫星",
      dot: "#4f7a52",
      gcj: true,
      zoomCap: 20,
      layer: L.tileLayer(amapUrl(6), {
        subdomains: "1234",
        minZoom: 3,
        maxZoom: 20,
        maxNativeZoom: 18,
        attribution: "&copy; 高德地图"
      })
    },
    osm: {
      name: "OSM 标准",
      tag: "浅色",
      dot: "#cfe3c8",
      gcj: false,
      zoomCap: 19,
      layer: L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: OSM_ATTR
      })
    },
    esriDark: {
      name: "Esri 深色",
      tag: "英文",
      dot: "#3d4147",
      gcj: false,
      zoomCap: 16,
      layer: L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 16, attribution: "&copy; Esri" }
      )
    },
    esriSat: {
      name: "Esri 卫星",
      tag: "卫星",
      dot: "#3f5f3f",
      gcj: false,
      zoomCap: 18,
      layer: L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { maxZoom: 18, attribution: "&copy; Esri" }
      )
    }
  };

  var savedView = loadSavedView();
  function isDarkTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark";
  }

  var BASE_STORAGE_PREFIX = "errorMapBase:";
  function themeKey() {
    return isDarkTheme() ? "dark" : "light";
  }
  function savedBaseForTheme() {
    if (isHomePreview) {
      return isDarkTheme() ? "esriDark" : "amap";
    }
    try {
      var id = localStorage.getItem(BASE_STORAGE_PREFIX + themeKey());
      if (id && BASE_LAYERS[id]) return id;
    } catch (err) {}
    return "amap";
  }

  var map = L.map(mapEl, {
    zoomControl: false,
    minZoom: 3,
    maxZoom: 20,
    worldCopyJump: true,
    preferCanvas: true
  });
  var activeBaseId = savedBaseForTheme();
  state.gcj = BASE_LAYERS[activeBaseId].gcj;
  var initialCenter = savedView
    ? displayLatLng(savedView.lat, savedView.lng)
    : displayLatLng(34.3416, 108.9398);
  map.setView(initialCenter, savedView ? savedView.zoom : 12);

  BASE_LAYERS[activeBaseId].layer.addTo(map);
  // 缩放 +/− 与比例尺控件已移除（用户不需要；地图本身仍能滚轮缩放、双指捏合）
  var darkRefLayer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 16, attribution: "&copy; Esri" }
  );
  var merchantLayer = L.layerGroup();
  if (state.poiEnabled) merchantLayer.addTo(map);

  var BASE_ORDER = ["amap", "amapSat", "esriDark", "esriSat", "osm"];
  var basePanel = $("mapBasePanel");
  var baseBtn = $("mapBaseBtn");

  function renderBasePanel() {
    if (!basePanel) return;
    basePanel.innerHTML = BASE_ORDER.filter(function (id) {
      return Boolean(BASE_LAYERS[id]);
    })
      .map(function (id) {
        var base = BASE_LAYERS[id];
        return (
          '<button type="button" role="menuitem" class="mp-base-item' +
          (id === activeBaseId ? " is-on" : "") +
          '" data-base="' +
          id +
          '"><span class="mp-base-dot" style="--dot:' +
          base.dot +
          '"></span><span class="mp-base-name">' +
          esc(base.name) +
          '</span><span class="mp-base-tag">' +
          esc(base.tag) +
          "</span></button>"
        );
      })
      .join("");
  }

  function openBasePanel(open) {
    if (!basePanel) return;
    basePanel.hidden = !open;
    if (baseBtn) baseBtn.classList.toggle("is-on", Boolean(open));
  }

  function applyBaseLayer(id, options) {
    if (!BASE_LAYERS[id]) return;
    var opts = options || {};
    var prevGcj = Boolean(state.gcj);
    var nextGcj = Boolean(BASE_LAYERS[id].gcj);
    var wgsCenter = null;
    if (prevGcj !== nextGcj) {
      var curCenter = map.getCenter();
      wgsCenter = dataLatLng(curCenter.lat, curCenter.lng);
    }
    if (id !== activeBaseId) {
      map.removeLayer(BASE_LAYERS[activeBaseId].layer);
      activeBaseId = id;
      map.addLayer(BASE_LAYERS[id].layer);
    }
    state.gcj = nextGcj;
    var cap = BASE_LAYERS[id].zoomCap || 19;
    map.setMaxZoom(cap);
    var targetZoom = Math.min(map.getZoom(), cap);
    if (wgsCenter) {
      map.setView(displayLatLng(wgsCenter[0], wgsCenter[1]), targetZoom, {
        animate: false
      });
    } else if (map.getZoom() > cap) {
      map.setZoom(cap);
    }
    if (id === "esriDark") {
      if (!map.hasLayer(darkRefLayer)) darkRefLayer.addTo(map);
    } else if (map.hasLayer(darkRefLayer)) {
      map.removeLayer(darkRefLayer);
    }
    mapEl.classList.toggle("is-darkmap", id === "esriDark");
    mapEl.classList.toggle(
      "is-darkmap-amap",
      isDarkTheme() && id === "amap"
    );
    if (opts.remember && !isHomePreview) {
      try {
        localStorage.setItem(BASE_STORAGE_PREFIX + themeKey(), id);
      } catch (err) {}
    }
    renderBasePanel();
    renderMarkers();
    scheduleMerchantPois(0, true);
  }

  if (window.MutationObserver) {
    new MutationObserver(function () {
      applyBaseLayer(savedBaseForTheme(), { remember: false });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  if (baseBtn) {
    baseBtn.addEventListener("click", function (event) {
      event.stopPropagation();
      openBasePanel(basePanel ? basePanel.hidden : false);
    });
  }
  if (basePanel) {
    basePanel.addEventListener("click", function (event) {
      var item = event.target.closest("[data-base]");
      if (!item) return;
      applyBaseLayer(item.getAttribute("data-base"), { remember: true });
      openBasePanel(false);
    });
  }
  document.addEventListener("click", function (event) {
    if (!basePanel || basePanel.hidden) return;
    if (event.target.closest("#mapBasePanel") || event.target.closest("#mapBaseBtn")) return;
    openBasePanel(false);
  });
  applyBaseLayer(activeBaseId, { remember: false });

  var cluster = L.markerClusterGroup({
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    disableClusteringAtZoom: 17,
    maxClusterRadius: 46,
    iconCreateFunction: function (group) {
      var count = group.getChildCount();
      var size = count >= 100 ? 48 : count >= 20 ? 42 : 36;
      return L.divIcon({
        className: "mp-cluster",
        html: '<span class="mp-cluster-inner">' + count + "</span>",
        iconSize: L.point(size, size)
      });
    }
  });
  map.addLayer(cluster);

  map.on("moveend zoomend", function () {
    saveView();
    scheduleMerchantPois(450);
  });

  // ---------- api ----------
  function api(path, options) {
    var opts = options || {};
    opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    return fetch(path, opts).then(function (response) {
      return response
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          if (!response.ok) throw new Error(data.error || "请求失败（" + response.status + "）");
          return data;
        });
    });
  }

  var toastEl = $("mapToast");
  var toastTimer = null;
  // 桌面端操作卡片里没权限的按钮统一给这一句，措辞保持一致
  var NO_PERMISSION_TIP = "请向管理员申请权限";

  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.hidden = true;
    }, 2600);
  }

  function merchantColor(type) {
    var value = String(type || "");
    if (value.indexOf("餐饮") >= 0 || value.charAt(0) === "0" && value.charAt(1) === "5") {
      return "#dc6b4d";
    }
    if (value.indexOf("购物") >= 0) return "#d89a31";
    if (value.indexOf("住宿") >= 0 || value.indexOf("酒店") >= 0) return "#527ac8";
    if (value.indexOf("风景") >= 0 || value.indexOf("景点") >= 0) return "#4d9671";
    return "#0969da";
  }

  function merchantRadius() {
    var zoom = map.getZoom();
    if (zoom >= 16) return 700;
    if (zoom >= 15) return 1000;
    if (zoom >= 14) return 1600;
    return 3000;
  }

  function clearMerchantPois() {
    merchantLayer.clearLayers();
    state.poiResults = [];
    state.poiLastKey = "";
  }

  function renderMerchantPois(pois) {
    merchantLayer.clearLayers();
    state.poiResults = pois || [];
    var compact = map.getZoom() < 15;
    state.poiResults.forEach(function (poi, index) {
      var lat = Number(poi.lat);
      var lng = Number(poi.lng);
      if (!isFinite(lat) || !isFinite(lng)) return;
      var point = state.gcj ? [lat, lng] : Geo.fromGcj(lat, lng);
      var color = merchantColor(poi.type);
      var icon = L.divIcon({
        className: "mp-merchant-marker",
        html:
          '<span class="mp-merchant-label' +
          (compact ? " is-compact" : "") +
          '" style="--merchant-color:' +
          color +
          '"><span class="mp-merchant-dot"></span><span class="mp-merchant-name">' +
          esc(poi.name) +
          "</span></span>",
        iconSize: compact ? [14, 14] : [180, 24],
        iconAnchor: compact ? [7, 7] : [7, 12]
      });
      var marker = L.marker(point, {
        icon: icon,
        riseOnHover: true,
        keyboard: false
      });
      var type = String(poi.type || "").split(";").filter(Boolean).slice(-1)[0] || "商户";
      var popup =
        '<div class="mp-merchant-popup"><strong>' +
        esc(poi.name) +
        "</strong><span>" +
        esc(type) +
        (poi.distance == null ? "" : " · " + Number(poi.distance) + " 米") +
        "</span>" +
        (poi.address ? "<p>" + esc(poi.address) + "</p>" : "") +
        (state.canAdd
          ? '<button type="button" class="mp-merchant-add" data-merchant-add="' +
            index +
            '">添加为足迹</button>'
          : "") +
        "</div>";
      marker.bindPopup(popup, { autoPan: false, maxWidth: 260 });
      merchantLayer.addLayer(marker);
    });
  }

  function loadMerchantPois(force) {
    if (!state.poiEnabled || map.getZoom() < 13) {
      clearMerchantPois();
      return;
    }
    var center = dataLatLng(map.getCenter().lat, map.getCenter().lng);
    var gcj = Geo.toGcj(center[0], center[1]);
    var radius = merchantRadius();
    var key = [
      gcj[0].toFixed(4),
      gcj[1].toFixed(4),
      map.getZoom(),
      radius
    ].join(":");
    if (!force && key === state.poiLastKey) return;
    state.poiLastKey = key;
    state.poiBusy = true;
    api(
      "/api/map/poi-around?lat=" +
        encodeURIComponent(gcj[0]) +
        "&lng=" +
        encodeURIComponent(gcj[1]) +
        "&radius=" +
        radius
    )
      .then(function (data) {
        if (state.poiLastKey !== key) return;
        renderMerchantPois((data && data.pois) || []);
      })
      .catch(function (err) {
        if (state.poiLastKey !== key) return;
        clearMerchantPois();
        if (String(err.message || "").indexOf("高德 Key") >= 0) {
          state.poiEnabled = false;
          try {
            localStorage.setItem(POI_STORAGE_KEY, "0");
          } catch (storageError) {}
          syncPoiButton();
        }
        if (!state.poiErrorShown) {
          state.poiErrorShown = true;
          toast(err.message || "周边商户加载失败");
        }
      })
      .then(function () {
        state.poiBusy = false;
      });
  }

  function scheduleMerchantPois(delay, force) {
    clearTimeout(state.poiTimer);
    state.poiTimer = setTimeout(function () {
      state.poiTimer = null;
      loadMerchantPois(Boolean(force));
    }, Math.max(0, Number(delay) || 0));
  }

  function syncPoiButton() {
    var button = $("mapPoiBtn");
    if (!button) return;
    button.classList.toggle("is-on", state.poiEnabled);
    button.setAttribute("aria-pressed", state.poiEnabled ? "true" : "false");
  }

  function addMerchantPoi(index) {
    if (!state.canAdd) {
      toast(NO_PERMISSION_TIP);
      return;
    }
    var poi = state.poiResults[index];
    if (!poi) return;
    var wgs = Geo.fromGcj(Number(poi.lat), Number(poi.lng));
    map.closePopup();
    openPlaceModal(null, wgs, {
      name: poi.name || "",
      address: poi.address || ""
    });
  }

  function notifyDockRefresh() {
    try {
      localStorage.setItem("errorMapDockRefresh", String(Date.now()));
    } catch (err) {}
  }

  function categoryById(id) {
    for (var i = 0; i < state.categories.length; i++) {
      if (state.categories[i].id === id) return state.categories[i];
    }
    return null;
  }

  function topCategories() {
    return state.categories.filter(function (cat) {
      return !cat.parent_id;
    });
  }

  function childCategories(parentId) {
    return state.categories.filter(function (cat) {
      return cat.parent_id === parentId;
    });
  }

  function categoryPath(cat) {
    if (!cat) return "";
    if (cat.parent_id) {
      var parent = categoryById(cat.parent_id);
      return (parent ? parent.name + " / " : "") + cat.name;
    }
    return cat.name;
  }

  function placeById(id) {
    for (var i = 0; i < state.places.length; i++) {
      if (state.places[i].id === id) return state.places[i];
    }
    return null;
  }

  function placeColor(place) {
    var cat = categoryById(place.category_id);
    return cat && cat.color ? cat.color : "#0969da";
  }

  function placeGlyph(place) {
    var cat = categoryById(place.category_id);
    return cat && cat.glyph ? cat.glyph : "·";
  }

  // ---------- rendering ----------
  function visiblePlaces() {
    var keyword = state.keyword.trim().toLowerCase();
    var categoryScope = state.categoryFilter
      ? categorySubtreeIds(state.categoryFilter)
      : null;
    return state.places.filter(function (place) {
      if (state.ownerFilter !== "" && String(place.created_by) !== state.ownerFilter) {
        return false;
      }
      if (categoryScope) {
        // 选中某一级分类 = 这一级 + 它的所有下级
        if (categoryScope.indexOf(place.category_id) < 0) return false;
      }
      if (!keyword) return true;
      var haystack = [
        place.name,
        place.subtitle,
        place.address,
        place.note,
        place.signature,
        place.tags,
        place.category_name
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.indexOf(keyword) >= 0;
    });
  }

  function renderList() {
    var box = $("mapList");
    var countEl = $("mapCount");
    if (!box) return;
    var places = visiblePlaces();
    if (countEl) {
      countEl.textContent =
        state.places.length + " 个标记 · " + state.categories.length + " 个分类";
    }
    if (!places.length) {
      box.innerHTML = '<p class="mp-empty">没有符合条件的标记。</p>';
      return;
    }
    var html = "";
    places.slice(0, 400).forEach(function (place) {
      var desc = place.address || place.note || place.subtitle || "";
      html +=
        '<button type="button" class="mp-item' +
        (state.activeId === place.id ? " is-active" : "") +
        '" data-focus-id="' +
        place.id +
        '" data-place="' +
        place.id +
        '">' +
        '<span class="mp-item-dot" style="--dot-color:' +
        esc(placeColor(place)) +
        '">' +
        esc(placeGlyph(place)) +
        "</span>" +
        '<span class="mp-item-body">' +
        '<span class="mp-item-title"><span>' +
        esc(place.name) +
        "</span>" +
        (place.subtitle ? '<span class="mp-item-sub">' + esc(place.subtitle) + "</span>" : "") +
        "</span>" +
        '<span class="mp-item-desc">' +
        esc(desc) +
        "</span></span></button>";
    });
    box.innerHTML = html;
    // 从更新日志点「新增足迹」跳进来时，把这条标记的卡片高亮起来
    if (window.ErrorFocus) window.ErrorFocus.apply();
  }

  var ownerGroups = [];

  function ownerLabel(key) {
    // 普通账户不能挑别人，按钮就两态：全部 / 只看自己添加的
    if (!state.canFilterOwner) return key ? "只看我添加的" : "全部标记";
    if (!key) return "全部添加者";
    var hit = null;
    ownerGroups.forEach(function (item) {
      if (String(item.key) === String(key)) hit = item;
    });
    return hit ? hit.name + "（" + hit.count + "）" : "全部添加者";
  }

  function syncOwnerLabel() {
    var label = ownerLabel(state.ownerFilter);
    var button = $("mapOwnerBtn");
    if (!button) return;
    button.setAttribute("data-tip", "添加者");
    button.setAttribute("aria-label", "添加者筛选：" + label);
    button.classList.toggle("has-filter", Boolean(state.ownerFilter));
    button.classList.toggle("is-active", Boolean(state.ownerFilter));
  }

  /*
   * 统一左下角锚定功能面板栈控制器：
   * 「分类 / 添加者 / 导入 / 分类管理 / 检索」五大面板全部从底部胶囊正上方
   * 以同一套出入场动效互斥展开，并同步驱动 21st.dev 胶囊按钮的弹簧文字展开。
   */
  var activeDockPanel = null;

  var DOCK_PANEL_MAP = {
    cat: { panelId: "mapCatPop", btnId: "mapCatBtn" },
    owner: { panelId: "mapOwnerPop", btnId: "mapOwnerBtn" },
    import: { panelId: "mapImportPanel", btnId: "mapImportBtn" },
    cats: { panelId: "mapCatsPanel", btnId: "mapCatsBtn" },
    search: { panelId: "mapSidebar", btnId: "mapActionsToggle" }
  };

  /*
   * 21st.dev BottomNavBar 1:1 物理弹簧引擎：
   * width 严格按 stiffness=350, damping=32, mass=1 实时积分（支持快速切换打断无缝衔接速度），
   * 与 CSS 中 opacity / margin-left 的 190ms 过渡协同，彻底消除 max-width 空转与过冲乱跳。
   */
  var NAV_SPRING_STIFFNESS = 350;
  var NAV_SPRING_DAMPING = 32;
  var NAV_SPRING_MASS = 1;
  var NAV_SPRING_SUBSTEP = 1 / 240;
  var navSpringEntries = [];
  var navSpringRaf = 0;
  var navSpringLastTs = 0;
  var navSpringBooted = false;

  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function ensureNavSpringEntry(btn) {
    for (var i = 0; i < navSpringEntries.length; i += 1) {
      if (navSpringEntries[i].btn === btn) return navSpringEntries[i];
    }
    var wrap = btn ? btn.querySelector(".mp-nav-label-wrap") : null;
    var label = wrap ? wrap.querySelector(".mp-nav-label") : null;
    if (!wrap || !label) return null;
    var entry = {
      btn: btn,
      wrap: wrap,
      label: label,
      x: 0,
      v: 0,
      target: 0,
      active: false
    };
    navSpringEntries.push(entry);
    return entry;
  }

  function measureNavLabelWidth(entry) {
    var rangeWidth = 0;
    try {
      var range = document.createRange();
      range.selectNodeContents(entry.label);
      rangeWidth = range.getBoundingClientRect().width || 0;
    } catch (err) {}
    var natural =
      Math.ceil(
        Math.max(
          entry.label.scrollWidth || 0,
          entry.label.getBoundingClientRect().width || 0,
          rangeWidth
        )
      ) + 2;
    var actions = $("mapActions");
    if (actions) {
      var navStyle = window.getComputedStyle(actions);
      var padX =
        (parseFloat(navStyle.paddingLeft) || 0) +
        (parseFloat(navStyle.paddingRight) || 0);
      var gap = parseFloat(navStyle.columnGap || navStyle.gap) || 4;
      var innerW = actions.clientWidth - padX;
      var btns = actions.querySelectorAll(".mp-nav-btn");
      var btnCount = btns.length || 6;
      var btnStyle = window.getComputedStyle(entry.btn);
      var btnPadX =
        (parseFloat(btnStyle.paddingLeft) || 0) +
        (parseFloat(btnStyle.paddingRight) || 0);
      var iconEl = entry.btn.querySelector("svg");
      var iconW = iconEl ? iconEl.getBoundingClientRect().width : 20;
      var collapsedBtnW = Math.max(
        parseFloat(btnStyle.minWidth) || 0,
        Math.ceil(btnPadX + iconW)
      );
      var marginLeft = window.matchMedia("(max-width: 400px)").matches ? 6 : 8;
      var maxAllowed = Math.floor(
        innerW - btnCount * collapsedBtnW - (btnCount - 1) * gap - marginLeft
      );
      if (maxAllowed > 24) {
        return Math.min(natural, maxAllowed);
      }
    }
    return natural;
  }

  function stepNavSprings(now) {
    navSpringRaf = 0;
    var dt = navSpringLastTs
      ? Math.min((now - navSpringLastTs) / 1000, 0.05)
      : 1 / 60;
    navSpringLastTs = now;
    var anyActive = false;

    for (var i = 0; i < navSpringEntries.length; i += 1) {
      var st = navSpringEntries[i];
      if (!st.active) continue;
      var remaining = dt;
      while (remaining > 0) {
        var h = Math.min(remaining, NAV_SPRING_SUBSTEP);
        var force =
          -NAV_SPRING_STIFFNESS * (st.x - st.target) -
          NAV_SPRING_DAMPING * st.v;
        st.v += (force / NAV_SPRING_MASS) * h;
        st.x += st.v * h;
        remaining -= h;
      }
      if (Math.abs(st.x - st.target) < 0.08 && Math.abs(st.v) < 0.4) {
        st.x = st.target;
        st.v = 0;
        st.active = false;
      } else {
        anyActive = true;
      }
      var rendered = st.x < 0 ? 0 : st.x;
      st.wrap.style.width = rendered.toFixed(2) + "px";
    }

    if (anyActive) {
      navSpringRaf = window.requestAnimationFrame(stepNavSprings);
    } else {
      navSpringLastTs = 0;
    }
  }

  function driveNavButtonSpring(btn, expanded, immediate) {
    var entry = ensureNavSpringEntry(btn);
    if (!entry) return;
    var nextTarget = expanded ? measureNavLabelWidth(entry) : 0;
    if (immediate || !navSpringBooted || prefersReducedMotion()) {
      entry.x = nextTarget;
      entry.v = 0;
      entry.target = nextTarget;
      entry.active = false;
      entry.wrap.style.width = nextTarget + "px";
      return;
    }
    if (
      Math.abs(entry.target - nextTarget) > 0.05 ||
      Math.abs(entry.x - nextTarget) > 0.08
    ) {
      entry.target = nextTarget;
      entry.active = true;
      if (!navSpringRaf) {
        navSpringLastTs = 0;
        navSpringRaf = window.requestAnimationFrame(stepNavSprings);
      }
    }
  }

  function syncDockNavButtons(immediate) {
    Object.keys(DOCK_PANEL_MAP).forEach(function (key) {
      var entry = DOCK_PANEL_MAP[key];
      var btn = $(entry.btnId);
      if (!btn) return;
      var active = activeDockPanel === key;
      btn.classList.toggle("is-expanded", active);
      btn.setAttribute("aria-expanded", active ? "true" : "false");
      driveNavButtonSpring(btn, active, immediate);
    });
    var addBtnEl = $("mapAddBtn");
    if (addBtnEl) {
      var placing = Boolean(state.placing);
      addBtnEl.classList.toggle("is-expanded", placing);
      addBtnEl.setAttribute("aria-pressed", placing ? "true" : "false");
      driveNavButtonSpring(addBtnEl, placing, immediate);
    }
    navSpringBooted = true;
    var toggleBtn = $("mapActionsToggle");
    if (toggleBtn) {
      var searchOpen = activeDockPanel === "search";
      var toggleLabel = searchOpen ? "收起检索区" : "展开检索区";
      toggleBtn.setAttribute("aria-label", toggleLabel);
      toggleBtn.setAttribute("data-tip", searchOpen ? "收起检索" : "检索");
    }
  }

  function syncPopTools() {
    var app = $("mapApp");
    if (!app) return;
    var narrow = isNarrowMap();
    var anyOpen = Boolean(activeDockPanel);
    app.classList.toggle("is-pop-open", anyOpen && narrow);
    app.classList.toggle("is-panel-open", activeDockPanel === "search" && narrow);
  }

  function setActiveDockPanel(key) {
    var next = key && DOCK_PANEL_MAP[key] ? key : null;
    if (next && state.placing) {
      stopPlacing();
    }
    if (next) {
      openBasePanel(false);
      if (isNarrowMap()) setMapSearchOpen(false);
    }
    activeDockPanel = next;
    Object.keys(DOCK_PANEL_MAP).forEach(function (k) {
      var panel = $(DOCK_PANEL_MAP[k].panelId);
      if (!panel) return;
      var isOpen = k === activeDockPanel;
      panel.classList.toggle("is-open", isOpen);
      panel.setAttribute("aria-hidden", isOpen ? "false" : "true");
      if ("inert" in panel) panel.inert = !isOpen;
    });
    var app = $("mapApp");
    if (app) {
      app.classList.toggle("is-sidebar-collapsed", activeDockPanel !== "search");
    }
    syncDockNavButtons();
    syncPopTools();
  }

  function setOwnerPopOpen(open) {
    if (open) setActiveDockPanel("owner");
    else if (activeDockPanel === "owner") setActiveDockPanel(null);
  }

  function closeOwnerPicker() {
    setOwnerPopOpen(false);
  }

  /* ---------- 分类筛选浮层（和添加者同一套外壳，内部是多级分类树） ---------- */

  // 某一级分类 + 它的所有下级（最多再往下两级，够覆盖「一级 > 二级 > 三级」）
  function categorySubtreeIds(rootId) {
    var ids = [rootId];
    var frontier = [rootId];
    var guard = 0;
    while (frontier.length && guard < 4) {
      var next = [];
      state.categories.forEach(function (cat) {
        if (frontier.indexOf(cat.parent_id) >= 0) {
          ids.push(cat.id);
          next.push(cat.id);
        }
      });
      frontier = next;
      guard += 1;
    }
    return ids;
  }

  function categoryLabel(cat) {
    if (!cat) return "全部分类";
    var names = [cat.name];
    var node = cat;
    var guard = 0;
    while (node && node.parent_id && guard < 2) {
      node = categoryById(node.parent_id);
      if (!node) break;
      names.unshift(node.name);
      guard += 1;
    }
    return names.join(" / ");
  }

  /*
   * 分类选项行的公共组件：PC 分类筛选弹窗和手机端分类选择面板共用同一份
   * 结构与样式（.mp-owner-option.mp-cat-option：圆形色点 + 名称 + 选中高亮），
   * 保证两端视觉一致。opts：
   *   active     选中高亮（.is-active，主题色描边 + 主题色浅底）
   *   hasKids    有下级，行上带展开箭头
   *   expanded   展开态（配 hasKids）
   *   dataCat    行上的 data-cat；不传时用分类 id（「无分类」行传 ""）
   *   dotAll     没有分类色，用「全部分类」那种灰点占位
   *   label      文字，默认分类名
   *   meta       右侧小字，默认不显示
   *   extraAttrs 追加到按钮上的额外属性
   */
  function catOptionButtonHtml(cat, opts) {
    opts = opts || {};
    var hasKids = Boolean(opts.hasKids);
    var attrs =
      'data-cat="' + (opts.dataCat != null ? opts.dataCat : cat ? cat.id : "") + '"';
    if (hasKids) {
      attrs +=
        ' data-cat-parent="' +
        cat.id +
        '" aria-expanded="' +
        (opts.expanded ? "true" : "false") +
        '"';
    }
    if (opts.extraAttrs) attrs += opts.extraAttrs;
    var dot = opts.dotAll
      ? '<i class="mp-cat-dot is-all">·</i>'
      : '<i class="mp-cat-dot" style="--cat-color:' +
        esc(cat.color) +
        '">' +
        esc(cat.glyph || "·") +
        "</i>";
    return (
      '<button type="button" class="mp-owner-option mp-cat-option' +
      (opts.active ? " is-active" : "") +
      (hasKids ? " is-parent" : "") +
      '" ' +
      attrs +
      ">" +
      dot +
      "<span>" +
      esc(opts.label != null ? opts.label : cat.name) +
      "</span>" +
      (opts.meta != null ? "<em>" + esc(opts.meta) + "</em>" : "") +
      (hasKids ? '<i class="mp-cat-caret" aria-hidden="true"></i>' : "") +
      "</button>"
    );
  }

  /*
   * 分类树：默认只露一级，含下级的节点点一下展开 / 折叠（本身不参与筛选），
   * 叶子节点点一下才过滤。展开状态记在 state.expandedKeys 里，
   * 所以折叠 / 展开只动这一棵子树（隐藏 children 容器），不重建整棵树。
   */
  function categoryTreeHtml(list, depth, counts) {
    var html = "";
    list.forEach(function (cat) {
      var kids = childCategories(cat.id);
      var count = 0;
      categorySubtreeIds(cat.id).forEach(function (id) {
        count += counts[id] || 0;
      });
      var expanded = state.expandedKeys.has(cat.id);
      html +=
        '<div class="mp-cat-node" style="--cat-depth:' + depth + '">' +
        catOptionButtonHtml(cat, {
          active: state.categoryFilter === cat.id,
          hasKids: kids.length > 0,
          expanded: expanded,
          meta: count + " 个标记"
        });
      if (kids.length) {
        html +=
          '<div class="mp-cat-kids" data-kids="' +
          cat.id +
          '"' +
          (expanded ? "" : " hidden") +
          ">" +
          categoryTreeHtml(kids, depth + 1, counts) +
          "</div>";
      }
      html += "</div>";
    });
    return html;
  }

  function syncCatLabel() {
    var button = $("mapCatBtn");
    if (!button) return;
    var cat = state.categoryFilter ? categoryById(state.categoryFilter) : null;
    button.setAttribute("data-tip", "分类");
    button.setAttribute("aria-label", "分类筛选：" + categoryLabel(cat));
    button.classList.toggle("has-filter", Boolean(state.categoryFilter));
    button.classList.toggle("is-active", Boolean(state.categoryFilter));
  }

  function setCatPopOpen(open) {
    if (open) setActiveDockPanel("cat");
    else if (activeDockPanel === "cat") setActiveDockPanel(null);
  }

  function closeCatPicker() {
    setCatPopOpen(false);
  }

  function applyPopHeight() {}

  function renderCatFilter() {
    var box = $("mapCatPopList");
    if (!box) return;
    if (state.categoryFilter && !categoryById(state.categoryFilter)) {
      state.categoryFilter = null;
    }
    // 选中的若是下级分类，把它上面的层级一并展开，重新打开时能看到自己选的是哪一条
    var node = state.categoryFilter ? categoryById(state.categoryFilter) : null;
    var guard = 0;
    while (node && node.parent_id && guard < 3) {
      state.expandedKeys.add(node.parent_id);
      node = categoryById(node.parent_id);
      guard += 1;
    }
    var counts = {};
    state.places.forEach(function (place) {
      if (place.category_id) {
        counts[place.category_id] = (counts[place.category_id] || 0) + 1;
      }
    });
    var html = catOptionButtonHtml(null, {
      active: !state.categoryFilter,
      dataCat: "",
      dotAll: true,
      label: "全部分类",
      meta: state.places.length + " 个标记",
      extraAttrs: ' style="--cat-depth:0"'
    });
    html += categoryTreeHtml(topCategories(), 0, counts);
    box.innerHTML = html;
    applyPopHeight($("mapCatPop"));
    syncCatLabel();
  }

  function ownerOptionsHtml() {
    var current = String(state.ownerFilter || "");
    var html =
      '<button type="button" class="mp-owner-option' +
      (current ? "" : " is-active") +
      '" data-owner=""><span>全部添加者</span><em>' +
      state.places.length +
      " 个标记</em></button>";
    ownerGroups.forEach(function (item) {
      html +=
        '<button type="button" class="mp-owner-option' +
        (current === String(item.key) ? " is-active" : "") +
        '" data-owner="' +
        esc(item.key) +
        '"><span>' +
        esc(item.name) +
        "</span><em>" +
        item.count +
        " 个标记</em></button>";
    });
    return html;
  }

  function renderOwnerFilter() {
    var popList = $("mapOwnerPopList");
    if (!popList) return;
    var groups = {};
    state.places.forEach(function (place) {
      var key = String(place.created_by == null ? "" : place.created_by);
      if (!key) return;
      if (!groups[key]) {
        groups[key] = {
          key: key,
          name: place.created_by_name || "未知用户",
          count: 0
        };
      }
      groups[key].count += 1;
    });
    ownerGroups = Object.keys(groups)
      .map(function (key) {
        return groups[key];
      })
      .sort(function (a, b) {
        return String(a.name).localeCompare(String(b.name), "zh-CN");
      });
    if (state.ownerFilter && !groups[state.ownerFilter]) {
      state.ownerFilter = "";
    }
    syncOwnerLabel();
    var html = ownerOptionsHtml();
    popList.innerHTML = html;
  }

  function popupHtml(place) {
    var cat = categoryById(place.category_id);
    var color = placeColor(place);
    var gcj = Geo.toGcj(place.lat, place.lng);
    var tags = String(place.tags || "")
      .split(",")
      .map(function (tag) {
        return tag.trim();
      })
      .filter(Boolean);
    var html = '<div class="mp-popup">';
    html +=
      '<div class="mp-popup-head"><span class="mp-popup-badge" style="--popup-color:' +
      esc(color) +
      '">' +
      esc(cat ? cat.glyph || "·" : "·") +
      "</span><span><span class=\"mp-popup-title\">" +
      esc(place.name) +
      "</span>" +
      (place.subtitle ? '<div class="mp-popup-sub">' + esc(place.subtitle) + "</div>" : "") +
      "</span></div>";
    var flags = "";
    if (place.status === "wish" || place.status === "visited") {
      flags +=
        '<span class="mp-status is-' +
        place.status +
        '">' +
        (place.status === "wish" ? "想去" : "去过") +
        "</span>";
    }
    var rating = Number(place.rating) || 0;
    if (rating > 0) {
      var stars = "";
      for (var s = 1; s <= 5; s++) {
        stars += "<span" + (s <= rating ? "" : ' class="off"') + ">★</span>";
      }
      flags += '<span class="mp-popup-stars" title="推荐度 ' + rating + ' / 5">' + stars + "</span>";
    }
    if (flags) html += '<div class="mp-popup-flags">' + flags + "</div>";
    if (cat) html += '<p class="mp-popup-meta">分类：' + esc(categoryPath(cat)) + "</p>";
    if (place.address) html += '<p class="mp-popup-meta">地址：' + esc(place.address) + "</p>";
    if (place.signature) html += '<p class="mp-popup-sign">招牌：' + esc(place.signature) + "</p>";
    if (place.note) html += '<div class="mp-popup-note">' + esc(place.note) + "</div>";
    if (tags.length) {
      html +=
        '<div class="mp-popup-tags">' +
        tags
          .map(function (tag) {
            return "<span>" + esc(tag) + "</span>";
          })
          .join("") +
        "</div>";
    }
    var photos = place.photos || [];
    if (photos.length) {
      html += '<div class="mp-popup-photos">';
      photos.slice(0, 4).forEach(function (photo) {
        html +=
          '<a href="' +
          esc(photo.url) +
          '" target="_blank" rel="noopener" title="' +
          esc(photo.original_name || "照片") +
          '"><img src="' +
          esc(photo.url) +
          '" alt="" loading="lazy"></a>';
      });
      if (photos.length > 4) {
        html +=
          '<a class="mp-photo-more" href="' +
          esc(photos[4].url) +
          '" target="_blank" rel="noopener">+' +
          (photos.length - 4) +
          "</a>";
      }
      html += "</div>";
    }
    // 只保留高德导航
    var nav =
      '<a class="mp-link-btn mp-edit-btn" target="_blank" rel="noopener" href="https://uri.amap.com/marker?position=' +
      gcj[1].toFixed(6) +
      "," +
      gcj[0].toFixed(6) +
      "&name=" +
      encodeURIComponent(place.name) +
      '">导航</a>';
    html += '<div class="mp-popup-foot">';
    if (place.created_by_name) {
      html +=
        '<p class="mp-popup-by">添加者：' + esc(place.created_by_name) + "</p>";
    }
    html += "</div>";
    html += '<div class="mp-popup-actions">';
    html += nav;
    if (place.can_edit) {
      html +=
        '<button type="button" class="mp-link-btn mp-edit-btn" data-mp-action="edit" data-mp-id="' +
        place.id +
        '">编辑</button>';
      html +=
        '<button type="button" class="mp-link-btn mp-edit-btn is-danger" data-mp-action="delete" data-hold-confirm title="长按删除" data-mp-id="' +
        place.id +
        '">删除</button>';
    }
    html += "</div></div>";
    return html;
  }

  function handlePopupAction(actionEl) {
    var place = placeById(Number(actionEl.getAttribute("data-mp-id")));
    if (!place) return;
    if (actionEl.getAttribute("data-mp-action") === "edit") openPlaceModal(place);
    else deletePlace(place);
  }

  function stopPopupMapEvent(event) {
    event.stopPropagation();
  }

  function makeMarker(place) {
    var color = placeColor(place);
    var ink = lum(color) > 0.36 ? "#2b2d42" : "#ffffff";
    var icon = L.divIcon({
      className: "mp-marker" + (place.fresh ? " is-fresh" : ""),
      html:
        '<span class="mp-pin" style="--pin-color:' +
        esc(color) +
        ";--pin-ink:" +
        ink +
        '"><span class="mp-pin-head">' +
        esc(placeGlyph(place)) +
        '</span><span class="mp-pin-tail"></span></span>',
      iconSize: [32, 42],
      iconAnchor: [16, 40],
      popupAnchor: [0, -40]
    });
    var marker = L.marker(displayLatLng(place.lat, place.lng), {
      icon: icon,
      draggable: Boolean(place.can_edit),
      riseOnHover: true,
      title: place.name
    });
    marker.bindPopup(popupHtml(place), {
      maxWidth: 320,
      minWidth: 230,
      autoPan: false
    });
    marker.on("popupopen", function () {
      state.activeId = place.id;
      renderList();
      var popupEl = marker.getPopup() && marker.getPopup().getElement();
      if (popupEl) {
        Array.prototype.forEach.call(
          popupEl.querySelectorAll("[data-mp-action]"),
          function (btn) {
            if (btn.getAttribute("data-popup-map-guard") === "1") return;
            btn.setAttribute("data-popup-map-guard", "1");
            // Leaflet 只挡 click，不挡 pointer / touch；长按删除必须止在地图之前。
            [
              "pointerdown",
              "pointerup",
              "pointercancel",
              "mousedown",
              "mouseup",
              "touchstart",
              "touchend",
              "touchcancel",
            ].forEach(function (type) {
              btn.addEventListener(
                type,
                stopPopupMapEvent,
                type.indexOf("touch") === 0
                  ? { capture: true, passive: true }
                  : true
              );
            });
          }
        );
      }
      if (place.fresh) {
        place.fresh = false;
        var iconEl = marker.getElement();
        if (iconEl) iconEl.classList.remove("is-fresh");
        api("/api/map/seen", {
          method: "POST",
          body: JSON.stringify({ notify_targets: [place.id] })
        })
          .then(function () {
            notifyDockRefresh();
          })
          .catch(function () {});
      }
    });
    marker.on("dragend", function () {
      var latlng = marker.getLatLng();
      var wgs = dataLatLng(latlng.lat, latlng.lng);
      var nextLat = Number(wgs[0].toFixed(6));
      var nextLng = Number(wgs[1].toFixed(6));
      if (nextLat === Number(place.lat) && nextLng === Number(place.lng)) {
        return;
      }
      askConfirm(
        "更新标记位置？",
        "把「" + place.name + "」移动到新位置？确认后会保存到地图数据里。",
        "保存位置",
        function () {
          api("/api/map/places/" + place.id, {
            method: "PATCH",
            body: JSON.stringify({ lat: nextLat, lng: nextLng })
          })
            .then(function () {
              place.lat = nextLat;
              place.lng = nextLng;
              notifyDockRefresh();
              toast("位置已更新");
            })
            .catch(function (err) {
              toast(err.message);
              marker.setLatLng(displayLatLng(place.lat, place.lng));
            });
        },
        {
          danger: false,
          onCancel: function () {
            marker.setLatLng(displayLatLng(place.lat, place.lng));
          }
        }
      );
    });
    return marker;
  }

  function renderMarkers() {
    if (!cluster) return;
    cluster.clearLayers();
    state.markers = {};
    visiblePlaces().forEach(function (place) {
      var marker = makeMarker(place);
      state.markers[place.id] = marker;
      cluster.addLayer(marker);
    });
  }

  function renderAll() {
    renderCatFilter();
    renderList();
    renderMarkers();
  }

  function fitAll() {
    var places = visiblePlaces();
    if (!places.length) {
      toast("没有可显示的标记");
      return;
    }
    var points = places.map(function (place) {
      return displayLatLng(place.lat, place.lng);
    });
    map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: 16 });
  }

  function focusPlace(place) {
    var marker = state.markers[place.id];
    var target = displayLatLng(place.lat, place.lng);
    state.activeId = place.id;
    renderList();
    if (marker && cluster.hasLayer(marker)) {
      cluster.zoomToShowLayer(marker, function () {
        marker.openPopup();
      });
    } else {
      map.setView(target, Math.max(map.getZoom(), 16));
    }
  }

  // ---------- data ----------
  function loadData(fitIfEmpty) {
    return api("/api/map", { method: "GET" }).then(function (data) {
      state.categories = data.categories || [];
      state.places = data.places || [];
      if (data.signed_in) {
        // 登录账号的「已看到标记」记在服务端，换浏览器、换设备都一致
        api("/api/map/seen", {
          method: "POST",
          body: JSON.stringify({
            notify_targets: data.notify_targets || []
          })
        }).catch(function () {});
      } else {
        var maxPlaceId = 0;
        state.places.forEach(function (place) {
          maxPlaceId = Math.max(maxPlaceId, Number(place.id) || 0);
        });
        try {
          localStorage.setItem("errorMapSeenPlaceId", String(maxPlaceId));
        } catch (err) {}
      }
      state.canManage = Boolean(data.can_manage);
      state.canAdd = Boolean(data.can_add);
      state.signedIn = Boolean(data.signed_in);
      state.canImport = Boolean(data.can_import);
      state.canManageCategories = Boolean(data.can_manage_categories);
      state.canFilterOwner = Boolean(data.can_filter_owner);
      state.myUserId = data.user_id == null ? "" : String(data.user_id);
      syncOwnerLabel();
      syncMapActions();
      var categoryIds = {};
      state.categories.forEach(function (cat) {
        categoryIds[cat.id] = cat;
      });
      if (state.categoryFilter && !categoryIds[state.categoryFilter]) {
        state.categoryFilter = null;
      }
      state.expandedTops.forEach(function (id) {
        var cat = categoryIds[id];
        if (!cat || cat.parent_id) state.expandedTops.delete(id);
      });
      renderOwnerFilter();
      renderAll();
      if (fitIfEmpty && !savedView && state.places.length) fitAll();
    });
  }

  // ---------- modals ----------
  var modalCloseTimers = {};

  function openModal(id) {
    var el = $(id);
    if (!el) return;
    if (modalCloseTimers[id]) {
      clearTimeout(modalCloseTimers[id]);
      delete modalCloseTimers[id];
    }
    el.classList.remove("is-closing");
    el.hidden = false;
  }

  function closeModal(id) {
    var el = $(id);
    if (!el || el.hidden) return;
    var reduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      el.classList.remove("is-closing");
      el.hidden = true;
      return;
    }
    el.classList.add("is-closing");
    if (modalCloseTimers[id]) clearTimeout(modalCloseTimers[id]);
    modalCloseTimers[id] = setTimeout(function () {
      delete modalCloseTimers[id];
      el.classList.remove("is-closing");
      el.hidden = true;
    }, 140);
  }

  var confirmAction = null;
  var confirmCancelAction = null;
  function askConfirm(title, text, okText, onOk, options) {
    var opts = options || {};
    confirmAction = onOk;
    confirmCancelAction = opts.onCancel || null;
    $("mapConfirmTitle").textContent = title;
    $("mapConfirmText").textContent = text;
    var okButton = $("mapConfirmOk");
    okButton.textContent = okText || "确定";
    okButton.toggleAttribute("data-hold-confirm", opts.danger === true);
    if (opts.danger === true) okButton.title = "长按确认";
    else okButton.removeAttribute("title");
    okButton.classList.toggle("mp-btn-danger", opts.danger === true);
    okButton.classList.toggle("mp-btn-primary", opts.danger !== true);
    openModal("mapConfirmModal");
  }

  function resolveConfirm(ok) {
    var action = ok ? confirmAction : null;
    var cancelAction = ok ? null : confirmCancelAction;
    confirmAction = null;
    confirmCancelAction = null;
    closeModal("mapConfirmModal");
    if (action) {
      action();
    } else if (cancelAction) {
      cancelAction();
    }
  }

  function fillSubSelect(topId, selectedSubId) {
    var select = $("placeCategorySub");
    if (!select) return;
    if (!topId) {
      select.innerHTML = '<option value="">未分类</option>';
      select.disabled = true;
      return;
    }
    select.disabled = false;
    var html = '<option value="">不指定（直接用一级分类）</option>';
    childCategories(topId).forEach(function (cat) {
      html +=
        '<option value="' +
        cat.id +
        '"' +
        (cat.id === selectedSubId ? " selected" : "") +
        ">" +
        esc(cat.name) +
        "</option>";
    });
    select.innerHTML = html;
  }

  function fillCategorySelect(selectedId) {
    var topSelect = $("placeCategoryTop");
    if (!topSelect) return;
    var selected = selectedId ? categoryById(selectedId) : null;
    var topId = selected ? selected.parent_id || selected.id : null;
    var subId = selected && selected.parent_id ? selected.id : null;
    var html = '<option value="">按文件里的分类</option>';
    topCategories().forEach(function (cat) {
      var children = childCategories(cat.id).length;
      html +=
        '<option value="' +
        cat.id +
        '"' +
        (cat.id === topId ? " selected" : "") +
        ">" +
        esc(cat.name) +
        (children ? "（" + children + " 个子类）" : "") +
        "</option>";
    });
    topSelect.innerHTML = html;
    fillSubSelect(topId, subId);
    syncCatTriggers();
  }

  function placeFormCategoryId() {
    var sub = $("placeCategorySub");
    var top = $("placeCategoryTop");
    if (sub && !sub.disabled && sub.value) return Number(sub.value);
    if (top && top.value) return Number(top.value);
    return null;
  }

  /* ---------- 移动端分类选择面板 ---------- */
  /*
   * PC 上「一级分类 / 二级分类」就是表单里的原生 <select>，位置和交互都不动；
   * 手机上换成点一下从底部滑出的面板，行直接复用 PC 分类筛选弹窗的
   * catOptionButtonHtml（.mp-owner-option.mp-cat-option + 圆形色点 + 选中高亮）。
   * 面板只负责改 <select> 的值、复刻原生 select 的联动，数据绑定逻辑完全一致。
   */
  var catPick = { field: "top" };

  function catPickTitle(field) {
    return field === "sub" ? "选择二级分类" : "选择一级分类";
  }

  function renderCatPick() {
    var list = $("mapCatPickList");
    var title = $("mapCatPickTitle");
    if (!list) return;
    var field = catPick.field;
    if (title) title.textContent = catPickTitle(field);
    var current;
    var html = "";
    if (field === "sub") {
      var topSelect = $("placeCategoryTop");
      var topId = topSelect && topSelect.value ? Number(topSelect.value) : null;
      if (!topId) {
        list.innerHTML = '<p class="mp-catpick-hint">请先选择一级分类。</p>';
        return;
      }
      current = $("placeCategorySub") ? $("placeCategorySub").value : "";
      html += catOptionButtonHtml(null, {
        active: !current,
        dataCat: "",
        dotAll: true,
        label: "不指定（直接用一级分类）"
      });
      childCategories(topId).forEach(function (cat) {
        html += catOptionButtonHtml(cat, { active: String(cat.id) === current });
      });
    } else {
      current = $("placeCategoryTop") ? $("placeCategoryTop").value : "";
      html += catOptionButtonHtml(null, {
        active: !current,
        dataCat: "",
        dotAll: true,
        label: "按文件里的分类"
      });
      topCategories().forEach(function (cat) {
        var kids = childCategories(cat.id).length;
        html += catOptionButtonHtml(cat, {
          active: String(cat.id) === current,
          meta: kids ? kids + " 个子类" : null
        });
      });
    }
    list.innerHTML = html;
  }

  var catPickMotionFrame = 0;
  var catPickDrag = null;
  var catPickOffset = 0;

  function catPickReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function catPickCurrentOffset(sheet) {
    var transform = window.getComputedStyle(sheet).transform;
    if (!transform || transform === "none") return 0;
    try {
      return new DOMMatrixReadOnly(transform).m42 || 0;
    } catch (err) {
      var values = transform.match(/matrix(?:3d)?\(([^)]+)\)/);
      if (!values) return 0;
      var parts = values[1].split(",").map(Number);
      return values[0].indexOf("3d") >= 0 ? parts[13] || 0 : parts[5] || 0;
    }
  }

  function stopCatPickMotion() {
    if (catPickMotionFrame) {
      window.cancelAnimationFrame(catPickMotionFrame);
      catPickMotionFrame = 0;
    }
  }

  function applyCatPickOffset(offset) {
    var modal = $("mapCatPickModal");
    if (!modal) return;
    var sheet = modal.querySelector(".mp-catpick-sheet");
    var backdrop = modal.querySelector(".mp-catpick-backdrop");
    var height = Math.max(1, sheet ? sheet.offsetHeight : 1);
    catPickOffset = offset;
    if (sheet) {
      sheet.style.transform = "translateY(" + Math.round(offset * 10) / 10 + "px)";
    }
    if (backdrop) {
      var progress = Math.max(0, Math.min(1, offset / height));
      backdrop.style.opacity = String(1 - progress);
    }
  }

  function finishCatPickClose() {
    stopCatPickMotion();
    var modal = $("mapCatPickModal");
    if (!modal) return;
    var sheet = modal.querySelector(".mp-catpick-sheet");
    var backdrop = modal.querySelector(".mp-catpick-backdrop");
    modal.hidden = true;
    catPickOffset = 0;
    catPickDrag = null;
    if (sheet) {
      sheet.classList.remove("is-entering", "is-dragging");
      sheet.style.transform = "";
    }
    if (backdrop) backdrop.style.opacity = "";
  }

  function settleCatPick(target, velocity, closeAfter) {
    var modal = $("mapCatPickModal");
    if (!modal) return;
    var sheet = modal.querySelector(".mp-catpick-sheet");
    if (!sheet) return;
    stopCatPickMotion();
    if (catPickReducedMotion()) {
      if (closeAfter) finishCatPickClose();
      else applyCatPickOffset(0);
      return;
    }
    var from = catPickCurrentOffset(sheet);
    var current = from;
    var speed = Number(velocity) || 0;
    var response = 0.3;
    var stiffness = Math.pow((Math.PI * 2) / response, 2);
    var dampingRatio = closeAfter && Math.abs(speed) > 80 ? 0.84 : 1;
    var damping = 2 * dampingRatio * Math.sqrt(stiffness);
    var last = performance.now();
    var started = last;
    function frame(now) {
      var elapsed = Math.min(0.032, Math.max(0, (now - last) / 1000));
      last = now;
      var steps = 4;
      var step = elapsed / steps;
      for (var i = 0; i < steps; i++) {
        var acceleration = -stiffness * (current - target) - damping * speed;
        speed += acceleration * step;
        current += speed * step;
      }
      applyCatPickOffset(Math.min(current, sheet.offsetHeight * 1.08));
      var reachedClose =
        closeAfter && current >= sheet.offsetHeight - 1 && speed >= 0;
      var settledOpen =
        !closeAfter &&
        Math.abs(current - target) < 0.8 &&
        Math.abs(speed) < 18;
      if (reachedClose || settledOpen || now - started > 1100) {
        catPickMotionFrame = 0;
        if (closeAfter) finishCatPickClose();
        else applyCatPickOffset(0);
        return;
      }
      catPickMotionFrame = window.requestAnimationFrame(frame);
    }
    catPickMotionFrame = window.requestAnimationFrame(frame);
  }

  function releaseCatPickDrag(event) {
    if (!catPickDrag || event.pointerId !== catPickDrag.pointerId) return;
    var drag = catPickDrag;
    catPickDrag = null;
    var modal = $("mapCatPickModal");
    var sheet = modal && modal.querySelector(".mp-catpick-sheet");
    if (!sheet) return;
    sheet.classList.remove("is-dragging");
    if (sheet.hasPointerCapture && sheet.hasPointerCapture(event.pointerId)) {
      sheet.releasePointerCapture(event.pointerId);
    }
    var now = performance.now();
    var velocity = drag.velocity || 0;
    if (drag.samples.length >= 2) {
      var first = drag.samples[0];
      var last = drag.samples[drag.samples.length - 1];
      if (last.time > first.time) {
        velocity = (last.y - first.y) / (last.time - first.time);
      }
    }
    var height = sheet.offsetHeight || 1;
    var projected = catPickOffset + velocity * 1000 * 0.499;
    var shouldClose =
      velocity > 0.11 ||
      catPickOffset > height * 0.28 ||
      projected > height * 0.55;
    settleCatPick(shouldClose ? height : 0, velocity * 1000, shouldClose);
  }

  function moveCatPickDrag(event) {
    if (!catPickDrag || event.pointerId !== catPickDrag.pointerId) return;
    var dy = event.clientY - catPickDrag.startY;
    var raw = catPickDrag.startOffset + dy;
    if (raw < 0) raw *= 0.18;
    var modal = $("mapCatPickModal");
    var sheet = modal && modal.querySelector(".mp-catpick-sheet");
    var height = sheet ? sheet.offsetHeight : 1;
    raw = Math.min(raw, height * 1.08);
    applyCatPickOffset(raw);
    var now = performance.now();
    catPickDrag.samples.push({ y: raw, time: now });
    if (catPickDrag.samples.length > 6) catPickDrag.samples.shift();
    if (catPickDrag.samples.length >= 2) {
      var first = catPickDrag.samples[0];
      var last = catPickDrag.samples[catPickDrag.samples.length - 1];
      if (last.time > first.time) {
        catPickDrag.velocity = (last.y - first.y) / (last.time - first.time);
      }
    }
    event.preventDefault();
  }

  function startCatPickDrag(event) {
    if (catPickDrag) return;
    if (event.button !== undefined && event.button !== 0) return;
    if (catPickReducedMotion()) return;
    var target = event.target;
    if (target.closest("button, input, select, textarea")) return;
    if (!target.closest(".mp-catpick-grabber, .mp-catpick-head")) return;
    var modal = $("mapCatPickModal");
    var sheet = modal && modal.querySelector(".mp-catpick-sheet");
    if (!sheet || modal.hidden) return;
    stopCatPickMotion();
    var current = catPickCurrentOffset(sheet);
    sheet.classList.remove("is-entering");
    sheet.classList.add("is-dragging");
    applyCatPickOffset(current);
    catPickDrag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startOffset: current,
      samples: [{ y: current, time: performance.now() }],
      velocity: 0
    };
    if (sheet.setPointerCapture) sheet.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function bindCatPickDrag() {
    var modal = $("mapCatPickModal");
    var sheet = modal && modal.querySelector(".mp-catpick-sheet");
    if (!sheet) return;
    sheet.addEventListener("pointerdown", startCatPickDrag);
    sheet.addEventListener("pointermove", moveCatPickDrag);
    sheet.addEventListener("pointerup", releaseCatPickDrag);
    sheet.addEventListener("pointercancel", releaseCatPickDrag);
  }

  function openCatPick(field) {
    // 只在窄屏（和页面其它移动端逻辑同一档断点）用这套面板；PC 走原生 select
    if (!isNarrowMap()) return;
    catPick.field = field === "sub" ? "sub" : "top";
    renderCatPick();
    var modal = $("mapCatPickModal");
    if (!modal) return;
    var sheet = modal.querySelector(".mp-catpick-sheet");
    var backdrop = modal.querySelector(".mp-catpick-backdrop");
    stopCatPickMotion();
    catPickDrag = null;
    if (sheet) {
      sheet.classList.remove("is-entering", "is-dragging");
      sheet.style.transform = "";
    }
    if (backdrop) backdrop.style.opacity = "";
    modal.hidden = false;
    /*
     * 下一帧再加 .is-entering 启动进场动画：这一帧画的是「面板还在屏幕外」的状态，
     * 不会先闪一下最终位置（手机上点分类框时的那下闪屏就是这么来的）。
     */
    if (sheet) {
      window.requestAnimationFrame(function () {
        sheet.classList.add("is-entering");
      });
    }
  }

  function closeCatPick() {
    var modal = $("mapCatPickModal");
    if (!modal || modal.hidden) return;
    var sheet = modal.querySelector(".mp-catpick-sheet");
    if (!sheet) {
      finishCatPickClose();
      return;
    }
    sheet.classList.remove("is-entering");
    var current = catPickCurrentOffset(sheet);
    applyCatPickOffset(current);
    settleCatPick(sheet.offsetHeight || 1, 0, true);
  }

  bindCatPickDrag();

  function optionText(select) {
    var opt = select && select.options ? select.options[select.selectedIndex] : null;
    return opt ? opt.textContent : "";
  }

  // 把两个 <select> 的当前值同步到移动端触发按钮的文字上
  function syncCatTriggers() {
    var top = $("placeCategoryTop");
    var sub = $("placeCategorySub");
    var topBtn = $("placeCategoryTopBtn");
    var subBtn = $("placeCategorySubBtn");
    if (top && topBtn) {
      topBtn.querySelector(".mp-cat-trigger-label").textContent = optionText(top);
      topBtn.classList.toggle("is-active", Boolean(top.value));
    }
    if (sub && subBtn) {
      var off = sub.disabled;
      subBtn.classList.toggle("is-disabled", off);
      subBtn.setAttribute("aria-disabled", off ? "true" : "false");
      subBtn.querySelector(".mp-cat-trigger-label").textContent = optionText(sub);
      subBtn.classList.toggle("is-active", !off && Boolean(sub.value));
    }
  }

  function pickCatValue(raw) {
    if (catPick.field === "sub") {
      var sub = $("placeCategorySub");
      if (sub && !sub.disabled) sub.value = raw;
    } else {
      var top = $("placeCategoryTop");
      if (top) {
        top.value = raw;
        // 和原生 select 的 change 一样：换一级就清空二级、重建二级列表
        fillSubSelect(raw ? Number(raw) : null, null);
      }
    }
    syncCatTriggers();
    closeCatPick();
  }

  function showFormError(message) {
    var el = $("mapPlaceError");
    if (!el) return;
    if (message) {
      el.textContent = message;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  /* ---------- 高德地点搜索（右上角按钮 + 向左滑出的输入框） ---------- */

  /*
   * 高德 POI 搜索的唯一入口：编辑弹窗里那份调用早就搬到这儿了，
   * 别在别处再写一份（后端 /api/map/poi-search 自带缓存，避免重复消耗月配额）。
   */
  function searchAmapPoi(keywords) {
    var words = String(keywords || "").trim();
    if (!words) return Promise.reject(new Error("请输入要搜索的地点名称。"));
    return api("/api/map/poi-search?keywords=" + encodeURIComponent(words));
  }

  function showMapSearchHint(text) {
    var hint = $("mapSearchHint");
    if (!hint) return;
    if (text) {
      hint.textContent = text;
      hint.hidden = false;
    } else {
      hint.textContent = "";
      hint.hidden = true;
    }
  }

  function resetMapSearchResults() {
    state.searchResults = [];
    var list = $("mapSearchResults");
    if (list) {
      list.innerHTML = "";
      list.hidden = true;
      list.classList.remove("is-open");
    }
    showMapSearchHint("");
  }

  function setMapSearchOpen(open) {
    state.searchOpen = Boolean(open);
    var panel = $("mapSearchPanel");
    var button = $("mapSearchBtn");
    var input = $("mapPoiSearch");
    if (panel) panel.classList.toggle("is-open", state.searchOpen);
    if (button) {
      button.classList.toggle("is-on", state.searchOpen);
      button.setAttribute("aria-expanded", state.searchOpen ? "true" : "false");
    }
    if (!state.searchOpen) {
      resetMapSearchResults();
      if (input) input.blur();
      return;
    }
    // 展开后自动聚焦，光标直接落在输入框里（内嵌预览 iframe 时不抢夺父页面焦点与滚动位置）
    if (input && window.self === window.top) {
      window.setTimeout(function () {
        input.focus({ preventScroll: true });
      }, 60);
    }
  }

  function renderMapSearchResults(pois) {
    var list = $("mapSearchResults");
    if (!list) return;
    state.searchResults = pois || [];
    list.innerHTML = "";
    list.classList.remove("is-open");
    if (!state.searchResults.length) {
      list.hidden = true;
      showMapSearchHint("没有搜到匹配的地点，可在地图上长按选点。");
      return;
    }
    state.searchResults.forEach(function (poi, index) {
      var item = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.className = "mp-poi-item";
      button.setAttribute("data-poi-index", String(index));
      var title = document.createElement("strong");
      title.textContent = poi.name || "未命名地点";
      var meta = document.createElement("span");
      meta.textContent =
        [poi.address, poi.type].filter(Boolean).join(" · ") || "高德地图";
      var addText = document.createElement("span");
      addText.className = "mp-poi-add";
      addText.textContent = "添加";
      button.appendChild(title);
      button.appendChild(meta);
      button.appendChild(addText);
      button.setAttribute(
        "aria-label",
        "添加" + (poi.name || "未命名地点") + "为足迹"
      );
      item.appendChild(button);
      list.appendChild(item);
    });
    showMapSearchHint("");
    list.hidden = false;
    // 下一帧再加 is-open，结果面板才是从输入框下方展开出来的
    window.requestAnimationFrame(function () {
      list.classList.add("is-open");
    });
  }

  function runMapSearch() {
    var input = $("mapPoiSearch");
    if (!input || state.searchBusy) return;
    var keywords = input.value.trim();
    if (!keywords) {
      showMapSearchHint("请输入要搜索的地点名称。");
      return;
    }
    state.searchBusy = true;
    showMapSearchHint("正在搜索高德地图…");
    var list = $("mapSearchResults");
    if (list) {
      list.hidden = true;
      list.classList.remove("is-open");
    }
    searchAmapPoi(keywords)
      .then(function (data) {
        renderMapSearchResults((data && data.pois) || []);
      })
      .catch(function (err) {
        showMapSearchHint(err.message);
      })
      .then(function () {
        state.searchBusy = false;
        if (state.searchOpen && input) input.focus();
      });
  }

  /* 选中一条结果：收起搜索并直接打开已预填的添加表单。 */
  function pickMapSearchResult(index) {
    var poi = state.searchResults[index];
    if (!poi) return;
    if (!state.canAdd) {
      toast(NO_PERMISSION_TIP);
      return;
    }
    var wgs = Geo.fromGcj(Number(poi.lat), Number(poi.lng));
    state.searchPick = {
      name: poi.name || "",
      address: poi.address || "",
      lat: wgs[0],
      lng: wgs[1]
    };
    setMapSearchOpen(false);
    map.closePopup();
    map.setView(displayLatLng(wgs[0], wgs[1]), Math.max(map.getZoom(), 16), {
      animate: true
    });
    var preset = state.searchPick;
    state.searchPick = null;
    openPlaceModal(null, wgs, preset);
  }

  function openPlaceModal(place, coords, preset) {
    state.photoFiles.forEach(function (_file, index) {
      if (state.photoUrls[index]) URL.revokeObjectURL(state.photoUrls[index]);
    });
    state.photoFiles = [];
    state.photoUrls = [];
    state.editingId = place ? place.id : null;
    state.status = place ? place.status || "" : "";
    state.rating = place && place.rating ? Number(place.rating) : 0;
    $("mapPlaceTitle").textContent = place ? "编辑标记" : "添加标记";
    // preset：从右上角搜索选中的地点，确认落点后自动带入名称 / 地址
    $("placeName").value = place ? place.name : (preset && preset.name) || "";
    $("placeSubtitle").value = place ? place.subtitle || "" : "";
    $("placeAddress").value = place
      ? place.address || ""
      : (preset && preset.address) || "";
    $("placeSignature").value = place ? place.signature || "" : "";
    $("placeTags").value = place ? place.tags || "" : "";
    $("placeNote").value = place
      ? place.note || ""
      : (preset && preset.note) || "";
    $("placeLat").value = place ? place.lat : coords[0].toFixed(6);
    $("placeLng").value = place ? place.lng : coords[1].toFixed(6);
    var deleteBtn = $("mapPlaceDelete");
    if (deleteBtn) deleteBtn.hidden = !place;
    fillCategorySelect(place ? place.category_id : null);
    renderStatusControl();
    renderRatingControl();
    renderPhotoEditor(place);
    var photoInput = $("placePhotoInput");
    if (photoInput) photoInput.value = "";
    showFormError("");
    openModal("mapPlaceModal");
    setTimeout(function () {
      $("placeName").focus();
    }, 30);
  }

  function renderStatusControl() {
    var box = $("placeStatus");
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll("button"), function (btn) {
      btn.classList.toggle(
        "is-on",
        (btn.getAttribute("data-status") || "") === state.status
      );
    });
  }

  function renderRatingControl() {
    var box = $("placeRating");
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll("button"), function (btn) {
      btn.classList.toggle("is-on", Number(btn.getAttribute("data-star")) <= state.rating);
    });
    var text = $("placeRatingText");
    if (text) text.textContent = state.rating ? state.rating + " / 5" : "未评分";
  }

  function renderPhotoEditor(place) {
    var box = $("placePhotos");
    if (!box) return;
    var html = "";
    ((place && place.photos) || []).forEach(function (photo) {
      html +=
        '<span class="mp-photo-item"><img src="' +
        esc(photo.url) +
        '" alt="" loading="lazy"><button type="button" class="mp-photo-remove" data-photo-remove="' +
        photo.id +
        '" title="长按删除照片">×</button></span>';
    });
    state.photoFiles.forEach(function (_file, index) {
      html +=
        '<span class="mp-photo-item"><img src="' +
        esc(state.photoUrls[index]) +
        '" alt=""><span class="mp-photo-pending">待上传</span>' +
        '<button type="button" class="mp-photo-remove" data-pending-remove="' +
        index +
        '" title="移除">×</button></span>';
    });
    box.innerHTML = html;
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || "");
        resolve(result.slice(result.indexOf(",") + 1));
      };
      reader.onerror = function () {
        reject(new Error("读取图片失败"));
      };
      reader.readAsDataURL(file);
    });
  }

  function uploadPendingPhotos(placeId) {
    if (!state.photoFiles.length) return Promise.resolve();
    var files = state.photoFiles.slice();
    var urls = state.photoUrls.slice();
    state.photoFiles = [];
    state.photoUrls = [];
    return files
      .reduce(function (chain, file) {
        return chain.then(function () {
          return fileToBase64(file).then(function (data) {
            return api("/api/map/places/" + placeId + "/photos", {
              method: "POST",
              body: JSON.stringify({ name: file.name, data_base64: data })
            });
          });
        });
      }, Promise.resolve())
      .then(function () {
        urls.forEach(function (url) {
          URL.revokeObjectURL(url);
        });
      })
      .catch(function (err) {
        urls.forEach(function (url) {
          URL.revokeObjectURL(url);
        });
        toast("部分照片上传失败：" + err.message);
      });
  }

  function submitPlace(event) {
    event.preventDefault();
    var payload = {
      name: $("placeName").value.trim(),
      category_id: placeFormCategoryId(),
      subtitle: $("placeSubtitle").value.trim(),
      address: $("placeAddress").value.trim(),
      signature: $("placeSignature").value.trim(),
      tags: $("placeTags").value.trim(),
      note: $("placeNote").value.trim(),
      status: state.status,
      rating: state.rating,
      lat: Number($("placeLat").value),
      lng: Number($("placeLng").value)
    };
    if (!payload.name) {
      showFormError("名称不能为空。");
      return;
    }
    if (!isFinite(payload.lat) || !isFinite(payload.lng)) {
      showFormError("坐标无效。");
      return;
    }
    var editing = state.editingId;
    var path = editing ? "/api/map/places/" + editing : "/api/map/places";
    api(path, { method: editing ? "PATCH" : "POST", body: JSON.stringify(payload) })
      .then(function (data) {
        var targetId = editing || data.id;
        return uploadPendingPhotos(targetId).then(function () {
          closeCatPick();
          closeModal("mapPlaceModal");
          notifyDockRefresh();
          toast(editing ? "标记已更新" : "标记已添加");
          return loadData(false).then(function () {
            var target = placeById(targetId);
            if (target) focusPlace(target);
          });
        });
      })
      .catch(function (err) {
        showFormError(err.message);
      });
  }

  function deletePlace(place) {
    if (!place) return;
    api("/api/map/places/" + place.id, { method: "DELETE" })
      .then(function () {
        notifyDockRefresh();
        toast("已删除");
        return loadData(false);
      })
      .catch(function (err) {
        toast(err.message);
      });
  }

  // ---------- category manager ----------
  function categoryToggleHtml(cat, childCount, expanded) {
    if (!childCount) {
      return '<span class="mp-cat-chevron is-empty" aria-hidden="true"></span>';
    }
    var label = (expanded ? "收起 " : "展开 ") + childCount + " 个子分类";
    return (
      '<button type="button" class="mp-cat-chevron" data-cat-toggle="' +
      cat.id +
      '" aria-expanded="' +
      (expanded ? "true" : "false") +
      '" aria-label="' +
      esc(label) +
      '" title="' +
      esc(label) +
      '"><i data-lucide="chevron-down" aria-hidden="true"></i></button>'
    );
  }

  function categoryItemHtml(cat, isChild, count, childCount, expanded) {
    var noteHtml = cat.note
      ? '<span class="mp-cat-item-note">' + esc(cat.note) + "</span>"
      : "";
    var addChildBtn = !isChild
      ? '<button type="button" class="mp-cat-mini-btn" data-add-child="' +
        cat.id +
        '" aria-label="新增「' +
        esc(cat.name) +
        '」子分类" title="新增子分类"><i data-lucide="plus" aria-hidden="true"></i></button>'
      : "";
    return (
      '<div class="mp-cat-item' +
      (isChild ? " is-child" : "") +
      '" data-cat-row="' +
      cat.id +
      '">' +
      (isChild ? "" : categoryToggleHtml(cat, childCount, expanded)) +
      '<button type="button" class="mp-cat-item-main" data-cat-edit="' +
      cat.id +
      '">' +
      '<span class="mp-cat-badge" style="--cat-color:' +
      esc(cat.color || "#0969da") +
      '">' +
      esc(cat.glyph || "·") +
      "</span>" +
      '<span class="mp-cat-item-text">' +
      '<span class="mp-cat-item-name">' +
      esc(cat.name) +
      "</span>" +
      noteHtml +
      "</span>" +
      '<span class="mp-cat-item-count">' +
      count +
      "</span>" +
      "</button>" +
      '<div class="mp-cat-item-ops">' +
      addChildBtn +
      '<button type="button" class="mp-cat-mini-btn" data-cat-edit="' +
      cat.id +
      '" aria-label="编辑 ' +
      esc(cat.name) +
      '" title="编辑"><i data-lucide="chevron-right" aria-hidden="true"></i></button>' +
      "</div></div>"
    );
  }

  function renderCatRows() {
    var box = $("mapCatRows");
    if (!box) return;
    var countEl = $("mapCatsCount");
    if (countEl) countEl.textContent = state.categories.length + " 项";
    var tops = topCategories();
    if (!tops.length) {
      box.innerHTML = '<p class="mp-empty">还没有分类，点击下方按钮新增。</p>';
      return;
    }
    var counts = {};
    state.places.forEach(function (place) {
      if (place.category_id) {
        counts[place.category_id] = (counts[place.category_id] || 0) + 1;
      }
    });
    var html = "";
    tops.forEach(function (top) {
      var kids = childCategories(top.id);
      var topTotal = 0;
      categorySubtreeIds(top.id).forEach(function (id) {
        topTotal += counts[id] || 0;
      });
      var expanded = !kids.length || state.expandedTops.has(top.id);
      html +=
        '<div class="mp-cat-branch' +
        (expanded ? "" : " is-collapsed") +
        '">' +
        categoryItemHtml(top, false, topTotal, kids.length, expanded);
      if (kids.length) {
        html += '<div class="mp-cat-branch-kids">';
        kids.forEach(function (child) {
          html += categoryItemHtml(child, true, counts[child.id] || 0, 0, true);
        });
        html += "</div>";
      }
      html += "</div>";
    });
    box.innerHTML = html;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  }

  var catEditor = {
    mode: "create",
    id: null,
    parentId: null,
    glyphTouched: false
  };

  function setCatsView(view) {
    var panel = $("mapCatsPanel");
    if (!panel) return;
    var target = view === "edit" ? "edit" : "list";
    panel.setAttribute("data-view", target);
    var listView = $("mapCatsListView");
    var editView = $("mapCatsEditView");
    if (listView) listView.setAttribute("aria-hidden", target === "list" ? "false" : "true");
    if (editView) editView.setAttribute("aria-hidden", target === "edit" ? "false" : "true");
  }

  function normalizeHexColor(value) {
    var hex = String(value || "").trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(hex) ? hex : "#0969da";
  }

  function syncCatColorSwatches(color) {
    var normalized = normalizeHexColor(color);
    var matched = false;
    var swatches = document.querySelectorAll("#mapCatColorSwatches .mp-color-swatch");
    Array.prototype.forEach.call(swatches, function (btn) {
      var isHit = normalizeHexColor(btn.getAttribute("data-color")) === normalized;
      btn.classList.toggle("is-selected", isHit);
      btn.setAttribute("aria-checked", isHit ? "true" : "false");
      if (isHit) matched = true;
    });
    var customWrap = document.querySelector("#mapCatColorSwatches .mp-color-custom");
    if (customWrap) customWrap.classList.toggle("is-selected", !matched);
    var colorInput = $("mapCatEditColor");
    if (colorInput && colorInput.value.toLowerCase() !== normalized) {
      colorInput.value = normalized;
    }
  }

  function syncCatPreview() {
    var nameInput = $("mapCatEditName");
    var glyphInput = $("mapCatEditGlyph");
    var colorInput = $("mapCatEditColor");
    var previewDot = $("mapCatPreviewDot");
    var previewName = $("mapCatPreviewName");
    var previewPath = $("mapCatPreviewPath");
    var name = nameInput ? nameInput.value.trim() : "";
    var glyph = glyphInput ? glyphInput.value.trim() : "";
    var color = normalizeHexColor(colorInput ? colorInput.value : "#0969da");
    if (previewDot) {
      previewDot.style.setProperty("--cat-color", color);
      previewDot.textContent = glyph || (name ? name.slice(0, 1) : "·");
    }
    if (previewName) {
      previewName.textContent = name || "未命名分类";
    }
    if (previewPath) {
      var parent = catEditor.parentId ? categoryById(catEditor.parentId) : null;
      previewPath.textContent = parent
        ? "子分类 · 隶属于「" + parent.name + "」"
        : "一级分类 · 将显示在地图标记上";
    }
    syncCatColorSwatches(color);
  }

  function openCatEditor(opts) {
    opts = opts || {};
    var errorEl = $("mapCatEditError");
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = "";
    }
    var nameInput = $("mapCatEditName");
    var glyphInput = $("mapCatEditGlyph");
    var colorInput = $("mapCatEditColor");
    var noteInput = $("mapCatEditNote");
    var titleEl = $("mapCatEditTitle");
    var submitBtn = $("mapCatEditSubmit");
    var deleteBtn = $("mapCatEditDelete");

    if (opts.mode === "edit" && opts.cat) {
      var cat = opts.cat;
      catEditor.mode = "edit";
      catEditor.id = cat.id;
      catEditor.parentId = cat.parent_id || null;
      var firstChar = String(cat.name || "").trim().slice(0, 1);
      catEditor.glyphTouched = Boolean(
        cat.glyph && cat.glyph !== "·" && cat.glyph !== firstChar
      );
      if (nameInput) nameInput.value = cat.name || "";
      if (glyphInput) glyphInput.value = cat.glyph || "";
      if (colorInput) colorInput.value = normalizeHexColor(cat.color);
      if (noteInput) noteInput.value = cat.note || "";
      if (titleEl) titleEl.textContent = "编辑分类";
      if (submitBtn) submitBtn.textContent = "保存";
      if (deleteBtn) deleteBtn.hidden = false;
    } else {
      var parent = opts.parentId ? categoryById(opts.parentId) : null;
      catEditor.mode = "create";
      catEditor.id = null;
      catEditor.parentId = parent ? parent.id : null;
      catEditor.glyphTouched = false;
      if (nameInput) nameInput.value = "";
      if (glyphInput) glyphInput.value = "";
      if (colorInput) colorInput.value = normalizeHexColor(parent ? parent.color : "#0969da");
      if (noteInput) noteInput.value = "";
      if (titleEl) {
        titleEl.textContent = parent ? "新增「" + parent.name + "」子分类" : "新增一级分类";
      }
      if (submitBtn) submitBtn.textContent = "创建";
      if (deleteBtn) deleteBtn.hidden = true;
    }
    syncCatPreview();
    setCatsView("edit");
    if (nameInput) {
      setTimeout(function () {
        nameInput.focus();
        if (catEditor.mode === "edit") nameInput.select();
      }, 40);
    }
  }

  function submitCatEditor(event) {
    if (event) event.preventDefault();
    var nameInput = $("mapCatEditName");
    var glyphInput = $("mapCatEditGlyph");
    var colorInput = $("mapCatEditColor");
    var noteInput = $("mapCatEditNote");
    var errorEl = $("mapCatEditError");
    var name = nameInput ? nameInput.value.trim() : "";
    if (!name) {
      if (errorEl) {
        errorEl.textContent = "请填写分类名称。";
        errorEl.hidden = false;
      }
      if (nameInput) nameInput.focus();
      return;
    }
    if (errorEl) errorEl.hidden = true;
    var payload = {
      name: name,
      glyph: (glyphInput ? glyphInput.value.trim() : "") || name.slice(0, 1) || "·",
      color: normalizeHexColor(colorInput ? colorInput.value : "#0969da"),
      note: noteInput ? noteInput.value.trim() : ""
    };
    var req;
    if (catEditor.mode === "edit" && catEditor.id) {
      req = api("/api/map/categories/" + catEditor.id, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
    } else {
      if (catEditor.parentId) payload.parent_id = catEditor.parentId;
      req = api("/api/map/categories", {
        method: "POST",
        body: JSON.stringify(payload)
      });
    }
    var parentIdToExpand = catEditor.parentId;
    var wasCreate = catEditor.mode === "create";
    req
      .then(function () {
        if (parentIdToExpand) state.expandedTops.add(parentIdToExpand);
        toast(wasCreate ? "分类已创建" : "分类已保存");
        return loadData(false).then(function () {
          renderCatRows();
          setCatsView("list");
        });
      })
      .catch(function (err) {
        if (errorEl) {
          errorEl.textContent = err.message || "保存失败";
          errorEl.hidden = false;
        }
      });
  }

  function requestDeleteEditedCategory() {
    if (catEditor.mode !== "edit" || !catEditor.id) return;
    var id = catEditor.id;
    var cat = categoryById(id);
    if (!cat) return;
    askConfirm(
      "删除分类",
      "删除分类「" + cat.name + "」后，原有标记会变为未分类，确认删除吗？",
      "删除",
      function () {
        api("/api/map/categories/" + id, { method: "DELETE" })
          .then(function () {
            if (state.categoryFilter === id) state.categoryFilter = null;
            toast("分类已删除");
            return loadData(false).then(function () {
              renderCatRows();
              setCatsView("list");
            });
          })
          .catch(function (err) {
            toast(err.message);
          });
      },
      { danger: true }
    );
  }

  // ---------- import ----------
  function convertToWgs(lat, lng, system) {
    if (system === "gcj02") return Geo.fromGcj(lat, lng);
    if (system === "bd09") return Geo.bdToWgs(lat, lng);
    return [lat, lng];
  }

  function buildPointFeature(name, lat, lng, props, system) {
    var wgs = convertToWgs(lat, lng, system);
    var properties = Object.assign({}, props || {});
    properties.name = name;
    return {
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [Number(wgs[1].toFixed(6)), Number(wgs[0].toFixed(6))]
      },
      properties: properties
    };
  }

  function textOf(node, tag) {
    var el = node.getElementsByTagName(tag)[0];
    return el && el.textContent ? el.textContent.trim() : "";
  }

  function parseKmlRows(text) {
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("KML 解析失败。");
    var rows = [];
    var marks = doc.getElementsByTagName("Placemark");
    for (var i = 0; i < marks.length; i++) {
      var mark = marks[i];
      var coordsEl = mark.getElementsByTagName("coordinates")[0];
      if (!coordsEl) continue;
      var tuple = coordsEl.textContent.trim().split(/\s+/)[0] || "";
      var parts = tuple.split(",");
      if (parts.length < 2) continue;
      var lng = parseFloat(parts[0]);
      var lat = parseFloat(parts[1]);
      if (!isFinite(lat) || !isFinite(lng)) continue;
      rows.push({
        name: textOf(mark, "name") || "未命名",
        lat: lat,
        lng: lng,
        props: { note: textOf(mark, "description") || "" }
      });
    }
    return rows;
  }

  function parseGpxRows(text) {
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("GPX 解析失败。");
    var rows = [];
    ["wpt", "trkpt", "rtept"].forEach(function (tag) {
      var nodes = doc.getElementsByTagName(tag);
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var lat = parseFloat(node.getAttribute("lat"));
        var lng = parseFloat(node.getAttribute("lon"));
        if (!isFinite(lat) || !isFinite(lng)) continue;
        rows.push({
          name: textOf(node, "name") || "未命名",
          lat: lat,
          lng: lng,
          props: { note: textOf(node, "desc") || "" }
        });
      }
    });
    return rows;
  }

  function parseCsvRows(text) {
    var lines = text
      .split(/\r?\n/)
      .map(function (line) {
        return line.trim();
      })
      .filter(Boolean);
    if (!lines.length) return [];
    var delimiter = lines[0].indexOf("\t") >= 0 ? "\t" : lines[0].indexOf(";") >= 0 ? ";" : ",";
    function split(line) {
      return line.split(delimiter).map(function (cell) {
        return cell.trim().replace(/^"|"$/g, "");
      });
    }
    var header = split(lines[0]);
    var lower = header.map(function (cell) {
      return cell.toLowerCase();
    });
    function find(keys) {
      for (var i = 0; i < lower.length; i++) {
        for (var k = 0; k < keys.length; k++) {
          if (lower[i].indexOf(keys[k]) >= 0) return i;
        }
      }
      return -1;
    }
    var hasHeader =
      find(["名称", "name", "标题", "title", "地点"]) >= 0 ||
      find(["经度", "lng", "lon", "纬度", "lat"]) >= 0;
    var idx = hasHeader
      ? {
          name: find(["名称", "name", "标题", "title", "地点"]),
          lng: find(["经度", "lng", "lon", "x"]),
          lat: find(["纬度", "lat", "y"]),
          address: find(["地址", "address"]),
          note: find(["备注", "note", "描述", "desc"]),
          category: find(["分类", "category"]),
          tags: find(["标签", "tag"])
        }
      : { name: 0, lng: 1, lat: 2, address: -1, note: -1, category: -1, tags: -1 };
    var dataLines = hasHeader ? lines.slice(1) : lines;
    var rows = [];
    dataLines.forEach(function (line) {
      var cells = split(line);
      var name = idx.name >= 0 ? cells[idx.name] : "";
      var lng = idx.lng >= 0 ? parseFloat(cells[idx.lng]) : NaN;
      var lat = idx.lat >= 0 ? parseFloat(cells[idx.lat]) : NaN;
      if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) {
        var swap = lat;
        lat = lng;
        lng = swap;
      }
      if (!name || !isFinite(lat) || !isFinite(lng)) return;
      var props = {};
      if (idx.address >= 0 && cells[idx.address]) props.address = cells[idx.address];
      if (idx.note >= 0 && cells[idx.note]) props.note = cells[idx.note];
      if (idx.category >= 0 && cells[idx.category]) props.category = cells[idx.category];
      if (idx.tags >= 0 && cells[idx.tags]) props.tags = cells[idx.tags];
      rows.push({ name: name, lat: lat, lng: lng, props: props });
    });
    return rows;
  }

  function parseMapBridgeItems(parsed, meta) {
    meta.format = "mapbridge";
    var features = [];
    (parsed.items || []).forEach(function (item) {
      if (!item || typeof item !== "object") return;
      if (item.kind === "route" && Array.isArray(item.stops)) {
        item.stops.forEach(function (stop) {
          var point = stop && stop.point;
          var lat = point ? Number(point.lat) : NaN;
          var lng = point ? Number(point.lng) : NaN;
          if (!isFinite(lat) || !isFinite(lng)) return;
          features.push(
            buildPointFeature(
              (item.name ? item.name + " · " : "") + (stop.name || "途经点"),
              lat,
              lng,
              {
                note: "高德路线收藏" + (item.name ? "：" + item.name : ""),
                tags: "高德收藏,路线"
              },
              "wgs84"
            )
          );
        });
        return;
      }
      var geometry = item.geometry || {};
      var point = geometry.point;
      if (!point && geometry.type === "Point" && Array.isArray(geometry.coordinates)) {
        point = { lng: geometry.coordinates[0], lat: geometry.coordinates[1] };
      }
      if (!point) return;
      var lat = Number(point.lat);
      var lng = Number(point.lng);
      if (!isFinite(lat) || !isFinite(lng)) return;
      features.push(
        buildPointFeature(
          item.name || "高德收藏",
          lat,
          lng,
          {
            address: item.address || "",
            note: item.note || "",
            tags: Array.isArray(item.tags) ? item.tags.join(",") : item.tags || ""
          },
          "wgs84"
        )
      );
    });
    if (!features.length) throw new Error("MapBridge 文件里没有可用的点。");
    return features;
  }

  function parseImportText(text, fileName, system, meta) {
    meta = meta || {};
    var trimmed = String(text || "").trim();
    if (!trimmed) throw new Error("内容为空。");
    var lowerName = String(fileName || "").toLowerCase();
    if (
      lowerName.endsWith(".kml") ||
      trimmed.indexOf("<kml") >= 0 ||
      trimmed.indexOf("<Placemark") >= 0
    ) {
      var kmlRows = parseKmlRows(trimmed);
      if (!kmlRows.length) throw new Error("KML 里没有解析到带坐标的点。");
      return kmlRows.map(function (row) {
        return buildPointFeature(row.name, row.lat, row.lng, row.props, system);
      });
    }
    if (lowerName.endsWith(".gpx") || trimmed.indexOf("<gpx") >= 0) {
      var gpxRows = parseGpxRows(trimmed);
      if (!gpxRows.length) throw new Error("GPX 里没有解析到带坐标的点。");
      return gpxRows.map(function (row) {
        return buildPointFeature(row.name, row.lat, row.lng, row.props, system);
      });
    }
    if (trimmed[0] === "{" || trimmed[0] === "[") {
      var parsed = JSON.parse(trimmed);
      if (parsed && parsed.format === "mapbridge" && Array.isArray(parsed.items)) {
        return parseMapBridgeItems(parsed, meta);
      }
      var features = Array.isArray(parsed) ? parsed : parsed.features;
      if (!Array.isArray(features)) throw new Error("GeoJSON 里没有 features 数组。");
      var converted = [];
      features.forEach(function (item) {
        var geometry = item && item.geometry;
        var coords = geometry && geometry.coordinates;
        if (!geometry || geometry.type !== "Point" || !Array.isArray(coords)) return;
        var lat = Number(coords[1]);
        var lng = Number(coords[0]);
        if (!isFinite(lat) || !isFinite(lng)) return;
        var props = Object.assign({}, item.properties || {});
        converted.push(
          buildPointFeature(props.name || props.title || "未命名", lat, lng, props, system)
        );
      });
      if (!converted.length) throw new Error("GeoJSON 里没有可用的点要素。");
      return converted;
    }
    var csvRows = parseCsvRows(trimmed);
    if (!csvRows.length) throw new Error("CSV 里没有解析到带坐标的点。");
    return csvRows.map(function (row) {
      return buildPointFeature(row.name, row.lat, row.lng, row.props, system);
    });
  }

  function fillImportCategorySelect() {
    var select = $("mapImportCategory");
    if (!select) return;
    var html = '<option value="">未分类</option>';
    topCategories().forEach(function (top) {
      html += '<option value="' + top.id + '">' + esc(top.name) + "（一级分类）</option>";
      childCategories(top.id).forEach(function (child) {
        html +=
          '<option value="' +
          child.id +
          '">' +
          esc(top.name) +
          " / " +
          esc(child.name) +
          "</option>";
      });
    });
    select.innerHTML = html;
  }

  var importFileName = "";

  function submitImport() {
    var errorEl = $("mapImportError");
    var text = $("mapImportText").value.trim();
    if (errorEl) errorEl.hidden = true;
    if (!text) {
      if (errorEl) {
        errorEl.textContent = "请选择文件或粘贴 GeoJSON 内容。";
        errorEl.hidden = false;
      }
      return;
    }
    var coordSelect = $("mapImportCoord");
    var system = coordSelect ? coordSelect.value : "wgs84";
    var meta = {};
    var features;
    try {
      features = parseImportText(text, importFileName, system, meta);
    } catch (err) {
      if (errorEl) {
        errorEl.textContent = "解析失败：" + err.message;
        errorEl.hidden = false;
      }
      return;
    }
    var categorySelect = $("mapImportCategory");
    var categoryId =
      categorySelect && categorySelect.value ? Number(categorySelect.value) : null;
    api("/api/map/import", {
      method: "POST",
      body: JSON.stringify({
        type: "FeatureCollection",
        features: features,
        category_id: categoryId
      })
    })
      .then(function (result) {
        if (activeDockPanel === "import") setActiveDockPanel(null);
        $("mapImportText").value = "";
        $("mapImportFile").value = "";
        importFileName = "";
        toast(
          "导入完成：新增 " +
            result.imported +
            " 个，跳过 " +
            result.skipped +
            " 个" +
            (meta.format === "mapbridge" ? "（MapBridge 高德收藏，已按 WGS-84 处理）" : "")
        );
        return loadData(false);
      })
      .catch(function (err) {
        if (errorEl) {
          errorEl.textContent = err.message;
          errorEl.hidden = false;
        }
      });
  }

  /*
   * ---------- 中心选点（PC / 移动端共用一套） ----------
   * 进入后地图正中心浮着一个水滴，水滴尖端就是将要落点的坐标。
   * 用户可以随意平移缩放，中心图标跟着屏幕走、不跟地图走；
   * 点对号 = 用当前中心点开编辑框，点叉号 / 按 Esc = 取消。
   * 全程不动地图的拖拽与缩放设置，退出时也不会留下任何监听。
   */
  var pinModeEl = $("mapPinMode");

  // 记一份中心点坐标（数据坐标），确认时再读一次真实中心作为兜底
  function pinCenterLatLng() {
    var center = map.getCenter();
    return dataLatLng(center.lat, center.lng);
  }

  function isPlacing() {
    return Boolean(state.placing);
  }

  function startPlacing() {
    if (!state.canAdd || state.placing) return;
    if (activeDockPanel) setActiveDockPanel(null);
    state.placing = true;
    if (pinModeEl) pinModeEl.hidden = false;
    syncDockNavButtons();
    // 地图移动结束 / 缩放结束时中心点才有意义，这里跟着更新一次即可
    map.on("moveend", syncPinCenter);
    map.on("dragend", syncPinCenter);
    map.on("zoomend", syncPinCenter);
  }

  function stopPlacing() {
    if (!state.placing) return;
    state.placing = false;
    if (pinModeEl) pinModeEl.hidden = true;
    syncDockNavButtons();
    map.off("moveend", syncPinCenter);
    map.off("dragend", syncPinCenter);
    map.off("zoomend", syncPinCenter);
    // 取消落点：搜索带过来的名称 / 地址也一起丢掉
    state.searchPick = null;
  }

  function syncPinCenter() {
    pinCenterLatLng();
  }

  function confirmPin() {
    if (!state.placing) return;
    var coords = pinCenterLatLng();
    /*
     * 落点就是刚搜到的那个地点时，把名称和地址带进弹窗；
     * 如果用户把地图拖走了（偏离超过 200 米），就当他是另选地方，不预填。
     */
    var preset = state.searchPick;
    if (
      preset &&
      isFinite(Number(preset.lat)) &&
      isFinite(Number(preset.lng))
    ) {
      var away = map.distance(
        displayLatLng(preset.lat, preset.lng),
        map.getCenter()
      );
      if (away > 200) preset = null;
    }
    stopPlacing();
    map.closePopup();
    openPlaceModal(null, coords, preset);
  }

  var pinConfirmBtn = $("mapPinConfirm");
  if (pinConfirmBtn) pinConfirmBtn.addEventListener("click", confirmPin);
  var pinCancelBtn = $("mapPinCancel");
  if (pinCancelBtn) pinCancelBtn.addEventListener("click", stopPlacing);

  /*
   * 长按地图 = 直接进中心选点。
   * 用 pointer 事件而不是 click，避开双击放大；按下后只要指针挪动超过 8px、
   * 或者地图开始拖动，这次长按就作废，免得把「拖地图」误判成「长按」。
   * 长按落下后浏览器还会补一发 click，用 suppressNextClick 把它吃掉，
   * 否则松手会顺手打开标记点弹窗。
   */
  var LONG_PRESS_MS = 420;
  var LONG_PRESS_SLOP = 8;
  var pressTimer = null;
  var pressStart = null;
  var suppressNextClick = false;

  function cancelLongPress() {
    clearTimeout(pressTimer);
    pressTimer = null;
    pressStart = null;
  }

  var mapContainerEl = map.getContainer();

  mapContainerEl.addEventListener(
    "click",
    function (event) {
      if (!suppressNextClick) return;
      suppressNextClick = false;
      event.stopPropagation();
      event.preventDefault();
    },
    true
  );

  mapContainerEl.addEventListener("pointerdown", function (event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (isPlacing() || !state.canAdd) return;
    if (event.target.closest && event.target.closest(".leaflet-control-container")) return;
    cancelLongPress();
    pressStart = { x: event.clientX, y: event.clientY };
    pressTimer = setTimeout(function () {
      pressTimer = null;
      pressStart = null;
      suppressNextClick = true;
      startPlacing();
    }, LONG_PRESS_MS);
  });

  mapContainerEl.addEventListener("pointermove", function (event) {
    if (!pressStart) return;
    var dx = event.clientX - pressStart.x;
    var dy = event.clientY - pressStart.y;
    if (Math.sqrt(dx * dx + dy * dy) > LONG_PRESS_SLOP) cancelLongPress();
  });

  ["pointerup", "pointercancel"].forEach(function (name) {
    mapContainerEl.addEventListener(name, cancelLongPress);
  });
  map.on("movestart", cancelLongPress);

  // ---------- events ----------
  /*
   * 分类筛选入口（PC 与手机同一套）：点一下在按钮上方开出多级分类树，
   * 选某一级就按「这一级 + 它的下级」过滤，再点一下收起。
   */
  var catEntry = $("mapCatBtn");
  if (catEntry) {
    catEntry.addEventListener("click", function () {
      var willOpen = activeDockPanel !== "cat";
      if (willOpen) renderCatFilter();
      setActiveDockPanel(willOpen ? "cat" : null);
    });
  }

  var catOptions = $("mapCatPopList");
  if (catOptions) {
    catOptions.addEventListener("click", function (event) {
      // 有下级的节点：这一下只负责展开 / 折叠，不触发筛选
      var parentRow = event.target.closest("[data-cat-parent]");
      if (parentRow) {
        var parentId = Number(parentRow.getAttribute("data-cat-parent"));
        var kids = catOptions.querySelector('[data-kids="' + parentId + '"]');
        var open = !state.expandedKeys.has(parentId);
        if (open) state.expandedKeys.add(parentId);
        else state.expandedKeys.delete(parentId);
        if (kids) kids.hidden = !open;
        parentRow.setAttribute("aria-expanded", open ? "true" : "false");
        // 只翻了这一棵子树的 display，整棵树不重建
        applyPopHeight($("mapCatPop"));
        return;
      }
      var option = event.target.closest("[data-cat]");
      if (!option) return;
      var raw = option.getAttribute("data-cat");
      state.categoryFilter = raw ? Number(raw) : null;
      closeCatPicker();
      syncCatLabel();
      renderAll();
    });
  }

  var searchInput = $("mapSearch");
  if (searchInput) {
    var searchTimer = null;
    searchInput.addEventListener("input", function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.keyword = searchInput.value;
        renderAll();
      }, 120);
    });
  }

  /*
   * 操作卡片里的添加者入口（PC 与手机同一套）：点一下在按钮上方开出气泡浮层，
   * 再点一下收起来。普通账户没有「挑人」的权限，按钮退化成「全部 / 只看我添加的」开关。
   */
  var ownerEntry = $("mapOwnerBtn");
  if (ownerEntry) {
    ownerEntry.addEventListener("click", function () {
      if (!state.canFilterOwner) {
        state.ownerFilter = state.ownerFilter ? "" : state.myUserId;
        syncOwnerLabel();
        renderAll();
        return;
      }
      var willOpen = activeDockPanel !== "owner";
      if (willOpen) renderOwnerFilter();
      setActiveDockPanel(willOpen ? "owner" : null);
    });
  }

  // 点击地图空白区域自动收起当前展开的左下角功能面板
  map.on("click", function () {
    if (activeDockPanel) setActiveDockPanel(null);
  });

  // 点筛选浮层和导航栏以外的地方就把筛选浮层收起；同时收起右上角地点搜索框
  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    if (activeDockPanel === "owner" || activeDockPanel === "cat") {
      var inDock =
        target.closest(".mp-dock-panel") || target.closest("#mapActions");
      if (!inDock) setActiveDockPanel(null);
    }
    if (state.searchOpen) {
      var searchSlot = document.querySelector(".mp-search-slot");
      if (searchSlot && !searchSlot.contains(target)) setMapSearchOpen(false);
    }
  });

  var ownerOptions = $("mapOwnerPopList");
  if (ownerOptions) {
    ownerOptions.addEventListener("click", function (event) {
      var option = event.target.closest("[data-owner]");
      if (!option) return;
      state.ownerFilter = option.getAttribute("data-owner") || "";
      closeOwnerPicker();
      // 按钮的提示只在 renderOwnerFilter 里更新，选完要顺手同步一次，
      // 否则会一直停在上一个添加者的状态上，直到重新打开浮层
      syncOwnerLabel();
      renderAll();
    });
  }

  var statusBox = $("placeStatus");
  if (statusBox) {
    statusBox.addEventListener("click", function (event) {
      var btn = event.target.closest("button[data-status]");
      if (!btn) return;
      state.status = btn.getAttribute("data-status") || "";
      renderStatusControl();
    });
  }

  var placeTopSelect = $("placeCategoryTop");
  if (placeTopSelect) {
    placeTopSelect.addEventListener("change", function () {
      fillSubSelect(placeTopSelect.value ? Number(placeTopSelect.value) : null, null);
      syncCatTriggers();
    });
  }

  // 移动端：点分类字段从底部滑出选择面板（PC 上触发按钮不显示，走原生 select）
  [["placeCategoryTopBtn", "top"], ["placeCategorySubBtn", "sub"]].forEach(
    function (pair) {
      var btn = $(pair[0]);
      if (btn) {
        btn.addEventListener("click", function () {
          openCatPick(pair[1]);
        });
      }
    }
  );

  var catPickList = $("mapCatPickList");
  if (catPickList) {
    catPickList.addEventListener("click", function (event) {
      var row = event.target.closest("[data-cat]");
      if (row) pickCatValue(row.getAttribute("data-cat"));
    });
  }

  var catPickModal = $("mapCatPickModal");
  if (catPickModal) {
    catPickModal.addEventListener("click", function (event) {
      if (event.target === catPickModal || event.target.closest("[data-catpick-close]")) {
        closeCatPick();
      }
    });
  }

  var ratingBox = $("placeRating");
  if (ratingBox) {
    ratingBox.addEventListener("click", function (event) {
      var btn = event.target.closest("button[data-star]");
      if (!btn) return;
      var value = Number(btn.getAttribute("data-star"));
      state.rating = state.rating === value ? 0 : value;
      renderRatingControl();
    });
  }

  var photoInput = $("placePhotoInput");
  if (photoInput) {
    photoInput.addEventListener("change", function () {
      var place = state.editingId ? placeById(state.editingId) : null;
      var existing = place ? (place.photos || []).length : 0;
      var room = Math.max(
        0,
        mapPhotoLimit.max_count - existing - state.photoFiles.length
      );
      var files = Array.prototype.slice.call(photoInput.files || []);
      files.slice(0, room).forEach(function (file) {
        if (file.size > mapPhotoLimit.max_file_bytes) {
          toast(file.name + " 超过 " + mapPhotoLabel() + "，已跳过");
          return;
        }
        state.photoFiles.push(file);
        state.photoUrls.push(URL.createObjectURL(file));
      });
      if (files.length > room) {
        toast("每个标记最多 " + mapPhotoLimit.max_count + " 张照片");
      }
      photoInput.value = "";
      renderPhotoEditor(place);
    });

    // 足迹照片：点击 / 拖拽 / 拖文件夹（只挑图片）
    if (window.ErrorDropZone) {
      window.ErrorDropZone.attach(photoInput, {
        input: photoInput,
        dropTarget: photoInput.closest(".mp-field") || photoInput,
        accept: ["image/*", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"],
        maxCount: function () {
          return mapPhotoLimit.max_count;
        },
        multiple: true,
        pickerId: "errorjiang-map-photo",
        toast: toast
      });
    }
  }

  var photoBox = $("placePhotos");
  if (photoBox) {
    photoBox.addEventListener("click", function (event) {
      var removeExisting = event.target.closest("[data-photo-remove]");
      if (removeExisting) {
        var photoId = Number(removeExisting.getAttribute("data-photo-remove"));
        api("/api/map/photos/" + photoId, { method: "DELETE" })
          .then(function () {
            toast("照片已删除");
            return loadData(false).then(function () {
              renderPhotoEditor(placeById(state.editingId));
            });
          })
          .catch(function (err) {
            toast(err.message);
          });
        return;
      }
      var removePending = event.target.closest("[data-pending-remove]");
      if (removePending) {
        var index = Number(removePending.getAttribute("data-pending-remove"));
        if (state.photoUrls[index]) URL.revokeObjectURL(state.photoUrls[index]);
        state.photoFiles.splice(index, 1);
        state.photoUrls.splice(index, 1);
        renderPhotoEditor(placeById(state.editingId));
      }
    });
  }

  var listBox = $("mapList");
  if (listBox) {
    listBox.addEventListener("click", function (event) {
      var item = event.target.closest(".mp-item");
      if (!item) return;
      var place = placeById(Number(item.getAttribute("data-place")));
      if (place) focusPlace(place);
    });
  }

  document.addEventListener(
    "click",
    function (event) {
      if (!mapEl.contains(event.target)) return;
      var actionEl = event.target.closest("[data-mp-action]");
      if (!actionEl) return;
      var action = actionEl.getAttribute("data-mp-action");
      if (action === "delete" && actionEl.getAttribute("data-hold-complete") !== "1") {
        return;
      }
      if (action === "delete") actionEl.removeAttribute("data-hold-complete");
      event.preventDefault();
      event.stopPropagation();
      handlePopupAction(actionEl);
    },
    true
  );

  var locateBtn = $("mapLocateBtn");
  var locateMarker = null;
  if (locateBtn) {
    locateBtn.addEventListener("click", function () {
      if (!navigator.geolocation) {
        toast("当前浏览器不支持定位");
        return;
      }
      locateBtn.classList.add("is-on");
      navigator.geolocation.getCurrentPosition(
        function (position) {
          locateBtn.classList.remove("is-on");
          var wgs = [position.coords.latitude, position.coords.longitude];
          var shown = displayLatLng(wgs[0], wgs[1]);
          map.setView(shown, Math.max(map.getZoom(), 15));
          if (locateMarker) map.removeLayer(locateMarker);
          locateMarker = L.marker(shown, {
            icon: L.divIcon({ className: "", html: '<span class="mp-locate-dot"></span>', iconSize: [16, 16] }),
            interactive: false
          }).addTo(map);
        },
        function () {
          locateBtn.classList.remove("is-on");
          toast("定位失败，请检查浏览器定位权限");
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  }

  var fitBtn = $("mapFitBtn");
  if (fitBtn) fitBtn.addEventListener("click", fitAll);

  var poiBtn = $("mapPoiBtn");
  if (poiBtn) {
    poiBtn.addEventListener("click", function () {
      state.poiEnabled = !state.poiEnabled;
      state.poiErrorShown = false;
      try {
        localStorage.setItem(POI_STORAGE_KEY, state.poiEnabled ? "1" : "0");
      } catch (err) {}
      if (state.poiEnabled) {
        if (!map.hasLayer(merchantLayer)) map.addLayer(merchantLayer);
        scheduleMerchantPois(0, true);
      } else {
        clearMerchantPois();
        if (map.hasLayer(merchantLayer)) map.removeLayer(merchantLayer);
      }
      syncPoiButton();
    });
  }
  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-merchant-add]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    addMerchantPoi(Number(button.getAttribute("data-merchant-add")));
  });

  /*
   * 右上角地点搜索：点按钮展开（输入框向左滑出 + 自动聚焦）；
   * 已经展开时，输入框里有字就再搜一次，没字就收起。
   * 回车等于"确认搜索"，失焦 / 点外部 / ESC 都会把输入框向右收回。
   */
  var searchBtn = $("mapSearchBtn");
  var searchInput = $("mapPoiSearch");
  var searchList = $("mapSearchResults");
  if (searchBtn) {
    searchBtn.addEventListener("click", function () {
      if (!state.searchOpen) {
        openBasePanel(false);
        setMapSearchOpen(true);
        return;
      }
      if (searchInput && searchInput.value.trim()) runMapSearch();
      else setMapSearchOpen(false);
    });
  }
  if (searchInput) {
    searchInput.addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      event.preventDefault();
      runMapSearch();
    });
    searchInput.addEventListener("blur", function () {
      window.setTimeout(function () {
        if (!state.searchOpen) return;
        // 焦点还在搜索这块（输入框、按钮、结果项）就当我还在用，不收
        var active = document.activeElement;
        if (active && active.closest && active.closest(".mp-search-slot")) return;
        setMapSearchOpen(false);
      }, 200);
    });
  }
  if (searchList) {
    searchList.addEventListener("click", function (event) {
      var item = event.target.closest("[data-poi-index]");
      if (!item) return;
      pickMapSearchResult(Number(item.getAttribute("data-poi-index")));
    });
  }

  var addBtn = $("mapAddBtn");
  if (addBtn) {
    addBtn.addEventListener("click", function () {
      if (!state.canAdd) {
        toast(NO_PERMISSION_TIP);
        return;
      }
      if (state.placing) {
        stopPlacing();
        return;
      }
      setActiveDockPanel(null);
      startPlacing();
    });
  }

  var catsBtn = $("mapCatsBtn");
  if (catsBtn) {
    catsBtn.addEventListener("click", function () {
      if (!state.canManageCategories) {
        toast(NO_PERMISSION_TIP);
        return;
      }
      var willOpen = activeDockPanel !== "cats";
      if (willOpen) {
        state.expandedTops.clear();
        renderCatRows();
        setCatsView("list");
      }
      setActiveDockPanel(willOpen ? "cats" : null);
    });
  }

  var importBtn = $("mapImportBtn");
  if (importBtn) {
    importBtn.addEventListener("click", function () {
      if (!state.canImport) {
        toast(NO_PERMISSION_TIP);
        return;
      }
      var willOpen = activeDockPanel !== "import";
      if (willOpen) {
        var errorEl = $("mapImportError");
        if (errorEl) errorEl.hidden = true;
        fillImportCategorySelect();
      }
      setActiveDockPanel(willOpen ? "import" : null);
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-dock-close]"), function (btn) {
    btn.addEventListener("click", function () {
      setActiveDockPanel(null);
    });
  });

  var catRows = $("mapCatRows");
  if (catRows) {
    catRows.addEventListener("click", function (event) {
      var toggle = event.target.closest("[data-cat-toggle]");
      if (toggle) {
        var toggleId = Number(toggle.getAttribute("data-cat-toggle"));
        if (state.expandedTops.has(toggleId)) state.expandedTops.delete(toggleId);
        else state.expandedTops.add(toggleId);
        renderCatRows();
        return;
      }
      var addChild = event.target.closest("[data-add-child]");
      if (addChild) {
        openCatEditor({
          mode: "create",
          parentId: Number(addChild.getAttribute("data-add-child"))
        });
        return;
      }
      var editTrigger = event.target.closest("[data-cat-edit]");
      if (editTrigger) {
        var cat = categoryById(Number(editTrigger.getAttribute("data-cat-edit")));
        if (cat) openCatEditor({ mode: "edit", cat: cat });
      }
    });
  }

  var catAdd = $("mapCatAdd");
  if (catAdd) {
    catAdd.addEventListener("click", function () {
      openCatEditor({ mode: "create", parentId: null });
    });
  }

  var catEditBack = $("mapCatEditBack");
  if (catEditBack) {
    catEditBack.addEventListener("click", function () {
      setCatsView("list");
    });
  }

  var catEditCancel = $("mapCatEditCancel");
  if (catEditCancel) {
    catEditCancel.addEventListener("click", function () {
      setCatsView("list");
    });
  }

  var catEditForm = $("mapCatEditForm");
  if (catEditForm) {
    catEditForm.addEventListener("submit", submitCatEditor);
  }

  var catEditDelete = $("mapCatEditDelete");
  if (catEditDelete) {
    catEditDelete.addEventListener("click", requestDeleteEditedCategory);
  }

  var catEditName = $("mapCatEditName");
  if (catEditName) {
    catEditName.addEventListener("input", function (event) {
      if (!event.isComposing && !catEditor.glyphTouched) {
        var glyphInput = $("mapCatEditGlyph");
        if (glyphInput) glyphInput.value = catEditName.value.trim().slice(0, 1);
      }
      syncCatPreview();
    });
    catEditName.addEventListener("compositionend", function () {
      if (!catEditor.glyphTouched) {
        var glyphInput = $("mapCatEditGlyph");
        if (glyphInput) glyphInput.value = catEditName.value.trim().slice(0, 1);
      }
      syncCatPreview();
    });
  }

  var catEditGlyph = $("mapCatEditGlyph");
  if (catEditGlyph) {
    catEditGlyph.addEventListener("input", function () {
      catEditor.glyphTouched = Boolean(catEditGlyph.value.trim());
      syncCatPreview();
    });
  }

  var catEditColor = $("mapCatEditColor");
  if (catEditColor) {
    catEditColor.addEventListener("input", syncCatPreview);
  }

  var catColorSwatches = $("mapCatColorSwatches");
  if (catColorSwatches) {
    catColorSwatches.addEventListener("click", function (event) {
      var swatch = event.target.closest(".mp-color-swatch");
      if (!swatch) return;
      var color = swatch.getAttribute("data-color");
      if (catEditColor && color) catEditColor.value = normalizeHexColor(color);
      syncCatPreview();
    });
  }

  var placeForm = $("mapPlaceForm");
  if (placeForm) placeForm.addEventListener("submit", submitPlace);

  var placeDelete = $("mapPlaceDelete");
  if (placeDelete) {
    placeDelete.addEventListener("click", function () {
      var place = placeById(state.editingId);
      closeCatPick();
      closeModal("mapPlaceModal");
      deletePlace(place);
    });
  }

  var importFile = $("mapImportFile");
  if (importFile) {
    importFile.addEventListener("change", function () {
      var file = importFile.files && importFile.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        $("mapImportText").value = String(reader.result || "");
      };
      importFileName = file.name;
      reader.readAsText(file);
    });

    // 导入文件：点击 / 拖拽（拖文件夹无用，单文件即可）
    if (window.ErrorDropZone) {
      window.ErrorDropZone.attach(importFile, {
        input: importFile,
        dropTarget: importFile.closest(".mp-field") || importFile,
        accept: [".geojson", ".json", ".kml", ".gpx", ".csv", ".tsv", ".txt"],
        multiple: false,
        folder: false,
        pickerId: "errorjiang-map-import",
        toast: toast
      });
    }
  }

  var importSubmit = $("mapImportSubmit");
  if (importSubmit) importSubmit.addEventListener("click", submitImport);

  var confirmOk = $("mapConfirmOk");
  if (confirmOk) {
    confirmOk.addEventListener("click", function () {
      resolveConfirm(true);
    });
  }
  var confirmCancel = $("mapConfirmCancel");
  if (confirmCancel) {
    confirmCancel.addEventListener("click", function () {
      resolveConfirm(false);
    });
  }

  [["mapPlaceClose", "mapPlaceModal"], ["mapPlaceCancel", "mapPlaceModal"]].forEach(function (pair) {
    var btn = $(pair[0]);
    if (btn) btn.addEventListener("click", function () {
      closeModal(pair[1]);
      if (pair[1] === "mapPlaceModal") closeCatPick();
    });
  });

  ["mapPlaceModal"].forEach(function (id) {
    var modal = $(id);
    if (!modal) return;
    modal.addEventListener("click", function (event) {
      if (event.target === modal) {
        closeModal(id);
        if (id === "mapPlaceModal") closeCatPick();
      }
    });
  });

  var confirmModal = $("mapConfirmModal");
  if (confirmModal) {
    confirmModal.addEventListener("click", function (event) {
      if (event.target === confirmModal) resolveConfirm(false);
    });
  }

  var sidebar = $("mapSidebar");
  var actionsToggle = $("mapActionsToggle");
  function isNarrowMap() {
    return window.matchMedia("(max-width: 860px)").matches;
  }
  function openSidebar() {
    setActiveDockPanel("search");
  }
  function closeSidebar() {
    if (activeDockPanel === "search") setActiveDockPanel(null);
  }

  /*
   * 手机端：从卡片顶部往下滑 = 收起检索卡片。
   * 只认竖直方向的下滑，往上滑和横向滑动都不拦；拖动时卡片跟着手指走一小段
   * （最多 80px），松手超过阈值就收起、没到就弹回。卡片本来盖在地图上层，
   * 不会把触摸事件传给地图，配合 header 上的 touch-action: none，
   * 浏览器也不会把这次拖动当成页面滚动或下拉刷新。
   */
  var sidebarHead = sidebar ? sidebar.querySelector(".mp-sidebar-head") : null;
  if (sidebarHead) {
    var swipeStartY = null;
    var swipeOffset = 0;
    var SWIPE_CLOSE_PX = 70;
    var SWIPE_MAX_PX = 80;

    sidebarHead.addEventListener(
      "touchstart",
      function (event) {
        if (!isNarrowMap() || !sidebar || !sidebar.classList.contains("is-open")) return;
        if (event.touches.length !== 1) return;
        swipeStartY = event.touches[0].clientY;
        swipeOffset = 0;
        sidebar.style.transition = "none";
      },
      { passive: true }
    );

    sidebarHead.addEventListener(
      "touchmove",
      function (event) {
        if (swipeStartY == null) return;
        var delta = event.touches[0].clientY - swipeStartY;
        if (delta <= 0) {
          swipeOffset = 0;
          sidebar.style.transform = "";
          return;
        }
        swipeOffset = delta;
        sidebar.style.transform = "translateY(" + Math.min(delta, SWIPE_MAX_PX) + "px)";
      },
      { passive: true }
    );

    function endSidebarSwipe() {
      if (swipeStartY == null) return;
      var shouldClose = swipeOffset > SWIPE_CLOSE_PX;
      swipeStartY = null;
      swipeOffset = 0;
      // 先把跟手的位移交还给 CSS（transition 恢复成 0.22s），再决定收起还是弹回
      sidebar.style.transition = "";
      sidebar.style.transform = "";
      if (shouldClose) closeSidebar();
    }

    sidebarHead.addEventListener("touchend", endSidebarSwipe);
    sidebarHead.addEventListener("touchcancel", endSidebarSwipe);
  }

  function updateToggleForViewport() {
    syncDockNavButtons();
  }
  function syncMapActions() {
    var app = $("mapApp");
    var actions = $("mapActions");
    if (!app || !actions) return;
    app.style.setProperty(
      "--mp-actions-h",
      Math.round(actions.getBoundingClientRect().height) + "px"
    );
    syncDockNavButtons(true);
    syncPopTools();
  }
  if (actionsToggle) {
    actionsToggle.addEventListener("click", function () {
      setActiveDockPanel(activeDockPanel === "search" ? null : "search");
    });
  }
  window.addEventListener("resize", syncMapActions);

  /*
   * 图标按钮的悬停提示：鼠标放上去显示，点一下就收起来（左下角那排按钮一直是这个手感，
   * 现在右上角工具列和别处的 .mp-tip 一并按这套走）。鼠标移开再进，提示照常出现。
   *
   * 直接绑在按钮上，不走 document 委托：一来「切换底图」这类按钮自己会 stopPropagation()，
   * 事件根本冒不到 document；二来有些按钮的处理函数会顺手调 lucide.createIcons() 重画图标，
   * 等事件冒到上面时 event.target 已经脱离按钮了，closest() 也找不到。
   */
  Array.prototype.forEach.call(document.querySelectorAll(".mp-tip"), function (btn) {
    btn.addEventListener("click", function (event) {
      // 键盘触发的 click（Enter / 空格）不动提示：那是读屏 / 键盘用户在找按钮名
      if (event.detail === 0) return;
      btn.classList.add("is-tip-off");
    });
    btn.addEventListener("pointerleave", function () {
      btn.classList.remove("is-tip-off");
    });
    // 触屏：点过的按钮一律不再冒提示（个别移动浏览器会把自己报成 hover: hover）
    btn.addEventListener(
      "touchstart",
      function () {
        btn.classList.add("is-tip-off");
      },
      { passive: true }
    );
  });


  var listBoxMobile = $("mapList");
  if (listBoxMobile) {
    listBoxMobile.addEventListener("click", function () {
      if (window.matchMedia("(max-width: 860px)").matches) closeSidebar();
    });
  }

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      if (
        activeDockPanel === "cats" &&
        $("mapCatsPanel") &&
        $("mapCatsPanel").getAttribute("data-view") === "edit" &&
        $("mapConfirmModal") &&
        $("mapConfirmModal").hidden
      ) {
        setCatsView("list");
        return;
      }
      stopPlacing();
      closeCatPick();
      closeModal("mapPlaceModal");
      setActiveDockPanel(null);
      setMapSearchOpen(false);
      resolveConfirm(false);
      openBasePanel(false);
    }
  });

  if (window.lucide && lucide.createIcons) lucide.createIcons();
  if (window.ErrorUploadLimits) window.ErrorUploadLimits.apply(applyUploadLimits);

  function openFootprintAddLink() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("add") !== "1") return false;
    if (!state.canAdd) {
      toast(NO_PERMISSION_TIP);
      return true;
    }
    var preset = {
      name: String(params.get("name") || "").slice(0, 120),
      address: String(params.get("address") || "").slice(0, 300),
      note: String(params.get("note") || "").slice(0, 2000)
    };
    var lat = Number(params.get("lat"));
    var lng = Number(params.get("lng"));
    var hasCoords =
      params.has("lat") &&
      params.has("lng") &&
      isFinite(lat) &&
      isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180;
    window.history.replaceState(null, "", window.location.pathname);
    if (hasCoords) {
      preset.lat = lat;
      preset.lng = lng;
      map.setView(displayLatLng(lat, lng), Math.max(map.getZoom(), 16), {
        animate: false
      });
      openPlaceModal(null, [lat, lng], preset);
    } else {
      state.searchPick = preset;
      startPlacing();
      toast("请选择准确位置");
    }
    return true;
  }

  // 初始化所有左下角面板为关闭态（含 inert 与 aria-hidden），避免焦点落入隐藏面板
  setActiveDockPanel(null);
  syncPoiButton();

  loadData(true)
    .then(function () {
      scheduleMerchantPois(0, true);
      if (openFootprintAddLink()) return;
      var placeId = Number(
        new URLSearchParams(window.location.search).get("place") || 0
      );
      if (!placeId) return;
      var place = placeById(placeId);
      if (place) {
        focusPlace(place);
      } else {
        toast("要定位的标记不存在或已删除");
      }
    })
    .catch(function (err) {
      // 数据没回来也要让操作栏现身（CSS 兜底是 1.2s，这里更快）
      syncMapActions();
      toast(err.message || "地图数据加载失败");
    });
})();
