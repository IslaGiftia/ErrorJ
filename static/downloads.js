/*
 * 「推荐」页外壳：四个子页面（歌曲 / 书籍 / 网页 / 站内资源）一开始就全部加载好，
 * 切换时只翻转显隐，所以来回点不会重新加载、也不会打断正在播放的歌曲。
 *
 * - 左上角：四个纯图标按钮，切换子页面。
 * - 右上角：常驻「新增」按钮（+歌曲 / +书籍 / +网页 / +站内），文字随子页渐入渐出；
 *   只有站长看得到、点得动，点击后通过同源 iframe 调用子页的 ErrorRecommendTab.openAdd()。
 * - 角标：沿用 /api/site/notifications/summary 里的歌曲 / 书籍 / 推荐三个计数（游客不请求）。
 */
(function () {
  "use strict";

  /*
   * 「网页」和「站内」两栏共用 recommendations 提醒模块，但角标要分开算：
   * 分享到站内资源的卡片只在「站内」图标上亮，网页 / 工具只算「网页」那一栏。
   * seen 里的 scope 决定点开这一栏时清掉哪一半，另一栏的角标留着。
   */
  var TABS = [
    { key: "music", label: "歌曲", module: "music", badge: true },
    { key: "books", label: "书籍", module: "books", badge: true },
    // 文件页没有未读角标；上传入口就是右上角的「+文件」，和其它子页一样。
    { key: "files", label: "文件", module: "", badge: false },
    {
      key: "web",
      label: "网页",
      module: "recommendation_web",
      seen: { module: "recommendations", scope: "web" },
      badge: true
    },
    {
      key: "resource",
      label: "站内分享",
      module: "recommendation_resource",
      seen: { module: "recommendations", scope: "resource" },
      badge: true
    }
  ];
  var TAB_KEYS = TABS.map(function (tab) {
    return tab.key;
  });
  var counts = {};
  var activeKey = "";
  var busy = false;
  var actionTimer = null;
  // null = 还没问到；站内通知只有登录账号有，游客不用去问（否则控制台一堆 401）
  var authed = null;
  var isOwner = false;
  var canSortTabs = false;
  var tabDrag = null;
  var suppressTabClickUntil = 0;
  var toastTimer = null;
  var ACTIVE_TAB_KEY = "errorDownloadsTab";

  function $(id) {
    return document.getElementById(id);
  }

  function toast(message) {
    var box = $("toast");
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.hidden = true;
    }, 2200);
  }

  function specOf(key) {
    for (var i = 0; i < TABS.length; i++) {
      if (TABS[i].key === key) return TABS[i];
    }
    return null;
  }

  function tabEl(key) {
    return document.querySelector('.dl-tab[data-tab="' + key + '"]');
  }

  function panelEl(key) {
    return document.querySelector('.dl-panel[data-panel="' + key + '"]');
  }

  function normalizeTabOrder(order) {
    var normalized = [];
    if (Array.isArray(order)) {
      order.forEach(function (value) {
        var key = String(value || "");
        if (TAB_KEYS.indexOf(key) >= 0 && normalized.indexOf(key) < 0) {
          normalized.push(key);
        }
      });
    }
    TAB_KEYS.forEach(function (key) {
      if (normalized.indexOf(key) < 0) normalized.push(key);
    });
    return normalized;
  }

  function applyTabOrder(order) {
    var normalized = normalizeTabOrder(order);
    var specs = {};
    TABS.forEach(function (tab) {
      specs[tab.key] = tab;
    });
    var nav = $("dlTabs");
    if (nav) {
      var buttons = {};
      Array.prototype.forEach.call(nav.querySelectorAll(".dl-tab"), function (node) {
        buttons[node.getAttribute("data-tab")] = node;
      });
      normalized.forEach(function (key) {
        if (buttons[key]) nav.appendChild(buttons[key]);
      });
    }
    var ordered = normalized.map(function (key) {
      return specs[key];
    }).filter(Boolean);
    TABS.length = 0;
    ordered.forEach(function (tab) {
      TABS.push(tab);
    });
    TAB_KEYS = TABS.map(function (tab) {
      return tab.key;
    });
    if (window.ErrorDownloadsTabs) window.ErrorDownloadsTabs.keys = TAB_KEYS.slice();
  }

  function syncTabsFromDom() {
    var nav = $("dlTabs");
    if (!nav) return;
    var specs = {};
    TABS.forEach(function (tab) {
      specs[tab.key] = tab;
    });
    var ordered = [];
    Array.prototype.forEach.call(nav.querySelectorAll(".dl-tab"), function (node) {
      var spec = specs[node.getAttribute("data-tab")];
      if (spec) ordered.push(spec);
    });
    if (ordered.length !== TABS.length) return;
    TABS.length = 0;
    ordered.forEach(function (tab) {
      TABS.push(tab);
    });
    TAB_KEYS = TABS.map(function (tab) {
      return tab.key;
    });
    if (window.ErrorDownloadsTabs) window.ErrorDownloadsTabs.keys = TAB_KEYS.slice();
  }

  function loadTabOrder() {
    return fetch("/api/downloads/tabs", { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("标签顺序加载失败");
        return response.json();
      })
      .then(function (data) {
        if (!tabDrag) applyTabOrder(data && data.order);
      })
      .catch(function () {});
  }

  function saveTabOrder(previousOrder) {
    var order = TAB_KEYS.slice();
    if (order.join(",") === (previousOrder || []).join(",")) return;
    fetch("/api/downloads/tabs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: order }),
    })
      .then(function (response) {
        return response.json().catch(function () {
          return {};
        }).then(function (data) {
          if (!response.ok) throw new Error((data && data.error) || "保存失败");
          return data;
        });
      })
      .then(function (data) {
        if (data && Array.isArray(data.order)) applyTabOrder(data.order);
        toast("标签顺序已保存");
      })
      .catch(function (err) {
        toast(err.message || "标签顺序保存失败");
        applyTabOrder(previousOrder);
      });
  }

  function frameWindow(key) {
    var panel = panelEl(key);
    var frame = panel ? panel.querySelector(".dl-frame") : null;
    try {
      return frame && frame.contentWindow ? frame.contentWindow : null;
    } catch (err) {
      return null;
    }
  }

  // 子页面第一次显示（0×0 布局里渲染）后重新派发一次 resize，让卡片网格按真实宽度重排
  function requestRelayout(key) {
    var win = frameWindow(key);
    if (!win) return;
    try {
      win.dispatchEvent(new win.Event("resize"));
    } catch (err) {}
  }

  /*
   * 把外壳的三个数「推」给 iframe 里的子页：
   * - --dl-scrollbar-w：子页滚动条槽位宽度（内嵌模式下子页用 scrollbar-gutter: stable 固定预留）。
   *   舞台按「内容列 + 槽位」定宽，侧栏就不会压住滚动条。
   * - --embed-center：内容列宽度。子页的媒体查询是按 iframe 自己的宽度算的，
   *   到了 2K / 4K 上永远触发不了，所以由外壳把当前档位直接写进子页，
   *   保证四个标签的内容列和留言 / 动态页逐像素一致。
   */
  function syncFrameMetrics() {
    // 四个子页都写一遍，切标签时不用再等一次
    var gutter = 0;
    var center = "";
    Array.prototype.forEach.call(document.querySelectorAll(".dl-frame"), function (frame) {
      var win = null;
      try {
        win = frame.contentWindow;
      } catch (err) {
        return;
      }
      var doc = win && win.document;
      if (!doc || !doc.documentElement || !doc.body) return;
      // 子页用 scrollbar-gutter: stable 预留了滚动条槽位，这部分算在 documentElement 里、
      // 不算在 body 里，所以槽位宽度按 innerWidth - body.clientWidth 量。
      var width = Math.max(0, Math.round(win.innerWidth - doc.body.clientWidth));
      width = Math.min(width, 32);
      gutter = Math.max(gutter, width);
      center =
        center ||
        getComputedStyle(document.documentElement).getPropertyValue("--sb-center-width").trim();
      if (center) doc.documentElement.style.setProperty("--embed-center", center);
    });
    document.documentElement.style.setProperty("--dl-scrollbar-w", gutter + "px");
  }

  function paintBadges() {
    TABS.forEach(function (tab) {
      var node = tabEl(tab.key);
      if (!node) return;
      var badge = node.querySelector(".dl-tab-badge");
      if (!badge) return;
      var count = tab.badge ? Number(counts[tab.module]) || 0 : 0;
      badge.hidden = count <= 0;
      badge.textContent = count > 0 ? (count > 99 ? "99+" : String(count)) : "";
      // 有新内容的那一栏整颗按钮轻轻呼吸（和其它「有新内容」入口同一个节奏）
      node.classList.toggle("has-pending", count > 0);
    });
  }

  function paintAction(key) {
    var button = $("dlAction");
    var label = $("dlActionLabel");
    if (!button || !label) return;
    var spec = specOf(key) || TABS[0];
    if (!isOwner || spec.add === false) {
      button.hidden = true;
      label.textContent = spec.label;
      return;
    }
    button.hidden = false;
    if (label.textContent === spec.label) return;
    // 渐出 → 换文字 → 渐入
    button.classList.add("is-fading");
    clearTimeout(actionTimer);
    actionTimer = setTimeout(function () {
      label.textContent = spec.label;
      button.classList.remove("is-fading");
    }, 140);
  }

  function updateUrl(key) {
    try {
      var url = new URL(location.href);
      url.searchParams.set("tab", key);
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (err) {}
  }

  function rememberedTab() {
    try {
      return normalizeTab(localStorage.getItem(ACTIVE_TAB_KEY) || "");
    } catch (err) {
      return "";
    }
  }

  function rememberTab(key) {
    try {
      localStorage.setItem(ACTIVE_TAB_KEY, key);
    } catch (err) {}
  }

  /*
   * 侧栏「更新日志」点在推荐页内部的那几类（歌曲 / 书籍 / 网页 / 站内）：
   * 原地切标签，并把要定位的那条用 postMessage 送进对应子页 —— 不重载 iframe，
   * 所以不会打断正在播放的歌曲，侧栏四张卡片也完全不动。
   */
  function focusTab(key, targetId) {
    activate(key);
    var win = frameWindow(key);
    if (!win || !targetId) return;
    try {
      win.postMessage(
        { type: "errorj-focus", id: Number(targetId) || 0 },
        location.origin
      );
    } catch (err) {}
  }

  function activate(key, options) {
    if (TAB_KEYS.indexOf(key) < 0) key = TAB_KEYS[0];
    rememberTab(key);
    if (activeKey === key && (!options || !options.force)) {
      if (!options || !options.keepUrl) updateUrl(key);
      return;
    }
    activeKey = key;
    TABS.forEach(function (tab) {
      var on = tab.key === key;
      var node = tabEl(tab.key);
      var panel = panelEl(tab.key);
      if (node) {
        node.classList.toggle("is-active", on);
        node.setAttribute("aria-pressed", on ? "true" : "false");
      }
      if (panel) panel.classList.toggle("is-active", on);
    });
    paintAction(key);
    requestRelayout(key);
    syncFrameMetrics();
    syncFrameActive();
    if (!options || !options.keepUrl) updateUrl(key);
  }

  function syncFrameActive() {
    TABS.forEach(function (tab) {
      var win = frameWindow(tab.key);
      if (!win) return;
      try {
        win.postMessage(
          { type: "errorj-recommend-visibility", active: tab.key === activeKey },
          window.location.origin
        );
      } catch (err) {}
    });
  }

  function loadCounts() {
    if (authed !== true || busy) return Promise.resolve();
    busy = true;
    return fetch("/api/site/notifications/summary", { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("通知状态加载失败");
        return response.json();
      })
      .then(function (data) {
        counts = {
          music: Number(data.music) || 0,
          books: Number(data.books) || 0,
          recommendation_web: Number(data.recommendation_web) || 0,
          recommendation_resource: Number(data.recommendation_resource) || 0
        };
        paintBadges();
      })
      .catch(function () {})
      .then(function () {
        busy = false;
      });
  }

  function openAdd() {
    var win = frameWindow(activeKey);
    var api = win && win.ErrorRecommendTab;
    if (api && typeof api.openAdd === "function") api.openAdd();
  }

  /*
   * 子页里的编辑弹窗打开时，把整条悬浮操作区收上去，把位置让给弹窗；
   * 弹窗全部关掉后再从上面滑下来。弹窗在 iframe 里，所以由子页 postMessage 通知。
   */
  function setDialogOpen(open) {
    var dock = document.querySelector(".dl-dock");
    if (!dock) return;
    dock.classList.toggle("is-away", Boolean(open));
  }

  function bindDialogSignal() {
    window.addEventListener("message", function (event) {
      if (event.origin !== window.location.origin) return;
      var data = event.data;
      if (!data) return;
      if (data.type === "errorj-notification-seen") {
        loadCounts();
        return;
      }
      if (data.type === "errorj-sidebar-refresh") {
        if (window.ErrorSidebar) window.ErrorSidebar.refresh();
        return;
      }
      if (data.type !== "errorj-recommend-dialog") return;
      setDialogOpen(data.open);
    });
  }

  function moveTab(step) {
    var index = TAB_KEYS.indexOf(activeKey);
    if (index < 0) index = 0;
    var next = (index + step + TAB_KEYS.length) % TAB_KEYS.length;
    activate(TAB_KEYS[next]);
    var node = tabEl(TAB_KEYS[next]);
    if (node) node.focus();
  }

  function cancelTabDrag() {
    if (!tabDrag) return;
    clearTimeout(tabDrag.timer);
    tabDrag.tab.classList.remove("is-dragging");
    var nav = $("dlTabs");
    if (nav) nav.classList.remove("is-sorting");
    tabDrag = null;
  }

  function bindTabSorting(nav) {
    nav.addEventListener("pointerdown", function (event) {
      if (!canSortTabs || event.button !== 0 || event.isPrimary === false) return;
      var tab = event.target.closest(".dl-tab");
      if (!tab) return;
      if (tabDrag) cancelTabDrag();
      var state = {
        tab: tab,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        dragging: false,
        originalOrder: TAB_KEYS.slice(),
        timer: 0,
      };
      state.timer = window.setTimeout(function () {
        if (tabDrag !== state) return;
        state.dragging = true;
        nav.classList.add("is-sorting");
        tab.classList.add("is-dragging");
        try {
          tab.setPointerCapture(state.pointerId);
        } catch (err) {}
      }, 420);
      tabDrag = state;
    });
    nav.addEventListener(
      "click",
      function (event) {
        if (Date.now() >= suppressTabClickUntil) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressTabClickUntil = 0;
      },
      true
    );
    nav.addEventListener("contextmenu", function (event) {
      if (canSortTabs) event.preventDefault();
    });
    window.addEventListener(
      "pointermove",
      function (event) {
        var state = tabDrag;
        if (!state || event.pointerId !== state.pointerId) return;
        if (!state.dragging) {
          if (
            Math.abs(event.clientX - state.startX) > 8 ||
            Math.abs(event.clientY - state.startY) > 8
          ) {
            cancelTabDrag();
          }
          return;
        }
        event.preventDefault();
        var tabs = Array.prototype.slice.call(nav.querySelectorAll(".dl-tab"));
        var reference = null;
        for (var i = 0; i < tabs.length; i += 1) {
          var node = tabs[i];
          if (node === state.tab) continue;
          var rect = node.getBoundingClientRect();
          if (event.clientX < rect.left + rect.width / 2) {
            reference = node;
            break;
          }
        }
        if (state.tab.nextElementSibling !== reference) {
          nav.insertBefore(state.tab, reference);
          syncTabsFromDom();
        }
      },
      { passive: false }
    );
    function endDrag(event) {
      var state = tabDrag;
      if (!state || (event && event.pointerId !== state.pointerId)) return;
      clearTimeout(state.timer);
      var wasDragging = state.dragging;
      state.tab.classList.remove("is-dragging");
      nav.classList.remove("is-sorting");
      tabDrag = null;
      if (wasDragging) {
        suppressTabClickUntil = Date.now() + 400;
        syncTabsFromDom();
        saveTabOrder(state.originalOrder);
      }
    }
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
  }

  function bind() {
    var nav = $("dlTabs");
    if (nav) {
      nav.addEventListener("click", function (event) {
        var node = event.target.closest(".dl-tab");
        if (!node) return;
        activate(node.getAttribute("data-tab"));
      });
      nav.addEventListener("keydown", function (event) {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          moveTab(1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          moveTab(-1);
        }
      });
      bindTabSorting(nav);
    }
    var action = $("dlAction");
    if (action) action.addEventListener("click", openAdd);
    bindDialogSignal();
    window.addEventListener("pageshow", function () {
      loadCounts();
    });
    window.addEventListener("focus", function () {
      loadCounts();
    });
    window.setInterval(function () {
      if (document.hidden) return;
      loadCounts();
    }, 5000);
  }

  function loadAuth() {
    return fetch("/api/auth/status", { cache: "no-store" })
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (data) {
        authed = Boolean(data && data.authenticated);
        isOwner = Boolean(data && data.owner);
        canSortTabs = Boolean(data && data.admin);
        var nav = $("dlTabs");
        if (nav) nav.classList.toggle("is-sortable", canSortTabs);
        paintAction(activeKey);
        if (authed) loadCounts();
      })
      .catch(function () {
        authed = false;
        isOwner = false;
        canSortTabs = false;
        var nav = $("dlTabs");
        if (nav) nav.classList.remove("is-sortable");
        paintAction(activeKey);
      });
  }

  function normalizeTab(value) {
    var key = String(value || "").toLowerCase();
    if (key === "music" || key === "song" || key === "songs") return "music";
    if (key === "books" || key === "book") return "books";
    if (key === "files" || key === "file") return "files";
    if (key === "web" || key === "site" || key === "sites") return "web";
    if (key === "resource" || key === "resources" || key === "recommendations") return "resource";
    return "";
  }

  function init() {
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    bind();
    // 侧栏里指向本页标签的链接（封面 / 更新日志）原地切标签用
    window.ErrorDownloadsTabs = {
      activate: activate,
      focus: focusTab,
      keys: TAB_KEYS.slice(),
    };
    Array.prototype.forEach.call(document.querySelectorAll(".dl-frame"), function (frame) {
      frame.addEventListener("load", function () {
        syncFrameMetrics();
        syncFrameActive();
      });
    });
    window.addEventListener("resize", syncFrameMetrics);
    // 侧栏浮在 iframe 上面，滚轮落在这里时手动转发给当前子页，滚动体感一致
    Array.prototype.forEach.call(document.querySelectorAll(".sb-side"), function (side) {
      side.addEventListener(
        "wheel",
        function (event) {
          var win = frameWindow(activeKey);
          if (!win) return;
          event.preventDefault();
          win.scrollBy(0, event.deltaY);
        },
        { passive: false }
      );
    });
    var wanted = "";
    try {
      wanted = normalizeTab(new URLSearchParams(location.search).get("tab"));
    } catch (err) {
      wanted = "";
    }
    // 先无条件点亮一次，保证首屏按钮 / 面板状态正确，再按 URL 参数切换
    activate(wanted || rememberedTab() || TAB_KEYS[0], {
      keepUrl: !wanted,
      force: true,
    });
    syncFrameMetrics();
    window.setTimeout(syncFrameActive, 0);
    window.setTimeout(syncFrameActive, 600);
    // 整页打开时 （/downloads?tab=web&focus=6）把要定位的那条转发进对应子页
    var focusId = 0;
    try {
      focusId = Number(new URLSearchParams(location.search).get("focus") || 0) || 0;
    } catch (err) {
      focusId = 0;
    }
    if (focusId && wanted) {
      var deliver = function () {
        var win = frameWindow(wanted);
        if (!win) return;
        try {
          win.postMessage({ type: "errorj-focus", id: focusId }, location.origin);
        } catch (err) {}
      };
      // 子页渲染完再发；发两次兜住不同加载速度
      window.setTimeout(deliver, 1200);
      window.setTimeout(deliver, 2600);
    }
    loadTabOrder();
    loadAuth();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
