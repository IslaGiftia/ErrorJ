(function () {
  var themePref = "auto";
  try {
    themePref = localStorage.getItem("errorSiteTheme") || "auto";
  } catch (err) {}
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";

  function applyTheme(pref) {
    themePref = pref;
    var dark = pref === "dark" || (pref === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    try {
      localStorage.setItem("errorSiteTheme", pref);
    } catch (err) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#1f6feb" : "#0969da");
    try {
      localStorage.setItem("vitepress-theme-appearance", dark ? "dark" : "light");
    } catch (err) {}
    if (typeof syncLiveIframeThemes === "function") {
      syncLiveIframeThemes(dark);
    }
    var toggle = document.getElementById("themeToggle");
    if (toggle) {
      var modeLabel = pref === "auto" ? "跟随系统" : dark ? "深色" : "浅色";
      toggle.setAttribute("title", "外观：" + modeLabel + "（点击切换）");
      toggle.setAttribute("aria-label", dark ? "切换到浅色外观" : "切换到深色外观");
    }
  }

  var themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var isDark = document.documentElement.getAttribute("data-theme") === "dark";
      applyTheme(isDark ? "light" : "dark");
    });
  }

  window.addEventListener("storage", function (event) {
    if (event.key === "errorSiteTheme" && event.newValue) {
      applyTheme(event.newValue);
    }
  });

  function syncLandingDescriptionWidth() {
    var titleText = document.getElementById("landingTitleText");
    var description = document.getElementById("landingDesc");
    if (!titleText || !description) return;
    var width = Math.ceil(titleText.getBoundingClientRect().width);
    if (width > 0) {
      description.style.maxWidth = width + "px";
    }
  }

  syncLandingDescriptionWidth();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(syncLandingDescriptionWidth);
  }
  window.addEventListener("resize", syncLandingDescriptionWidth);

  var landingToast = document.getElementById("landingToast");
  var landingToastTimer = null;
  var landingToastLeaveTimer = null;

  function showLandingToast(message) {
    if (!landingToast) return;
    landingToast.textContent = message;
    landingToast.classList.remove("is-leaving");
    landingToast.hidden = false;
    clearTimeout(landingToastTimer);
    clearTimeout(landingToastLeaveTimer);
    landingToastTimer = setTimeout(function () {
      landingToast.classList.add("is-leaving");
      // 和 .landing-toast.is-leaving 的过渡时长（--dur-fast 160ms）对齐，别让淡出被提前掐断
      landingToastLeaveTimer = setTimeout(function () {
        landingToast.hidden = true;
        landingToast.classList.remove("is-leaving");
      }, 160);
    }, 2200);
  }

  document.querySelectorAll("[data-landing-placeholder]").forEach(function (button) {
    button.addEventListener("click", function () {
      showLandingToast(button.getAttribute("data-landing-placeholder") || "功能正在规划中");
    });
  });

  var page = document.body.getAttribute("data-page") || "home";
  document.querySelectorAll(".nav-item").forEach(function (item) {
    if (item.getAttribute("data-page") === page) {
      item.classList.add("active");
    }
  });

  applyTheme(themePref);
  window.scrollTo(0, 0);
  if (window.ErrorRain) window.ErrorRain.init();

  var authState = {
    enabled: false,
    authenticated: false,
    ready: false,
    role: "guest",
    username: "",
    nickname: "",
    owner: false,
    admin: false,
    permissions: [],
    guestPages: [],
    mapAllowed: true,
  };
  function setText(id, text) {
    var node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function fxBusy(button, label) {
    if (window.ErrorButtons) window.ErrorButtons.busy(button, label);
  }

  function fxSuccess(button, label) {
    if (window.ErrorButtons) window.ErrorButtons.success(button, { label: label });
  }

  function fxFail(button) {
    if (window.ErrorButtons) window.ErrorButtons.fail(button);
  }

  function canViewModule(moduleName) {
    if (!authState.authenticated) return false;
    if (authState.owner || authState.admin) return true;
    if (moduleName === "workbench") return false;
    if (moduleName === "inventory" || moduleName === "bookmarks") return false;
    return (
      authState.permissions.indexOf(moduleName + ":view") >= 0 ||
      authState.permissions.indexOf(moduleName + ":write") >= 0
    );
  }

  function setAuthUi() {
    var button = document.getElementById("authStatusBtn");
    var text = document.getElementById("authStatusText");
    var menu = document.getElementById("authMenu");
    var menuUser = document.getElementById("authMenuUser");
    document.body.setAttribute("data-auth-enabled", authState.enabled ? "1" : "0");
    document.body.setAttribute("data-authenticated", authState.authenticated ? "1" : "0");
    document.body.setAttribute("data-auth-role", authState.role);
    if (!button) return;
    button.classList.toggle("is-authenticated", authState.authenticated);
    var displayName = "游客";
    if (authState.authenticated) {
      if (!authState.enabled) {
        displayName = "本地模式";
      } else if (authState.owner) {
        displayName = authState.nickname || "管理员";
      } else {
        displayName = authState.nickname || authState.username || "普通用户";
      }
    }
    if (text) text.textContent = displayName;
    if (menuUser) {
      menuUser.textContent = authState.owner
        ? (authState.enabled ? "管理员已登录" : "本地模式")
        : ("已登录：" + displayName);
    }
    var nicknameBtn = document.getElementById("nicknameBtn");
    if (nicknameBtn) {
      nicknameBtn.hidden = !authState.authenticated || authState.owner;
    }
    button.setAttribute(
      "aria-label",
      authState.authenticated
        ? ("已登录：" + displayName + "，点击打开账号菜单")
        : "游客，点击登录"
    );
    button.setAttribute(
      "title",
      authState.authenticated ? (displayName + " · 账号菜单") : "游客 · 点击登录"
    );
    button.setAttribute("aria-haspopup", authState.authenticated ? "menu" : "dialog");
    if (!authState.authenticated && menu) menu.hidden = true;
  }

  function applyPendingBadge(count) {
    var entry = document.querySelector('.repo-entry[href="/workbench"]');
    var badge = document.getElementById("workbenchPending");
    var value = Number(count) || 0;
    if (entry) entry.classList.toggle("has-pending", value > 0);
    if (badge) {
      badge.hidden = value <= 0;
      badge.textContent = value > 99 ? "99+" : String(value);
    }
  }

  function applyModuleBadge(entryId, badgeId, count) {
    var entry = document.getElementById(entryId);
    var badge = document.getElementById(badgeId);
    var value = Number(count) || 0;
    if (entry) entry.classList.toggle("has-pending", value > 0);
    if (badge) {
      badge.hidden = value <= 0;
      badge.textContent = value > 99 ? "99+" : String(value);
    }
  }

  var navPendingCounts = { messages: 0, moments: 0, downloads: 0 };

  function syncMobileMenuDot() {
    var dot = document.getElementById("homeMenuDot");
    if (!dot) return;
    var total = navPendingCounts.messages + navPendingCounts.moments + navPendingCounts.downloads;
    dot.hidden = total <= 0;
  }

  function applyMessagesBadge(count) {
    var value = Number(count) || 0;
    navPendingCounts.messages = value;
    applyModuleBadge("messagesEntry", "messagesPending", value);
    applyModuleBadge("messagesMobileEntry", "messagesMobilePending", value);
    syncMobileMenuDot();
  }

  function applyMomentsBadge(count) {
    var value = Number(count) || 0;
    navPendingCounts.moments = value;
    applyModuleBadge("momentsEntry", "momentsPending", value);
    applyModuleBadge("momentsMobileEntry", "momentsMobilePending", value);
    syncMobileMenuDot();
  }

  // 「下载」入口把歌曲 / 书籍 / 推荐内容的未读合成一个数字，并同步到移动端汉堡菜单与圆点
  function applyDownloadsBadge(count) {
    var value = Number(count) || 0;
    navPendingCounts.downloads = value;
    applyModuleBadge("downloadsEntry", "downloadsPending", value);
    applyModuleBadge("downloadsMobileEntry", "downloadsMobilePending", value);
    syncMobileMenuDot();
  }

  var notificationSummaryBusy = false;

  function loadNotificationSummary() {
    if (!authState.authenticated) {
      applyMessagesBadge(0);
      applyMomentsBadge(0);
      applyDownloadsBadge(0);
      applyPendingBadge(0);
      return Promise.resolve();
    }
    if (notificationSummaryBusy) return notificationSummaryBusy;
    notificationSummaryBusy = fetch("/api/site/notifications/summary", {
      cache: "no-store",
    })
      .then(function (response) {
        if (!response.ok) throw new Error("通知状态加载失败");
        return response.json();
      })
      .then(function (data) {
        applyMessagesBadge(Number(data.messages) || 0);
        applyMomentsBadge(Number(data.moments) || 0);
        applyDownloadsBadge(
          (Number(data.music) || 0) +
            (Number(data.books) || 0) +
            (Number(data.recommendations) || 0)
        );
        applyPendingBadge(Number(data.workbench) || 0);
      })
      .catch(function () {})
      .then(function () {
        notificationSummaryBusy = false;
      });
    return notificationSummaryBusy;
  }

  function applyGuestPageVisibility(status) {
    var isGuest = !status || !status.authenticated;
    var allowed = {};
    ((status && status.guest_pages) || []).forEach(function (key) {
      allowed[key] = true;
    });
    document.querySelectorAll("[data-guest-page]").forEach(function (el) {
      el.hidden = isGuest && !allowed[el.getAttribute("data-guest-page")];
    });
  }

  function applyPermissionEntries(status) {
    var permissions = Array.isArray(status && status.permissions)
      ? status.permissions
      : [];
    var isAdmin = Boolean(
      status && (status.owner || status.admin || status.role === "owner")
    );
    document.querySelectorAll("[data-permission-any]").forEach(function (el) {
      var keys = String(el.getAttribute("data-permission-any") || "")
        .split(",")
        .map(function (key) { return key.trim(); })
        .filter(Boolean);
      var allowed = isAdmin || keys.some(function (key) {
        return permissions.indexOf(key) >= 0;
      });
      el.hidden = !allowed;
    });
  }

  function applyAuthStatus(status) {
    applyGuestPageVisibility(status);
    applyPermissionEntries(status);
    authState.enabled = Boolean(status.enabled);
    authState.authenticated = Boolean(status.authenticated);
    authState.role = status.role || (authState.authenticated ? "owner" : "guest");
    authState.username = status.username || "";
    authState.nickname = status.nickname || "";
    authState.owner = Boolean(status.owner) || (!status.enabled && authState.authenticated);
    authState.admin = Boolean(status.admin) || authState.owner;
    authState.permissions = Array.isArray(status.permissions) ? status.permissions : [];
    authState.guestPages = Array.isArray(status.guest_pages) ? status.guest_pages : [];
    authState.mapAllowed = status.map_dock_allowed !== false;
    authState.playerConfigured = Boolean(status.player_configured);
    authState.ready = true;
    setAuthUi();
    if (typeof syncLiveShowcasesAuth === "function") {
      syncLiveShowcasesAuth();
    }
    loadNotificationSummary();
    if (authState.authenticated) {
      loadPrivateLandingData();
    }
    window.dispatchEvent(
      new CustomEvent("errorauthchange", {
        detail: {
          authenticated: authState.authenticated,
          role: authState.role,
          // 老版本服务端没有这个字段时按原来的方式照常请求
          mapDockAllowed: status.map_dock_allowed !== false,
        },
      })
    );
  }

  function openAuthModal() {
    if (!authState.enabled || authState.authenticated) return;
    var modal = document.getElementById("authModal");
    var username = document.getElementById("authUsername");
    var password = document.getElementById("authPassword");
    var error = document.getElementById("authError");
    if (!modal || !password) return;
    error.hidden = true;
    error.textContent = "";
    modal.hidden = false;
    if (username) username.value = "";
    password.value = "";
    window.setTimeout(function () {
      (username || password).focus();
    }, 0);
  }

  function closeAuthModal() {
    var modal = document.getElementById("authModal");
    if (modal) modal.hidden = true;
  }

  function renderInventoryLanding(data, parts) {
    var el = document.getElementById("repoCount");
    if (el && data && data.stats) {
      el.textContent = Number(data.stats.part_count || 0) + " 种元件";
    }
    var wrap = document.getElementById("repoThumbs");
    if (!wrap || !data || !data.stats) return;
    var count = data.stats.part_count || 0;
    wrap.innerHTML = "";
    var withImage = parts.filter(function (p) { return p.image_path; });
    for (var i = withImage.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = withImage[i];
      withImage[i] = withImage[j];
      withImage[j] = tmp;
    }
    var shown = Math.min(5, withImage.length);
    for (var k = 0; k < shown; k++) {
      var p = withImage[k];
      var thumb = document.createElement("span");
      thumb.className = "repo-thumb";
      var img = document.createElement("img");
      img.src = "/api/parts/" + p.id + "/image?v=" + encodeURIComponent(p.image_path);
      img.alt = "";
      thumb.appendChild(img);
      wrap.appendChild(thumb);
    }
    if (count > 5) {
      var extra = document.createElement("span");
      extra.className = "repo-thumb repo-count";
      extra.textContent = "+" + (count - 5);
      wrap.appendChild(extra);
    }
  }

  function renderBookmarkLanding(bookmarks) {
    setText("bookmarkCount", bookmarks.length + " 个网页");
    var wrap = document.getElementById("bookmarkThumbs");
    if (!wrap) return;
    wrap.innerHTML = "";
    var recentBookmarks = bookmarks.slice();
    for (var bi = recentBookmarks.length - 1; bi > 0; bi--) {
      var bj = Math.floor(Math.random() * (bi + 1));
      var btmp = recentBookmarks[bi];
      recentBookmarks[bi] = recentBookmarks[bj];
      recentBookmarks[bj] = btmp;
    }
    var shown = Math.min(5, recentBookmarks.length);
    for (var bk = 0; bk < shown; bk++) {
      var bookmark = recentBookmarks[bk];
      var thumb = document.createElement("span");
      thumb.className = "repo-thumb";
      var hostname = "";
      try {
        hostname = new URL(bookmark.url).hostname.replace(/^www\./i, "");
      } catch (err) {
        hostname = String(bookmark.title || "书");
      }
      var fallback = document.createElement("span");
      fallback.className = "repo-thumb-fallback";
      fallback.textContent =
        (hostname.match(/[A-Za-z0-9\u4e00-\u9fff]/) || ["书"])[0].toUpperCase();
      thumb.appendChild(fallback);
      var icon = document.createElement("img");
      icon.alt = "";
      icon.loading = "lazy";
      icon.referrerPolicy = "no-referrer";
      icon.addEventListener("load", function () {
        thumb.classList.add("has-icon");
      });
      icon.addEventListener("error", function () {
        icon.remove();
      });
      // 没有缓存的图标就别请求，避免每个条目一次 404（控制台刷红 + 白跑请求）
      if (bookmark.favicon_path) {
        icon.src = "/api/bookmarks/" + bookmark.id + "/favicon?v=" +
          encodeURIComponent(bookmark.favicon_updated_at || "");
        thumb.appendChild(icon);
      }
      wrap.appendChild(thumb);
    }
    if (bookmarks.length > 5) {
      var extra = document.createElement("span");
      extra.className = "repo-thumb repo-count";
      extra.textContent = "+" + (bookmarks.length - 5);
      wrap.appendChild(extra);
    }
  }

  function renderNotesLanding(notes) {
    setText("noteCount", notes.length + " 篇笔记");
    var wrap = document.getElementById("notesThumbs");
    if (!wrap) return;
    wrap.innerHTML = "";
    var shown = Math.min(5, notes.length);
    for (var i = 0; i < shown; i++) {
      var note = notes[i];
      var thumb = document.createElement("span");
      thumb.className = "repo-thumb";
      var title = String(note.title || "").trim();
      if (title) thumb.title = title;
      var initial = noteInitial(note);
      if (note.cover_path) {
        // 图片加载出来之前先显示首字，加载失败也保留首字，不会留下空圈
        var noteFallback = document.createElement("span");
        noteFallback.className = "repo-thumb-fallback";
        noteFallback.textContent = initial;
        thumb.appendChild(noteFallback);
        var image = document.createElement("img");
        image.src = "/site-files/" + note.cover_path;
        image.alt = "";
        image.loading = "lazy";
        image.addEventListener("load", function () {
          this.parentNode.classList.add("has-icon");
        });
        image.addEventListener("error", function () {
          this.remove();
        });
        thumb.appendChild(image);
      } else {
        thumb.textContent = initial;
      }
      wrap.appendChild(thumb);
    }
    if (notes.length > shown) {
      var extra = document.createElement("span");
      extra.className = "repo-thumb repo-count";
      extra.textContent = "+" + (notes.length - shown);
      extra.title = "共 " + notes.length + " 篇笔记";
      wrap.appendChild(extra);
    }
  }

  // 取标题里首个字母 / 数字 / 汉字；和书签、工作台入口的兜底规则保持一致
  function noteInitial(note) {
    var source = String((note && note.title) || "");
    var match = source.match(/[A-Za-z0-9\u4e00-\u9fff]/);
    return (match ? match[0] : "笔").toUpperCase();
  }

  function renderWorkbenchLanding(workbench) {
    var assets = workbench && workbench.assets ? workbench.assets : null;
    var total = assets ? Math.max(0, Number(assets.total) || 0) : 0;
    setText("workbenchCount", assets ? total + " 份资料" : "工作台");
    var wrap = document.getElementById("workbenchThumbs");
    if (!wrap) return;
    wrap.innerHTML = "";
    if (!assets || !total) return;
    // 资料没有图片封面，和笔记入口一样用标题 / 文件名的首字母当圆形缩略图
    var rows = Array.isArray(workbench.recent_assets)
      ? workbench.recent_assets.slice(0, 5)
      : [];
    rows.forEach(function (asset) {
      var thumb = document.createElement("span");
      thumb.className = "repo-thumb";
      thumb.textContent = assetInitial(asset);
      var label = String((asset && (asset.title || asset.original_name)) || "").trim();
      if (label) thumb.title = label;
      wrap.appendChild(thumb);
    });
    if (!rows.length) {
      // 拿不到资料明细时退回原来的数量圆点，至少不空着
      var badge = document.createElement("span");
      badge.className = "repo-thumb repo-count";
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.title = "共 " + total + " 份资料";
      wrap.appendChild(badge);
      return;
    }
    if (total > rows.length) {
      var extra = document.createElement("span");
      extra.className = "repo-thumb repo-count";
      extra.textContent = "+" + (total - rows.length);
      extra.title = "共 " + total + " 份资料";
      wrap.appendChild(extra);
    }
  }

  // 取首个字母 / 数字 / 汉字，和笔记、书签入口的兜底规则保持一致
  function assetInitial(asset) {
    var source = String((asset && (asset.title || asset.original_name)) || "");
    var match = source.match(/[A-Za-z0-9\u4e00-\u9fff]/);
    return (match ? match[0] : "文").toUpperCase();
  }

  function loadPrivateLandingData() {
    var canInventory = canViewModule("inventory");
    var canBookmarks = canViewModule("bookmarks");
    var canOwnerModules = authState.owner;
    if (!canInventory && !canBookmarks && !canOwnerModules) return;
    Promise.all([
      canInventory
        ? fetch("/api/dashboard").then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; })
        : Promise.resolve(null),
      canInventory
        ? fetch("/api/parts").then(function (res) { return res.ok ? res.json() : []; }).catch(function () { return []; })
        : Promise.resolve([]),
      canBookmarks
        ? fetch("/api/bookmarks").then(function (res) { return res.ok ? res.json() : []; }).catch(function () { return []; })
        : Promise.resolve([]),
      canOwnerModules
        ? fetch("/api/notes?summary=1").then(function (res) { return res.ok ? res.json() : []; }).catch(function () { return []; })
        : Promise.resolve([]),
      canOwnerModules
        ? fetch("/api/workbench/summary").then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; })
        : Promise.resolve(null),
    ]).then(function (results) {
      if (canInventory) renderInventoryLanding(results[0], results[1] || []);
      if (canBookmarks) renderBookmarkLanding(results[2] || []);
      if (canOwnerModules) {
        renderNotesLanding(results[3] || []);
        renderWorkbenchLanding(results[4]);
      }
    });
  }

  document.querySelectorAll("[data-private-module]").forEach(function (entry) {
    entry.addEventListener("click", function (event) {
      var moduleName = entry.getAttribute("data-private-module") || "";
      if (canViewModule(moduleName)) return;
      event.preventDefault();
      showLandingToast(authState.authenticated ? "当前账号无权访问该模块。" : "请登录后操作。");
    });
  });

  // 全站入口对所有用户展示，点击无权限项时拦截跳转并提示登录或无权访问
  function checkGuardAllowed(guard) {
    if (guard === "messages") {
      return authState.authenticated || authState.guestPages.indexOf("guest:page:messages") >= 0;
    }
    if (guard === "moments") {
      return authState.authenticated || authState.guestPages.indexOf("guest:page:moments") >= 0;
    }
    if (guard === "downloads") {
      return authState.authenticated || authState.guestPages.indexOf("guest:page:downloads") >= 0;
    }
    if (guard === "finance") {
      return authState.admin || authState.permissions.indexOf("aa:view") >= 0;
    }
    if (guard === "agent") {
      return authState.admin;
    }
    if (guard === "player") {
      return authState.admin;
    }
    if (guard === "map") {
      return authState.mapAllowed;
    }
    return true;
  }

  document.querySelectorAll("[data-nav-guard], [data-showcase-guard]").forEach(function (link) {
    link.addEventListener("click", function (event) {
      if (!authState.ready) return;
      var guard = link.getAttribute("data-nav-guard") || link.getAttribute("data-showcase-guard") || "";
      if (checkGuardAllowed(guard)) return;
      event.preventDefault();
      showLandingToast(authState.authenticated ? "当前账号无权访问该模块。" : "请登录后操作。");
    });
  });

  // 实时渲染产品展演引擎（原生视网膜 iframe 缩放 + 权限隔离降级 + 主题实时同步 + 静默自动轮播 + 拟真交互演示 + 滚动 3D 后仰）
  var HOME_DOCS_PREVIEW_CSS =
    ":root{" +
    "--vp-c-bg:transparent!important;" +
    "--vp-c-bg-alt:rgba(255,255,255,0.56)!important;" +
    "--vp-c-bg-elv:rgba(255,255,255,0.78)!important;" +
    "--vp-c-bg-soft:rgba(255,255,255,0.68)!important;" +
    "--vp-nav-bg-color:rgba(255,255,255,0.42)!important;" +
    "--vp-sidebar-bg-color:rgba(255,255,255,0.34)!important;" +
    "}" +
    ":root.dark,:root[data-theme='dark']{" +
    "--vp-c-bg:transparent!important;" +
    "--vp-c-bg-alt:rgba(18,24,36,0.54)!important;" +
    "--vp-c-bg-elv:rgba(20,26,38,0.76)!important;" +
    "--vp-c-bg-soft:rgba(22,28,42,0.64)!important;" +
    "--vp-nav-bg-color:rgba(14,20,32,0.44)!important;" +
    "--vp-sidebar-bg-color:rgba(14,20,32,0.36)!important;" +
    "}" +
    "html,body,#app,.Layout,.VPContent,.VPHome,.VPDoc,.VPNav,.VPNavBar,.VPNavBar .content-body,.VPFooter,.VPLocalNav{" +
    "background:transparent!important;background-color:transparent!important;}" +
    ".VPSidebar{background:var(--vp-sidebar-bg-color)!important;}" +
    ".VPFeature{background:var(--vp-c-bg-soft)!important;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);}" +
    ".curtain{display:none!important;}";

  function applyDocsPreviewSurface(doc) {
    if (!doc) return;
    var existing = doc.getElementById("homePreviewDocsSurface");
    if (existing) return;
    var style = doc.createElement("style");
    style.id = "homePreviewDocsSurface";
    style.textContent = HOME_DOCS_PREVIEW_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  function applyThemeToIframe(frame, isDark) {
    try {
      var doc = frame && frame.contentDocument;
      if (!doc || !doc.documentElement) return;
      doc.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
      doc.documentElement.style.colorScheme = isDark ? "dark" : "light";
      doc.documentElement.classList.toggle("dark", isDark);
      if (frame.getAttribute("data-stage-kind") === "docs") {
        applyDocsPreviewSurface(doc);
      }
    } catch (err) {}
  }

  function syncLiveIframeThemes(isDark) {
    var dark = typeof isDark === "boolean"
      ? isDark
      : document.documentElement.getAttribute("data-theme") === "dark";
    document.querySelectorAll(".live-frame").forEach(function (frame) {
      applyThemeToIframe(frame, dark);
    });
  }

  var liveStageControllers = [];

  function syncLiveShowcasesAuth() {
    liveStageControllers.forEach(function (ctrl) {
      ctrl.onAuthReady();
    });
  }

  // 滚动 3D 后仰联动：足迹与起始页在视口完全展示时轻微向后仰（最大 4.5deg），悬停时由 CSS 平滑回正
  (function initScrollTilt() {
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var stages = Array.prototype.slice.call(document.querySelectorAll(".live-stage--tilt"));
    if (reducedMotion || !stages.length) return;
    var ticking = false;

    function updateTilts() {
      ticking = false;
      var vh = window.innerHeight || 900;
      stages.forEach(function (stage) {
        if (stage.classList.contains("is-guest-art")) {
          stage.style.setProperty("--tilt-x", "0deg");
          return;
        }
        var rect = stage.getBoundingClientRect();
        if (rect.bottom < -80 || rect.top > vh + 80) {
          stage.style.setProperty("--tilt-x", "0deg");
          return;
        }
        var visiblePx = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
        var ratio = rect.height > 0 ? Math.min(1, visiblePx / rect.height) : 0;
        var centerDist = Math.abs((rect.top + rect.height / 2) - vh / 2) / (vh * 0.72);
        var prominence = Math.max(0, Math.min(1, ratio * (1.15 - centerDist * 0.45)));
        var deg = (prominence * 4.5).toFixed(2);
        stage.style.setProperty("--tilt-x", deg + "deg");
      });
    }

    function requestTiltUpdate() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateTilts);
    }

    window.addEventListener("scroll", requestTiltUpdate, { passive: true });
    window.addEventListener("resize", requestTiltUpdate, { passive: true });
    requestTiltUpdate();
  })();

  // 实时 iframe 交互自动编排器（仅在舞台可见且未打开弹窗时安静循环运行，不抢夺父页焦点）
  function createIframeChoreographer(kind, getFrame, isVisibleFn) {
    var timers = [];
    var running = false;
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function clearAll() {
      timers.forEach(function (id) {
        window.clearTimeout(id);
      });
      timers = [];
    }

    function later(ms, fn) {
      var id = window.setTimeout(function () {
        if (!running || document.hidden || !isVisibleFn()) return;
        if (document.querySelector(".auth-modal:not([hidden])")) {
          later(1200, fn);
          return;
        }
        try {
          fn();
        } catch (err) {}
      }, ms);
      timers.push(id);
    }

    function getDoc() {
      var frame = getFrame();
      try {
        return frame && frame.contentDocument ? frame.contentDocument : null;
      } catch (err) {
        return null;
      }
    }

    function runMapCycle() {
      var doc = getDoc();
      if (!doc) {
        later(1000, runMapCycle);
        return;
      }
      var toggleBtn = doc.getElementById("mapActionsToggle");
      var searchBtn = doc.getElementById("mapSearchBtn");
      var poiInput = doc.getElementById("mapPoiSearch");
      var appEl = doc.getElementById("mapApp");
      var searchPanel = doc.getElementById("mapSearchPanel");

      // 确保起步态干净：检索区收起、搜索框关闭
      if (searchPanel && searchPanel.classList.contains("is-open") && searchBtn) {
        if (poiInput) poiInput.value = "";
        searchBtn.click();
      }
      if (appEl && !appEl.classList.contains("is-sidebar-collapsed") && toggleBtn) {
        toggleBtn.click();
      }

      // 1) 展开左下角检索区 → 停留展示 → 收起
      later(1300, function () {
        if (toggleBtn && appEl && appEl.classList.contains("is-sidebar-collapsed")) {
          toggleBtn.click();
        }
        later(2500, function () {
          if (toggleBtn && appEl && !appEl.classList.contains("is-sidebar-collapsed")) {
            toggleBtn.click();
          }
          // 2) 展开右上角搜索地点输入框 → 轻轻键入“大雁塔” → 清空并收起
          later(1000, function () {
            if (searchBtn && searchPanel && !searchPanel.classList.contains("is-open")) {
              searchBtn.click();
            }
            var chars = ["大", "大雁", "大雁塔"];
            chars.forEach(function (text, idx) {
              later(450 + idx * 260, function () {
                if (poiInput) poiInput.value = text;
              });
            });
            later(2700, function () {
              if (poiInput) poiInput.value = "";
              if (searchBtn && searchPanel && searchPanel.classList.contains("is-open")) {
                searchBtn.click();
              }
              later(1600, runMapCycle);
            });
          });
        });
      });
    }

    function runStartCycle() {
      var doc = getDoc();
      if (!doc) {
        later(1000, runStartCycle);
        return;
      }
      var stageEl = doc.getElementById("spStage");
      var queryInput = doc.getElementById("spQuery");
      var boardEl = doc.getElementById("spShortcutBoard");

      // 确保起步态干净
      if (queryInput) {
        queryInput.value = "";
        queryInput.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (stageEl) {
        stageEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }

      // 1) 模拟单击右键展开全屏所有捷径 → 停留展示 → 再次单击隐藏
      later(1300, function () {
        if (stageEl && (!boardEl || boardEl.hidden)) {
          stageEl.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        }
        later(2600, function () {
          if (stageEl) {
            stageEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          }
          // 2) 进入搜索框输入“大雁塔”展现搜索态与实时联想 → 清空并退出搜索态 → 循环
          later(1100, function () {
            if (queryInput) {
              queryInput.dispatchEvent(new FocusEvent("focus", { bubbles: false }));
            }
            var chars = ["大", "大雁", "大雁塔"];
            chars.forEach(function (text, idx) {
              later(480 + idx * 280, function () {
                if (!queryInput) return;
                queryInput.value = text;
                queryInput.dispatchEvent(new Event("input", { bubbles: true }));
              });
            });
            later(3200, function () {
              if (queryInput) {
                queryInput.value = "";
                queryInput.dispatchEvent(new Event("input", { bubbles: true }));
                queryInput.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
              }
              if (stageEl) {
                stageEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
              }
              later(1700, runStartCycle);
            });
          });
        });
      });
    }

    return {
      sync: function () {
        if (reducedMotion || (kind !== "map" && kind !== "start")) return;
        var shouldRun = !document.hidden && isVisibleFn() && Boolean(getFrame());
        if (shouldRun && !running) {
          running = true;
          clearAll();
          if (kind === "map") later(1200, runMapCycle);
          else if (kind === "start") later(1200, runStartCycle);
        } else if (!shouldRun && running) {
          running = false;
          clearAll();
        }
      },
    };
  }

  (function initLiveShowcases() {
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var sections = document.querySelectorAll(".showcase-section");
    if (!reducedMotion && "IntersectionObserver" in window && sections.length) {
      document.body.classList.add("has-showcase-reveal");
      var sectionObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              sectionObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: "0px 0px -40px 0px" }
      );
      sections.forEach(function (section) {
        sectionObserver.observe(section);
      });
    }

    document.querySelectorAll("[data-live-stage]").forEach(function (stage) {
      var kind = stage.getAttribute("data-live-stage") || "";
      var slides = Array.prototype.slice.call(stage.querySelectorAll(".live-slide"));
      var virtualW = Number(stage.getAttribute("data-virtual-width")) || 1280;
      var virtualH = Number(stage.getAttribute("data-virtual-height")) || 800;
      var cycleMs = Number(stage.getAttribute("data-live-cycle")) || 0;
      var section = stage.closest(".showcase-section");
      var mounted = false;
      var inRange = false;
      var visible = false;
      var currentIdx = 0;
      var cycleTimer = null;
      var primaryFrame = null;

      var choreographer = createIframeChoreographer(
        kind,
        function () {
          return primaryFrame;
        },
        function () {
          return visible;
        }
      );

      function updateScale() {
        var w = stage.clientWidth;
        if (!w) return;
        var scale = w / virtualW;
        stage.querySelectorAll(".live-frame").forEach(function (frame) {
          frame.style.width = virtualW + "px";
          frame.style.height = virtualH + "px";
          frame.style.transform = "scale(" + scale.toFixed(5) + ")";
        });
      }

      if ("ResizeObserver" in window) {
        var ro = new ResizeObserver(updateScale);
        ro.observe(stage);
      } else {
        window.addEventListener("resize", updateScale);
      }

      function canMountLive() {
        if (kind === "map") {
          return authState.ready && authState.mapAllowed;
        }
        if (kind === "player") {
          return authState.ready && authState.admin && authState.playerConfigured;
        }
        if (kind === "downloads") {
          if (!authState.ready) return false;
          return authState.authenticated || authState.guestPages.indexOf("guest:page:downloads") >= 0;
        }
        return true;
      }

      function applyMapGuestArtMode() {
        if (kind !== "map" || !authState.ready) return;
        var isGuestArt = !authState.mapAllowed;
        stage.classList.toggle("is-guest-art", isGuestArt);
        if (section) section.classList.toggle("is-map-guest", isGuestArt);
      }

      function applyDownloadsFallbackIfBlocked() {
        if (kind !== "downloads" || !authState.ready) return;
        var allowed = authState.authenticated || authState.guestPages.indexOf("guest:page:downloads") >= 0;
        stage.querySelectorAll(".live-fallback-img").forEach(function (img) {
          img.hidden = allowed;
        });
      }

      function mountSlideIframe(slide, isPrimary) {
        if (!slide || slide.querySelector(".live-frame")) return;
        var src = slide.getAttribute("data-frame-src");
        if (!src) return;
        var frame = document.createElement("iframe");
        frame.className = "live-frame";
        frame.setAttribute("data-stage-kind", kind);
        frame.src = src;
        frame.tabIndex = -1;
        frame.setAttribute("aria-hidden", "true");
        frame.setAttribute("loading", "eager");
        frame.setAttribute("scrolling", "no");
        frame.addEventListener("load", function () {
          var isDark = document.documentElement.getAttribute("data-theme") === "dark";
          applyThemeToIframe(frame, isDark);
          updateScale();
          frame.classList.add("is-loaded");
          window.setTimeout(function () {
            applyThemeToIframe(frame, document.documentElement.getAttribute("data-theme") === "dark");
            if (isPrimary) {
              primaryFrame = frame;
              choreographer.sync();
            }
          }, 180);
        });
        slide.appendChild(frame);
        updateScale();
      }

      function tryMount() {
        applyMapGuestArtMode();
        applyDownloadsFallbackIfBlocked();
        if (mounted || !inRange || !canMountLive()) return;
        mounted = true;
        mountSlideIframe(slides[0], true);
        if (slides.length > 1) {
          window.setTimeout(function () {
            for (var i = 1; i < slides.length; i += 1) {
              mountSlideIframe(slides[i], false);
            }
          }, 600);
        }
        syncCycle();
      }

      function setActiveSlide(idx) {
        currentIdx = ((idx % slides.length) + slides.length) % slides.length;
        slides.forEach(function (slide, i) {
          slide.classList.toggle("is-active", i === currentIdx);
        });
        var href = slides[currentIdx] && slides[currentIdx].getAttribute("data-href");
        if (href) stage.setAttribute("href", href);
      }

      function syncCycle() {
        window.clearTimeout(cycleTimer);
        choreographer.sync();
        if (reducedMotion || !cycleMs || slides.length < 2 || !mounted || !visible || document.hidden) {
          return;
        }
        cycleTimer = window.setTimeout(function () {
          setActiveSlide(currentIdx + 1);
          syncCycle();
        }, cycleMs);
      }

      document.addEventListener("visibilitychange", syncCycle);

      if ("IntersectionObserver" in window) {
        var mountObserver = new IntersectionObserver(
          function (entries) {
            if (entries[0] && entries[0].isIntersecting) {
              inRange = true;
              tryMount();
              mountObserver.unobserve(stage);
            }
          },
          { rootMargin: "420px 0px" }
        );
        mountObserver.observe(stage);

        var visObserver = new IntersectionObserver(
          function (entries) {
            visible = Boolean(entries[0] && entries[0].isIntersecting);
            syncCycle();
          },
          { threshold: 0.15 }
        );
        visObserver.observe(stage);
      } else {
        inRange = true;
        visible = true;
        tryMount();
      }

      liveStageControllers.push({
        onAuthReady: function () {
          tryMount();
        },
      });
    });
  })();

  // DeepSeek Harness 风格变形滚动顶栏：
  // 向下滚动（>40px）常驻毛玻璃胶囊并展开「留言」「动态」「财务」「Agent」「主题」；
  // 向上滚回顶部（<=24px）自动恢复初始透明态；悬停绑定在外层固定宽 #homeTopbar 上，彻底杜绝边缘抽搐。
  var topbarWrap = document.getElementById("homeTopbar");
  var topbarBar = document.getElementById("homeTopbarBar");
  var homeMenuBtn = document.getElementById("homeMenuBtn");
  var homeMobileDrawer = document.getElementById("homeMobileDrawer");
  var authButton = document.getElementById("authStatusBtn");
  var authMenu = document.getElementById("authMenu");

  var scrollExpanded = false;
  var hoverExpanded = false;

  function isTopbarLockedOpen() {
    var authOpen = Boolean(authMenu && !authMenu.hidden);
    var drawerOpen = Boolean(homeMobileDrawer && !homeMobileDrawer.hidden);
    return authOpen || drawerOpen;
  }

  function syncTopbarState() {
    if (!topbarBar) return;
    var y = window.scrollY || window.pageYOffset || 0;
    if (y > 40) scrollExpanded = true;
    else if (y <= 24) scrollExpanded = false;
    var expanded = scrollExpanded || hoverExpanded || isTopbarLockedOpen();
    topbarBar.classList.toggle("is-scrolled", expanded);
  }

  if (topbarWrap) {
    topbarWrap.addEventListener("pointerenter", function (event) {
      if (event.pointerType === "mouse") {
        hoverExpanded = true;
        syncTopbarState();
      }
    });
    topbarWrap.addEventListener("pointerleave", function (event) {
      if (event.pointerType === "mouse") {
        hoverExpanded = false;
        syncTopbarState();
      }
    });
  }

  window.addEventListener("scroll", syncTopbarState, { passive: true });
  syncTopbarState();

  var homeBackTopBtn = document.getElementById("homeBackTopBtn");
  if (homeBackTopBtn) {
    var bottomThreshold = 24;
    var bottomSyncRaf = 0;

    function syncHomeBackTopGlow() {
      bottomSyncRaf = 0;
      var docEl = document.documentElement;
      var scrollHeight = Math.max(
        docEl ? docEl.scrollHeight : 0,
        document.body ? document.body.scrollHeight : 0
      );
      var viewHeight = window.innerHeight || (docEl ? docEl.clientHeight : 0);
      var maxScroll = Math.max(0, scrollHeight - viewHeight);
      var y = window.scrollY || window.pageYOffset || (docEl ? docEl.scrollTop : 0) || 0;
      var atBottom = maxScroll > 40 && y >= maxScroll - bottomThreshold;
      homeBackTopBtn.classList.toggle("is-at-bottom", atBottom);
    }

    function scheduleHomeBackTopSync() {
      if (bottomSyncRaf) return;
      bottomSyncRaf = window.requestAnimationFrame(syncHomeBackTopGlow);
    }

    homeBackTopBtn.addEventListener("click", function () {
      var reduceMotion =
        window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (window.ErrorInertiaScroll && typeof window.ErrorInertiaScroll.cancel === "function") {
        window.ErrorInertiaScroll.cancel();
      }
      window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    });

    window.addEventListener("scroll", scheduleHomeBackTopSync, { passive: true });
    window.addEventListener("resize", scheduleHomeBackTopSync);
    window.addEventListener("load", scheduleHomeBackTopSync);
    syncHomeBackTopGlow();
  }

  function closeMobileDrawer(restoreFocus) {
    if (!homeMobileDrawer || homeMobileDrawer.hidden) return;
    homeMobileDrawer.hidden = true;
    if (homeMenuBtn) {
      homeMenuBtn.classList.remove("is-open");
      homeMenuBtn.setAttribute("aria-expanded", "false");
      homeMenuBtn.setAttribute("aria-label", "展开导航菜单");
      if (restoreFocus) homeMenuBtn.focus();
    }
    syncTopbarState();
  }

  function toggleMobileDrawer() {
    if (!homeMobileDrawer || !homeMenuBtn) return;
    var opening = homeMobileDrawer.hidden;
    if (opening && authMenu) authMenu.hidden = true;
    homeMobileDrawer.hidden = !opening;
    homeMenuBtn.classList.toggle("is-open", opening);
    homeMenuBtn.setAttribute("aria-expanded", opening ? "true" : "false");
    homeMenuBtn.setAttribute("aria-label", opening ? "收起导航菜单" : "展开导航菜单");
    syncTopbarState();
  }

  if (homeMenuBtn) {
    homeMenuBtn.addEventListener("click", function (event) {
      event.stopPropagation();
      toggleMobileDrawer();
    });
  }

  if (homeMobileDrawer) {
    homeMobileDrawer.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
      anchor.addEventListener("click", function () {
        closeMobileDrawer(false);
      });
    });
  }

  if (authButton) {
    authButton.addEventListener("click", function (event) {
      event.stopPropagation();
      closeMobileDrawer(false);
      if (!authState.ready) return;
      if (authState.authenticated) {
        if (authMenu) {
          authMenu.hidden = !authMenu.hidden;
          syncTopbarState();
        }
      } else {
        openAuthModal();
      }
    });
  }

  document.addEventListener("click", function (event) {
    if (authMenu && !authMenu.hidden && !event.target.closest("#authMenu") && !event.target.closest("#authStatusBtn")) {
      authMenu.hidden = true;
      syncTopbarState();
    }
    if (homeMobileDrawer && !event.target.closest("#homeMobileDrawer") && !event.target.closest("#homeMenuBtn")) {
      closeMobileDrawer(false);
    }
  });

  var authClose = document.getElementById("authClose");
  if (authClose) authClose.addEventListener("click", closeAuthModal);

  var authModal = document.getElementById("authModal");
  if (authModal) {
    authModal.addEventListener("click", function (event) {
      if (event.target === authModal) closeAuthModal();
    });
  }

  var authForm = document.getElementById("authForm");
  if (authForm) {
    // 服务端（含 nginx 白名单）返回的不是 JSON 时，也要把真实原因显示出来
    var authError = function (response, text, data) {
      if (data && data.error) return data.error;
      if (response.status === 403) {
        var hint = String(text || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
        return hint.slice(0, 80) || "管理员登录仅限受信任的网络，换到常用网络再试。";
      }
      return "登录失败（" + response.status + "）";
    };
    authForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var submit = document.getElementById("authSubmit");
      var error = document.getElementById("authError");
      var username = document.getElementById("authUsername");
      var password = document.getElementById("authPassword");
      submit.disabled = true;
      error.hidden = true;
      var account = username ? username.value.trim() : "";
      fxBusy(submit, "正在登录");
      fetch(account ? "/api/member/login" : "/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: account,
          password: password.value,
          remember: document.getElementById("authRemember").checked,
        }),
      }).then(function (response) {
        return response.text().then(function (text) {
          var data = {};
          try {
            data = JSON.parse(text);
          } catch (err) {}
          if (!response.ok) throw new Error(authError(response, text, data));
          return data;
        });
      }).then(function (data) {
        authState.authenticated = true;
        authState.role = data.role || "member";
        authState.username = data.username || "";
        authState.owner = authState.role === "owner";
        fxSuccess(submit, "登录成功");
        window.setTimeout(closeAuthModal, window.ErrorButtons ? 380 : 0);
        fetch("/api/auth/status", { cache: "no-store" })
          .then(function (response) { return response.json(); })
          .then(applyAuthStatus)
          .catch(function () {
            setAuthUi();
            loadPrivateLandingData();
          });
      }).catch(function (err) {
        fxFail(submit);
        error.textContent = err.message || "登录失败";
        error.hidden = false;
      }).then(function () {
        submit.disabled = false;
      });
    });
  }

  var logoutBtn = document.getElementById("logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", function () {
      fetch("/api/logout", { method: "POST" }).then(function () {
        window.location.reload();
      });
    });
  }

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      closeAuthModal();
      closeNicknameModal();
      closeMobileDrawer(true);
      if (authMenu && !authMenu.hidden) {
        authMenu.hidden = true;
        syncTopbarState();
      }
    }
  });

  var nicknameModal = document.getElementById("nicknameModal");
  var nicknameBtn = document.getElementById("nicknameBtn");

  function closeNicknameModal() {
    if (nicknameModal) nicknameModal.hidden = true;
  }

  if (nicknameBtn) {
    nicknameBtn.addEventListener("click", function () {
      var input = document.getElementById("nicknameInput");
      var error = document.getElementById("nicknameError");
      if (input) input.value = authState.nickname || "";
      if (error) error.hidden = true;
      if (nicknameModal) nicknameModal.hidden = false;
      if (authMenu) authMenu.hidden = true;
      if (input) setTimeout(function () { input.focus(); }, 30);
    });
  }

  var nicknameClose = document.getElementById("nicknameClose");
  if (nicknameClose) {
    nicknameClose.addEventListener("click", closeNicknameModal);
  }
  if (nicknameModal) {
    nicknameModal.addEventListener("click", function (event) {
      if (event.target === nicknameModal) closeNicknameModal();
    });
  }

  var nicknameForm = document.getElementById("nicknameForm");
  if (nicknameForm) {
    nicknameForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var input = document.getElementById("nicknameInput");
      var error = document.getElementById("nicknameError");
      var submit = document.getElementById("nicknameSubmit");
      var value = input ? input.value.trim() : "";
      if (value.length < 2 || value.length > 16) {
        error.textContent = "昵称需为 2-16 位。";
        error.hidden = false;
        return;
      }
      if (submit) submit.disabled = true;
      fxBusy(submit, "正在保存");
      fetch("/api/account/nickname", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname: value }),
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (!response.ok) throw new Error(data.error || "修改失败");
          return data;
        });
      }).then(function (data) {
        authState.nickname = data.nickname || value;
        setAuthUi();
        fxSuccess(submit, "昵称已更新");
        window.setTimeout(closeNicknameModal, window.ErrorButtons ? 380 : 0);
        showLandingToast("昵称已更新");
      }).catch(function (err) {
        fxFail(submit);
        error.textContent = err.message || "修改失败";
        error.hidden = false;
      }).then(function () {
        if (submit) submit.disabled = false;
      });
    });
  }

  setAuthUi();
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    loadNotificationSummary();
  });
  window.addEventListener("focus", loadNotificationSummary);
  window.addEventListener("online", loadNotificationSummary);
  window.addEventListener("erroractivitychange", loadNotificationSummary);
  setInterval(function () {
    if (!document.hidden) loadNotificationSummary();
  }, 3000);
  fetch("/api/auth/status", { cache: "no-store" })
    .then(function (response) { return response.json(); })
    .then(applyAuthStatus)
    .catch(function () {
      authState.ready = true;
      setAuthUi();
      syncLiveShowcasesAuth();
    });
})();
