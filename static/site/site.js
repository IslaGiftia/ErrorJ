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
    var glyph = document.getElementById("themeGlyph");
    if (glyph) {
      /*
       * 图标跟的是「最终是深色还是浅色」，不是偏好本身：
       * 「跟随系统」+ 系统深色时 pref 是 auto、主题却是深色，按 pref 判断会亮成太阳，
       * 等 morphicons 模块加载完再被改回月亮 —— 刷新时看到的那一下闪就是这个。
       */
      var iconName = dark ? "moon" : "sun";
      if (!(window.ErrorMorph && window.ErrorMorph.morph(glyph, iconName))) {
        glyph.textContent = dark ? "☾" : "☀";
      }
    }
    var toggle = document.getElementById("themeToggle");
    if (toggle) {
      toggle.setAttribute("title", "外观：" + (pref === "auto" ? "跟随系统" : pref === "dark" ? "深色" : "浅色"));
    }
  }

  var themeToggle = document.getElementById("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var next = themePref === "dark" ? "light" : "dark";
      applyTheme(next);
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
    var agentEntry = document.getElementById("agentEntry");
    if (agentEntry) agentEntry.hidden = !authState.admin;
    if (!button || !text) return;
    button.classList.toggle("is-authenticated", authState.authenticated);
    if (!authState.authenticated) {
      text.textContent = "游客";
    } else if (!authState.enabled) {
      text.textContent = "本地模式";
    } else if (authState.owner) {
      text.textContent = "管理员";
    } else {
      text.textContent = authState.nickname || authState.username || "普通用户";
    }
    if (menuUser) {
      menuUser.textContent = authState.owner
        ? (authState.enabled ? "管理员已登录" : "本地模式")
        : ("已登录：" + (authState.nickname || authState.username || "普通用户"));
    }
    var nicknameBtn = document.getElementById("nicknameBtn");
    if (nicknameBtn) {
      nicknameBtn.hidden = !authState.authenticated || authState.owner;
    }
    button.setAttribute(
      "aria-label",
      authState.authenticated ? "已登录，点击打开账号菜单" : "游客，点击登录"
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

  function applyMessagesBadge(count) {
    applyModuleBadge("messagesEntry", "messagesPending", count);
  }

  function applyMomentsBadge(count) {
    applyModuleBadge("momentsEntry", "momentsPending", count);
  }

  // 「推荐」入口把歌曲 / 书籍 / 推荐内容的未读合成一个数字
  function applyDownloadsBadge(count) {
    applyModuleBadge("downloadsEntry", "downloadsPending", count);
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
    authState.ready = true;
    setAuthUi();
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
      showLandingToast("该模块仅管理员可以访问。");
    });
  });

  var authButton = document.getElementById("authStatusBtn");
  var authMenu = document.getElementById("authMenu");
  if (authButton) {
    authButton.addEventListener("click", function (event) {
      event.stopPropagation();
      if (!authState.ready) return;
      if (authState.authenticated) {
        if (authMenu) authMenu.hidden = !authMenu.hidden;
      } else {
        openAuthModal();
      }
    });
  }

  document.addEventListener("click", function (event) {
    if (authMenu && !event.target.closest("#authMenu") && !event.target.closest("#authStatusBtn")) {
      authMenu.hidden = true;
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
      if (authMenu) authMenu.hidden = true;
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
    });
})();
