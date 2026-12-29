(function () {
  "use strict";

  var MAX_IMAGES = 9;
  var MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  var MAX_TOTAL_BYTES = 15 * 1024 * 1024;
  var IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"];
  var pendingImages = [];
  var toastTimer = null;
  var toastLeaveTimer = null;
  var canInteract = false;
  var viewerLikeName = "";
  var shareAudio = null;
  var freshTargets = {};
  var jumpFrame = null;
  var lastMomentUnread = null;
  var momentPollBusy = false;
  var momentContentInput = null;
  var momentCharCount = null;
  var pendingLink = null;
  var linkPreviewState = "idle";
  var linkPreviewSeq = 0;
  var linkPreviewTimer = null;

  function linkComposerUrl() {
    var input = $("momentLinkInput");
    return input ? input.value.trim() : "";
  }

  function linkComposerReady() {
    return Boolean(
      linkPreviewState === "ready" &&
        pendingLink &&
        pendingLink.url &&
        linkComposerUrl()
    );
  }

  function updateMomentSubmitAppearance() {
    var button = $("submitBtn");
    if (!button) return;
    button.classList.toggle(
      "is-inactive",
      !String(momentContentInput && momentContentInput.value || "").trim() &&
        !pendingImages.length &&
        !linkComposerReady()
    );
  }

  function imageLimitLabel() {
    return window.ErrorUploadLimits
      ? window.ErrorUploadLimits.label(MAX_IMAGE_BYTES)
      : "5MB";
  }

  function imageHintText() {
    return "最多 " + MAX_IMAGES + " 张，单张 " + imageLimitLabel();
  }

  function updateMomentCharCount() {
    if (!momentContentInput || !momentCharCount) return;
    var length = momentContentInput.value.length;
    momentCharCount.textContent = String(length);
    momentCharCount.hidden =
      length === 0 && document.activeElement !== momentContentInput;
    updateMomentSubmitAppearance();
  }

  function applyUploadLimits() {
    if (!window.ErrorUploadLimits) return;
    var limits = window.ErrorUploadLimits.get("moment_image");
    MAX_IMAGES = Number(limits.max_count) || MAX_IMAGES;
    MAX_IMAGE_BYTES = Number(limits.max_file_bytes) || MAX_IMAGE_BYTES;
    MAX_TOTAL_BYTES = Number(limits.max_total_bytes) || MAX_TOTAL_BYTES;
    renderPending();
  }

  function $(id) {
    return document.getElementById(id);
  }

  function bindVisibilityToggle(buttonId, checkboxId, label) {
    var button = $(buttonId);
    var checkbox = $(checkboxId);
    if (!button || !checkbox) return;

    function render() {
      var visible = checkbox.checked;
      var text = label + "：" + (visible ? "展示" : "不展示");
      button.setAttribute("aria-pressed", visible ? "true" : "false");
      button.title = text;
      button.setAttribute("aria-label", text);
    }

    button.addEventListener("click", function () {
      checkbox.checked = !checkbox.checked;
      render();
    });
    render();
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function toast(text) {
    var box = $("toast");
    if (!box) return;
    box.textContent = text;
    box.classList.remove("is-leaving");
    box.hidden = false;
    clearTimeout(toastTimer);
    clearTimeout(toastLeaveTimer);
    toastTimer = setTimeout(function () {
      box.classList.add("is-leaving");
      // 和 .mo-toast.is-leaving 的过渡时长（--dur-fast 160ms）对齐，别让淡出被提前掐断
      toastLeaveTimer = setTimeout(function () {
        box.hidden = true;
        box.classList.remove("is-leaving");
      }, 160);
    }, 2600);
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

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function extensionOf(name) {
    var index = String(name || "").lastIndexOf(".");
    return index < 0 ? "" : String(name).slice(index).toLowerCase();
  }

  function formatTime(text) {
    if (window.ErrorRelativeTime) {
      return window.ErrorRelativeTime.formatCalendar(text);
    }
    var value = String(text || "");
    var match = value.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!match) return value;
    var then = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
    var seconds = Math.max(0, Math.round((Date.now() - then.getTime()) / 1000));
    if (seconds < 60) return "刚刚";
    if (seconds < 3600) return Math.round(seconds / 60) + " 分钟前";
    var today = new Date();
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var thatDay = new Date(then.getFullYear(), then.getMonth(), then.getDate());
    var dayDiff = Math.max(
      0,
      Math.round((today.getTime() - thatDay.getTime()) / 86400000)
    );
    if (dayDiff === 0) return Math.round(seconds / 3600) + " 小时前";
    if (dayDiff === 1) return "昨天";
    if (dayDiff === 2) return "前天";
    return Math.min(999999, dayDiff) + " 天前";
  }

  function timeNode(className, text) {
    var node = el("span", className);
    if (window.ErrorRelativeTime) {
      window.ErrorRelativeTime.render(
        node,
        text,
        window.ErrorRelativeTime.formatCalendar
      );
    } else {
      node.textContent = formatTime(text);
    }
    return node;
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || "");
        var comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = function () {
        reject(new Error("读取图片失败：" + file.name));
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- 配图选择 ----------
  function totalPendingBytes() {
    return pendingImages.reduce(function (sum, file) {
      return sum + file.size;
    }, 0);
  }

  function addImages(fileList) {
    var incoming = Array.prototype.slice.call(fileList || []);
    if (!incoming.length) return;
    for (var i = 0; i < incoming.length; i += 1) {
      var file = incoming[i];
      if (pendingImages.length >= MAX_IMAGES) {
        toast("最多 " + MAX_IMAGES + " 张图片。");
        break;
      }
      if (IMAGE_EXTENSIONS.indexOf(extensionOf(file.name)) < 0 && file.type.indexOf("image/") !== 0) {
        toast("只支持图片：" + file.name);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast("单张图片不能超过 " + imageLimitLabel() + "：" + file.name);
        continue;
      }
      if (totalPendingBytes() + file.size > MAX_TOTAL_BYTES) {
        toast(
          "图片总大小不能超过 " +
            (window.ErrorUploadLimits
              ? window.ErrorUploadLimits.label(MAX_TOTAL_BYTES)
              : "15MB") +
            "。"
        );
        break;
      }
      pendingImages.push(file);
    }
    renderPending();
  }

  function renderPending() {
    var list = $("pendingList");
    list.innerHTML = "";
    pendingImages.forEach(function (file, index) {
      var item = document.createElement("li");
      var image = document.createElement("img");
      image.src = URL.createObjectURL(file);
      image.alt = file.name;
      image.addEventListener("load", function () {
        URL.revokeObjectURL(image.src);
      });
      item.appendChild(image);
      var remove = el("button", "", "×");
      remove.type = "button";
      remove.title = "移除";
      remove.addEventListener("click", function () {
        pendingImages.splice(index, 1);
        renderPending();
      });
      item.appendChild(remove);
      list.appendChild(item);
    });
    var hint = $("imageHint");
    if (pendingImages.length) {
      hint.textContent = "已选 " + pendingImages.length + " 张，共 " + (totalPendingBytes() / 1024 / 1024).toFixed(1) + " MB";
    } else {
      hint.textContent = imageHintText();
    }
    updateMomentSubmitAppearance();
  }

  // ---------- 网页链接卡片 ----------
  function setMomentLinkStatus(text, tone) {
    var status = $("momentLinkStatus");
    if (!status) return;
    status.textContent = text || "";
    status.className =
      "mo-link-status" + (tone ? " is-" + tone : "");
    status.hidden = !text;
  }

  function resizeMomentLinkPreview() {
    var preview = $("momentLinkPreview");
    if (!preview) return;
    preview.innerHTML = "";
    preview.hidden = true;
    if (!pendingLink) return;
    var card = buildLinkCard(pendingLink, { preview: true });
    if (!card) return;
    preview.appendChild(card);
    preview.hidden = false;
    refreshIcons();
  }

  function setMomentLinkComposerVisible(visible) {
    var box = $("momentLinkCompose");
    var button = $("momentLinkBtn");
    if (box) box.hidden = !visible;
    if (button) {
      button.setAttribute("aria-expanded", visible ? "true" : "false");
      button.classList.toggle("is-open", visible);
    }
  }

  function resetMomentLinkComposer() {
    clearTimeout(linkPreviewTimer);
    linkPreviewTimer = null;
    linkPreviewSeq += 1;
    pendingLink = null;
    linkPreviewState = "idle";
    var input = $("momentLinkInput");
    if (input) input.value = "";
    resizeMomentLinkPreview();
    setMomentLinkStatus("", "");
    setMomentLinkComposerVisible(false);
    updateMomentSubmitAppearance();
  }

  function extractLinkInput(text) {
    var raw = String(text || "").trim();
    var match = raw.match(
      /(?:https?:\/\/|www\.)[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+/i
    );
    if (!match) return raw;
    var visible = match[0];
    if (window.ErrorLinkify) visible = window.ErrorLinkify.trimTrailing(visible);
    return visible;
  }

  function handleMomentLinkInput() {
    clearTimeout(linkPreviewTimer);
    linkPreviewTimer = null;
    linkPreviewSeq += 1;
    var seq = linkPreviewSeq;
    var url = linkComposerUrl();
    pendingLink = null;
    resizeMomentLinkPreview();
    if (!url) {
      linkPreviewState = "idle";
      setMomentLinkStatus("", "");
      updateMomentSubmitAppearance();
      return;
    }
    linkPreviewState = "loading";
    setMomentLinkStatus("正在读取网页…", "loading");
    updateMomentSubmitAppearance();
    linkPreviewTimer = window.setTimeout(function () {
      requestMomentLinkPreview(url, seq);
    }, 450);
  }

  function requestMomentLinkPreview(url, seq) {
    api("/api/moments/link-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url }),
    })
      .then(function (data) {
        if (seq !== linkPreviewSeq) return;
        if (!data || !data.url) throw new Error("没有读取到有效链接。");
        pendingLink = data;
        linkPreviewState = "ready";
        var input = $("momentLinkInput");
        if (input) input.value = data.url;
        resizeMomentLinkPreview();
        if (data.degraded) {
          setMomentLinkStatus(data.message || "将显示简化卡片。", "warning");
        } else {
          setMomentLinkStatus("", "");
        }
        updateMomentSubmitAppearance();
      })
      .catch(function (err) {
        if (seq !== linkPreviewSeq) return;
        pendingLink = null;
        linkPreviewState = "error";
        resizeMomentLinkPreview();
        setMomentLinkStatus(err.message || "链接预览失败。", "error");
        updateMomentSubmitAppearance();
      });
  }

  var momentLinkInput = $("momentLinkInput");
  var momentLinkButton = $("momentLinkBtn");
  if (momentLinkButton) {
    momentLinkButton.addEventListener("click", function () {
      setMomentLinkComposerVisible(true);
      if (momentLinkInput) momentLinkInput.focus();
    });
  }
  if (momentLinkInput) {
    momentLinkInput.addEventListener("input", handleMomentLinkInput);
    momentLinkInput.addEventListener("paste", function (event) {
      var clipboard = event.clipboardData || window.clipboardData;
      var text = clipboard ? String(clipboard.getData("text") || "") : "";
      var extracted = extractLinkInput(text);
      if (extracted && extracted !== text.trim()) {
        event.preventDefault();
        momentLinkInput.value = extracted;
        handleMomentLinkInput();
      }
    });
    momentLinkInput.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        resetMomentLinkComposer();
        if (momentLinkButton) momentLinkButton.focus();
      } else if (event.key === "Enter") {
        event.preventDefault();
        handleMomentLinkInput();
      }
    });
  }
  var momentLinkRemove = $("momentLinkRemoveBtn");
  if (momentLinkRemove) {
    momentLinkRemove.addEventListener("click", function () {
      resetMomentLinkComposer();
      if (momentLinkButton) momentLinkButton.focus();
    });
  }

  $("imageInput").addEventListener("change", function () {
    addImages($("imageInput").files);
    $("imageInput").value = "";
  });

  // 配图：点击 / 拖到发布框 / 拖文件夹（按动态图片上限取前几张）
  if (window.ErrorDropZone) {
    window.ErrorDropZone.attach($("pickImageBtn"), {
      input: $("imageInput"),
      dropTarget: $("momentForm"),
      accept: ["image/*", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"],
      maxCount: function () {
        return Math.max(1, MAX_IMAGES - pendingImages.length);
      },
      multiple: true,
      pickerId: "errorjiang-moment-image",
      toast: toast
    });
  } else {
    $("pickImageBtn").addEventListener("click", function () {
      $("imageInput").click();
    });
  }

  $("momentContent").addEventListener("paste", function (event) {
    var pasted = (event.clipboardData && event.clipboardData.files) || [];
    var images = Array.prototype.slice.call(pasted).filter(function (file) {
      return file.type.indexOf("image/") === 0;
    });
    if (images.length) {
      event.preventDefault();
      addImages(images);
    }
  });

  // ---------- 发布 ----------
  // 带配图时按钮内显示进度，上传中再点一次按钮 = 取消（已选图片保留）。
  var publishBusy = { active: false, canceled: false, abort: null, fill: null };

  function publishFill() {
    if (!publishBusy.fill) {
      publishBusy.fill = ErrorProgress.button($("submitBtn"), {
        onCancel: function () {
          publishBusy.canceled = true;
          if (publishBusy.abort) publishBusy.abort();
        },
      });
    }
    return publishBusy.fill;
  }

  $("momentForm").addEventListener("submit", function (event) {
    event.preventDefault();
    if (publishBusy.active) return;
    var content = $("momentContent").value.trim();
    var linkInputValue = linkComposerUrl();
    if (linkInputValue && linkPreviewState === "loading") {
      toast("链接预览还在读取，请稍候。");
      return;
    }
    if (linkInputValue && !linkComposerReady()) {
      toast("链接无效，请检查后再发布。");
      return;
    }
    var linkUrl = linkComposerReady() ? pendingLink.url || linkInputValue : "";
    if (!content && !pendingImages.length && !linkUrl) {
      toast("写点什么、配张图，或者添加一个链接吧。");
      return;
    }
    var button = $("submitBtn");
    var queued = pendingImages.slice();
    var withImages = queued.length > 0;
    var fill = withImages ? publishFill() : null;
    publishBusy.active = true;
    publishBusy.canceled = false;
    publishBusy.abort = null;
    if (withImages) {
      fill.busy("读取图片…");
      button.title = "上传中，点击可取消";
    } else {
      button.disabled = true;
      if (window.ErrorButtons) window.ErrorButtons.busy(button, "正在发布");
    }
    Promise.all(
      queued.map(function (file) {
        return fileToBase64(file).then(function (data) {
          return { name: file.name, data_base64: data };
        });
      }).concat([
        window.ErrorDeviceInfo
          ? window.ErrorDeviceInfo.collect()
          : Promise.resolve({}),
      ])
    ).then(function (results) {
      var images = results.slice(0, -1);
      var deviceInfo = results[results.length - 1] || {};
      var payload = {
        content: content,
        images: images,
        show_region: $("momentShowRegion").checked,
        show_device: $("momentShowDevice").checked,
        device_model: deviceInfo.device_model || "",
        link_url: linkUrl,
      };
      if (!withImages) {
        return api("/api/moments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      if (publishBusy.canceled) throw new Error("已取消发布");
      var task = ErrorProgress.upload("/api/moments", {
        payload: payload,
        onProgress: function (ratio) {
          fill.set(ratio, "发布");
        },
        onUploaded: function () {
          fill.busy("发布");
        },
      });
      publishBusy.abort = task.abort;
      return task.promise;
    }).then(function () {
      if (window.ErrorButtons) window.ErrorButtons.success(button, { label: "已发布" });
      $("momentContent").value = "";
      pendingImages = [];
      resetMomentLinkComposer();
      renderPending();
      updateMomentCharCount();
      toast("已发布");
      // 左上卡片的三项统计立刻跟上（不等侧栏下一轮轮询）
      if (window.ErrorSidebar) window.ErrorSidebar.refresh();
      return loadMoments();
    }).catch(function (err) {
      if (!withImages && window.ErrorButtons) window.ErrorButtons.fail(button);
      if (publishBusy.canceled || ErrorProgress.isAborted(err)) {
        toast("已取消发布，图片还在，可以直接重试");
        return;
      }
      toast(err.message);
    }).then(function () {
      publishBusy.active = false;
      publishBusy.abort = null;
      if (fill) fill.reset();
      button.removeAttribute("title");
      button.disabled = false;
    });
  });

  // ---------- 图片：朋友圈九宫格 + 灯箱查看器（同留言页） ----------
  var galleryImages = [];
  var galleryIndex = 0;
  var viewerImg = null;
  var viewerZoomBound = false;

  function viewerImageEl() {
    var stage = $("momentViewerStage");
    if (!stage) return null;
    if (!viewerImg) {
      viewerImg = document.createElement("img");
      viewerImg.alt = "";
      viewerImg.draggable = false;
      stage.appendChild(viewerImg);
    }
    if (!viewerZoomBound && window.ErrorImageZoom) {
      window.ErrorImageZoom.bind(stage, viewerImg);
      viewerZoomBound = true;
    }
    return viewerImg;
  }

  // 换图 / 关闭时清掉上一张的缩放与滚动
  function resetViewerZoom() {
    var stage = $("momentViewerStage");
    if (viewerImg) {
      viewerImg._ezBase = null;
      viewerImg._ezScale = 1;
      viewerImg.style.width = "";
      viewerImg.style.height = "";
      viewerImg.style.maxWidth = "";
      viewerImg.style.maxHeight = "";
      viewerImg.classList.remove("is-zoomed");
    }
    if (stage) {
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
      stage.classList.remove("is-panning");
    }
  }

  function renderViewerImage() {
    var image = viewerImageEl();
    var file = galleryImages[galleryIndex];
    if (!image || !file) return;
    resetViewerZoom();
    image.src = "/site-files/" + file.file_path;
    image.alt = file.file_name || "";
    var multiple = galleryImages.length > 1;
    var prev = $("momentViewerPrev");
    var next = $("momentViewerNext");
    var counter = $("momentViewerCounter");
    if (prev) prev.hidden = !multiple;
    if (next) next.hidden = !multiple;
    if (counter) {
      counter.hidden = !multiple;
      counter.textContent = galleryIndex + 1 + " / " + galleryImages.length;
    }
  }

  function openImageViewer(files, index) {
    var images = (files || []).slice();
    var viewer = $("momentViewer");
    if (!viewer || !images.length) return;
    galleryImages = images;
    galleryIndex = Math.max(0, Math.min(Number(index) || 0, images.length - 1));
    viewer.hidden = false;
    renderViewerImage();
    refreshIcons();
  }

  function stepViewerImage(delta) {
    if (galleryImages.length < 2) return;
    galleryIndex = (galleryIndex + delta + galleryImages.length) % galleryImages.length;
    renderViewerImage();
  }

  function closeImageViewer() {
    var viewer = $("momentViewer");
    if (viewer) viewer.hidden = true;
    galleryImages = [];
    galleryIndex = 0;
    resetViewerZoom();
  }

  function buildImages(files, canSave) {
    var count = files.length;
    var cols = count === 1 ? 1 : count <= 4 ? 2 : 3;
    var gallery = el("div", "mo-gallery cols-" + cols);
    var shown = files.slice(0, 9);
    var extra = count - shown.length;
    shown.forEach(function (file, index) {
      var thumb = el("button", "mo-gallery-cell " + (canSave ? "can-save" : "no-save"));
      thumb.type = "button";
      thumb.title = canSave ? file.file_name : file.file_name + "（仅可查看）";
      var image = document.createElement("img");
      image.src = "/site-files/" + file.file_path;
      image.alt = file.file_name;
      image.loading = "lazy";
      image.draggable = false;
      thumb.appendChild(image);
      thumb.appendChild(el("span", "mo-media-guard", ""));
      if (extra > 0 && index === shown.length - 1) {
        thumb.appendChild(el("span", "mo-gallery-more", "+" + extra));
      }
      thumb.addEventListener("click", function () {
        openImageViewer(files, index);
      });
      gallery.appendChild(thumb);
    });
    return gallery;
  }

  /*
   * 新动态 / 新点赞提醒：整张卡片方框呼吸；有未读时复用页面共用的
   * 「顶部」按钮，切成「↓ 动态」并带呼吸，没有未读时是普通「↑ 顶部」。
   */
  function freshCards() {
    return Array.prototype.slice.call(document.querySelectorAll(".mo-item.is-fresh"));
  }

  function freshCardBelow() {
    return (
      freshCards().filter(function (node) {
        return node.getBoundingClientRect().top > window.innerHeight - 80;
      })[0] || null
    );
  }

  function backTopApi() {
    return window.ErrorBackToTop && window.ErrorBackToTop.setPending
      ? window.ErrorBackToTop
      : null;
  }

  function clearFreshCard(card, ids) {
    card.classList.remove("is-fresh");
    if (window.ErrorFreshVisibility) window.ErrorFreshVisibility.unwatch(card);
    updateJumpButton();
    if (!canInteract) return;
    ids.forEach(function (id) {
      api("/api/site/notifications/seen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module: "moments", target_id: id }),
      }).catch(function () {});
    });
  }

  function markFreshCard(card, ids) {
    if (!ids.length) return;
    card.classList.add("is-fresh");
    card.dataset.freshKind = "moment";
    card.dataset.freshIds = ids.join(",");
    if (window.ErrorFreshVisibility) {
      window.ErrorFreshVisibility.watch(card, function () {
        clearFreshCard(card, ids);
      });
    }
  }

  function popLikeButton(card) {
    var like = card.querySelector(".mo-like-btn");
    if (!like) return;
    like.classList.remove("is-pop");
    void like.offsetWidth;
    like.classList.add("is-pop");
    window.setTimeout(function () {
      like.classList.remove("is-pop");
    }, 620);
  }

  function jumpToFreshCard(card) {
    if (!card) return;
    popLikeButton(card);
    card.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  var lastPendingKey = null;

  function updateJumpButton() {
    var api = backTopApi();
    if (!api) return;
    var card = freshCardBelow();
    var key = card ? card.dataset.freshKind + ":" + card.dataset.freshIds : "";
    if (key === lastPendingKey) return;
    lastPendingKey = key;
    if (card) {
      api.setPending({
        active: true,
        label: "动态",
        title: "跳到新动态",
        onActivate: function () {
          jumpToFreshCard(freshCardBelow() || card);
        },
      });
    } else {
      api.setPending({ active: false });
    }
    document.dispatchEvent(new CustomEvent("errorjumpvisibilitychange"));
  }

  window.addEventListener(
    "scroll",
    function () {
      if (jumpFrame) return;
      jumpFrame = window.requestAnimationFrame(function () {
        jumpFrame = null;
        updateJumpButton();
      });
    },
    { passive: true }
  );

  function shareIconName(type) {
    if (type === "book") return "book-open";
    if (type === "music") return "music";
    if (type === "workbench_asset") return "file-down";
    return "notebook-pen";
  }

  function shareTypeIcon(type, className) {
    var icon = el("span", className || "mo-share-icon");
    icon.innerHTML =
      '<i data-lucide="' + shareIconName(type) + '" aria-hidden="true"></i>';
    return icon;
  }

  function buildShareCard(share) {
    var info = el("div", "mo-share-info");
    /*
     * 歌曲卡只留「歌名 + 歌手」两行，笔记卡也去掉标签那行小字（书籍卡照旧保留）；
     * 去掉之后信息块正好两行，和左侧封面垂直居中。
     */
    var hideLabel = share.type === "music" || share.type === "note";
    if (!hideLabel) {
      info.appendChild(el("span", "mo-share-label", share.label || "内容"));
    }
    info.appendChild(el("strong", "mo-share-title", share.title || ""));
    if (share.subtitle) {
      info.appendChild(el("span", "mo-share-subtitle", share.subtitle));
    }
    if (!share.available) {
      var missing = el("div", "mo-share is-missing");
      missing.appendChild(el("span", "mo-share-icon", "×"));
      info.textContent = "";
      info.appendChild(el("span", "mo-share-label", share.label || "内容"));
      info.appendChild(el("strong", "mo-share-title", "内容已失效"));
      missing.appendChild(info);
      return missing;
    }
    if (share.locked) {
      // 游客：分享卡照样看得见（封面 + 标题），点进去看内容要登录
      var locked = el("div", "mo-share is-locked");
      locked.appendChild(shareTypeIcon(share.type));
      locked.appendChild(info);
      locked.appendChild(el("span", "mo-share-locked", "请登录后操作"));
      return locked;
    }
    if (share.type === "music") {
      var card = el("div", "mo-share is-music");
      var cover = el("button", "mo-share-cover");
      cover.type = "button";
      cover.setAttribute("aria-label", "播放");
      if (share.cover_url) {
        var image = document.createElement("img");
        image.src = share.cover_url;
        image.alt = share.title || "";
        image.loading = "lazy";
        cover.appendChild(image);
      } else {
        cover.appendChild(shareTypeIcon("music", "mo-share-placeholder"));
      }
      /*
       * 播放键和歌曲播放页是同一套：同样的实心圆形样式 + morphicons 的 play↔pause 形变。
       * 先把 morph 实例按「播放」建好（不播动画），之后每次切换才有形变；
       * 没有 morphicons 时退回原来的 lucide 图标硬切。
       */
      var play = el("button", "mo-share-play");
      play.innerHTML = '<i data-lucide="play" aria-hidden="true"></i>';
      play.type = "button";
      play.title = "播放";
      play.setAttribute("aria-label", "播放");
      play.setAttribute("data-icon", "play");
      if (window.ErrorMorph) window.ErrorMorph.set(play, "play");
      var audio = new Audio();
      audio.preload = "none";
      // 播完就停，不循环：结束时 ended 事件会把图标和呼吸方框一起复位
      audio.loop = false;
      audio.src = share.url;
      function sync(playing) {
        var icon = playing ? "pause" : "play";
        if (play.getAttribute("data-icon") !== icon) {
          play.setAttribute("data-icon", icon);
          if (!(window.ErrorMorph && window.ErrorMorph.morph(play, icon))) {
            play.innerHTML = '<i data-lucide="' + icon + '" aria-hidden="true"></i>';
            if (window.lucide) window.lucide.createIcons();
          }
        }
        cover.setAttribute("aria-label", playing ? "暂停" : "播放");
        play.title = playing ? "暂停" : "播放";
        play.setAttribute("aria-label", playing ? "暂停" : "播放");
        card.classList.toggle("is-playing", playing);
      }
      audio.addEventListener("play", function () {
        sync(true);
      });
      audio.addEventListener("pause", function () {
        sync(false);
      });
      audio.addEventListener("ended", function () {
        sync(false);
      });
      function togglePlayback() {
        if (!audio.paused) {
          audio.pause();
          return;
        }
        if (shareAudio && shareAudio !== audio) {
          shareAudio.pause();
        }
        shareAudio = audio;
        audio.play().catch(function () {
          toast("播放失败，稍后再试");
        });
      }
      cover.addEventListener("click", togglePlayback);
      play.addEventListener("click", togglePlayback);
      card.append(cover, info, play);
      return card;
    }
    var linkCard = el("button", "mo-share is-link");
    linkCard.type = "button";
    linkCard.appendChild(shareTypeIcon(share.type));
    linkCard.appendChild(info);
    linkCard.appendChild(el("span", "mo-share-open", "阅读"));
    linkCard.addEventListener("click", function () {
      if (!canInteract) {
        toast("请登录后操作");
        return;
      }
      window.open(share.url, "_blank", "noopener");
    });
    return linkCard;
  }

  function buildLinkCard(link, options) {
    var url = String((link && link.url) || "").trim();
    if (!/^https?:\/\//i.test(url)) return null;
    var opts = options || {};
    var card = el("a", "mo-link-card" + (opts.preview ? " is-preview" : ""));
    card.href = url;
    card.target = "_blank";
    card.rel = "noopener noreferrer";

    var title = el(
      "div",
      "mo-link-title",
      link.title || link.site_name || link.domain || url
    );
    var description = el(
      "div",
      "mo-link-desc",
      link.description || url
    );
    var footer = el("div", "mo-link-site");
    if (link.site_icon_url) {
      var favicon = document.createElement("img");
      favicon.className = "mo-link-site-icon";
      favicon.src = link.site_icon_url;
      favicon.alt = "";
      favicon.loading = "lazy";
      footer.appendChild(favicon);
    } else {
      var fallbackIcon = el("span", "mo-link-site-icon is-fallback");
      fallbackIcon.innerHTML =
        '<i data-lucide="globe" aria-hidden="true"></i>';
      footer.appendChild(fallbackIcon);
    }
    var domain = "";
    try {
      domain = new URL(url).hostname.replace(/^www\./i, "");
    } catch (error) {
      domain = "";
    }
    footer.appendChild(
      el("span", "mo-link-site-name", link.site_name || link.domain || domain)
    );

    var info = el("div", "mo-link-main");
    info.append(title, description, footer);

    var media = el("div", "mo-link-media");
    if (link.image_url) {
      var image = document.createElement("img");
      image.src = link.image_url;
      image.alt = "";
      image.loading = opts.preview ? "eager" : "lazy";
      media.appendChild(image);
    } else if (link.site_icon_url) {
      media.classList.add("is-icon");
      var icon = document.createElement("img");
      icon.src = link.site_icon_url;
      icon.alt = "";
      icon.loading = opts.preview ? "eager" : "lazy";
      media.appendChild(icon);
    } else {
      media.classList.add("is-fallback");
      media.innerHTML = '<i data-lucide="link" aria-hidden="true"></i>';
    }

    card.append(info, media);
    return card;
  }

  function likeNamesText(target) {
    var users = (target.like_users || []).slice();
    if (!users.length) return "";
    var shown = users.slice(0, 3).join("、");
    return users.length > 3 ? shown + " 等 " + users.length + " 人" : shown;
  }

  function bindLikeControl(btn, names, targetType, target) {
    var namesEl = names;
    function sync() {
      btn.classList.toggle("is-liked", Boolean(target.liked));
      btn.title = target.liked ? "取消点赞" : "点赞";
      var text = likeNamesText(target);
      namesEl.hidden = !text;
      namesEl.textContent = text;
    }
    sync();
    btn.addEventListener("click", function () {
      if (!canInteract) {
        toast("请登录后操作");
        return;
      }
      btn.disabled = true;
      api("/api/site/likes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: targetType, target_id: target.id }),
      }).then(function (data) {
        target.liked = Boolean(data && data.liked);
        target.like_count = Number(data && data.count) || 0;
        var users = Array.isArray(target.like_users) ? target.like_users : [];
        var own = viewerLikeName;
        if (own) {
          var index = users.indexOf(own);
          if (target.liked && index < 0) users.unshift(own);
          if (!target.liked && index >= 0) users.splice(index, 1);
        }
        target.like_users = users;
        sync();
      }).catch(function (err) {
        toast(err.message || "操作失败");
      }).then(function () {
        btn.disabled = false;
      });
    });
    return sync;
  }

  function buildLikeRow(targetType, target) {
    var wrap = el("div", "mo-like");
    var btn = el("button", "mo-like-btn");
    var names = el("span", "mo-like-names", "");
    btn.type = "button";
    // 线框大拇指：未赞灰、已赞只换主题色描边；右边跟点赞者用户名
    btn.innerHTML = '<i data-lucide="thumbs-up" aria-hidden="true"></i>';
    wrap.append(btn, names);
    bindLikeControl(btn, names, targetType, target);
    return wrap;
  }

  function buildMomentLike(moment) {
    return buildLikeRow("moment", moment);
  }

  // ---------- 卡片右下角「更多」菜单 ----------
  function closeAllMoreMenus() {
    Array.prototype.forEach.call(
      document.querySelectorAll(".mo-more.is-open"),
      function (node) {
        node.classList.remove("is-open");
        var menu = node.querySelector(".mo-more-menu");
        if (menu) menu.hidden = true;
        var btn = node.querySelector(".mo-more-btn");
        if (btn) btn.setAttribute("aria-expanded", "false");
      }
    );
  }

  function buildMoreMenu(items) {
    var more = el("div", "mo-more");
    var btn = el("button", "mo-more-btn");
    btn.type = "button";
    btn.title = "更多操作";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", "更多操作");
    btn.innerHTML = '<i data-lucide="ellipsis-vertical" aria-hidden="true"></i>';
    var menu = el("div", "mo-more-menu");
    menu.hidden = true;
    menu.setAttribute("role", "menu");
    items.forEach(function (item) {
      var node = el(
        "button",
        "mo-more-item" + (item.danger ? " is-danger" : ""),
        item.label
      );
      node.type = "button";
      node.setAttribute("role", "menuitem");
      if (item.hold) {
        node.setAttribute("data-hold-confirm", "");
        node.title = "长按删除";
      }
      if (item.report) {
        node.setAttribute("data-report-type", "moment");
        node.setAttribute("data-report-key", item.report.id);
        node.setAttribute(
          "data-report-title",
          "动态：" + String(item.report.content || "").slice(0, 40)
        );
      }
      node.addEventListener("click", function () {
        closeAllMoreMenus();
        if (item.onPick) item.onPick();
      });
      menu.appendChild(node);
    });
    btn.addEventListener("click", function (event) {
      event.stopPropagation();
      var willOpen = menu.hidden;
      closeAllMoreMenus();
      menu.hidden = !willOpen;
      btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      more.classList.toggle("is-open", willOpen);
    });
    more.append(btn, menu);
    return more;
  }

  function buildMoment(moment) {
    var item = el("article", "mo-card mo-item " + (moment.can_save ? "can-save" : "no-save"));
    var manuallyHidden = Boolean(moment.hidden);
    var displayHidden = Boolean(moment.display_hidden);
    item.classList.toggle("is-hidden", manuallyHidden);
    item.classList.toggle("is-range-hidden", displayHidden);
    item.dataset.focusId = String(moment.id || "");
    var avatar = document.createElement("img");
    avatar.className = "mo-avatar";
    /* 透明底的角色立绘（和标签页图标同一张画的高清版），由 CSS 负责尺寸与中心对齐 */
    avatar.src = "/static/site/error-chan-avatar.png?v=1";
    avatar.alt = "Error酱";
    item.appendChild(avatar);

    var body = el("div", "mo-item-body");
    var head = el("div", "mo-item-head");
    head.appendChild(el("span", "mo-nick", "Error酱"));
    if (moment.pinned) head.appendChild(el("span", "mo-pin-badge", "置顶"));
    if (manuallyHidden) head.appendChild(el("span", "mo-hidden-badge", "已隐藏"));
    else if (displayHidden) {
      head.appendChild(
        el("span", "mo-hidden-badge mo-hidden-badge--muted", "已隐藏")
      );
    }
    head.appendChild(timeNode("mo-time", moment.created_at));
    // 顺序和留言页保持一致：时间 -> 设备信息 -> IP 属地
    // （「·」由 .mo-device::before 提供，正好落在时间和设备之间）
    if (moment.device_info) {
      head.appendChild(el("span", "mo-device", moment.device_info));
    }
    if (moment.region) {
      head.appendChild(el("span", "mo-region", moment.region));
    }
    body.appendChild(head);

    if (moment.content) {
      var bodyText = el("p", "mo-text");
      if (window.ErrorLinkify) {
        window.ErrorLinkify.render(bodyText, moment.content);
      } else {
        bodyText.textContent = moment.content;
      }
      body.appendChild(bodyText);
    }

    var files = moment.files || [];
    if (files.length) {
      body.appendChild(buildImages(files, Boolean(moment.can_save)));
    }

    if (moment.link) {
      var linkCard = buildLinkCard(moment.link);
      if (linkCard) body.appendChild(linkCard);
    }

    if (moment.share) {
      body.appendChild(buildShareCard(moment.share));
    }

    /*
     * 右下角「⋯」：举报（别人发的动态）
     * 或 置顶 / 编辑 / 删除（管理员），和留言页一样收进菜单。
     */
    var menuItems = [];

    function togglePin() {
      api("/api/moments/" + moment.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: !moment.pinned }),
      }).then(function () {
        return loadMoments();
      }).catch(function (err) {
        toast(err.message);
      });
    }

    function toggleHidden() {
      api("/api/moments/" + moment.id, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: !moment.hidden }),
      }).then(function () {
        toast(moment.hidden ? "已展示" : "已隐藏");
        if (window.ErrorSidebar) window.ErrorSidebar.refresh();
        return loadMoments();
      }).catch(function (err) {
        toast(err.message);
      });
    }

    function startEdit() {
      if (body.querySelector(".mo-edit")) return;
      var box = el("div", "mo-edit");
      var area = document.createElement("textarea");
      area.value = moment.content || "";
      var linkWrap = el("label", "mo-edit-link");
      var linkIcon = el("span", "mo-edit-link-icon");
      linkIcon.innerHTML = '<i data-lucide="link" aria-hidden="true"></i>';
      var linkInput = document.createElement("input");
      linkInput.type = "text";
      linkInput.inputMode = "url";
      linkInput.autocomplete = "off";
      linkInput.spellcheck = false;
      linkInput.placeholder = "网页链接（留空删除卡片）";
      linkInput.setAttribute("aria-label", "网页链接");
      linkInput.value = (moment.link && moment.link.url) || "";
      linkWrap.append(linkIcon, linkInput);
      var row = el("div", "mo-edit-actions");
      var cancel = el("button", "mo-btn mo-btn-ghost", "取消");
      var save = el("button", "mo-btn mo-btn-primary", "保存");
      cancel.type = "button";
      save.type = "button";
      row.append(cancel, save);
      box.append(area, linkWrap, row);
      body.appendChild(box);
      refreshIcons();
      area.focus();

      cancel.addEventListener("click", function () {
        box.remove();
      });
      function saveEdit() {
        save.disabled = true;
        api("/api/moments/" + moment.id, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: area.value,
            link_url: linkInput.value.trim(),
          }),
        }).then(function () {
          toast("已保存");
          return loadMoments();
        }).catch(function (err) {
          toast(err.message);
          save.disabled = false;
        });
      }
      save.addEventListener("click", function () {
        var oldUrl = (moment.link && moment.link.url) || "";
        var newUrl = linkInput.value.trim();
        if (oldUrl && newUrl && oldUrl !== newUrl) {
          if (window.ErrorDialog && window.ErrorDialog.confirm) {
            window.ErrorDialog.confirm(
              "保存后将替换当前链接卡片，旧卡片会被删除。",
              { title: "替换链接卡片", confirmText: "替换并保存" }
            ).then(function (confirmed) {
              if (confirmed) saveEdit();
            });
            return;
          }
        }
        saveEdit();
      });
    }

    function removeMoment() {
      api("/api/moments/" + moment.id, { method: "DELETE" })
        .then(function () {
          toast("已删除");
          return loadMoments();
        })
        .catch(function (err) {
          toast(err.message);
        });
    }

    if (moment.can_manage) {
      menuItems.push({ label: moment.pinned ? "取消置顶" : "置顶", onPick: togglePin });
      menuItems.push({
        label: moment.hidden ? "展示" : "隐藏",
        onPick: toggleHidden,
      });
      menuItems.push({ label: "编辑", onPick: startEdit });
      menuItems.push({ label: "删除", danger: true, hold: true, onPick: removeMoment });
    } else {
      // 别人发的动态（含游客看到的）都能举报：游客这一排就只剩这一个入口
      menuItems.push({ label: "举报", report: moment });
    }
    var social = el("div", "mo-item-social");
    social.appendChild(buildMomentLike(moment));
    if (menuItems.length) {
      social.appendChild(buildMoreMenu(menuItems));
    }
    body.appendChild(social);

    item.appendChild(body);

    // 整张卡片的方框呼吸：卡片本身有未读更新
    if (freshTargets[String(moment.id)]) {
      markFreshCard(item, [moment.id]);
    }
    return item;
  }

  function loadMoments() {
    var list = $("momentList");
    var targetsRequest = canInteract
      ? api("/api/site/moments/unread")
          .then(function (data) {
            return data || {};
          })
          .catch(function () {
            return {};
          })
      : Promise.resolve({});
    return Promise.all([api("/api/moments"), targetsRequest]).then(function (result) {
      var payload = result[0] || {};
      latestMomentRows = Array.isArray(payload) ? payload : (payload.items || []);
      // freshTargets: 未读提醒对应的动态 id。
      freshTargets = {};
      var unread = result[1] || {};
      var targetKinds = unread.target_kinds || {};
      (unread.targets || []).forEach(function (id) {
        freshTargets[String(id)] = targetKinds[String(id)] || "";
      });
      renderMomentRows();
    }).catch(function (err) {
      list.innerHTML = "";
      list.appendChild(el("div", "mo-empty", "加载失败：" + err.message));
    });
  }

  function pollMomentNotifications() {
    if (!canInteract || momentPollBusy) return;
    momentPollBusy = true;
    fetch("/api/site/notifications/summary", { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("通知状态加载失败");
        return response.json();
      })
      .then(function (data) {
        var count = Number(data.moments) || 0;
        var previous = lastMomentUnread;
        lastMomentUnread = count;
        if (
          previous !== null &&
          count !== previous &&
          !document.querySelector(".mo-edit")
        ) {
          loadMoments();
        }
      })
      .catch(function () {})
      .then(function () {
        momentPollBusy = false;
      });
  }

  // ---------- 筛选 ----------
  var MOMENT_FILTER_VALUES = ["all", "share", "liked"];
  var MOMENT_FILTER_LABELS = {
    all: "全部动态",
    share: "分享",
    liked: "点赞",
  };
  var MOMENT_KIND_VALUES = ["post", "log"];
  var currentMomentKind = "post";
  // 地址栏里明确带了 ?kind= 就听用户的；否则等登录状态回来后决定默认栏位
  // （管理员默认「我的动态」，游客和普通账户默认「开发日志」）。
  var initialKindParam =
    new URLSearchParams(location.search).get("kind") || "";
  var explicitMomentKind = MOMENT_KIND_VALUES.indexOf(initialKindParam) >= 0;
  var canManageMoments = false;
  var MOMENT_FILTER_EMPTY_TEXT = {
    share: "还没有从 Error酱分享过的资源。",
    liked: "还没有被点赞过的动态。",
  };
  var currentMomentFilter = "all";
  var latestMomentRows = [];

  function momentMatchesFilter(row) {
    // 分享 = 从 Error酱分享过去的资源；点赞 = 任何用户（含管理员）点过赞的动态
    if (currentMomentFilter === "share") return Boolean(row.share);
    if (currentMomentFilter === "liked") {
      return typeof row.has_likes === "boolean"
        ? row.has_likes
        : Number(row.like_count || 0) > 0;
    }
    return true;
  }

  function setMomentFilter(value) {
    if (MOMENT_FILTER_VALUES.indexOf(value) < 0) value = "all";
    currentMomentFilter = value;
    syncFilterControl();
    var url = new URL(window.location.href);
    if (value === "all") url.searchParams.delete("filter");
    else url.searchParams.set("filter", value);
    history.replaceState(null, "", url.toString());
  }

  function removeMomentQueryParams(names) {
    var url = new URL(window.location.href);
    var changed = false;
    names.forEach(function (name) {
      if (url.searchParams.has(name)) {
        url.searchParams.delete(name);
        changed = true;
      }
    });
    if (changed) history.replaceState(null, "", url.toString());
  }

  // 悬浮按钮上的文字 + 菜单里的选中态保持同步
  function syncFilterControl() {
    var label = $("momentFilterLabel");
    if (label) {
      label.textContent =
        MOMENT_FILTER_LABELS[currentMomentFilter] || MOMENT_FILTER_LABELS.all;
    }
    Array.prototype.forEach.call(
      document.querySelectorAll("#momentFilterMenu [data-mo-filter]"),
      function (node) {
        var active =
          node.getAttribute("data-mo-filter") === currentMomentFilter;
        node.classList.toggle("is-active", active);
        node.setAttribute("aria-selected", active ? "true" : "false");
      }
    );
  }

  function filterMenuOpen() {
    var menu = $("momentFilterMenu");
    return Boolean(menu && !menu.hidden);
  }

  function setFilterMenuOpen(open) {
    var menu = $("momentFilterMenu");
    var btn = $("momentFilterBtn");
    var wrap = $("momentFilterWrap");
    if (open) closeRangeMenu();
    if (menu) menu.hidden = !open;
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (wrap) wrap.classList.toggle("is-open", open);
    // 和留言页一致：菜单打开时这一排按钮的图标一起转（含「写动态」的飞机）
    syncDockOpenState();
  }

  function closeFilterMenu() {
    if (filterMenuOpen()) setFilterMenuOpen(false);
  }

  // ---------- 展示时间范围：管理员设置普通账户 / 游客能看到哪些动态 ----------
  var MOMENT_RANGE_VALUES = ["all", "3d", "7d", "30d", "90d", "365d"];
  var MOMENT_RANGE_LABELS = {
    all: "全部时间",
    "3d": "最近三天",
    "7d": "最近一周",
    "30d": "最近一月",
    "90d": "最近三月",
    "365d": "最近一年",
  };
  var currentMomentRange = "all";

  function applyMomentRange(value) {
    if (MOMENT_RANGE_VALUES.indexOf(value) < 0) value = "all";
    currentMomentRange = value;
    syncRangeControl();
  }

  // 悬浮按钮上的文字 + 菜单里的选中态保持同步
  function syncRangeControl() {
    var label = $("momentRangeLabel");
    if (label) {
      label.textContent =
        MOMENT_RANGE_LABELS[currentMomentRange] || MOMENT_RANGE_LABELS.all;
    }
    Array.prototype.forEach.call(
      document.querySelectorAll("#momentRangeMenu [data-mo-range]"),
      function (node) {
        var active = node.getAttribute("data-mo-range") === currentMomentRange;
        node.classList.toggle("is-active", active);
        node.setAttribute("aria-selected", active ? "true" : "false");
      }
    );
  }

  function rangeMenuOpen() {
    var menu = $("momentRangeMenu");
    return Boolean(menu && !menu.hidden);
  }

  // 两个下拉任何时刻只开一个；整排按钮的图标跟随「有菜单打开」
  function syncDockOpenState() {
    var dock = $("momentDock");
    if (dock) dock.classList.toggle("is-open", filterMenuOpen() || rangeMenuOpen());
  }

  function setRangeMenuOpen(open) {
    var menu = $("momentRangeMenu");
    var btn = $("momentRangeBtn");
    var wrap = $("momentRangeWrap");
    if (open) closeFilterMenu();
    if (menu) menu.hidden = !open;
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (wrap) wrap.classList.toggle("is-open", open);
    syncDockOpenState();
  }

  function closeRangeMenu() {
    if (rangeMenuOpen()) setRangeMenuOpen(false);
  }

  function loadMomentDisplayRange() {
    return api("/api/moments/display-range").then(function (data) {
      applyMomentRange(data && data.range);
    });
  }

  function saveMomentRange(value) {
    if (MOMENT_RANGE_VALUES.indexOf(value) < 0) return Promise.resolve();
    var previous = currentMomentRange;
    if (value === previous) return Promise.resolve();
    var btn = $("momentRangeBtn");
    if (btn) btn.disabled = true;
    return api("/api/moments/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ range: value }),
    }).then(function (data) {
      applyMomentRange(data && data.range != null ? data.range : value);
      toast("展示范围已更新");
      return loadMoments();
    }).catch(function (err) {
      applyMomentRange(previous);
      toast(err && err.message ? err.message : "保存失败");
    }).then(function () {
      if (btn) btn.disabled = false;
    });
  }

  function initMomentRange() {
    syncRangeControl();
    var btn = $("momentRangeBtn");
    if (!btn || !canManageMoments) return;
    btn.addEventListener("click", function () {
      setRangeMenuOpen(!rangeMenuOpen());
    });
    var menu = $("momentRangeMenu");
    if (menu) {
      menu.addEventListener("click", function (event) {
        var option = event.target.closest("[data-mo-range]");
        if (!option) return;
        var value = option.getAttribute("data-mo-range");
        setRangeMenuOpen(false);
        if (value === currentMomentRange) return;
        saveMomentRange(value);
      });
    }
    // 点菜单以外的地方关掉；Esc 同样收起
    document.addEventListener("click", function (event) {
      var target = event.target;
      if (target && target.closest && target.closest("#momentRangeWrap")) return;
      closeRangeMenu();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeRangeMenu();
    });
  }

  function initMomentFilters() {
    syncFilterControl();
    var btn = $("momentFilterBtn");
    if (!btn || !canManageMoments) return;
    btn.addEventListener("click", function () {
      setFilterMenuOpen(!filterMenuOpen());
    });
    var menu = $("momentFilterMenu");
    if (menu) {
      menu.addEventListener("click", function (event) {
        var option = event.target.closest("[data-mo-filter]");
        if (!option) return;
        var value = option.getAttribute("data-mo-filter");
        setFilterMenuOpen(false);
        if (value === currentMomentFilter) return;
        setMomentFilter(value);
        renderMomentRows();
      });
    }
    // 点菜单以外的地方关掉；Esc 同样收起
    document.addEventListener("click", function (event) {
      var target = event.target;
      if (target && target.closest && target.closest("#momentFilterWrap")) return;
      closeFilterMenu();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") closeFilterMenu();
    });
    initSendFloat();
  }

  /*
   * 动态分两栏：我的动态（kind=post）与开发日志（kind=log）。
   * 数据由后端在 moments.kind 上标记，前端只做分流，不发新请求、不刷新页面。
   */
  function setMomentKind(value, options) {
    var config = options || {};
    if (MOMENT_KIND_VALUES.indexOf(value) < 0) value = "post";
    currentMomentKind = value;
    var box = $("momentKinds");
    if (box) {
      box.querySelectorAll("[data-mo-kind]").forEach(function (node) {
        var active = node.getAttribute("data-mo-kind") === value;
        node.classList.toggle("is-active", active);
        node.setAttribute("aria-pressed", active ? "true" : "false");
      });
    }
    if (config.updateUrl !== false) {
      var url = new URL(window.location.href);
      if (value === "post") url.searchParams.delete("kind");
      else url.searchParams.set("kind", value);
      history.replaceState(null, "", url.toString());
    }
    applyKindVisibility();
  }

  /*
   * 栏位开关（我的动态 / 开发日志）常驻；筛选和「写动态」只在「我的动态」下出现——
   * 开发日志没有点赞可筛，也不能发布。发布框本身也只对管理员显示。
   */
  function applyKindVisibility() {
    var dock = $("momentDock");
    if (dock) dock.hidden = !canInteract;
    var kindSwitch = $("momentKinds");
    // 游客没有「我的动态」入口，两个栏位按钮一起隐藏，占位一并释放
    if (kindSwitch) kindSwitch.hidden = !canInteract;
    var composer = $("momentForm");
    if (composer) composer.hidden = !canManageMoments || currentMomentKind === "log";
    var isLog = currentMomentKind === "log";
    var filterWrap = $("momentFilterWrap");
    if (filterWrap) filterWrap.hidden = !canManageMoments || isLog;
    var rangeWrap = $("momentRangeWrap");
    if (rangeWrap) rangeWrap.hidden = !canManageMoments || isLog;
    var sendBtn = $("momentSendBtn");
    if (sendBtn) sendBtn.hidden = !canManageMoments || isLog;
    closeFilterMenu();
    closeRangeMenu();
  }

  function initMomentKinds() {
    var dock = $("momentDock");
    if (!dock) return;
    var box = $("momentKinds");
    if (box) {
      box.addEventListener("click", function (event) {
        var btn = event.target.closest("[data-mo-kind]");
        if (!btn) return;
        var value = btn.getAttribute("data-mo-kind");
        if (value === currentMomentKind) return;
        setMomentKind(value);
        renderMomentRows();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    applyKindVisibility();
  }

  /*
   * 「写动态」悬浮按钮：只有发布框完全滚出视野上方时才渐显（纯 opacity），
   * 和留言页的「发送留言」一致；点它先淡出，再平滑滚回顶部并聚焦输入的文本域。
   */
  function setSendFloatVisible(visible) {
    var btn = $("momentSendBtn");
    if (!btn) return;
    btn.classList.toggle("is-visible", Boolean(visible));
    btn.setAttribute("aria-hidden", visible ? "false" : "true");
    btn.tabIndex = visible ? 0 : -1;
  }

  function initSendFloat() {
    var btn = $("momentSendBtn");
    var composer = $("momentForm");
    if (!btn || !composer) return;
    setSendFloatVisible(false);
    function activate() {
      if (window.ErrorInertiaScroll) window.ErrorInertiaScroll.cancel();
      setSendFloatVisible(false);
      if (window.ErrorInertiaScroll && window.ErrorInertiaScroll.toTop) {
        window.ErrorInertiaScroll.toTop();
      } else {
        try {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (err) {
          window.scrollTo(0, 0);
        }
      }
      var area = $("momentContent");
      if (!area) return;
      window.setTimeout(function () {
        try {
          area.focus({ preventScroll: true });
        } catch (err) {
          area.focus();
        }
      }, 0);
    }
    if (window.ErrorFastActivate) window.ErrorFastActivate.bind(btn, activate);
    else btn.addEventListener("click", activate);
    if (typeof window.IntersectionObserver === "function") {
      var observer = new IntersectionObserver(
        function (entries) {
          var entry = entries[entries.length - 1];
          setSendFloatVisible(
            !entry.isIntersecting && entry.boundingClientRect.bottom <= 0
          );
        },
        { threshold: 0 }
      );
      observer.observe(composer);
      return;
    }
    var ticking = false;
    var update = function () {
      ticking = false;
      setSendFloatVisible(composer.getBoundingClientRect().bottom <= 0);
    };
    window.addEventListener(
      "scroll",
      function () {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(update);
      },
      { passive: true }
    );
    update();
  }

  /* 「【更新日志】2026-10-11　标题」+ 若干「· 条目」→ 标题与条目 */
  function parseLogRow(row) {
    var text = String(row.content || "").replace(/^【更新日志】\s*/, "");
    var lines = text.split("\n");
    var head = (lines.shift() || "").trim();
    var matched = head.match(/^(\d{4}-\d{2}-\d{2})[\s\u3000]+([\s\S]*)$/);
    var items = lines
      .map(function (line) {
        return line.replace(/^\s*[·•\-*]\s*/, "").trim();
      })
      .filter(Boolean);
    return { title: (matched ? matched[2] : head).trim() || "更新", items: items };
  }

  /*
   * 开发日志：按「月份」手风琴分组。
   * - 默认只展开日志里最新的那个月（也就是「最近 1 个月」；若本月没有日志，
   *   天然落到上一个有日志的月份）。
   * - 折叠的月份只渲染标题，正文等到第一次展开时才建 DOM（懒渲染），
   *   所以日志再多也不会一次性堆出几千个节点。
   * - 展开状态存在 logMonthOpen 里，切栏、刷新列表都不会丢。
   */
  var logMonthOpen = {};

  function logMonthKey(row) {
    return String(row.created_at || "").slice(0, 7);
  }

  function logMonthLabel(key) {
    var parts = String(key).split("-");
    return parts[0] + "年" + parts[1] + "月";
  }

  function buildLogMonthBody(body, rows) {
    var order = [];
    var byDate = {};
    rows.forEach(function (row) {
      var date = String(row.created_at || "").slice(0, 10);
      if (!byDate[date]) {
        byDate[date] = [];
        order.push(date);
      }
      byDate[date].push(row);
    });
    order.forEach(function (date) {
      body.appendChild(el("h4", "mo-log-date", date));
      var ol = el("ol", "mo-log-rows");
      byDate[date].forEach(function (row, rowIndex) {
        var parsed = parseLogRow(row);
        var li = el("li", "mo-log-row");
        var head = el("div", "mo-log-head");
        var node = el("span", "mo-log-node");
        node.innerHTML = '<i data-lucide="git-commit-vertical"></i>';
        var time = el("time", "mo-log-time", String(row.created_at || "").slice(11, 16));
        var title = el("span", "mo-log-title");
        if (window.ErrorLinkify) {
          window.ErrorLinkify.render(title, parsed.title);
        } else {
          title.textContent = parsed.title;
        }
        var toggle = el("button", "mo-log-toggle");
        toggle.type = "button";
        toggle.dataset.noButtonFx = "";
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-label", "展开日志详情");
        toggle.innerHTML = '<i data-lucide="chevron-down"></i>';
        head.append(node, time, title, toggle);
        var detail = el("div", "mo-log-body");
        detail.id =
          "mo-log-detail-" +
          String(row.id || date.replace(/-/g, "") + "-" + rowIndex);
        detail.hidden = true;
        toggle.setAttribute("aria-controls", detail.id);
        if (canInteract) {
          // 明细只渲染给登录账号：普通账户和管理员可以展开，游客只留标题这一行
          var ul = el("ul", "mo-log-items");
          parsed.items.forEach(function (item) {
            var logItem = el("li", "");
            if (window.ErrorLinkify) {
              window.ErrorLinkify.render(logItem, item);
            } else {
              logItem.textContent = item;
            }
            ul.appendChild(logItem);
          });
          detail.appendChild(ul);
        }
        li.append(head, detail);
        toggle.addEventListener("click", function () {
          // 展开明细：登录账号可用，游客仍然只看标题
          if (!canInteract) {
            toast("请登录后操作");
            return;
          }
          var open = !li.classList.contains("is-open");
          li.classList.toggle("is-open", open);
          detail.hidden = !open;
          toggle.setAttribute("aria-expanded", open ? "true" : "false");
          toggle.setAttribute("aria-label", open ? "收起日志详情" : "展开日志详情");
        });
        ol.appendChild(li);
      });
      body.appendChild(ol);
    });
  }

  function applyLogMonth(panel, open) {
    if (open && !panel.built) {
      buildLogMonthBody(panel.body, panel.rows);
      panel.built = true;
      refreshIcons();
    }
    panel.section.classList.toggle("is-open", open);
    panel.body.hidden = !open;
    panel.toggle.setAttribute("aria-expanded", open ? "true" : "false");
    panel.toggle.setAttribute(
      "aria-label",
      open ? "收起本月日志" : "展开本月日志"
    );
    logMonthOpen[panel.key] = open;
  }

  function buildLogList(list, rows) {
    var order = [];
    var byMonth = {};
    rows.forEach(function (row) {
      var key = logMonthKey(row);
      if (!byMonth[key]) {
        byMonth[key] = [];
        order.push(key);
      }
      byMonth[key].push(row);
    });
    if (!order.length) return;
    // 默认展开最近 1 个月；用户手动开合过就沿用他的选择（游客同样是这一套）
    if (!Object.keys(logMonthOpen).length) logMonthOpen[order[0]] = true;

    var panels = [];
    order.forEach(function (key) {
      var section = el("section", "mo-log-month-group");
      var header = el("div", "mo-log-month");
      header.append(
        el("span", "mo-log-month-label", logMonthLabel(key)),
        el("em", "mo-log-month-num", "共 " + byMonth[key].length + " 条")
      );
      var toggle = el("button", "mo-log-toggle mo-log-month-toggle");
      toggle.type = "button";
      toggle.dataset.noButtonFx = "";
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "展开本月日志");
      toggle.innerHTML = '<i data-lucide="chevron-down"></i>';
      header.appendChild(toggle);
      var body = el("div", "mo-log-month-body");
      body.id = "mo-log-month-" + key;
      toggle.setAttribute("aria-controls", body.id);
      section.append(header, body);
      list.appendChild(section);

      var panel = {
        key: key,
        section: section,
        header: header,
        toggle: toggle,
        body: body,
        rows: byMonth[key],
        built: false,
      };
      panels.push(panel);
      toggle.addEventListener("click", function () {
        applyLogMonth(panel, !section.classList.contains("is-open"));
      });
    });

    panels.forEach(function (panel) {
      applyLogMonth(panel, Boolean(logMonthOpen[panel.key]));
    });
  }

  function momentEmptyText() {
    if (currentMomentKind === "log") return "还没有开发日志。";
    var filtering = currentMomentFilter !== "all";
    if (filtering) {
      return (
        MOMENT_FILTER_EMPTY_TEXT[currentMomentFilter] ||
        "没有符合条件的动态。"
      );
    }
    return canInteract ? "还没有记录，写第一条吧。" : "还没有动态。";
  }

  function momentRangeHintText() {
    if (currentMomentKind === "log") return "";
    if (!canManageMoments && currentMomentRange !== "all") {
      return (
        "-仅展示" +
        (MOMENT_RANGE_LABELS[currentMomentRange] || "最近") +
        "的动态-"
      );
    }
    return "";
  }

  function renderMomentRows() {
    var list = $("momentList");
    if (!list) return;
    // 先按 kind 分流，再套用「全部 / 分享 / 点赞」的筛选
    var rows = latestMomentRows.filter(function (row) {
      return (row.kind || "post") === currentMomentKind;
    });
    // 开发日志不参与筛选（日志没有分享 / 点赞），也不套展示时间范围。
    // 展示时间范围由后端按管理员设置过滤；管理员自己仍拿到所有动态，
    // 范围外的卡片带 display_hidden 标记，只显示灰色「已隐藏」而不从列表消失。
    if (currentMomentKind !== "log") {
      if (currentMomentFilter !== "all") {
        rows = rows.filter(momentMatchesFilter);
      }
    }
    if (window.ErrorFreshVisibility) window.ErrorFreshVisibility.reset();
    list.innerHTML = "";
    var rangeHint = momentRangeHintText();
    if (!rows.length && !rangeHint) {
      list.appendChild(el("div", "mo-empty", momentEmptyText()));
      return;
    }
    // 日志明细按登录状态渲染：游客只有标题行，登录账号可展开查看正文
    if (currentMomentKind === "log") {
      buildLogList(list, rows);
      refreshIcons();
      updateJumpButton();
      return;
    }
    rows.forEach(function (row) {
      list.appendChild(buildMoment(row));
    });
    if (rangeHint) list.appendChild(el("div", "mo-range-hint", rangeHint));
    refreshIcons();
    updateJumpButton();
    // 从更新日志点「更新动态」跳进来时，把那条卡片高亮起来
    if (window.ErrorFocus) window.ErrorFocus.apply();
  }

  renderPending();
  momentContentInput = $("momentContent");
  momentCharCount = $("momentCharCount");
  momentContentInput.addEventListener("input", updateMomentCharCount);
  momentContentInput.addEventListener("focus", updateMomentCharCount);
  momentContentInput.addEventListener("blur", updateMomentCharCount);
  updateMomentCharCount();
  currentMomentFilter = "all";
  currentMomentRange = "all";
  syncFilterControl();
  syncRangeControl();
  setMomentKind(explicitMomentKind ? initialKindParam : "post", {
    updateUrl: false,
  });
  $("momentShowRegion").checked = false;
  $("momentShowDevice").checked = false;
  bindVisibilityToggle("momentShowRegionBtn", "momentShowRegion", "IP属地");
  bindVisibilityToggle("momentShowDeviceBtn", "momentShowDevice", "设备信息");
  refreshIcons();

  var momentList = $("momentList");
  if (momentList) {
    momentList.addEventListener("contextmenu", function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      if (target.closest(".can-save") || target.closest("input, textarea")) return;
      event.preventDefault();
    });
    momentList.addEventListener("dragstart", function (event) {
      var target = event.target;
      if (target && target.closest && target.closest("img")) {
        event.preventDefault();
      }
    });
    momentList.addEventListener("copy", function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      if (target.closest(".can-save") || target.closest("input, textarea")) return;
      event.preventDefault();
    });
  }

  var imageViewer = $("momentViewer");
  var imageViewerStage = $("momentViewerStage");
  if (imageViewer) {
    imageViewer.addEventListener("click", function (event) {
      // 灯箱：点图片周围的空白（stage / viewer 本身）退出
      if (
        event.target === imageViewer ||
        event.target === imageViewerStage
      ) {
        closeImageViewer();
      }
    });
    imageViewer.addEventListener("contextmenu", function (event) {
      event.preventDefault();
    });
  }
  var imageViewerClose = $("momentViewerClose");
  if (imageViewerClose) {
    imageViewerClose.addEventListener("click", closeImageViewer);
  }
  var imageViewerPrev = $("momentViewerPrev");
  if (imageViewerPrev) {
    imageViewerPrev.addEventListener("click", function () {
      stepViewerImage(-1);
    });
  }
  var imageViewerNext = $("momentViewerNext");
  if (imageViewerNext) {
    imageViewerNext.addEventListener("click", function () {
      stepViewerImage(1);
    });
  }
  // 点菜单以外的地方收起「⋯」菜单
  document.addEventListener("click", function (event) {
    if (event.target && event.target.closest && event.target.closest(".mo-more")) {
      return;
    }
    closeAllMoreMenus();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      closeAllMoreMenus();
      closeImageViewer();
    } else if (event.key === "ArrowLeft" && imageViewer && !imageViewer.hidden) {
      stepViewerImage(-1);
    } else if (event.key === "ArrowRight" && imageViewer && !imageViewer.hidden) {
      stepViewerImage(1);
    }
  });

  api("/api/auth/status").then(function (status) {
    canManageMoments = Boolean(status.admin);
    canInteract = Boolean(status.authenticated);
    viewerLikeName = status.owner
      ? "管理员"
      : String(status.username || status.nickname || "");
    if (!canInteract) {
      // 游客只能看开发日志：强制落在日志栏，并清掉地址栏里可能残留的 ?kind=
      setMomentKind("log", { updateUrl: false });
      removeMomentQueryParams(["kind", "filter", "range"]);
    } else if (!explicitMomentKind) {
      // 管理员和普通账户进入动态页都默认「我的动态」；游客才落在「开发日志」
      setMomentKind("post", { updateUrl: false });
    }
    initMomentKinds();
    var ready = loadMomentDisplayRange().catch(function () {
      applyMomentRange("all");
    });
    if (canManageMoments) {
      // 「全部动态」「全部时间」只对管理员显示；展示时间范围从服务端读取
      setMomentFilter(new URLSearchParams(location.search).get("filter") || "all");
      initMomentFilters();
      initMomentRange();
      removeMomentQueryParams(["range"]);
    } else {
      currentMomentFilter = "all";
      syncFilterControl();
      removeMomentQueryParams(["filter", "range"]);
    }
    applyKindVisibility();
    if (window.ErrorUploadLimits) window.ErrorUploadLimits.apply(applyUploadLimits);
    return ready.then(loadMoments).then(pollMomentNotifications);
  }).catch(function () {
    canManageMoments = false;
    // 登录状态拿不到时按游客处理：只展示开发日志
    setMomentKind("log", { updateUrl: false });
    removeMomentQueryParams(["kind", "filter", "range"]);
    initMomentKinds();
    applyKindVisibility();
    return loadMomentDisplayRange()
      .catch(function () {
        applyMomentRange("all");
      })
      .then(loadMoments);
  });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) pollMomentNotifications();
  });
  window.addEventListener("focus", pollMomentNotifications);
  window.addEventListener("online", pollMomentNotifications);
  setInterval(function () {
    if (!document.hidden) pollMomentNotifications();
  }, 5000);
})();
