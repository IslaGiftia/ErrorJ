/*
 * 起始页（/start）的前端逻辑：搜索引擎切换、网址直达、最近搜索、快捷入口。
 *
 * 全部数据只存在浏览器 localStorage 里，不发任何请求：
 *   errorStartEngine    上次使用的引擎 id
 *   errorStartLinksV1   快捷入口（可编辑，损坏时退回默认列表）
 *   errorStartHistoryV1 最近 8 条搜索词
 * 主题继续复用全站的 errorSiteTheme，和首页的主题按钮保持同步。
 */
(function () {
  "use strict";

  var ENGINE_KEY = "errorStartEngine";
  var LINKS_KEY = "errorStartLinksV1";
  var HISTORY_KEY = "errorStartHistoryV1";
  var THEME_KEY = "errorSiteTheme";
  var HISTORY_LIMIT = 8;
  var LINK_LIMIT = 40;
  var FALLBACK_ICON = "🔗";

  var ENGINES = [
    { id: "bing", name: "必应", hint: "Bing", url: "https://www.bing.com/search?q=" },
    { id: "baidu", name: "百度", hint: "Baidu", url: "https://www.baidu.com/s?wd=" },
    { id: "google", name: "Google", hint: "Google", url: "https://www.google.com/search?q=" },
    { id: "duckduckgo", name: "DuckDuckGo", hint: "DuckDuckGo", url: "https://duckduckgo.com/?q=" }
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

  var WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  var DOMAIN_RE = /^((localhost|(\d{1,3}\.){3}\d{1,3})|([a-z0-9-]+\.)+[a-z]{2,})(:\d{1,5})?(\/[^\s]*)?(\?[^\s]*)?$/i;

  var input = document.getElementById("spQuery");
  var searchForm = document.getElementById("spSearch");
  var submitBtn = document.getElementById("spSubmit");
  var engineBtn = document.getElementById("spEngine");
  var engineName = document.getElementById("spEngineName");
  var engineMenu = document.getElementById("spEngineMenu");
  var engineWrap = engineBtn.parentNode;

  var timeEl = document.getElementById("spTime");
  var dateEl = document.getElementById("spDate");
  var helloEl = document.getElementById("spHello");

  var historySection = document.getElementById("spHistory");
  var historyList = document.getElementById("spHistoryList");
  var historyClear = document.getElementById("spHistoryClear");

  var grid = document.getElementById("spGrid");
  var editBtn = document.getElementById("spEdit");
  var resetBtn = document.getElementById("spReset");
  var form = document.getElementById("spLinkForm");
  var iconInput = document.getElementById("spLinkIcon");
  var nameInput = document.getElementById("spLinkName");
  var urlInput = document.getElementById("spLinkUrl");
  var errorEl = document.getElementById("spLinkError");
  var cancelBtn = document.getElementById("spLinkCancel");

  var themeBtn = document.getElementById("spTheme");

  var resetTimer = null;

  var state = {
    engine: "bing",
    links: [],
    history: [],
    editing: false,
    editIndex: -1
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

  /* ---------- 地址识别 ---------- */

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

  /*
   * 快捷入口只接受 http(s) 网址、裸域名和站内绝对路径。
   * 这样即使 localStorage 被手工改过，也不会渲染出 javascript: / data: 链接。
   */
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

  /* ---------- 时间 ---------- */

  function two(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function greetingFor(hour) {
    if (hour < 5) return "夜深了";
    if (hour < 11) return "早上好";
    if (hour < 13) return "中午好";
    if (hour < 18) return "下午好";
    if (hour < 23) return "晚上好";
    return "夜深了";
  }

  function renderClock() {
    var now = new Date();
    timeEl.textContent = two(now.getHours()) + ":" + two(now.getMinutes());
    dateEl.textContent =
      now.getFullYear() +
      " 年 " +
      (now.getMonth() + 1) +
      " 月 " +
      now.getDate() +
      " 日 · " +
      WEEKDAYS[now.getDay()];
    helloEl.textContent = greetingFor(now.getHours());
  }

  /* ---------- 搜索引擎 ---------- */

  function renderEngineMenu() {
    engineMenu.textContent = "";
    ENGINES.forEach(function (engine) {
      var option = document.createElement("button");
      option.type = "button";
      option.className = "sp-engine-option";
      option.setAttribute("role", "option");
      option.setAttribute("data-engine", engine.id);
      option.setAttribute("aria-selected", engine.id === state.engine ? "true" : "false");

      var label = document.createElement("span");
      label.textContent = engine.name;

      var hint = document.createElement("em");
      hint.textContent = engine.hint;

      option.append(label, hint);
      engineMenu.append(option);
    });
  }

  function setEngine(id, focusInput) {
    state.engine = engineById(id).id;
    engineName.textContent = engineById(state.engine).name;
    try {
      localStorage.setItem(ENGINE_KEY, state.engine);
    } catch (err) {}
    renderEngineMenu();
    if (focusInput) input.focus({ preventScroll: true });
  }

  function cycleEngine(step) {
    var index = 0;
    for (var i = 0; i < ENGINES.length; i += 1) {
      if (ENGINES[i].id === state.engine) index = i;
    }
    var next = (index + step + ENGINES.length) % ENGINES.length;
    setEngine(ENGINES[next].id, false);
  }

  function openEngineMenu() {
    engineMenu.hidden = false;
    engineBtn.setAttribute("aria-expanded", "true");
    renderEngineMenu();
    var current = engineMenu.querySelector('[data-engine="' + state.engine + '"]');
    if (current) current.focus();
  }

  function closeEngineMenu(focusButton) {
    if (engineMenu.hidden) return;
    engineMenu.hidden = true;
    engineBtn.setAttribute("aria-expanded", "false");
    if (focusButton) engineBtn.focus();
  }

  engineBtn.addEventListener("click", function () {
    if (engineMenu.hidden) openEngineMenu();
    else closeEngineMenu(false);
  });

  engineBtn.addEventListener("keydown", function (event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openEngineMenu();
    }
  });

  engineMenu.addEventListener("click", function (event) {
    var option = event.target.closest(".sp-engine-option");
    if (!option) return;
    setEngine(option.getAttribute("data-engine"), true);
    closeEngineMenu(false);
  });

  engineMenu.addEventListener("keydown", function (event) {
    var options = Array.prototype.slice.call(
      engineMenu.querySelectorAll(".sp-engine-option")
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

  document.addEventListener("click", function (event) {
    if (engineMenu.hidden) return;
    if (!engineWrap.contains(event.target)) closeEngineMenu(false);
  });

  /* ---------- 搜索 ---------- */

  function updateSubmitLabel() {
    var isUrl = looksLikeUrl(input.value);
    submitBtn.textContent = isUrl ? "打开" : "搜索";
    submitBtn.setAttribute("aria-label", isUrl ? "打开这个网址" : "用当前搜索引擎搜索");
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

  searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    runSearch(event.ctrlKey || event.metaKey);
  });

  input.addEventListener("input", updateSubmitLabel);

  input.addEventListener("keydown", function (event) {
    if (event.key === "Tab" && !event.shiftKey && engineMenu.hidden) {
      event.preventDefault();
      cycleEngine(1);
    } else if (event.key === "Escape") {
      if (!engineMenu.hidden) {
        closeEngineMenu(false);
      } else if (input.value) {
        input.value = "";
        updateSubmitLabel();
      } else {
        input.blur();
      }
    }
  });

  document.addEventListener("keydown", function (event) {
    var target = event.target;
    var typing =
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable);
    if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      input.focus({ preventScroll: true });
      input.select();
    }
  });

  /* ---------- 最近搜索 ---------- */

  function renderHistory() {
    historySection.hidden = state.history.length === 0;
    historyList.textContent = "";
    state.history.forEach(function (query) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "sp-chip";
      chip.textContent = query;
      chip.title = "再次搜索：" + query;
      chip.addEventListener("click", function () {
        input.value = query;
        updateSubmitLabel();
        runSearch(false);
      });
      historyList.append(chip);
    });
  }

  historyClear.addEventListener("click", function () {
    state.history = [];
    writeJSON(HISTORY_KEY, []);
    renderHistory();
    input.focus({ preventScroll: true });
  });

  /* ---------- 快捷入口 ---------- */

  function makeIcon(link) {
    var icon = document.createElement("span");
    icon.className = "sp-link-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = link.icon;
    return icon;
  }

  function makeName(link) {
    var name = document.createElement("span");
    name.className = "sp-link-name";
    name.textContent = link.name;
    return name;
  }

  function isExternal(url) {
    try {
      return new URL(url, window.location.href).origin !== window.location.origin;
    } catch (err) {
      return false;
    }
  }

  function renderLinks() {
    grid.textContent = "";
    state.links.forEach(function (link, index) {
      if (state.editing) {
        var wrap = document.createElement("div");
        wrap.className = "sp-link sp-link--editing";

        var open = document.createElement("button");
        open.type = "button";
        open.className = "sp-link-open";
        open.setAttribute("aria-label", "编辑 " + link.name);
        open.append(makeIcon(link), makeName(link));
        open.addEventListener("click", function () {
          openForm(index);
        });

        var remove = document.createElement("button");
        remove.type = "button";
        remove.className = "sp-link-remove";
        remove.setAttribute("aria-label", "删除 " + link.name);
        remove.title = "删除 " + link.name;
        remove.textContent = "×";
        remove.addEventListener("click", function () {
          removeLink(index);
        });

        wrap.append(open, remove);
        grid.append(wrap);
      } else {
        var anchor = document.createElement("a");
        anchor.className = "sp-link";
        anchor.href = link.url;
        if (isExternal(link.url)) {
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
        }
        anchor.append(makeIcon(link), makeName(link));
        grid.append(anchor);
      }
    });

    if (state.editing) {
      var add = document.createElement("button");
      add.type = "button";
      add.className = "sp-link sp-link--add";
      add.setAttribute("aria-label", "添加快捷方式");

      var addIcon = document.createElement("span");
      addIcon.className = "sp-link-icon";
      addIcon.setAttribute("aria-hidden", "true");
      addIcon.textContent = "＋";

      var addName = document.createElement("span");
      addName.className = "sp-link-name";
      addName.textContent = "添加";

      add.append(addIcon, addName);
      add.addEventListener("click", function () {
        openForm(-1);
      });
      grid.append(add);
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

  function removeLink(index) {
    state.links.splice(index, 1);
    saveLinks();
    if (state.editIndex === index) closeForm();
    else if (state.editIndex > index) state.editIndex -= 1;
    renderLinks();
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
      showFormError("链接要填 https:// 开头的网址、域名，或以 / 开头的站内路径。", urlInput);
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
    renderLinks();
    editBtn.focus({ preventScroll: true });
  });

  cancelBtn.addEventListener("click", function () {
    closeForm();
    editBtn.focus({ preventScroll: true });
  });

  form.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeForm();
      editBtn.focus({ preventScroll: true });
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
    renderLinks();
  }

  editBtn.addEventListener("click", function () {
    setEditing(!state.editing);
  });

  function clearResetConfirm() {
    resetBtn.dataset.confirm = "";
    resetBtn.textContent = "恢复默认";
    resetBtn.classList.remove("is-confirm");
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
  }

  /*
   * 恢复默认做两次点击确认：第一次把按钮变成「确认恢复？」，
   * 3 秒内再点一次才真正重置，避免误触把整理好的入口清掉。
   */
  resetBtn.addEventListener("click", function () {
    if (resetBtn.dataset.confirm !== "1") {
      resetBtn.dataset.confirm = "1";
      resetBtn.textContent = "确认恢复？";
      resetBtn.classList.add("is-confirm");
      resetTimer = setTimeout(clearResetConfirm, 3000);
      return;
    }
    state.links = cloneLinks(DEFAULT_LINKS);
    saveLinks();
    closeForm();
    renderLinks();
    clearResetConfirm();
    editBtn.focus({ preventScroll: true });
  });

  /* ---------- 主题 ---------- */

  function applyTheme(pref) {
    var dark =
      pref === "dark" ||
      (pref === "auto" &&
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    try {
      localStorage.setItem(THEME_KEY, pref);
    } catch (err) {}
    themeBtn.setAttribute(
      "title",
      "外观：" + (pref === "auto" ? "跟随系统" : pref === "dark" ? "深色" : "浅色")
    );
  }

  themeBtn.addEventListener("click", function () {
    var pref = readText(THEME_KEY) || "auto";
    applyTheme(pref === "dark" ? "light" : "dark");
  });

  window.addEventListener("storage", function (event) {
    if (event.key === THEME_KEY) applyTheme(event.newValue || "auto");
  });

  /* ---------- 启动 ---------- */

  var storedLinks = sanitizeLinks(readJSON(LINKS_KEY, null));
  if (storedLinks) state.links = storedLinks;
  else state.links = cloneLinks(DEFAULT_LINKS);

  state.history = sanitizeHistory(readJSON(HISTORY_KEY, []));
  state.engine = engineById(readText(ENGINE_KEY)).id;

  setEngine(state.engine, false);
  applyTheme(readText(THEME_KEY) || "auto");
  renderClock();
  renderHistory();
  renderLinks();
  updateSubmitLabel();

  window.setInterval(renderClock, 15000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) renderClock();
  });

  /* 桌面端点开就聚焦输入框；手机上不抢焦点，避免一进页面就弹键盘。 */
  if (window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    input.focus({ preventScroll: true });
  }
})();
