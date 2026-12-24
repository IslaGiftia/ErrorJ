/*
 * 起始页：时钟、六引擎搜索、最近搜索、每日一句、玻璃 Dock、捷径卡片与壁纸偏好。
 * 版式对齐青柠起始页；数据仍只保存在浏览器 localStorage。
 * 内置壁纸 URL 由 /api/start/wallpaper 从 Bing 每日图取回，本地壁纸保存在当前浏览器。
 */
(function () {
  "use strict";

  var ENGINE_KEY = "errorStartEngine";
  var SHORTCUTS_KEY = "errorStartShortcutsV2";
  var HISTORY_KEY = "errorStartHistoryV1";
  var THEME_KEY = "errorStartTheme";
  var WALLPAPER_KEY = "errorStartWallpaper";
  var CUSTOM_WALLPAPER_KEY = "errorStartCustomWallpaper";
  var HISTORY_LIMIT = 8;
  var CUSTOM_LIMIT = 16;
  var DOCK_LIMIT = 24;
  var SHORTCUT_LONG_PRESS_MS = 420;
  var FALLBACK_ICON = "🔗";

  var ENGINES = [
    { id: "baidu", name: "百度", mark: "百", url: "https://www.baidu.com/s?wd=" },
    { id: "bing", name: "必应", mark: "必", url: "https://www.bing.com/search?q=" },
    { id: "google", name: "谷歌", mark: "G", url: "https://www.google.com/search?q=" },
    { id: "yandex", name: "Yandex", mark: "Y", url: "https://yandex.com/search/?text=" },
    { id: "sogou", name: "搜狗", mark: "搜", url: "https://www.sogou.com/web?query=" },
    { id: "so", name: "360 搜索", mark: "3", url: "https://www.so.com/s?q=" }
  ];

  var BUILTIN_SHORTCUTS = [
    {
      id: "errorjiang",
      custom: false,
      action: "link",
      name: "Error酱",
      url: "/",
      icon: "🏠",
      image: "/static/site/error-chan-favicon.png"
    },
    {
      id: "github",
      custom: false,
      action: "link",
      name: "GitHub",
      url: "https://github.com/IslaGiftia/ErrorJ",
      icon: "🐙"
    },
    {
      id: "theme-dark",
      custom: false,
      action: "theme",
      value: "dark",
      name: "深色主题",
      icon: "🌙"
    },
    {
      id: "theme-light",
      custom: false,
      action: "theme",
      value: "light",
      name: "浅色主题",
      icon: "☀️"
    },
    {
      id: "cloudmusic",
      custom: false,
      action: "placeholder",
      name: "云音乐",
      icon: "🎵"
    },
    {
      id: "wallpaper",
      custom: false,
      action: "wallpaper",
      name: "壁纸",
      icon: "🖼️"
    },
    {
      id: "bilibili",
      custom: false,
      action: "link",
      name: "Bilibili",
      url: "https://www.bilibili.com/",
      icon: "📺"
    }
  ];

  var QUOTES = [
    { text: "少无适俗韵，性本爱丘山。", source: "归园田居·其一" },
    { text: "人生如逆旅，我亦是行人。", source: "临江仙·送钱穆父" },
    { text: "山重水复疑无路，柳暗花明又一村。", source: "游山西村" },
    { text: "此心安处是吾乡。", source: "定风波·南海归赠王定国侍人寓娘" },
    { text: "行到水穷处，坐看云起时。", source: "终南别业" },
    { text: "人间有味是清欢。", source: "浣溪沙·细雨斜风作晓寒" },
    { text: "落霞与孤鹜齐飞，秋水共长天一色。", source: "滕王阁序" },
    { text: "长风破浪会有时，直挂云帆济沧海。", source: "行路难·其一" },
    { text: "海内存知己，天涯若比邻。", source: "送杜少府之任蜀州" },
    { text: "采菊东篱下，悠然见南山。", source: "饮酒·其五" },
    { text: "小舟从此逝，江海寄余生。", source: "临江仙·夜饮东坡醒复醉" },
    { text: "今夜偏知春气暖，虫声新透绿窗纱。", source: "月夜" },
    { text: "惟将终夜常开眼，报答平生未展眉。", source: "遣悲怀三首·其三" },
    { text: "醉后不知天在水，满船清梦压星河。", source: "题龙阳县青草湖" }
  ];

  /*
   * 底部入口的页面权限。null / 未命中 = 公开或未知路径，交给服务端最终判断。
   * module：需要 <module>:view 或 <module>:write；admin：仅管理员；
   * permission：指定权限点；guest：游客页面开关（登录账号直接可看）；
   * map：使用 /api/auth/status 的 map_allowed。
   */
  var PAGE_RULES = [
    { re: /^\/inventory(?:\/|$)/, module: "inventory", label: "仓库" },
    { re: /^\/bookmarks(?:\/|$)/, module: "bookmarks", label: "书签" },
    { re: /^\/notes(?:\/|$)/, module: "notes", label: "笔记" },
    { re: /^\/workbench(?:\/|$)/, admin: true, label: "工作台" },
    { re: /^\/agent(?:\/|$)/, admin: true, label: "鲸鲸" },
    { re: /^\/(?:finance|aa)(?:\/|$)/, permission: "aa:view", label: "财务" },
    { re: /^\/map(?:\/|$)/, map: true, label: "足迹" },
    { re: /^\/messages(?:\/|$)/, guest: "guest:page:messages", label: "留言" },
    { re: /^\/moments(?:\/|$)/, guest: "guest:page:moments", label: "动态" },
    { re: /^\/downloads(?:\/|$)/, guest: "guest:page:downloads", label: "下载" },
    { re: /^\/files(?:\/|$)/, guest: "guest:page:files", label: "文件" },
    { re: /^\/music(?:\/|$)/, guest: "guest:page:music", label: "歌单" },
    { re: /^\/books(?:\/|$)/, guest: "guest:page:books", label: "书架" },
    {
      re: /^\/recommendations(?:\/|$)/,
      guest: "guest:page:recommendations",
      label: "内容"
    },
    {
      re: /^\/references(?:\/|$)/,
      guest: "guest:page:references",
      label: "参考项目"
    }
  ];

  var DOMAIN_RE = /^((localhost|(\d{1,3}\.){3}\d{1,3})|([a-z0-9-]+\.)+[a-z]{2,})(:\d{1,5})?(\/[^\s]*)?(\?[^\s]*)?$/i;

  var body = document.body;
  var input = document.getElementById("spQuery");
  var searchForm = document.getElementById("spSearch");
  var submitBtn = document.getElementById("spSubmit");
  var engineBtn = document.getElementById("spEngine");
  var engineName = document.getElementById("spEngineName");
  var engineMenu = document.getElementById("spEngineMenu");
  var historyMenu = document.getElementById("spHistory");
  var historyList = document.getElementById("spHistoryList");
  var historyClear = document.getElementById("spHistoryClear");
  var timeEl = document.getElementById("spTime");
  var quote = document.getElementById("spQuote");
  var quoteText = document.getElementById("spQuoteText");
  var quoteSource = document.getElementById("spQuoteSource");
  var quoteNext = document.getElementById("spQuoteNext");
  var dock = document.getElementById("spDock");
  var grid = document.getElementById("spGrid");
  var panel = document.getElementById("spPanel");
  var overlay = document.getElementById("spPanelBackdrop");
  var panelClose = document.getElementById("spPanelClose");
  var shortcutGrid = document.getElementById("spShortcutGrid");
  var form = document.getElementById("spLinkForm");
  var iconInput = document.getElementById("spLinkIcon");
  var nameInput = document.getElementById("spLinkName");
  var urlInput = document.getElementById("spLinkUrl");
  var errorEl = document.getElementById("spLinkError");
  var cancelBtn = document.getElementById("spLinkCancel");
  var wallpaperPanel = document.getElementById("spWallpaperPanel");
  var wallpaperClose = document.getElementById("spWallpaperClose");
  var wallpaperGrid = document.getElementById("spWallpaperGrid");
  var wallpaperCustom = document.getElementById("spWallpaperCustom");
  var wallpaperFile = document.getElementById("spWallpaperFile");
  var sweep = document.getElementById("spSweep");
  var wallpaper = document.getElementById("spWallpaper");
  var wallpaperCredit = document.getElementById("spWallpaperCredit");
  var footer = document.getElementById("spFooter");
  var footerClose = document.getElementById("spFooterClose");
  var footerRestore = document.getElementById("spFooterRestore");
  var toast = document.getElementById("spToast");
  var allShortcutsBtn = null;
  var activePanel = null;
  var keyboardMode = false;
  var skipHistoryOnFocus = false;

  var access = {
    ready: false,
    enabled: false,
    authenticated: false,
    owner: false,
    admin: false,
    permissions: [],
    guestPages: [],
    mapAllowed: null
  };
  var toastTimer = null;
  var toastHideTimer = null;

  var state = {
    engine: "bing",
    shortcuts: [],
    customShortcuts: [],
    shortcutOrder: [],
    history: [],
    wallpapers: [],
    wallpaperIndex: 0,
    wallpaperMode: "builtin",
    customWallpaper: "",
    quoteIndex: 0,
    menuTimer: null,
    historyTimer: null,
    panelTimer: null
  };

  /* ---------- 本地存储 ---------- */

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {}
  }

  function readText(key) {
    try {
      return localStorage.getItem(key) || "";
    } catch (err) {
      return "";
    }
  }

  function writeText(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (err) {}
  }

  /* ---------- 地址与链接 ---------- */

  function looksLikeUrl(value) {
    var text = String(value || "").trim();
    if (!text || /\s/.test(text)) return false;
    if (/^https?:\/\/\S+$/i.test(text)) return true;
    return DOMAIN_RE.test(text);
  }

  function directUrl(value) {
    var text = String(value || "").trim();
    return /^https?:\/\//i.test(text) ? text : "https://" + text;
  }

  function normalizeLink(raw) {
    var value = String(raw || "").trim();
    if (!value) return "";
    if (value.charAt(0) === "/" && value.charAt(1) !== "/") return value;
    if (/^https?:\/\/\S+$/i.test(value)) return value;
    if (DOMAIN_RE.test(value)) return "https://" + value;
    return "";
  }

  function sanitizeLink(item) {
    if (!item || typeof item !== "object") return null;
    var name = String(item.name || "").trim().slice(0, 24);
    var url = normalizeLink(item.url);
    if (!name || !url) return null;
    var icon = String(item.icon || "").trim().slice(0, 8) || FALLBACK_ICON;
    return { name: name, url: url, icon: icon };
  }

  function sanitizeCustomShortcut(item) {
    var link = sanitizeLink(item);
    if (!link || !item) return null;
    var id = String(item.id || "").trim();
    if (!/^custom-[a-z0-9-]{1,48}$/.test(id)) return null;
    return {
      id: id,
      custom: true,
      action: "link",
      name: link.name,
      url: link.url,
      icon: link.icon
    };
  }

  function sanitizeCustomShortcuts(list) {
    if (!Array.isArray(list)) return [];
    var shortcuts = [];
    var seen = {};
    list.slice(0, CUSTOM_LIMIT).forEach(function (item) {
      var shortcut = sanitizeCustomShortcut(item);
      if (!shortcut || seen[shortcut.id]) return;
      seen[shortcut.id] = true;
      shortcuts.push(shortcut);
    });
    return shortcuts;
  }

  function copyShortcut(item) {
    var copy = {};
    for (var key in item) {
      if (Object.prototype.hasOwnProperty.call(item, key)) copy[key] = item[key];
    }
    return copy;
  }

  function sanitizeHistory(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    var items = [];
    list.forEach(function (item) {
      var text = String(item || "").trim().slice(0, 60);
      if (!text || seen[text]) return;
      seen[text] = true;
      items.push(text);
    });
    return items.slice(0, HISTORY_LIMIT);
  }

  function isExternal(url) {
    try {
      return new URL(url, window.location.href).origin !== window.location.origin;
    } catch (err) {
      return false;
    }
  }

  function linkHost(url) {
    if (url.charAt(0) === "/") return "站内 · " + url;
    try {
      return new URL(url, window.location.href).hostname;
    } catch (err) {
      return url;
    }
  }

  function engineById(id) {
    for (var i = 0; i < ENGINES.length; i += 1) {
      if (ENGINES[i].id === id) return ENGINES[i];
    }
    return ENGINES[0];
  }

  function cloneBuiltinShortcuts() {
    return BUILTIN_SHORTCUTS.map(copyShortcut);
  }

  /* ---------- 时钟 ---------- */

  function pad2(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function renderClock() {
    var now = new Date();
    var text = pad2(now.getHours()) + ":" + pad2(now.getMinutes());
    timeEl.textContent = text;
    timeEl.dateTime = now.toISOString();
    timeEl.title =
      now.getFullYear() +
      " 年 " +
      (now.getMonth() + 1) +
      " 月 " +
      now.getDate() +
      " 日 · " +
      ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"][
        now.getDay()
      ];
    timeEl.setAttribute("aria-label", "当前时间 " + text + "，" + timeEl.title);
  }

  /* ---------- 主题 ---------- */

  function themePref() {
    return readText(THEME_KEY) || "auto";
  }

  function applyTheme(pref, animate) {
    var dark =
      pref === "dark" ||
      (pref === "auto" &&
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    writeText(THEME_KEY, pref);
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", dark ? "#121212" : "#eef1f5");
    }
    syncThemeShortcuts();
    if (animate) runSweep();
  }

  function syncThemeShortcuts() {
    var current =
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "dark"
        : "light";
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-shortcut-theme]"),
      function (node) {
        var active = node.getAttribute("data-shortcut-theme") === current;
        node.classList.toggle("is-current", active);
        node.setAttribute("aria-pressed", active ? "true" : "false");
      }
    );
  }

  function runSweep() {
    if (!sweep) return;
    sweep.classList.remove("is-running");
    void sweep.offsetWidth;
    sweep.classList.add("is-running");
  }

  sweep.addEventListener("animationend", function () {
    sweep.classList.remove("is-running");
  });

  window.addEventListener("storage", function (event) {
    if (event.key === THEME_KEY) applyTheme(event.newValue || "auto", false);
  });

  if (window.matchMedia) {
    var themeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    var onSystemThemeChange = function () {
      if (themePref() === "auto") applyTheme("auto", false);
    };
    if (themeQuery.addEventListener) themeQuery.addEventListener("change", onSystemThemeChange);
    else if (themeQuery.addListener) themeQuery.addListener(onSystemThemeChange);
  }

  /* ---------- 备案号隐藏 ---------- */

  function applyFooterHidden(hidden) {
    if (hidden) document.documentElement.setAttribute("data-footer-hidden", "1");
    else document.documentElement.removeAttribute("data-footer-hidden");
    if (footerRestore) footerRestore.hidden = !hidden;
  }

  footerClose.addEventListener("click", function () {
    applyFooterHidden(true);
  });

  footerRestore.addEventListener("click", function () {
    applyFooterHidden(false);
  });

  /* ---------- 页面权限 ---------- */

  function pageRuleFor(path) {
    if (!path) return null;
    if (path === "/" || path === "/index.html" || path === "/start") return null;
    if (path === "/login" || path === "/register" || path === "/reporting") {
      return null;
    }
    if (path === "/docs" || path.indexOf("/docs/") === 0) return null;
    for (var i = 0; i < PAGE_RULES.length; i += 1) {
      if (PAGE_RULES[i].re.test(path)) return PAGE_RULES[i];
    }
    return null;
  }

  function canAccessRule(rule) {
    if (!rule) return true;
    // 权限状态还没回来时先放行，服务端仍会做最终校验
    if (!access.ready) return true;
    // 本地模式（未启用访问密码）所有页面都能开
    if (access.enabled === false) return true;
    if (access.owner || access.admin) return true;
    if (rule.admin) return false;
    if (rule.map) return access.mapAllowed !== false;
    if (rule.guest) {
      if (!access.authenticated) {
        return access.guestPages.indexOf(rule.guest) >= 0;
      }
      return true;
    }
    if (rule.module) {
      if (!access.authenticated) return false;
      return (
        access.permissions.indexOf(rule.module + ":view") >= 0 ||
        access.permissions.indexOf(rule.module + ":write") >= 0
      );
    }
    if (rule.permission) {
      if (!access.authenticated) return false;
      return access.permissions.indexOf(rule.permission) >= 0;
    }
    return true;
  }

  function linkPath(href) {
    try {
      var url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return null;
      return url.pathname || "/";
    } catch (err) {
      return null;
    }
  }

  function linkLabel(link, rule) {
    var label = link.getAttribute("data-label") || "";
    if (!label) {
      var nameNode = link.querySelector(".ls-link-name");
      if (nameNode) label = nameNode.textContent;
    }
    if (!label) label = link.textContent;
    if (!label && rule) label = rule.label;
    return String(label || "该页面").trim();
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    if (toastHideTimer) {
      clearTimeout(toastHideTimer);
      toastHideTimer = null;
    }
    void toast.offsetHeight;
    toast.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
      toastHideTimer = window.setTimeout(function () {
        toast.hidden = true;
      }, 220);
    }, 2600);
  }

  function guardPageLink(event) {
    var link = event.target.closest ? event.target.closest("a[href]") : null;
    if (!link) return;
    if (!link.closest("#spDock") && !link.closest("#spShortcutGrid")) return;
    var path = linkPath(link.href);
    if (path === null) return;
    var rule = pageRuleFor(path);
    if (!rule || canAccessRule(rule)) return;
    event.preventDefault();
    event.stopPropagation();
    showToast("权限不足：当前账号无法打开「" + linkLabel(link, rule) + "」");
  }

  document.addEventListener("click", guardPageLink, true);
  document.addEventListener("auxclick", guardPageLink, true);

  function loadAuthStatus() {
    fetch("/api/auth/status", {
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin"
    })
      .then(function (response) {
        if (!response.ok) throw new Error("auth status");
        return response.json();
      })
      .then(function (status) {
        if (!status || typeof status !== "object") return;
        access.enabled = Boolean(status.enabled);
        access.authenticated = Boolean(status.authenticated);
        access.owner = Boolean(status.owner);
        access.admin = Boolean(status.admin);
        access.permissions = Array.isArray(status.permissions)
          ? status.permissions
          : [];
        access.guestPages = Array.isArray(status.guest_pages)
          ? status.guest_pages
          : [];
        access.mapAllowed =
          typeof status.map_allowed === "boolean" ? status.map_allowed : null;
        access.ready = true;
      })
      .catch(function () {
        // 拿不到权限状态时保持放行；服务端仍会拦截
      });
  }

  window.ErrorStartAccess = {
    ready: function () {
      return access.ready;
    },
    canOpen: function (path) {
      return canAccessRule(pageRuleFor(String(path || "")));
    }
  };

  /* ---------- 搜索引擎 ---------- */

  function renderEngineMenu() {
    engineMenu.textContent = "";
    ENGINES.forEach(function (engine, index) {
      var option = document.createElement("button");
      option.type = "button";
      option.className = "ls-engine-option";
      option.setAttribute("role", "option");
      option.setAttribute("data-engine", engine.id);
      option.setAttribute(
        "aria-selected",
        engine.id === state.engine ? "true" : "false"
      );

      var badge = document.createElement("span");
      badge.className = "ls-engine-badge";
      badge.textContent = engine.mark;

      var name = document.createElement("span");
      name.className = "ls-engine-name";
      name.textContent = engine.name;

      var key = document.createElement("kbd");
      key.textContent = "Alt+" + (index + 1);

      option.append(badge, name, key);
      engineMenu.append(option);
    });
  }

  function setEngine(id) {
    state.engine = engineById(id).id;
    var engine = engineById(state.engine);
    engineName.textContent = engine.mark;
    engineBtn.title = engine.name + "（Tab 切换）";
    writeText(ENGINE_KEY, state.engine);
    renderEngineMenu();
  }

  function cycleEngine(step) {
    var index = 0;
    for (var i = 0; i < ENGINES.length; i += 1) {
      if (ENGINES[i].id === state.engine) index = i;
    }
    var next = (index + step + ENGINES.length) % ENGINES.length;
    setEngine(ENGINES[next].id);
  }

  function showMenu(menu, timerName) {
    if (state[timerName]) {
      clearTimeout(state[timerName]);
      state[timerName] = null;
    }
    menu.hidden = false;
    void menu.offsetHeight;
    menu.classList.add("is-open");
  }

  function hideMenu(menu, timerName) {
    if (menu.hidden) return;
    menu.classList.remove("is-open");
    state[timerName] = window.setTimeout(function () {
      menu.hidden = true;
      state[timerName] = null;
    }, 180);
  }

  function openEngineMenu(focusOption) {
    hideHistory();
    showMenu(engineMenu, "menuTimer");
    engineBtn.setAttribute("aria-expanded", "true");
    setSearching(true);
    if (focusOption) {
      var current = engineMenu.querySelector(
        '[data-engine="' + state.engine + '"]'
      );
      if (current) current.focus({ preventScroll: true });
    }
  }

  function closeEngineMenu(focusButton) {
    if (engineMenu.hidden) return;
    hideMenu(engineMenu, "menuTimer");
    engineBtn.setAttribute("aria-expanded", "false");
    if (focusButton) engineBtn.focus({ preventScroll: true });
    window.setTimeout(function () {
      if (
        document.activeElement !== input &&
        historyMenu.hidden &&
        !isAnyPanelOpen()
      ) {
        setSearching(false);
      }
    }, 0);
  }

  engineBtn.addEventListener("click", function () {
    if (engineMenu.hidden) openEngineMenu(false);
    else closeEngineMenu(false);
  });

  engineBtn.addEventListener("keydown", function (event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openEngineMenu(true);
    }
  });

  engineMenu.addEventListener("click", function (event) {
    var option = event.target.closest(".ls-engine-option");
    if (!option) return;
    setEngine(option.getAttribute("data-engine"));
    closeEngineMenu(false);
    input.focus({ preventScroll: true });
  });

  engineMenu.addEventListener("keydown", function (event) {
    var options = Array.prototype.slice.call(
      engineMenu.querySelectorAll(".ls-engine-option")
    );
    var index = options.indexOf(document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      options[(index + 1 + options.length) % options.length].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      options[(index - 1 + options.length) % options.length].focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      options[0].focus();
    } else if (event.key === "End") {
      event.preventDefault();
      options[options.length - 1].focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeEngineMenu(true);
    } else if (event.key === "Tab") {
      closeEngineMenu(false);
    }
  });

  /* ---------- 搜索 ---------- */

  function setSearching(on) {
    body.classList.toggle("is-searching", Boolean(on));
  }

  function rememberSearch(query) {
    state.history = [query]
      .concat(
        state.history.filter(function (item) {
          return item !== query;
        })
      )
      .slice(0, HISTORY_LIMIT);
    writeJSON(HISTORY_KEY, state.history);
    renderHistory();
  }

  function runSearch(newTab) {
    var query = input.value.trim();
    if (!query) {
      input.focus({ preventScroll: true });
      return;
    }
    var url;
    if (looksLikeUrl(query)) {
      url = directUrl(query);
    } else {
      url = engineById(state.engine).url + encodeURIComponent(query);
      rememberSearch(query);
    }
    if (newTab) window.open(url, "_blank", "noopener");
    else window.location.href = url;
  }

  function updateSubmitLabel() {
    var isUrl = looksLikeUrl(input.value);
    submitBtn.title = isUrl ? "打开这个网址" : "搜索";
    submitBtn.setAttribute("aria-label", isUrl ? "打开这个网址" : "搜索");
  }

  searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    runSearch(event.ctrlKey || event.metaKey);
  });

  input.addEventListener("input", function () {
    if (input.value.trim()) hideHistory();
    updateSubmitLabel();
  });

  input.addEventListener("focus", function () {
    setSearching(true);
    if (skipHistoryOnFocus) {
      skipHistoryOnFocus = false;
      return;
    }
    if (!input.value.trim()) showHistory();
  });

  input.addEventListener("blur", function () {
    window.setTimeout(function () {
      var active = document.activeElement;
      if (searchForm.contains(active)) return;
      if (active && active.closest && active.closest(".ls-quote-next")) return;
      if (isAnyPanelOpen()) return;
      setSearching(false);
    }, 120);
  });

  input.addEventListener("keydown", function (event) {
    if (event.key === "Tab" && !event.shiftKey && engineMenu.hidden) {
      event.preventDefault();
      hideHistory();
      cycleEngine(1);
    } else if (event.key === "Escape") {
      if (!engineMenu.hidden) {
        closeEngineMenu(false);
      } else if (!historyMenu.hidden) {
        hideHistory();
      } else if (input.value) {
        input.value = "";
      } else {
        input.blur();
      }
    }
  });

  searchForm.addEventListener("click", function (event) {
    if (event.target.closest("button")) return;
    if (event.target === input) return;
    input.focus({ preventScroll: true });
  });

  document.addEventListener(
    "pointerdown",
    function (event) {
      if (isAnyPanelOpen()) return;
      if (searchForm.contains(event.target)) return;
      if (event.target.closest(".ls-quote-next")) return;
      if (document.activeElement === input) input.blur();
      setSearching(false);
      closeEngineMenu(false);
      hideHistory();
    },
    true
  );

  document.addEventListener("click", function (event) {
    if (!searchForm.contains(event.target)) {
      closeEngineMenu(false);
      hideHistory();
      if (
        !isAnyPanelOpen() &&
        !event.target.closest(".ls-quote-next")
      ) {
        setSearching(false);
      }
    }
  });

  /*
   * 浏览器返回 / 前进到起始页时会恢复搜索框里的旧文字（含 bfcache）。
   * 回到起始页后把输入清空，并确保刚才输入的搜索词已经进入历史记录。
   */
  function resetSearchAfterReturn() {
    var pending = input.value.trim();
    if (pending && !looksLikeUrl(pending)) rememberSearch(pending);
    input.value = "";
    updateSubmitLabel();
    hideHistory();
    closeEngineMenu(false);
    if (document.activeElement === input) input.blur();
    setSearching(false);
  }

  window.addEventListener("pageshow", function (event) {
    var navigation = null;
    if (window.performance && performance.getEntriesByType) {
      navigation = performance.getEntriesByType("navigation")[0] || null;
    }
    if (!event.persisted && !(navigation && navigation.type === "back_forward")) {
      return;
    }
    resetSearchAfterReturn();
  });

  /* ---------- 最近搜索 ---------- */

  function renderHistory() {
    historyList.textContent = "";
    state.history.forEach(function (query) {
      var item = document.createElement("button");
      item.type = "button";
      item.className = "ls-history-item";
      item.title = "搜索：" + query;

      var icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("fill", "none");
      icon.setAttribute("stroke", "currentColor");
      icon.setAttribute("stroke-width", "2");
      icon.setAttribute("stroke-linecap", "round");
      icon.setAttribute("stroke-linejoin", "round");
      icon.setAttribute("aria-hidden", "true");
      var circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", "12");
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "9");
      var hand = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hand.setAttribute("d", "M12 7v5l3 2");
      icon.append(circle, hand);

      var text = document.createElement("span");
      text.textContent = query;

      item.append(icon, text);
      item.addEventListener("click", function () {
        input.value = query;
        hideHistory();
        runSearch(false);
      });
      historyList.append(item);
    });
  }

  function showHistory() {
    if (!state.history.length || !engineMenu.hidden) return;
    showMenu(historyMenu, "historyTimer");
  }

  function hideHistory() {
    if (historyMenu.hidden) return;
    hideMenu(historyMenu, "historyTimer");
  }

  historyClear.addEventListener("click", function () {
    state.history = [];
    writeJSON(HISTORY_KEY, []);
    renderHistory();
    hideHistory();
    input.focus({ preventScroll: true });
  });

  /* ---------- 每日一句 ---------- */

  function renderQuote(animate) {
    var item = QUOTES[state.quoteIndex];
    if (!item) return;
    var apply = function () {
      quoteText.textContent = "「" + item.text + "」";
      quoteSource.textContent = "—— " + item.source;
      quote.classList.remove("is-changing");
    };
    if (!animate) {
      apply();
      return;
    }
    quote.classList.add("is-changing");
    window.setTimeout(apply, 180);
  }

  quoteNext.addEventListener("click", function () {
    // 点换句按钮时把焦点还给搜索框，避免搜索态被结束、便签跟着消失
    if (document.activeElement !== input) {
      skipHistoryOnFocus = true;
      input.focus({ preventScroll: true });
    }
    hideHistory();
    setSearching(true);
    state.quoteIndex = (state.quoteIndex + 1) % QUOTES.length;
    renderQuote(true);
  });

  /* ---------- 壁纸 ---------- */

  function activeWallpaperItem() {
    if (state.wallpaperMode === "custom" && state.customWallpaper) {
      return {
        url: state.customWallpaper,
        credit: "壁纸：本地图片（仅保存在当前浏览器）",
        title: "本地图片",
        custom: true
      };
    }
    if (!state.wallpapers.length) return null;
    var index = state.wallpaperIndex;
    if (!(index >= 0 && index < state.wallpapers.length)) index = 0;
    var item = state.wallpapers[index];
    return {
      url: item.url,
      credit: item.copyright ? "壁纸：" + item.copyright : "壁纸：Bing 每日一图",
      title: item.title || "Bing 每日一图",
      custom: false
    };
  }

  function applyWallpaper(fade) {
    var item = activeWallpaperItem();
    if (!item) {
      wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
      wallpaper.classList.remove("is-ready");
      return;
    }
    wallpaperCredit.textContent = item.credit;
    wallpaper.classList.remove("is-ready");
    var setSource = function () {
      wallpaper.onload = function () {
        wallpaper.classList.add("is-ready");
      };
      wallpaper.onerror = function () {
        wallpaper.classList.remove("is-ready");
        if (item.custom) {
          state.customWallpaper = "";
          state.wallpaperMode = "builtin";
          writeText(WALLPAPER_KEY, "0");
          try {
            localStorage.removeItem(CUSTOM_WALLPAPER_KEY);
          } catch (err) {}
          applyWallpaper(false);
          renderWallpaperPanel();
          showToast("本地壁纸加载失败，已切回内置壁纸。");
        } else {
          wallpaperCredit.textContent = "壁纸加载失败，已使用渐变背景";
        }
      };
      wallpaper.src = item.url;
    };
    if (fade) window.setTimeout(setSource, 200);
    else setSource();
  }

  function selectWallpaperMode() {
    var raw = readText(WALLPAPER_KEY).trim();
    if (raw === "custom" && state.customWallpaper) {
      state.wallpaperMode = "custom";
      state.wallpaperIndex = 0;
      return;
    }
    state.wallpaperMode = "builtin";
    var stored = parseInt(raw, 10);
    state.wallpaperIndex =
      Number.isFinite(stored) &&
      stored >= 0 &&
      stored < state.wallpapers.length
        ? stored
        : 0;
  }

  function loadWallpapers() {
    state.customWallpaper = readText(CUSTOM_WALLPAPER_KEY);
    selectWallpaperMode();
    if (state.wallpaperMode === "custom") applyWallpaper(false);
    fetch("/api/start/wallpaper", {
      headers: { Accept: "application/json" },
      cache: "no-store"
    })
      .then(function (response) {
        if (!response.ok) throw new Error("wallpaper");
        return response.json();
      })
      .then(function (data) {
        var items = Array.isArray(data.items) ? data.items : [];
        state.wallpapers = items.filter(function (item) {
          return item && typeof item.url === "string" && item.url.indexOf("https://") === 0;
        });
        selectWallpaperMode();
        applyWallpaper(false);
        if (activePanel === wallpaperPanel) renderWallpaperPanel();
      })
      .catch(function () {
        if (state.wallpaperMode === "custom" && state.customWallpaper) {
          applyWallpaper(false);
        } else {
          wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
        }
        if (activePanel === wallpaperPanel) renderWallpaperPanel();
      });
  }

  function chooseBuiltinWallpaper(index) {
    if (!Number.isFinite(index) || index < 0 || index >= state.wallpapers.length) return;
    state.wallpaperMode = "builtin";
    state.wallpaperIndex = index;
    writeText(WALLPAPER_KEY, String(index));
    applyWallpaper(true);
    renderWallpaperPanel();
  }

  function chooseCustomWallpaper() {
    if (!state.customWallpaper) return;
    state.wallpaperMode = "custom";
    writeText(WALLPAPER_KEY, "custom");
    applyWallpaper(true);
    renderWallpaperPanel();
  }

  function readWallpaperFile(file) {
    if (!file || !/^image\//.test(String(file.type || ""))) {
      showToast("请选择图片文件。");
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () {
      showToast("图片读取失败，请重试。");
    };
    reader.onload = function () {
      var image = new Image();
      image.onload = function () {
        if (!image.naturalWidth || !image.naturalHeight) {
          showToast("这张图片无法读取，请换一张试试。");
          return;
        }
        var maxWidth = 1920;
        var maxHeight = 1200;
        var scale = Math.min(
          1,
          maxWidth / image.naturalWidth,
          maxHeight / image.naturalHeight
        );
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        var context = canvas.getContext("2d");
        if (!context) {
          showToast("当前浏览器无法处理这张图片，请换一张试试。");
          return;
        }
        context.fillStyle = "#111";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        var dataUrl;
        try {
          dataUrl = canvas.toDataURL("image/jpeg", 0.84);
        } catch (err) {
          showToast("这张图片无法保存，请换一张试试。");
          return;
        }
        try {
          localStorage.setItem(CUSTOM_WALLPAPER_KEY, dataUrl);
        } catch (err) {
          showToast("图片太大，浏览器无法保存为壁纸，请选择较小的图片。");
          return;
        }
        state.customWallpaper = dataUrl;
        state.wallpaperMode = "custom";
        state.wallpaperIndex = 0;
        writeText(WALLPAPER_KEY, "custom");
        applyWallpaper(true);
        renderWallpaperPanel();
        showToast("已设为壁纸");
      };
      image.onerror = function () {
        showToast("这张图片无法读取，请换一张试试。");
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function wallpaperCheckNode() {
    var check = document.createElement("span");
    check.className = "ls-wallpaper-pick-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    return check;
  }

  function renderWallpaperPanel() {
    if (!wallpaperGrid || !wallpaperCustom) return;
    wallpaperCustom.textContent = "";

    var row = document.createElement("div");
    row.className = "ls-wallpaper-custom-row";
    var tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ls-wallpaper-custom-tile";
    var copy = document.createElement("div");
    copy.className = "ls-wallpaper-custom-copy";
    var lead = document.createElement("p");
    lead.className = "ls-wallpaper-lead";
    lead.textContent = "将喜爱的图片设为壁纸";
    var note = document.createElement("p");
    note.className = "ls-wallpaper-note";
    note.textContent =
      "支持 JPG、PNG、WebP；图片仅保存在当前浏览器，不会上传到服务器。";
    var actions = document.createElement("div");
    actions.className = "ls-wallpaper-custom-actions";
    var upload = document.createElement("button");
    upload.type = "button";
    upload.className = "ls-btn";
    upload.setAttribute("data-wallpaper-upload", "1");

    if (state.customWallpaper) {
      var customActive = state.wallpaperMode === "custom";
      tile.setAttribute("data-wallpaper-custom", "1");
      tile.setAttribute("aria-label", "使用本地壁纸");
      tile.setAttribute("aria-pressed", customActive ? "true" : "false");
      if (customActive) tile.classList.add("is-active");
      var customImage = document.createElement("img");
      customImage.src = state.customWallpaper;
      customImage.alt = "";
      tile.append(customImage);
      if (customActive) tile.append(wallpaperCheckNode());
      upload.textContent = "更换本地图片";
    } else {
      tile.setAttribute("data-wallpaper-upload", "1");
      tile.setAttribute("aria-label", "上传本地图片作为壁纸");
      var plus = document.createElement("span");
      plus.className = "ls-wallpaper-upload-plus";
      plus.setAttribute("aria-hidden", "true");
      plus.textContent = "＋";
      var pick = document.createElement("span");
      pick.className = "ls-wallpaper-upload-label";
      pick.textContent = "选择图片";
      tile.append(plus, pick);
      upload.textContent = "上传本地图片";
    }

    actions.append(upload);
    copy.append(lead, note, actions);
    row.append(tile, copy);
    wallpaperCustom.append(row);

    wallpaperGrid.textContent = "";
    if (!state.wallpapers.length) {
      var empty = document.createElement("p");
      empty.className = "ls-wallpaper-empty";
      empty.textContent = "内置壁纸暂不可用，仍可上传本地图片。";
      wallpaperGrid.append(empty);
    } else {
      state.wallpapers.forEach(function (item, index) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "ls-wallpaper-tile";
        button.setAttribute("data-wallpaper-index", String(index));
        var active = state.wallpaperMode === "builtin" && state.wallpaperIndex === index;
        if (active) button.classList.add("is-active");
        button.setAttribute("aria-pressed", active ? "true" : "false");
        button.setAttribute("aria-label", "使用壁纸：" + (item.title || "Bing 每日一图"));
        if (item.copyright) button.title = item.copyright;
        var thumb = document.createElement("img");
        thumb.src = item.url;
        thumb.alt = "";
        thumb.loading = "lazy";
        thumb.referrerPolicy = "no-referrer";
        button.append(thumb);
        if (active) button.append(wallpaperCheckNode());
        wallpaperGrid.append(button);
      });
    }
    var current = activeWallpaperItem();
    wallpaperCredit.textContent = current
      ? current.credit
      : "背景：渐变（内置壁纸暂不可用）";
  }

  wallpaperCustom.addEventListener("click", function (event) {
    if (event.target.closest("[data-wallpaper-upload]")) {
      wallpaperFile.click();
      return;
    }
    if (event.target.closest("[data-wallpaper-custom]")) {
      chooseCustomWallpaper();
    }
  });

  wallpaperGrid.addEventListener("click", function (event) {
    var button = event.target.closest("[data-wallpaper-index]");
    if (!button) return;
    chooseBuiltinWallpaper(parseInt(button.getAttribute("data-wallpaper-index"), 10));
  });

  wallpaperFile.addEventListener("change", function () {
    var file = wallpaperFile.files && wallpaperFile.files[0];
    wallpaperFile.value = "";
    readWallpaperFile(file);
  });

  /* ---------- Dock 与捷径 ---------- */

  function renderShortcutIcon(shortcut, className) {
    var icon = document.createElement("span");
    icon.className = className;
    icon.setAttribute("aria-hidden", "true");
    if (shortcut.image) {
      var image = document.createElement("img");
      image.src = shortcut.image;
      image.alt = "";
      image.draggable = false;
      icon.append(image);
    } else {
      icon.textContent = shortcut.icon || FALLBACK_ICON;
    }
    return icon;
  }

  function shortcutControl(shortcut, compact) {
    var node = document.createElement(shortcut.action === "link" ? "a" : "button");
    node.className = compact ? "ls-tile" : "ls-shortcut-card";
    node.setAttribute("data-shortcut-id", shortcut.id);
    node.setAttribute("data-label", shortcut.name);
    node.setAttribute("aria-label", shortcut.name);
    node.title = shortcut.name;
    if (shortcut.action === "link") {
      node.href = shortcut.url;
      node.draggable = false;
      if (isExternal(shortcut.url)) {
        node.target = "_blank";
        node.rel = "noopener noreferrer";
      }
    } else {
      node.type = "button";
      if (shortcut.action === "theme") {
        node.setAttribute("data-shortcut-theme", shortcut.value);
      }
    }
    node.append(
      renderShortcutIcon(shortcut, compact ? "ls-tile-emoji" : "ls-shortcut-icon")
    );
    if (!compact) {
      var name = document.createElement("span");
      name.className = "ls-shortcut-name";
      name.textContent = shortcut.name;
      node.append(name);
    }
    if (shortcut.action !== "link") {
      node.addEventListener("click", function (event) {
        event.preventDefault();
        if (shortcut.action === "theme") {
          applyTheme(shortcut.value, true);
        } else if (shortcut.action === "placeholder") {
          showToast("云音乐页面即将上线。");
        } else if (shortcut.action === "wallpaper") {
          openWallpaperPanel();
        }
      });
    }
    return node;
  }

  function rebuildShortcuts() {
    var lookup = {};
    var seen = {};
    BUILTIN_SHORTCUTS.forEach(function (item) {
      lookup[item.id] = item;
    });
    state.customShortcuts.forEach(function (item) {
      lookup[item.id] = item;
    });
    var ordered = [];
    state.shortcutOrder.forEach(function (id) {
      var item = lookup[id];
      if (!item || seen[id]) return;
      seen[id] = true;
      ordered.push(item);
    });
    BUILTIN_SHORTCUTS.forEach(function (item) {
      if (!seen[item.id]) {
        seen[item.id] = true;
        ordered.push(item);
      }
    });
    state.customShortcuts.forEach(function (item) {
      if (!seen[item.id]) {
        seen[item.id] = true;
        ordered.push(item);
      }
    });
    state.shortcuts = ordered;
    state.shortcutOrder = ordered.map(function (item) {
      return item.id;
    });
  }

  function loadShortcutState() {
    var stored = readJSON(SHORTCUTS_KEY, null);
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      state.customShortcuts = sanitizeCustomShortcuts(stored.custom);
      state.shortcutOrder = Array.isArray(stored.order)
        ? stored.order.filter(function (id) {
            return typeof id === "string";
          })
        : [];
    } else {
      state.customShortcuts = [];
      state.shortcutOrder = [];
    }
    rebuildShortcuts();
  }

  function saveShortcutState() {
    writeJSON(SHORTCUTS_KEY, {
      order: state.shortcutOrder,
      custom: state.customShortcuts
    });
  }

  function renderDock() {
    grid.textContent = "";

    allShortcutsBtn = document.createElement("button");
    allShortcutsBtn.type = "button";
    allShortcutsBtn.className = "ls-tile";
    allShortcutsBtn.id = "spAllShortcuts";
    allShortcutsBtn.setAttribute("data-label", "所有捷径");
    allShortcutsBtn.setAttribute("aria-label", "打开所有捷径");
    allShortcutsBtn.title = "所有捷径";
    var gridIcon = document.createElement("span");
    gridIcon.className = "ls-grid-icon";
    gridIcon.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 9; i += 1) gridIcon.append(document.createElement("i"));
    allShortcutsBtn.append(gridIcon);
    allShortcutsBtn.addEventListener("click", openPanel);
    grid.append(allShortcutsBtn);

    state.shortcuts.slice(0, DOCK_LIMIT).forEach(function (shortcut) {
      grid.append(shortcutControl(shortcut, true));
    });
    syncThemeShortcuts();
  }

  /* ---------- 所有捷径卡片 ---------- */

  var shortcutRemoveTimer = null;

  function openShortcutForm() {
    if (!form) return;
    if (state.customShortcuts.length >= CUSTOM_LIMIT) {
      showToast("最多可添加 " + CUSTOM_LIMIT + " 个自定义网站。");
      return;
    }
    iconInput.value = "";
    nameInput.value = "";
    urlInput.value = "";
    errorEl.hidden = true;
    errorEl.textContent = "";
    form.hidden = false;
    var body = document.getElementById("spShortcutBody");
    if (body) body.scrollTop = 0;
    nameInput.focus({ preventScroll: true });
  }

  function closeShortcutForm() {
    if (!form) return;
    form.hidden = true;
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  function showFormError(message, field) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    if (field) field.focus({ preventScroll: true });
  }

  function requestRemoveCustomShortcut(id, button) {
    if (button.getAttribute("data-confirm") !== "1") {
      button.setAttribute("data-confirm", "1");
      button.textContent = "确认";
      button.classList.add("is-confirm");
      if (shortcutRemoveTimer) clearTimeout(shortcutRemoveTimer);
      shortcutRemoveTimer = window.setTimeout(function () {
        shortcutRemoveTimer = null;
        if (!button.isConnected) return;
        button.removeAttribute("data-confirm");
        button.textContent = "×";
        button.classList.remove("is-confirm");
      }, 2500);
      return;
    }
    if (shortcutRemoveTimer) {
      clearTimeout(shortcutRemoveTimer);
      shortcutRemoveTimer = null;
    }
    removeCustomShortcut(id);
  }

  function removeCustomShortcut(id) {
    state.customShortcuts = state.customShortcuts.filter(function (item) {
      return item.id !== id;
    });
    state.shortcutOrder = state.shortcutOrder.filter(function (itemId) {
      return itemId !== id;
    });
    rebuildShortcuts();
    saveShortcutState();
    renderShortcutPanel();
    renderDock();
    showToast("已删除自定义捷径。");
  }

  function renderShortcutPanel() {
    if (!shortcutGrid) return;
    shortcutGrid.textContent = "";
    state.shortcuts.forEach(function (shortcut) {
      var entry = document.createElement("div");
      entry.className = "ls-shortcut-entry";
      entry.setAttribute("data-shortcut-id", shortcut.id);
      var control = shortcutControl(shortcut, false);
      control.removeAttribute("data-shortcut-id");
      entry.append(control);
      if (shortcut.custom) {
        var remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ls-shortcut-delete";
        remove.textContent = "×";
        remove.title = "删除 " + shortcut.name;
        remove.setAttribute("aria-label", "删除 " + shortcut.name);
        remove.addEventListener("click", function (event) {
          event.preventDefault();
          event.stopPropagation();
          requestRemoveCustomShortcut(shortcut.id, remove);
        });
        entry.append(remove);
      }
      shortcutGrid.append(entry);
    });

    var add = document.createElement("button");
    add.type = "button";
    add.id = "spShortcutAdd";
    add.className = "ls-shortcut-card ls-shortcut-add";
    add.setAttribute("aria-label", "添加快捷方式");
    add.title = "添加快捷方式";
    var addIcon = document.createElement("span");
    addIcon.className = "ls-shortcut-icon";
    addIcon.setAttribute("aria-hidden", "true");
    addIcon.textContent = "＋";
    var addName = document.createElement("span");
    addName.className = "ls-shortcut-name";
    addName.textContent = "添加网站";
    add.append(addIcon, addName);
    add.addEventListener("click", openShortcutForm);
    shortcutGrid.append(add);
    syncThemeShortcuts();
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var name = nameInput.value.trim().slice(0, 24);
    var url = normalizeLink(urlInput.value);
    if (!name) {
      showFormError("给这个入口起个名字吧。", nameInput);
      return;
    }
    if (!url) {
      showFormError(
        "链接要填 https:// 开头的网址、域名，或以 / 开头的站内路径。",
        urlInput
      );
      return;
    }
    if (state.customShortcuts.length >= CUSTOM_LIMIT) {
      showFormError("自定义网站数量已达上限。", nameInput);
      return;
    }
    var icon = iconInput.value.trim().slice(0, 8) || FALLBACK_ICON;
    var id =
      "custom-" +
      Date.now().toString(36) +
      "-" +
      Math.floor(Math.random() * 46656).toString(36);
    state.customShortcuts.push({
      id: id,
      custom: true,
      action: "link",
      name: name,
      url: url,
      icon: icon
    });
    state.shortcutOrder.push(id);
    rebuildShortcuts();
    saveShortcutState();
    closeShortcutForm();
    renderShortcutPanel();
    renderDock();
    showToast("已添加快捷方式。");
  });

  cancelBtn.addEventListener("click", closeShortcutForm);

  form.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeShortcutForm();
    }
  });

  /* ---------- 长按拖动捷径排序 ---------- */

  var shortcutDrag = null;
  var shortcutSuppressClickUntil = 0;

  function shortcutDragItems(container) {
    return Array.prototype.slice.call(
      container.querySelectorAll("[data-shortcut-id]")
    );
  }

  function beginShortcutDrag(drag) {
    if (!drag || shortcutDrag !== drag) return;
    drag.timer = null;
    drag.active = true;
    drag.item.classList.add("is-dragging");
    drag.container.classList.add("is-sorting");
    try {
      if (drag.item.setPointerCapture) {
        drag.item.setPointerCapture(drag.pointerId);
      }
    } catch (err) {}
  }

  function cancelShortcutDrag() {
    if (!shortcutDrag) return;
    var drag = shortcutDrag;
    if (drag.timer) clearTimeout(drag.timer);
    if (drag.active) {
      drag.item.classList.remove("is-dragging");
      drag.container.classList.remove("is-sorting");
    }
    shortcutDrag = null;
  }

  function onShortcutPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    if (event.isPrimary === false) return;
    if (
      event.target.closest &&
      event.target.closest(".ls-shortcut-delete, .ls-shortcut-add")
    ) {
      return;
    }
    var item = event.target.closest ? event.target.closest("[data-shortcut-id]") : null;
    if (!item) return;
    var container = item.parentNode;
    if (!container || !container.contains(item)) return;
    if (shortcutDrag) cancelShortcutDrag();
    var drag = {
      pointerId: event.pointerId,
      item: item,
      container: container,
      startX: event.clientX,
      startY: event.clientY,
      timer: null,
      active: false
    };
    drag.timer = window.setTimeout(function () {
      beginShortcutDrag(drag);
    }, SHORTCUT_LONG_PRESS_MS);
    shortcutDrag = drag;
  }

  function moveShortcutDrag(event) {
    if (!shortcutDrag || event.pointerId !== shortcutDrag.pointerId) return;
    if (!shortcutDrag.active) {
      var dx = event.clientX - shortcutDrag.startX;
      var dy = event.clientY - shortcutDrag.startY;
      if (dx * dx + dy * dy > 64) cancelShortcutDrag();
      return;
    }
    event.preventDefault();
    var drag = shortcutDrag;
    var items = shortcutDragItems(drag.container).filter(function (item) {
      return item !== drag.item;
    });
    if (!items.length) return;
    var best = null;
    var bestDistance = Infinity;
    items.forEach(function (item) {
      var rect = item.getBoundingClientRect();
      var cx = rect.left + rect.width / 2;
      var cy = rect.top + rect.height / 2;
      var distance =
        (event.clientX - cx) * (event.clientX - cx) +
        (event.clientY - cy) * (event.clientY - cy);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = item;
      }
    });
    if (!best) return;
    var rect = best.getBoundingClientRect();
    var before = event.clientX < rect.left + rect.width / 2;
    if (before) {
      if (drag.item.nextElementSibling !== best) {
        drag.container.insertBefore(drag.item, best);
      }
    } else if (best.nextElementSibling !== drag.item) {
      drag.container.insertBefore(drag.item, best.nextElementSibling);
    }
  }

  function finishShortcutDrag(event) {
    if (!shortcutDrag || event.pointerId !== shortcutDrag.pointerId) return;
    var drag = shortcutDrag;
    if (drag.timer) clearTimeout(drag.timer);
    shortcutDrag = null;
    if (!drag.active) return;
    drag.item.classList.remove("is-dragging");
    drag.container.classList.remove("is-sorting");
    shortcutSuppressClickUntil = Date.now() + 500;
    try {
      if (
        drag.item.hasPointerCapture &&
        drag.item.hasPointerCapture(event.pointerId)
      ) {
        drag.item.releasePointerCapture(event.pointerId);
      }
    } catch (err) {}
    var order = shortcutDragItems(drag.container).map(function (item) {
      return item.getAttribute("data-shortcut-id");
    });
    if (!order.length) return;
    state.shortcutOrder = order;
    rebuildShortcuts();
    saveShortcutState();
    renderDock();
    renderShortcutPanel();
  }

  function suppressShortcutClick(event) {
    if (Date.now() < shortcutSuppressClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  grid.addEventListener("pointerdown", onShortcutPointerDown);
  shortcutGrid.addEventListener("pointerdown", onShortcutPointerDown);
  window.addEventListener("pointermove", moveShortcutDrag, { passive: false });
  window.addEventListener("pointerup", finishShortcutDrag);
  window.addEventListener("pointercancel", finishShortcutDrag);
  grid.addEventListener("click", suppressShortcutClick, true);
  shortcutGrid.addEventListener("click", suppressShortcutClick, true);

  /* ---------- 面板开关与右键入口 ---------- */

  function isAnyPanelOpen() {
    return activePanel !== null;
  }

  function focusableInPanel(targetPanel) {
    return Array.prototype.filter.call(
      targetPanel.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
      function (element) {
        return !element.closest("[hidden]") && element.offsetParent !== null;
      }
    );
  }

  function showPanel(target) {
    if (!target) return;
    if (activePanel === target) return;
    if (state.panelTimer) {
      clearTimeout(state.panelTimer);
      state.panelTimer = null;
    }
    closeEngineMenu(false);
    hideHistory();
    if (document.activeElement === input) input.blur();
    setSearching(false);
    if (activePanel && activePanel !== target) {
      activePanel.classList.remove("is-open");
      activePanel.hidden = true;
    }
    if (target === wallpaperPanel) closeShortcutForm();
    activePanel = target;
    overlay.hidden = false;
    target.hidden = false;
    void target.offsetHeight;
    overlay.classList.add("is-open");
    target.classList.add("is-open");
    body.classList.add("is-panel-open");
    if (target === panel) {
      renderShortcutPanel();
      panelClose.focus({ preventScroll: true });
    } else {
      renderWallpaperPanel();
      wallpaperClose.focus({ preventScroll: true });
    }
  }

  function openPanel() {
    showPanel(panel);
  }

  function openWallpaperPanel() {
    showPanel(wallpaperPanel);
  }

  function closePanel() {
    if (!activePanel) return;
    var closing = activePanel;
    closing.classList.remove("is-open");
    overlay.classList.remove("is-open");
    body.classList.remove("is-panel-open");
    activePanel = null;
    closeShortcutForm();
    if (state.panelTimer) clearTimeout(state.panelTimer);
    state.panelTimer = window.setTimeout(function () {
      state.panelTimer = null;
      if (activePanel) return;
      panel.hidden = true;
      wallpaperPanel.hidden = true;
      overlay.hidden = true;
      var active = document.activeElement;
      if (
        keyboardMode &&
        allShortcutsBtn &&
        ((closing && closing.contains(active)) || active === document.body)
      ) {
        allShortcutsBtn.focus({ preventScroll: true });
      } else if (active && closing && closing.contains(active) && active.blur) {
        active.blur();
      }
    }, 260);
  }

  function bindPanelKeyboard(targetPanel) {
    targetPanel.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePanel();
        return;
      }
      if (event.key !== "Tab") return;
      var items = focusableInPanel(targetPanel);
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /* 记住最近一次交互是键盘还是指针，关闭面板时决定要不要把焦点框还给 Dock。 */
  document.addEventListener(
    "keydown",
    function () {
      keyboardMode = true;
    },
    true
  );
  document.addEventListener(
    "pointerdown",
    function () {
      keyboardMode = false;
    },
    true
  );

  panelClose.addEventListener("click", closePanel);
  wallpaperClose.addEventListener("click", closePanel);
  overlay.addEventListener("click", closePanel);
  bindPanelKeyboard(panel);
  bindPanelKeyboard(wallpaperPanel);

  document.addEventListener("contextmenu", function (event) {
    if (isAnyPanelOpen()) return;
    var target = event.target;
    if (
      target &&
      target.closest &&
      target.closest(
        "a, button, input, textarea, select, label, form, .ls-dock, .ls-footer, .ls-quote, .ls-menu"
      )
    ) {
      return;
    }
    event.preventDefault();
    openPanel();
  });

  /* ---------- 全局快捷键 ---------- */

  document.addEventListener("keydown", function (event) {
    if (isAnyPanelOpen()) return;
    if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      var target = event.target;
      var typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (!typing) {
        event.preventDefault();
        input.focus({ preventScroll: true });
        return;
      }
    }

    if (event.altKey && !event.ctrlKey && !event.metaKey && /^[1-6]$/.test(event.key)) {
      event.preventDefault();
      setEngine(ENGINES[Number(event.key) - 1].id);
      setSearching(true);
      input.focus({ preventScroll: true });
    }
  });

  /* ---------- 启动 ---------- */

  loadShortcutState();
  state.history = sanitizeHistory(readJSON(HISTORY_KEY, []));
  state.engine = engineById(readText(ENGINE_KEY)).id;
  state.quoteIndex = Math.floor(Date.now() / 86400000) % QUOTES.length;

  setEngine(state.engine);
  applyTheme(themePref(), false);
  renderClock();
  renderHistory();
  renderQuote(false);
  renderDock();
  renderShortcutPanel();
  updateSubmitLabel();
  // 备案号只在本次页面里隐藏，刷新后重新显示
  applyFooterHidden(false);
  loadWallpapers();
  loadAuthStatus();

  window.setInterval(renderClock, 15000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      renderClock();
      loadAuthStatus();
    }
  });
})();
