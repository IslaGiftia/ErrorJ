(function () {
  "use strict";

  var MAX_IMAGE_BYTES = 15 * 1024 * 1024;

  function coverLimitLabel() {
    return window.ErrorUploadLimits
      ? window.ErrorUploadLimits.label(MAX_IMAGE_BYTES)
      : "15MB";
  }

  function applyUploadLimits() {
    if (!window.ErrorUploadLimits) return;
    var limits = window.ErrorUploadLimits.get("recommend_image");
    MAX_IMAGE_BYTES = Number(limits.max_file_bytes) || MAX_IMAGE_BYTES;
    var hint = $("recCoverHint");
    if (hint) {
      hint.textContent =
        view === "web"
          ? "网页缩略图建议正方形（1:1），最大 " + coverLimitLabel() + "。"
          : "网站建议 16:9，电影和动漫建议 2:3，最大 " + coverLimitLabel() + "。";
    }
  }
  var IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"];
  /*
   * 这个页面同时给三种用法：
   * - 独立页（无 view）：全部 / 网站与工具 / 电影 / 动漫 / 站内资源 五个筛选页签；
   * - 推荐页的「网页」子页（?view=web）：只留网站与工具；
   * - 推荐页的「站内资源」子页（?view=resource）：只留站内分享出来的内容。
   */
  var view = "all";
  try {
    var rawView = new URLSearchParams(location.search).get("view");
    if (rawView === "web" || rawView === "resource") view = rawView;
  } catch (err) {}
  var kindLabels = {
    site: "网站",
    tool: "工具",
    movie: "电影",
    anime: "动漫",
    resource: "站内分享",
  };
  var state = {
    items: [],
    view: view,
    canManage: false,
    requiresLogin: false,
    tab: "all",
    query: "",
    editingId: null,
    bookmarks: [],
    bookmarksLoaded: false,
    selectedBookmark: null,
    bookmarkQuery: "",
    coverPath: "",
    coverFile: null,
    coverObjectUrl: "",
    lastColumnCount: 0,
  };
  var toastTimer = null;
  var toastLeaveTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  // 只放行 http/https，挡掉 javascript: / data: 这类会在点击时执行的地址。
  function safeHref(value) {
    try {
      var url = new URL(String(value == null ? "" : value), window.location.origin);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch (err) {
      return "";
    }
  }

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function api(path, options) {
    var config = options || {};
    return fetch(path, config).then(function (response) {
      return response.json().catch(function () {
        return {};
      }).then(function (data) {
        if (!response.ok) throw new Error((data && data.error) || "请求失败：" + response.status);
        return data;
      });
    });
  }

  function toast(text) {
    var box = $("recToast");
    box.textContent = text;
    box.classList.remove("is-leaving");
    box.hidden = false;
    clearTimeout(toastTimer);
    clearTimeout(toastLeaveTimer);
    toastTimer = setTimeout(function () {
      box.classList.add("is-leaving");
      // 和 .rec-toast.is-leaving 的过渡时长（--dur-fast 160ms）对齐，别让淡出被提前掐断
      toastLeaveTimer = setTimeout(function () {
        box.hidden = true;
        box.classList.remove("is-leaving");
      }, 160);
    }, 2400);
  }

  /*
   * 编辑弹窗打开时，请外层推荐页把左上 / 右上那排悬浮按钮整条收上去，关掉再放下来。
   * 弹窗在 iframe 里、按钮在外壳上，所以只能 postMessage 通知。
   */
  function notifyShellDialog(open) {
    if (window.ErrorEmbed) window.ErrorEmbed.notifyDialog(open);
  }

  function notifySidebarRefresh() {
    if (window.ErrorEmbed) window.ErrorEmbed.refreshSidebar();
  }

  // 说明文本域不要滚动条：改成随内容自动增高
  function autoGrowTextarea(node) {
    if (!node) return;
    node.style.height = "auto";
    node.style.height = node.scrollHeight + 2 + "px";
  }

  function extensionOf(name) {
    var index = String(name || "").lastIndexOf(".");
    return index < 0 ? "" : String(name).slice(index).toLowerCase();
  }

  function isMedia(item) {
    return item.kind === "movie" || item.kind === "anime";
  }

  function splitTags(value) {
    return String(value || "")
      .split(",")
      .map(function (tag) { return tag.trim(); })
      .filter(Boolean);
  }

  function visibleItems() {
    var keyword = state.query.trim().toLowerCase();
    return state.items.filter(function (item) {
      if (item.hidden && !state.canManage) return false;
      if (state.view === "web" && item.kind !== "site" && item.kind !== "tool") return false;
      if (state.view === "resource" && item.kind !== "resource") return false;
      if (state.view === "all") {
        if (state.tab === "web" && item.kind !== "site" && item.kind !== "tool") return false;
        if (state.tab === "movie" && item.kind !== "movie") return false;
        if (state.tab === "anime" && item.kind !== "anime") return false;
        if (state.tab === "resource" && item.kind !== "resource") return false;
      }
      if (!keyword) return true;
      return [
        item.title,
        item.subtitle,
        item.description,
        item.category,
        item.tags,
        item.status,
      ].join("\n").toLowerCase().indexOf(keyword) >= 0;
    });
  }

  function columnCount() {
    var main = document.querySelector(".rec-main");
    var width = main ? main.clientWidth : window.innerWidth;
    if (width <= 680) return 1;
    if (width <= 1080) return 2;
    return 3;
  }

  function coverUrl(path) {
    return path ? "/site-files/" + path : "";
  }

  function renderStats() {
    var count = $("recCount");
    if (count) count.textContent = visibleItems().length + " 项";
  }

  function renderTabs() {
    var box = $("recTabs");
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll("button"), function (button) {
      button.classList.toggle("active", button.getAttribute("data-tab") === state.tab);
    });
  }

  // 子页模式下隐藏整条内层顶栏（统计文字 + 搜索框）与分类页签，交给外层推荐页的常驻按钮
  function applyViewState() {
    var header = document.querySelector(".rec-header");
    if (header) header.hidden = state.view !== "all";
    var box = $("recTabs");
    var toolbar = box ? box.closest(".rec-toolbar") : null;
    if (toolbar) toolbar.hidden = state.view !== "all";
    var add = $("recAddBtn");
    if (add) add.hidden = !state.canManage || state.view === "resource";
  }

  // 「网页」子页只做网站 / 工具：编辑器里不再出现电影、动漫，也不再问「类型」
  function restrictKindsForView() {
    if (state.view !== "web") return;
    var select = $("recKind");
    if (!select) return;
    ["movie", "anime"].forEach(function (value) {
      var option = select.querySelector('option[value="' + value + '"]');
      if (option) option.remove();
    });
    var field = select.closest(".rec-field");
    if (field) field.hidden = true;
  }

  function togglePinItem(item, button) {
    if (button) button.disabled = true;
    api("/api/recommendations/" + item.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pinned: !item.pinned }),
    })
      .then(loadRecommendations)
      .catch(function (err) {
        toast(err.message);
      })
      .then(function () {
        if (button) button.disabled = false;
      });
  }

  function toggleHiddenItem(item) {
    var hidden = !item.hidden;
    api("/api/recommendations/" + item.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden: hidden }),
    })
      .then(function () {
        toast(hidden ? "已隐藏" : "已展示");
        notifySidebarRefresh();
        return loadRecommendations();
      })
      .catch(function (err) {
        toast(err.message || "操作失败");
      });
  }

  function removeItem(item) {
    api("/api/recommendations/" + item.id, { method: "DELETE" })
      .then(function () {
        toast("已删除");
        return loadRecommendations();
      })
      .catch(function (err) {
        toast(err.message);
      });
  }

  function adminActions(item) {
    var wrap = el("div", "rec-card-actions");
    var pin = el("button", "", item.pinned ? "取消置顶" : "置顶");
    var remove = el("button", "danger", "删除");
    pin.type = "button";
    remove.type = "button";
    remove.setAttribute("data-hold-confirm", "");
    remove.title = "长按删除";
    wrap.append(pin);
    if (item.kind !== "resource") {
      var edit = el("button", "", "编辑");
      edit.type = "button";
      wrap.append(edit);
      edit.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        openEditor(item);
      });
    }
    wrap.append(remove);

    pin.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      togglePinItem(item, pin);
    });

    remove.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      removeItem(item);
    });
    return wrap;
  }

  // ---------- 卡片右上角「三个点」菜单（和留言 / 动态页同一套）----------

  function closeAllMoreMenus() {
    Array.prototype.forEach.call(
      document.querySelectorAll(".rec-more.is-open"),
      function (node) {
        node.classList.remove("is-open");
        var menu = node.querySelector(".rec-more-menu");
        if (menu) menu.hidden = true;
        var button = node.querySelector(".rec-more-btn");
        if (button) button.setAttribute("aria-expanded", "false");
      }
    );
  }

  function buildMoreMenu(items) {
    var more = el("div", "rec-more");
    var button = el("button", "rec-more-btn");
    button.type = "button";
    button.title = "更多操作";
    button.setAttribute("aria-haspopup", "true");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "更多操作");
    button.innerHTML = '<i data-lucide="ellipsis-vertical" aria-hidden="true"></i>';

    var menu = el("div", "rec-more-menu");
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    items.forEach(function (item) {
      var node = el(
        "button",
        "rec-more-item" + (item.danger ? " is-danger" : ""),
        item.label
      );
      node.type = "button";
      node.setAttribute("role", "menuitem");
      if (item.hold) {
        node.setAttribute("data-hold-confirm", "");
        node.title = "长按删除";
      }
      if (item.report) {
        // report.js 的全局点击委托会接着弹举报框，这里只负责收起菜单
        node.setAttribute("data-report-type", "recommendation");
        node.setAttribute("data-report-key", item.report.id);
        node.setAttribute("data-report-title", item.report.title || "内容");
        node.addEventListener("click", function () {
          closeAllMoreMenus();
        });
      } else {
        node.addEventListener("click", function () {
          closeAllMoreMenus();
          if (item.onPick) item.onPick();
        });
      }
      menu.appendChild(node);
    });

    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      var willOpen = menu.hidden;
      closeAllMoreMenus();
      menu.hidden = !willOpen;
      more.classList.toggle("is-open", willOpen);
      button.setAttribute("aria-expanded", willOpen ? "true" : "false");
    });

    more.append(button, menu);
    return more;
  }

  // 管理员看到 置顶 / 编辑 / 删除；其它人（含游客）看到 举报。
  // 站点内容都是管理员上传的，自己举报自己没意义，所以管理员不再显示举报。
  // 站内资源卡片是分享生成的，没有可编辑的字段，所以不出现「编辑」。
  function buildFlatMenu(item) {
    var items = [];
    if (state.canManage) {
      items.push({
        label: item.hidden ? "展示" : "隐藏",
        onPick: function () {
          toggleHiddenItem(item);
        },
      });
      items.push({
        label: item.pinned ? "取消置顶" : "置顶",
        onPick: function () {
          togglePinItem(item);
        },
      });
      if (item.kind !== "resource") {
        items.push({
          label: "编辑",
          onPick: function () {
            openEditor(item);
          },
        });
      }
      items.push({
        label: "删除",
        danger: true,
        hold: true,
        onPick: function () {
          removeItem(item);
        },
      });
    } else {
      items.push({ label: "举报", report: item });
    }
    return buildMoreMenu(items);
  }

  function coverNode(item) {
    var cover = el("div", "rec-card-cover");
    var source = coverUrl(item.cover_path) || safeHref(item.icon_url) || "";
    if (source) {
      var image = document.createElement("img");
      image.src = source;
      image.alt = item.title || "";
      image.loading = "lazy";
      image.addEventListener("error", function () {
        image.remove();
        cover.appendChild(el("span", "rec-cover-fallback", String(item.title || "推").slice(0, 1)));
      });
      cover.appendChild(image);
    } else {
      cover.appendChild(el("span", "rec-cover-fallback", String(item.title || "推").slice(0, 1)));
    }
    cover.appendChild(el("span", "rec-kind-badge", kindLabels[item.kind] || "内容"));
    if (isMedia(item) && item.status) {
      cover.appendChild(el("span", "rec-status-badge", item.status));
    }
    if (state.canManage) cover.appendChild(adminActions(item));
    return cover;
  }

  function cardTitle(item) {
    var row = el("div", "rec-card-title-row");
    if ((item.kind === "site" || item.kind === "tool") && item.icon_url) {
      var icon = document.createElement("img");
      icon.className = "rec-site-icon";
      icon.src = safeHref(item.icon_url);
      icon.alt = "";
      icon.loading = "lazy";
      icon.addEventListener("error", function () { icon.remove(); });
      row.appendChild(icon);
    }
    row.appendChild(el("h2", "", item.title));
    if (state.canManage && item.hidden) {
      row.appendChild(el("span", "dl-hidden-badge rec-hidden-badge", "已隐藏"));
    }
    return row;
  }

  function cardBody(item) {
    var body = el("div", "rec-card-body");
    body.appendChild(cardTitle(item));
    if (item.subtitle) body.appendChild(el("p", "rec-subtitle", item.subtitle));
    var meta = el("div", "rec-meta");
    if (item.category) meta.appendChild(el("span", "", item.category));
    if (item.release_year) meta.appendChild(el("span", "", item.release_year));
    if (item.rating !== null && item.rating !== undefined && item.rating !== "") {
      meta.appendChild(el("span", "rec-rating", "★ " + Number(item.rating).toFixed(1)));
    }
    if (meta.childNodes.length) body.appendChild(meta);
    if (item.description) body.appendChild(el("p", "rec-description", item.description));
    var tags = splitTags(item.tags);
    if (tags.length) {
      var tagRow = el("div", "rec-tag-row");
      tags.forEach(function (tag) { tagRow.appendChild(el("span", "", tag)); });
      body.appendChild(tagRow);
    }
    var links = el("div", "rec-link-row");
    if (item.url) {
      var open = el("a", isMedia(item) ? "" : "primary", isMedia(item) ? "查看详情" : "访问");
      open.href = safeHref(item.url);
      open.target = "_blank";
      open.rel = "noopener noreferrer";
      links.appendChild(open);
    }
    if (item.download_url) {
      var download = el("a", "", "下载");
      download.href = safeHref(item.download_url);
      download.target = "_blank";
      download.rel = "noopener noreferrer";
      links.appendChild(download);
    }
    if (state.requiresLogin) {
      var loginOnly = el("button", "rec-login-only", "请登录后操作");
      loginOnly.type = "button";
      loginOnly.addEventListener("click", function () {
        toast("请登录后操作");
      });
      links.appendChild(loginOnly);
    }
    // 站点内容都是管理员上传的：管理员不显示举报入口
    if (!state.canManage) {
      var report = el("button", "rec-report-btn", "举报");
      report.type = "button";
      report.setAttribute("data-report-type", "recommendation");
      report.setAttribute("data-report-key", item.id);
      report.setAttribute("data-report-title", item.title || "内容");
      links.appendChild(report);
    }
    if (links.childNodes.length) body.appendChild(links);
    return body;
  }

  /*
   * 网页 / 工具 / 站内资源统一用扁卡片：左边缩略图，右边上面标题、下面说明；
   * 点缩略图或中间任意位置直接打开目标，右上角是「三个点」菜单。
   * 站内资源要登录才能打开，游客点整张卡片只弹一句登录提示。
   */
  function flatHref(item) {
    if (item.kind === "site" || item.kind === "tool") return safeHref(item.url);
    var resource = item.resource || {};
    if (!state.requiresLogin && resource.available && resource.page_url) {
      return safeHref(resource.page_url);
    }
    return "";
  }

  // 站内资源对游客（以及内容已失效时）给不出地址，标题下面补一句说明
  function flatNote(item) {
    if (item.kind !== "resource" || state.requiresLogin) return "";
    var resource = item.resource || {};
    return resource.available && resource.page_url ? "" : "内容已失效";
  }

  function flatThumb(item, href) {
    var link = el("a", "rec-web-thumb");
    if (href) {
      link.href = href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    link.setAttribute("aria-label", item.title || "打开网站");
    var source = coverUrl(item.cover_path) || safeHref(item.icon_url) || "";
    if (source) {
      var image = document.createElement("img");
      image.src = source;
      image.alt = "";
      image.loading = "lazy";
      image.addEventListener("error", function () {
        image.remove();
        link.appendChild(el("span", "rec-web-fallback", String(item.title || "网").slice(0, 1)));
      });
      link.appendChild(image);
    } else {
      link.appendChild(el("span", "rec-web-fallback", String(item.title || "网").slice(0, 1)));
    }
    return link;
  }

  function buildFlatCard(card, item) {
    var href = flatHref(item);
    card.appendChild(flatThumb(item, href));
    var body = el(href ? "a" : "div", "rec-web-body");
    if (href) {
      body.href = href;
      body.target = "_blank";
      body.rel = "noopener noreferrer";
    }
    body.appendChild(el("strong", "rec-web-title", item.title || "未命名"));
    if (state.canManage && item.hidden) {
      body.appendChild(el("span", "dl-hidden-badge rec-hidden-badge", "已隐藏"));
    }
    var desc = item.description || (item.kind === "resource" ? item.subtitle : "") || "";
    var note = flatNote(item);
    if (note) desc = note;
    if (desc) {
      var line = el("p", "rec-web-desc", desc);
      if (note) line.classList.add("is-note");
      body.appendChild(line);
    }
    card.appendChild(body);
    card.appendChild(buildFlatMenu(item));
    if (!href) {
      card.addEventListener("click", function (event) {
        if (event.target.closest(".rec-more")) return;
        toast(
          state.requiresLogin ? "请登录后操作" : "内容已失效"
        );
      });
    }
  }

  function buildCard(item) {
    var isWeb = item.kind === "site" || item.kind === "tool";
    // 站内资源卡片按网页卡片的样式呈现（同样是分享出来的卡片，交互保持一致）
    var isFlat = isWeb || item.kind === "resource";
    var tier = isFlat
      ? "rec-web-card"
      : isMedia(item)
        ? "rec-media-card"
        : "rec-resource-card";
    var card = el("article", "rec-card " + tier + (item.pinned ? " is-pinned" : ""));
    if (state.canManage && item.hidden) card.classList.add("is-hidden");
    card.dataset.focusId = String(item.id || "");
    if (isFlat) {
      buildFlatCard(card, item);
    } else {
      card.appendChild(coverNode(item));
      card.appendChild(cardBody(item));
    }
    if (window.ErrorFreshCards) {
      window.ErrorFreshCards.mark(card, item.id);
    }
    return card;
  }

  function renderColumns(cards) {
    var grid = $("recGrid");
    var count = columnCount();
    state.lastColumnCount = count;
    var columns = Array.from({ length: count }, function () {
      return el("div", "rec-column");
    });
    cards.forEach(function (card, index) {
      columns[index % count].appendChild(card);
    });
    grid.style.gridTemplateColumns = "repeat(" + count + ", minmax(0, 1fr))";
    grid.replaceChildren.apply(grid, columns.filter(function (column) {
      return column.childElementCount > 0;
    }));
  }

  function renderCards() {
    if (window.ErrorFreshCards) window.ErrorFreshCards.reset();
    var rows = visibleItems();
    var cards = rows.map(buildCard);
    renderColumns(cards);
    var empty = $("recEmpty");
    empty.textContent = state.query.trim() ? "没有匹配的内容。" : "还没有内容。";
    empty.hidden = rows.length > 0;
    markOverflow($("recGrid"));
    // 从更新日志跳进来的那一条：高亮呼吸 + 按钮切成「↓ 更新」
    if (window.ErrorFocus) window.ErrorFocus.apply();
    // 有新内容还没滚到眼前时，右下角「顶部」按钮切成「↓ 内容」
    if (window.ErrorFreshJump) window.ErrorFreshJump.schedule();
  }

  // 标题 / 说明 / 标签放不下时才加右侧渐隐，避免短文字也被裁掉
  function markOverflow(root) {
    Array.prototype.forEach.call(
      root.querySelectorAll(".rec-card h2, .rec-subtitle, .rec-meta, .rec-tag-row"),
      function (node) {
        node.classList.toggle("is-overflow", node.scrollWidth > node.clientWidth + 1);
      }
    );
  }

  function loadRecommendations() {
    return api("/api/recommendations").then(function (data) {
      state.items = Array.isArray(data.items) ? data.items : [];
      state.canManage = Boolean(data.can_manage);
      state.requiresLogin = Boolean(data.requires_login);
      applyViewState();
      renderStats();
      renderTabs();
      renderCards();
      refreshIcons();
    }).catch(function (err) {
      state.items = [];
      state.canManage = false;
      renderStats();
      renderCards();
      toast(err.message || "加载失败");
    });
  }

  function fileToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var value = String(reader.result || "");
        var comma = value.indexOf(",");
        resolve(comma >= 0 ? value.slice(comma + 1) : value);
      };
      reader.onerror = function () { reject(new Error("读取图片失败")); };
      reader.readAsDataURL(blob);
    });
  }

  function shrinkImage(file) {
    return new Promise(function (resolve) {
      if (!file.type || file.type === "image/gif" || file.type.indexOf("image/") !== 0) {
        resolve(file);
        return;
      }
      var objectUrl = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () {
        var longest = Math.max(image.width, image.height);
        var scale = Math.min(1, 2400 / longest);
        if (scale === 1 && file.size <= 4 * 1024 * 1024) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          URL.revokeObjectURL(objectUrl);
          if (!blob) {
            resolve(file);
            return;
          }
          var base = String(file.name || "cover").replace(/\.[^.]+$/, "");
          resolve(new File([blob], base + ".webp", { type: "image/webp" }));
        }, "image/webp", 0.9);
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      };
      image.src = objectUrl;
    });
  }

  function clearCoverObjectUrl() {
    if (state.coverObjectUrl) {
      URL.revokeObjectURL(state.coverObjectUrl);
      state.coverObjectUrl = "";
    }
  }

  function renderCoverPreview() {
    clearCoverObjectUrl();
    var preview = $("recCoverPreview");
    preview.innerHTML = "";
    var source = "";
    if (state.coverFile) {
      state.coverObjectUrl = URL.createObjectURL(state.coverFile);
      source = state.coverObjectUrl;
    } else if (state.coverPath) {
      source = coverUrl(state.coverPath);
    }
    if (source) {
      var image = document.createElement("img");
      image.src = source;
      image.alt = "封面预览";
      preview.appendChild(image);
      $("recClearCover").hidden = false;
    } else {
      preview.appendChild(el("i", ""));
      preview.firstChild.setAttribute("data-lucide", "image-plus");
      $("recClearCover").hidden = true;
      refreshIcons();
    }
  }

  function loadBookmarks() {
    if (!state.canManage) return Promise.resolve([]);
    if (state.bookmarksLoaded) return Promise.resolve(state.bookmarks);
    return api("/api/bookmarks").then(function (rows) {
      state.bookmarks = Array.isArray(rows) ? rows : [];
      state.bookmarksLoaded = true;
      return state.bookmarks;
    });
  }

  function renderBookmarkSummary() {
    var summary = $("recBookmarkSummary");
    if (state.selectedBookmark) {
      summary.textContent = state.selectedBookmark.title + " · " + state.selectedBookmark.url;
      $("recClearBookmark").hidden = false;
    } else {
      summary.textContent = "未关联，可手动填写标题和访问地址。";
      $("recClearBookmark").hidden = true;
    }
  }

  function visibleBookmarks() {
    var keyword = state.bookmarkQuery.trim().toLowerCase();
    if (!keyword) return state.bookmarks;
    return state.bookmarks.filter(function (item) {
      return [item.title, item.url, item.description, item.folder_name]
        .join("\n").toLowerCase().indexOf(keyword) >= 0;
    });
  }

  function renderBookmarkPicker() {
    var list = $("recBookmarkList");
    var rows = visibleBookmarks();
    list.innerHTML = "";
    $("recBookmarkEmpty").hidden = rows.length > 0;
    rows.forEach(function (item) {
      var button = el("button", "rec-bookmark-option", "");
      button.type = "button";
      if (state.selectedBookmark && state.selectedBookmark.id === item.id) {
        button.classList.add("selected");
      }
      var main = el("span", "", "");
      main.appendChild(el("strong", "", item.title || item.url));
      main.appendChild(el("span", "", item.url || ""));
      button.appendChild(main);
      button.appendChild(el("em", "", item.folder_name || "未分类"));
      button.addEventListener("click", function () {
        state.selectedBookmark = item;
        $("recTitle").value = item.title || "";
        $("recUrl").value = item.url || "";
        if (!$("recDescription").value.trim() && item.description) {
          $("recDescription").value = item.description;
          autoGrowTextarea($("recDescription"));
        }
        renderBookmarkSummary();
        updateFormFields();
        closeBookmarkPicker();
      });
      list.appendChild(button);
    });
  }

  function openBookmarkPicker() {
    loadBookmarks().then(function () {
      state.bookmarkQuery = "";
      $("recBookmarkSearch").value = "";
      renderBookmarkPicker();
      $("recBookmarkPicker").hidden = false;
      window.setTimeout(function () { $("recBookmarkSearch").focus(); }, 0);
    }).catch(function (err) {
      toast(err.message || "加载书签失败");
    });
  }

  function closeBookmarkPicker() {
    $("recBookmarkPicker").hidden = true;
  }

  function updateFormFields() {
    var kind = $("recKind").value;
    if (kind !== "site") state.selectedBookmark = null;
    Array.prototype.forEach.call(document.querySelectorAll("[data-kinds]"), function (node) {
      var kinds = String(node.getAttribute("data-kinds") || "").split(/\s+/);
      node.hidden = kinds.indexOf(kind) < 0;
    });
    $("recUrlLabel").textContent = isMedia({ kind: kind }) ? "详情地址（可选）" : "访问地址";
    $("recUrl").required = kind === "site" || kind === "tool";
    var linked = kind === "site" && Boolean(state.selectedBookmark);
    $("recTitle").readOnly = linked;
    $("recUrl").readOnly = linked;
    if (linked) {
      $("recTitle").value = state.selectedBookmark.title || "";
      $("recUrl").value = state.selectedBookmark.url || "";
    }
    renderBookmarkSummary();
  }

  function openEditorForm(item) {
    state.editingId = item ? item.id : null;
    state.coverPath = item ? item.cover_path || "" : "";
    state.coverFile = null;
    $("recModalTitle").textContent = item ? "编辑" : "新增";
    $("recKind").value = item ? item.kind : "site";
    $("recTitle").value = item ? item.title || "" : "";
    $("recSubtitle").value = item ? item.subtitle || "" : "";
    $("recCategory").value = item ? item.category || "" : "";
    $("recTags").value = item ? item.tags || "" : "";
    $("recUrl").value = item ? item.url || "" : "";
    $("recDownloadUrl").value = item ? item.download_url || "" : "";
    $("recStatus").value = item ? item.status || "" : "";
    $("recRating").value = item && item.rating !== null && item.rating !== undefined ? item.rating : "";
    $("recYear").value = item ? item.release_year || "" : "";
    $("recDescription").value = item ? item.description || "" : "";
    $("recPinned").checked = Boolean(item && item.pinned);
    $("recCoverInput").value = "";
    $("recFormError").hidden = true;
    updateFormFields();
    renderCoverPreview();
    $("recModal").hidden = false;
    autoGrowTextarea($("recDescription"));
    notifyShellDialog(true);
    window.setTimeout(function () { $("recTitle").focus(); }, 0);
  }

  function openEditor(item) {
    if (!state.canManage) return;
    loadBookmarks().then(function () {
      state.selectedBookmark = item && item.bookmark_id
        ? state.bookmarks.find(function (bookmark) {
          return Number(bookmark.id) === Number(item.bookmark_id);
        }) || null
        : null;
      openEditorForm(item);
    }).catch(function (err) {
      toast(err.message || "加载书签失败");
      state.selectedBookmark = null;
      openEditorForm(item);
    });
  }

  function closeEditor() {
    $("recModal").hidden = true;
    notifyShellDialog(false);
    state.editingId = null;
    state.coverPath = "";
    state.coverFile = null;
    state.selectedBookmark = null;
    clearCoverObjectUrl();
    closeBookmarkPicker();
  }

  function uploadCover(file) {
    if (!file) return Promise.resolve(state.coverPath);
    if (file.size > MAX_IMAGE_BYTES) {
      return Promise.reject(new Error("封面图片不能超过 " + coverLimitLabel()));
    }
    if (IMAGE_EXTENSIONS.indexOf(extensionOf(file.name)) < 0 && file.type.indexOf("image/") !== 0) {
      return Promise.reject(new Error("封面只支持图片文件"));
    }
    return shrinkImage(file).then(function (prepared) {
      return fileToBase64(prepared).then(function (data) {
        return api("/api/recommendations/images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file_name: prepared.name || "cover.webp",
            data_base64: data,
          }),
        });
      });
    }).then(function (result) {
      return result.path;
    });
  }

  function saveRecommendation(event) {
    event.preventDefault();
    if (!state.canManage) return;
    var save = $("recSave");
    save.disabled = true;
    $("recFormError").hidden = true;
    uploadCover(state.coverFile).then(function (coverPath) {
      var payload = {
        kind: $("recKind").value,
        bookmark_id: state.selectedBookmark ? state.selectedBookmark.id : null,
        title: $("recTitle").value.trim(),
        url: $("recUrl").value.trim(),
        description: $("recDescription").value.trim(),
        cover_path: coverPath || "",
        pinned: $("recPinned").checked,
      };
      /*
       * 与类型相关的字段：该行当前不显示就整项不发，
       * 这样「分类 / 标签」等已经不需要展示的旧数据会被原样保留，不会被空值覆盖掉。
       */
      [
        ["subtitle", "recSubtitle"],
        ["category", "recCategory"],
        ["tags", "recTags"],
        ["download_url", "recDownloadUrl"],
        ["status", "recStatus"],
        ["rating", "recRating"],
        ["release_year", "recYear"],
      ].forEach(function (pair) {
        var node = $(pair[1]);
        if (!node) return;
        var field = node.closest(".rec-field");
        if (field && field.hidden) return;
        payload[pair[0]] = String(node.value || "").trim();
      });
      var path = state.editingId
        ? "/api/recommendations/" + state.editingId
        : "/api/recommendations";
      return api(path, {
        method: state.editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    }).then(function () {
      toast(state.editingId ? "已保存" : "已新增");
      closeEditor();
      return loadRecommendations();
    }).catch(function (err) {
      $("recFormError").textContent = err.message || "保存失败";
      $("recFormError").hidden = false;
    }).then(function () {
      save.disabled = false;
    });
  }

  $("recTabs").addEventListener("click", function (event) {
    var button = event.target.closest("button[data-tab]");
    if (!button) return;
    state.tab = button.getAttribute("data-tab");
    renderTabs();
    renderCards();
  });

  $("recSearch").addEventListener("input", function (event) {
    state.query = event.target.value;
    renderCards();
  });

  $("recAddBtn").addEventListener("click", function () { openEditor(null); });
  $("recModalClose").addEventListener("click", closeEditor);
  $("recCancel").addEventListener("click", closeEditor);
  $("recModal").addEventListener("click", function (event) {
    if (event.target === $("recModal")) closeEditor();
  });
  $("recKind").addEventListener("change", updateFormFields);
  $("recPickBookmark").addEventListener("click", openBookmarkPicker);
  $("recClearBookmark").addEventListener("click", function () {
    state.selectedBookmark = null;
    updateFormFields();
    $("recTitle").focus();
  });
  $("recBookmarkSearch").addEventListener("input", function (event) {
    state.bookmarkQuery = event.target.value;
    renderBookmarkPicker();
  });
  $("recBookmarkPickerClose").addEventListener("click", closeBookmarkPicker);
  $("recBookmarkPicker").addEventListener("click", function (event) {
    if (event.target === $("recBookmarkPicker")) closeBookmarkPicker();
  });
  // 封面：点击 / 拖拽（拖文件夹没用，只取第一张图片）
  if (window.ErrorDropZone) {
    window.ErrorDropZone.attach($("recPickCover"), {
      input: $("recCoverInput"),
      dropTarget: $("recCoverInput").closest(".rec-cover-field") || $("recPickCover"),
      accept: ["image/*", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"],
      multiple: false,
      folder: false,
      pickerId: "errorjiang-rec-cover",
      toast: toast
    });
  } else {
    $("recPickCover").addEventListener("click", function () { $("recCoverInput").click(); });
  }
  $("recCoverInput").addEventListener("change", function (event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.size > MAX_IMAGE_BYTES) {
      toast("封面图片不能超过 " + coverLimitLabel());
      event.target.value = "";
      return;
    }
    state.coverFile = file;
    state.coverPath = "";
    renderCoverPreview();
  });
  $("recClearCover").addEventListener("click", function () {
    state.coverFile = null;
    state.coverPath = "";
    $("recCoverInput").value = "";
    renderCoverPreview();
  });
  $("recForm").addEventListener("submit", saveRecommendation);
  // 说明文本域：跟随输入自动增高，永远不出现滚动条
  $("recDescription").addEventListener("input", function (event) {
    autoGrowTextarea(event.target);
  });

  // ---------- 「+站内」：把笔记 / 歌曲 / 电子书分享成站内资源 ----------

  var pick = { type: "note", cache: {}, query: "", busy: false };
  var PICK_SOURCES = {
    note: { path: "/api/notes", sub: "" },
    music: { path: "/api/site/music", sub: "artist" },
    book: { path: "/api/books", sub: "author" },
  };

  function pickLoad(type) {
    if (pick.cache[type]) return Promise.resolve(pick.cache[type]);
    var source = PICK_SOURCES[type];
    return api(source.path).then(function (data) {
      var rows = Array.isArray(data) ? data : [];
      pick.cache[type] = rows.map(function (row) {
        return {
          id: row.id,
          title: row.title || row.original_name || "未命名",
          sub: source.sub ? row[source.sub] || "" : "",
        };
      });
      return pick.cache[type];
    });
  }

  function visiblePicks() {
    var rows = pick.cache[pick.type] || [];
    var keyword = pick.query.trim().toLowerCase();
    if (!keyword) return rows;
    return rows.filter(function (row) {
      return (row.title + " " + row.sub).toLowerCase().indexOf(keyword) >= 0;
    });
  }

  function renderPicks() {
    var list = $("recPickList");
    if (!list) return;
    var rows = visiblePicks();
    $("recPickEmpty").hidden = rows.length > 0;
    list.replaceChildren.apply(
      list,
      rows.map(function (row) {
        var item = el("div", "rec-pick-item");
        var main = el("span", "rec-pick-item-main");
        main.appendChild(el("strong", "", row.title));
        if (row.sub) main.appendChild(el("span", "", row.sub));
        var share = el("button", "rec-action primary", "分享");
        share.type = "button";
        share.addEventListener("click", function () {
          submitPick(row, share);
        });
        item.append(main, share);
        return item;
      })
    );
  }

  function submitPick(row, button) {
    if (pick.busy) return;
    pick.busy = true;
    button.disabled = true;
    button.textContent = "分享中…";
    api("/api/admin/share-content", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target: "recommendation",
        resource_type: pick.type,
        resource_id: row.id,
      }),
    })
      .then(function () {
        toast("已分享到站内资源");
        closePick();
        return loadRecommendations();
      })
      .catch(function (err) {
        toast(err.message || "分享失败");
        button.disabled = false;
        button.textContent = "分享";
      })
      .then(function () {
        pick.busy = false;
      });
  }

  function openPick() {
    if (!state.canManage) return;
    $("recPickSearch").value = "";
    pick.query = "";
    $("recPickModal").hidden = false;
    renderPicks();
    pickLoad(pick.type)
      .then(renderPicks)
      .catch(function (err) {
        toast(err.message || "加载失败");
      });
    window.setTimeout(function () {
      $("recPickSearch").focus();
    }, 0);
  }

  function closePick() {
    $("recPickModal").hidden = true;
  }

  $("recPickTabs").addEventListener("click", function (event) {
    var button = event.target.closest("button[data-pick]");
    if (!button) return;
    pick.type = button.getAttribute("data-pick");
    Array.prototype.forEach.call($("recPickTabs").querySelectorAll("button"), function (node) {
      node.classList.toggle("active", node === button);
    });
    $("recPickSearch").value = "";
    pick.query = "";
    renderPicks();
    pickLoad(pick.type)
      .then(renderPicks)
      .catch(function (err) {
        toast(err.message || "加载失败");
      });
  });
  $("recPickSearch").addEventListener("input", function (event) {
    pick.query = event.target.value;
    renderPicks();
  });
  $("recPickClose").addEventListener("click", closePick);
  $("recPickModal").addEventListener("click", function (event) {
    if (event.target === $("recPickModal")) closePick();
  });

  // 外层推荐页的常驻按钮通过它打开当前子页的「新增」入口
  if (state.view === "web" || state.view === "resource") {
    window.ErrorRecommendTab = {
      key: state.view,
      openAdd: state.view === "resource"
        ? openPick
        : function () {
            openEditor(null);
          },
    };
  }

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    if (document.querySelector(".rec-more.is-open")) {
      closeAllMoreMenus();
      return;
    }
    if (!$("recPickModal").hidden) {
      closePick();
      return;
    }
    if (!$("recBookmarkPicker").hidden) {
      closeBookmarkPicker();
      return;
    }
    if (!$("recModal").hidden) closeEditor();
  });

  // 点卡片外面收起「三个点」菜单（菜单内部的点击交给它自己的处理）
  document.addEventListener("click", function (event) {
    if (event.target && event.target.closest && event.target.closest(".rec-more")) return;
    closeAllMoreMenus();
  });

  window.addEventListener("resize", function () {
    if (columnCount() === state.lastColumnCount) {
      markOverflow($("recGrid"));
      return;
    }
    renderCards();
  });

  /*
   * 内嵌子页（?view=web / ?view=resource）里，「N 项 + 搜索」顶栏和分类页签本来就不属于这一页：
   * 直接从 DOM 里摘掉（不是藏起来），刷新时不会再闪出旧的输入框和「0 项」。
   */
  if (state.view !== "all") {
    var headerNode = document.querySelector(".rec-header");
    if (headerNode) headerNode.remove();
    var tabsNode = $("recTabs");
    var toolbarNode = tabsNode ? tabsNode.closest(".rec-toolbar") : null;
    if (toolbarNode) toolbarNode.remove();
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      if (state.items.length) markOverflow($("recGrid"));
    });
  }

  state.lastColumnCount = columnCount();
  restrictKindsForView();
  if (window.ErrorUploadLimits) window.ErrorUploadLimits.apply(applyUploadLimits);
  if (window.ErrorFreshCards) {
    window.ErrorFreshCards.load().then(loadRecommendations);
  } else {
    loadRecommendations();
  }
})();
