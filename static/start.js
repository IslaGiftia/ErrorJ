/*
 * 起始页：时钟、六引擎搜索、最近搜索、每日一句、玻璃 Dock 和「所有捷径」面板。
 * 版式对齐青柠起始页；玻璃层次、悬停高光、焦点流光和主题切换光带参考 LeiBox。
 * 数据仍只保存在浏览器 localStorage；壁纸 URL 由 /api/start/wallpaper 从 Bing 每日图取回。
 */
(function () {
  "use strict";

  var ENGINE_KEY = "errorStartEngine";
  var LINKS_KEY = "errorStartLinksV1";
  var HISTORY_KEY = "errorStartHistoryV1";
  var THEME_KEY = "errorSiteTheme";
  var WALLPAPER_KEY = "errorStartWallpaper";
  var HISTORY_LIMIT = 8;
  var LINK_LIMIT = 60;
  var DOCK_LIMIT = 9;
  var FALLBACK_ICON = "🔗";

  var ENGINES = [
    { id: "baidu", name: "百度", mark: "百", url: "https://www.baidu.com/s?wd=" },
    { id: "bing", name: "必应", mark: "必", url: "https://www.bing.com/search?q=" },
    { id: "google", name: "谷歌", mark: "G", url: "https://www.google.com/search?q=" },
    { id: "yandex", name: "Yandex", mark: "Y", url: "https://yandex.com/search/?text=" },
    { id: "sogou", name: "搜狗", mark: "搜", url: "https://www.sogou.com/web?query=" },
    { id: "so", name: "360 搜索", mark: "3", url: "https://www.so.com/s?q=" }
  ];

  var DEFAULT_LINKS = [
    { name: "仓库", url: "/inventory", icon: "📦" },
    { name: "书签", url: "/bookmarks", icon: "🔖" },
    { name: "笔记", url: "/notes", icon: "📝" },
    { name: "工作台", url: "/workbench", icon: "🧰" },
    { name: "留言", url: "/messages", icon: "💬" },
    { name: "动态", url: "/moments", icon: "🕒" },
    { name: "下载", url: "/downloads", icon: "⬇️" },
    { name: "文档", url: "/docs/standards/", icon: "📚" },
    { name: "GitHub", url: "https://github.com/IslaGiftia/ErrorJ", icon: "🐙" }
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
  var linkList = document.getElementById("spLinkList");
  var editBtn = document.getElementById("spEdit");
  var resetBtn = document.getElementById("spReset");
  var form = document.getElementById("spLinkForm");
  var iconInput = document.getElementById("spLinkIcon");
  var nameInput = document.getElementById("spLinkName");
  var urlInput = document.getElementById("spLinkUrl");
  var errorEl = document.getElementById("spLinkError");
  var cancelBtn = document.getElementById("spLinkCancel");
  var themeGroup = document.getElementById("spTheme");
  var sweep = document.getElementById("spSweep");
  var wallpaper = document.getElementById("spWallpaper");
  var wallpaperNext = document.getElementById("spWallpaperNext");
  var wallpaperCredit = document.getElementById("spWallpaperCredit");
  var footer = document.getElementById("spFooter");
  var footerClose = document.getElementById("spFooterClose");
  var footerRestore = document.getElementById("spFooterRestore");
  var toast = document.getElementById("spToast");
  var allShortcutsBtn = null;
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
    links: [],
    history: [],
    editing: false,
    editIndex: -1,
    wallpapers: [],
    wallpaperIndex: 0,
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

  function sanitizeLinks(list) {
    if (!Array.isArray(list)) return null;
    var links = [];
    list.slice(0, LINK_LIMIT).forEach(function (item) {
      var link = sanitizeLink(item);
      if (link) links.push(link);
    });
    return links;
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

  function cloneLinks(list) {
    return list.map(function (item) {
      return { name: item.name, url: item.url, icon: item.icon };
    });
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
    Array.prototype.forEach.call(
      themeGroup.querySelectorAll("[data-theme-pref]"),
      function (button) {
        button.setAttribute(
          "aria-pressed",
          button.getAttribute("data-theme-pref") === pref ? "true" : "false"
        );
      }
    );
    if (animate) runSweep();
  }

  function runSweep() {
    if (!sweep) return;
    sweep.classList.remove("is-running");
    void sweep.offsetWidth;
    sweep.classList.add("is-running");
  }

  themeGroup.addEventListener("click", function (event) {
    var button = event.target.closest("[data-theme-pref]");
    if (!button) return;
    applyTheme(button.getAttribute("data-theme-pref"), true);
  });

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
    if (!link.closest("#spDock") && !link.closest("#spLinkList")) return;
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
        !panel.classList.contains("is-open")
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
      if (panel.classList.contains("is-open")) return;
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
      if (panel.classList.contains("is-open")) return;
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
        !panel.classList.contains("is-open") &&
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

  function applyWallpaper(fade) {
    if (!state.wallpapers.length) {
      wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
      wallpaperNext.hidden = true;
      return;
    }
    var item = state.wallpapers[state.wallpaperIndex];
    wallpaperNext.hidden = state.wallpapers.length < 2;
    wallpaperCredit.textContent = item.copyright
      ? "壁纸：" + item.copyright
      : "壁纸：Bing 每日一图";
    wallpaper.classList.remove("is-ready");
    var setSource = function () {
      wallpaper.onload = function () {
        wallpaper.classList.add("is-ready");
      };
      wallpaper.onerror = function () {
        wallpaper.classList.remove("is-ready");
        wallpaperCredit.textContent = "壁纸加载失败，已使用渐变背景";
      };
      wallpaper.src = item.url;
    };
    if (fade) window.setTimeout(setSource, 200);
    else setSource();
  }

  function loadWallpapers() {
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
        if (!state.wallpapers.length) {
          wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
          return;
        }
        var stored = parseInt(readText(WALLPAPER_KEY), 10);
        state.wallpaperIndex =
          Number.isFinite(stored) &&
          stored >= 0 &&
          stored < state.wallpapers.length
            ? stored
            : 0;
        applyWallpaper(false);
      })
      .catch(function () {
        wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
      });
  }

  wallpaperNext.addEventListener("click", function () {
    if (state.wallpapers.length < 2) return;
    state.wallpaperIndex = (state.wallpaperIndex + 1) % state.wallpapers.length;
    writeText(WALLPAPER_KEY, String(state.wallpaperIndex));
    applyWallpaper(true);
  });

  /* ---------- Dock ---------- */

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

    state.links.slice(0, DOCK_LIMIT).forEach(function (link) {
      var tile = document.createElement("a");
      tile.className = "ls-tile";
      tile.href = link.url;
      tile.setAttribute("data-label", link.name);
      tile.setAttribute("aria-label", link.name);
      tile.title = link.name;
      if (isExternal(link.url)) {
        tile.target = "_blank";
        tile.rel = "noopener noreferrer";
      }
      var icon = document.createElement("span");
      icon.className = "ls-tile-emoji";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = link.icon;
      tile.append(icon);
      grid.append(tile);
    });
  }

  /* ---------- 所有捷径面板 ---------- */

  var resetTimer = null;
  var removeTimers = {};

  function renderPanelLinks() {
    linkList.textContent = "";
    state.links.forEach(function (link, index) {
      if (state.editing) {
        var row = document.createElement("div");
        row.className = "ls-link-row";

        var icon = document.createElement("span");
        icon.className = "ls-link-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = link.icon;

        var main = document.createElement("span");
        main.className = "ls-link-main";
        var name = document.createElement("span");
        name.className = "ls-link-name";
        name.textContent = link.name;
        var url = document.createElement("span");
        url.className = "ls-link-url";
        url.textContent = linkHost(link.url);
        main.append(name, url);

        var actions = document.createElement("span");
        actions.className = "ls-link-actions";
        var edit = document.createElement("button");
        edit.type = "button";
        edit.className = "ls-mini-btn";
        edit.textContent = "改";
        edit.setAttribute("aria-label", "编辑 " + link.name);
        edit.addEventListener("click", function () {
          openForm(index);
        });
        var remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ls-mini-btn";
        remove.textContent = "删";
        remove.setAttribute("aria-label", "删除 " + link.name);
        remove.addEventListener("click", function () {
          removeLink(index, remove);
        });
        actions.append(edit, remove);
        row.append(icon, main, actions);
        linkList.append(row);
      } else {
        var anchor = document.createElement("a");
        anchor.className = "ls-link-row";
        anchor.href = link.url;
        if (isExternal(link.url)) {
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
        }
        var anchorIcon = document.createElement("span");
        anchorIcon.className = "ls-link-icon";
        anchorIcon.setAttribute("aria-hidden", "true");
        anchorIcon.textContent = link.icon;
        var anchorMain = document.createElement("span");
        anchorMain.className = "ls-link-main";
        var anchorName = document.createElement("span");
        anchorName.className = "ls-link-name";
        anchorName.textContent = link.name;
        var anchorUrl = document.createElement("span");
        anchorUrl.className = "ls-link-url";
        anchorUrl.textContent = linkHost(link.url);
        anchorMain.append(anchorName, anchorUrl);
        anchor.append(anchorIcon, anchorMain);
        linkList.append(anchor);
      }
    });

    if (state.editing) {
      var add = document.createElement("button");
      add.type = "button";
      add.className = "ls-link-add";
      add.innerHTML = "<span aria-hidden=\"true\">＋</span><span>添加快捷方式</span>";
      add.addEventListener("click", function () {
        openForm(-1);
      });
      linkList.append(add);
    }
  }

  function saveLinks() {
    writeJSON(LINKS_KEY, state.links);
  }

  function openForm(index) {
    if (!state.editing) return;
    state.editIndex = index;
    var link = index >= 0 ? state.links[index] : null;
    iconInput.value = link ? link.icon : "";
    nameInput.value = link ? link.name : "";
    urlInput.value = link ? link.url : "";
    errorEl.hidden = true;
    errorEl.textContent = "";
    form.hidden = false;
    panel.querySelector(".ls-panel-body").scrollTop = 0;
    nameInput.focus({ preventScroll: true });
    nameInput.select();
  }

  function closeForm() {
    state.editIndex = -1;
    form.hidden = true;
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  function showFormError(message, field) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    if (field) field.focus({ preventScroll: true });
  }

  function removeLink(index, button) {
    if (button.getAttribute("data-confirm") !== "1") {
      button.setAttribute("data-confirm", "1");
      button.textContent = "确认";
      button.classList.add("is-confirm");
      if (removeTimers[index]) clearTimeout(removeTimers[index]);
      removeTimers[index] = window.setTimeout(function () {
        button.removeAttribute("data-confirm");
        button.textContent = "删";
        button.classList.remove("is-confirm");
        delete removeTimers[index];
      }, 3000);
      return;
    }
    if (removeTimers[index]) {
      clearTimeout(removeTimers[index]);
      delete removeTimers[index];
    }
    state.links.splice(index, 1);
    saveLinks();
    if (state.editIndex === index) closeForm();
    else if (state.editIndex > index) state.editIndex -= 1;
    renderPanelLinks();
    renderDock();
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
    var icon = iconInput.value.trim().slice(0, 8) || FALLBACK_ICON;
    var link = { name: name, url: url, icon: icon };
    if (state.editIndex >= 0 && state.editIndex < state.links.length) {
      state.links[state.editIndex] = link;
    } else {
      state.links.push(link);
    }
    saveLinks();
    closeForm();
    renderPanelLinks();
    renderDock();
  });

  cancelBtn.addEventListener("click", function () {
    closeForm();
  });

  form.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeForm();
    }
  });

  function setEditing(editing) {
    state.editing = editing;
    editBtn.textContent = editing ? "完成" : "编辑";
    editBtn.setAttribute("aria-pressed", editing ? "true" : "false");
    resetBtn.hidden = !editing;
    if (!editing) {
      closeForm();
      clearResetConfirm();
    }
    renderPanelLinks();
  }

  editBtn.addEventListener("click", function () {
    setEditing(!state.editing);
  });

  function clearResetConfirm() {
    resetBtn.removeAttribute("data-confirm");
    resetBtn.textContent = "恢复默认";
    resetBtn.classList.remove("is-confirm");
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  }

  resetBtn.addEventListener("click", function () {
    if (resetBtn.getAttribute("data-confirm") !== "1") {
      resetBtn.setAttribute("data-confirm", "1");
      resetBtn.textContent = "确认恢复？";
      resetBtn.classList.add("is-confirm");
      resetTimer = window.setTimeout(clearResetConfirm, 3000);
      return;
    }
    state.links = cloneLinks(DEFAULT_LINKS);
    saveLinks();
    closeForm();
    renderPanelLinks();
    renderDock();
    clearResetConfirm();
  });

  function focusableInPanel() {
    return Array.prototype.filter.call(
      panel.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
      function (element) {
        return !element.closest("[hidden]") && element.offsetParent !== null;
      }
    );
  }

  function openPanel() {
    if (panel.classList.contains("is-open")) return;
    if (state.panelTimer) {
      clearTimeout(state.panelTimer);
      state.panelTimer = null;
    }
    closeEngineMenu(false);
    hideHistory();
    setSearching(false);
    panel.hidden = false;
    overlay.hidden = false;
    void panel.offsetHeight;
    panel.classList.add("is-open");
    overlay.classList.add("is-open");
    body.classList.add("is-panel-open");
    renderPanelLinks();
    panelClose.focus({ preventScroll: true });
  }

  function closePanel() {
    if (!panel.classList.contains("is-open")) return;
    panel.classList.remove("is-open");
    overlay.classList.remove("is-open");
    body.classList.remove("is-panel-open");
    setEditing(false);
    state.panelTimer = window.setTimeout(function () {
      state.panelTimer = null;
      if (panel.classList.contains("is-open")) return;
      panel.hidden = true;
      overlay.hidden = true;
      var active = document.activeElement;
      var activeInPanel = active && panel.contains(active);
      if (keyboardMode && allShortcutsBtn && (activeInPanel || active === document.body)) {
        allShortcutsBtn.focus({ preventScroll: true });
      } else if (activeInPanel && active.blur) {
        active.blur();
      }
    }, 260);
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
  overlay.addEventListener("click", closePanel);

  panel.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key !== "Tab") return;
    var items = focusableInPanel();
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

  /* ---------- 全局快捷键 ---------- */

  document.addEventListener("keydown", function (event) {
    if (panel.classList.contains("is-open")) return;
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

  var storedLinks = sanitizeLinks(readJSON(LINKS_KEY, null));
  state.links = storedLinks || cloneLinks(DEFAULT_LINKS);
  state.history = sanitizeHistory(readJSON(HISTORY_KEY, []));
  state.engine = engineById(readText(ENGINE_KEY)).id;
  state.quoteIndex = Math.floor(Date.now() / 86400000) % QUOTES.length;

  setEngine(state.engine);
  applyTheme(themePref(), false);
  renderClock();
  renderHistory();
  renderQuote(false);
  renderDock();
  renderPanelLinks();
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
