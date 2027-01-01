(function () {
  "use strict";

  var params = new URLSearchParams(window.location.search || "");
  if (params.get("embed") === "1") {
    return;
  }

  var state = {
    activeDevice: window.ERRORJIANG_PLAYER_ACTIVE || "home",
    configured: Boolean(window.ERRORJIANG_PLAYER_CONFIGURED),
    editDevice: window.ERRORJIANG_PLAYER_ACTIVE || "home",
    devices: {
      home: { key: "home", label: "家里旧手机", url: "", username: "", has_password: false, configured: false },
      mobile: { key: "mobile", label: "随身主力机", url: "", username: "", has_password: false, configured: false }
    }
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function clearAonsokuCachedAuth() {
    try {
      localStorage.removeItem("app_store");
      localStorage.setItem("i18nextLng", "zh-Hans");
    } catch (e) {}
  }

  function fetchConfig() {
    return fetch("/api/player/config", { credentials: "same-origin" })
      .then(function (res) {
        if (!res.ok) throw new Error("读取配置失败");
        return res.json();
      })
      .then(function (data) {
        if (data && data.devices) {
          state.activeDevice = data.active_device || "home";
          state.configured = Boolean(data.configured);
          state.devices = data.devices;
        }
        return state;
      });
  }

  function buildUI() {
    var dock = el("div", "ej-player-dock");
    dock.id = "ejPlayerDock";

    var items = el("div", "ej-dock-items");

    var backLink = el("a", "ej-dock-link", "← Error酱");
    backLink.href = "/";
    backLink.title = "返回 Error酱 首页";

    var homeBtn = el("button", "ej-dock-btn");
    homeBtn.type = "button";
    homeBtn.dataset.device = "home";

    var mobileBtn = el("button", "ej-dock-btn");
    mobileBtn.type = "button";
    mobileBtn.dataset.device = "mobile";

    var configBtn = el("button", "ej-dock-btn", "⚙ 手机连接");
    configBtn.type = "button";

    items.appendChild(backLink);
    items.appendChild(homeBtn);
    items.appendChild(mobileBtn);
    items.appendChild(configBtn);

    var toggleBtn = el("button", "ej-dock-btn ej-dock-toggle", "－");
    toggleBtn.type = "button";
    toggleBtn.title = "折叠 / 展开快捷栏";

    dock.appendChild(items);
    dock.appendChild(toggleBtn);
    document.body.appendChild(dock);

    // Setup modal
    var backdrop = el("div", "ej-modal-backdrop");
    backdrop.id = "ejPlayerModal";
    backdrop.hidden = true;

    var modal = el("div", "ej-modal");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "连接手机 Homedroid 音乐服务");

    var head = el("div", "ej-modal-head");
    var title = el("h2", "ej-modal-title", "连接手机 Homedroid（Navidrome）");
    var closeBtn = el("button", "ej-modal-close", "×");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "关闭");
    head.appendChild(title);
    head.appendChild(closeBtn);

    var guide = el("div", "ej-guide-box");
    guide.innerHTML =
      "<strong>一次配置，以后登录 Error酱 自动直连播歌（不用再配 Cloudflare / 不用在网吧输密码）：</strong>" +
      "<ol>" +
      "<li>手机安装 <b>Homedroid</b>，在 Modules 里启用 <b>Navidrome（4533）</b> 和 <b>Tailscale</b>；</li>" +
      "<li>Error酱 服务器安装 Tailscale 登录同一账号，把手机 Tailscale IP（如 <code>http://100.64.0.10:4533</code>）填在下方；</li>" +
      "<li>点击「测试连接」通过后保存，后续在任意电脑浏览器打开本页即可自动听歌，并可一键切换旧手机/主力机。</li>" +
      "</ol>";

    var tabs = el("div", "ej-tabs");
    var tabHome = el("button", "ej-tab", "家里旧手机");
    tabHome.type = "button";
    tabHome.dataset.tab = "home";
    var tabMobile = el("button", "ej-tab", "随身主力机（可选）");
    tabMobile.type = "button";
    tabMobile.dataset.tab = "mobile";
    tabs.appendChild(tabHome);
    tabs.appendChild(tabMobile);

    var form = el("form");
    form.autocomplete = "off";

    var urlField = el("label", "ej-field");
    urlField.appendChild(el("span", "", "手机 Navidrome 地址（Tailscale IP 或局域网 IP）"));
    var urlInput = document.createElement("input");
    urlInput.type = "text";
    urlInput.placeholder = "例如 http://100.64.0.10:4533";
    urlField.appendChild(urlInput);
    urlField.appendChild(el("small", "", "支持 http:// 或 https://，默认端口为 4533；由 Error酱 服务器直接代理，密码不会下发到浏览器。"));

    var userField = el("label", "ej-field");
    userField.appendChild(el("span", "", "Navidrome 用户名"));
    var userInput = document.createElement("input");
    userInput.type = "text";
    userInput.placeholder = "你在手机 Navidrome 里创建的用户名";
    userField.appendChild(userInput);

    var passField = el("label", "ej-field");
    passField.appendChild(el("span", "", "Navidrome 密码"));
    var passInput = document.createElement("input");
    passInput.type = "password";
    passInput.placeholder = "输入密码（修改地址时可留空保持原密码）";
    passField.appendChild(passInput);

    var statusMsg = el("div", "ej-status-msg");

    var actions = el("div", "ej-modal-actions");
    var leftGroup = el("div", "ej-action-group");
    var testBtn = el("button", "ej-btn", "测试连接");
    testBtn.type = "button";
    leftGroup.appendChild(testBtn);

    var rightGroup = el("div", "ej-action-group");
    var cancelBtn = el("button", "ej-btn", "取消");
    cancelBtn.type = "button";
    var saveBtn = el("button", "ej-btn ej-btn-primary", "保存并自动连接");
    saveBtn.type = "submit";
    rightGroup.appendChild(cancelBtn);
    rightGroup.appendChild(saveBtn);

    actions.appendChild(leftGroup);
    actions.appendChild(rightGroup);

    form.appendChild(urlField);
    form.appendChild(userField);
    form.appendChild(passField);
    form.appendChild(statusMsg);
    form.appendChild(actions);

    modal.appendChild(head);
    modal.appendChild(guide);
    modal.appendChild(tabs);
    modal.appendChild(form);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    function setStatus(text, kind) {
      statusMsg.textContent = text || "";
      statusMsg.className = "ej-status-msg" + (kind === "ok" ? " is-ok" : kind === "err" ? " is-err" : "");
    }

    function renderDock() {
      [homeBtn, mobileBtn].forEach(function (btn) {
        var key = btn.dataset.device;
        var dev = state.devices[key] || { label: key === "home" ? "家里旧手机" : "随身主力机", configured: false };
        btn.innerHTML = "";
        var dot = el("span", "ej-dock-dot");
        btn.appendChild(dot);
        btn.appendChild(document.createTextNode(dev.label));
        btn.classList.toggle("is-active", state.configured && state.activeDevice === key);
        btn.classList.toggle("is-unconfigured", !dev.configured);
        btn.title = dev.configured
          ? ("切换到「" + dev.label + "」(" + dev.url + ")")
          : ("尚未配置「" + dev.label + "」，点击去配置");
      });
    }

    function loadTabForm(key) {
      state.editDevice = key;
      tabHome.classList.toggle("is-selected", key === "home");
      tabMobile.classList.toggle("is-selected", key === "mobile");
      var dev = state.devices[key] || {};
      urlInput.value = dev.url || "";
      userInput.value = dev.username || "";
      passInput.value = "";
      passInput.placeholder = dev.has_password
        ? "已保存密码（留空则保持原密码不变）"
        : "输入 Navidrome 密码";
      setStatus("", "");
    }

    function openModal(deviceKey) {
      loadTabForm(deviceKey || state.activeDevice || "home");
      backdrop.hidden = false;
    }

    function closeModal() {
      backdrop.hidden = true;
    }

    function switchDevice(key) {
      var dev = state.devices[key];
      if (!dev || !dev.configured) {
        openModal(key);
        return;
      }
      if (state.activeDevice === key && state.configured) {
        return;
      }
      fetch("/api/player/config", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active_device: key })
      })
        .then(function (res) {
          if (!res.ok) throw new Error("切换失败");
          return res.json();
        })
        .then(function () {
          clearAonsokuCachedAuth();
          window.location.href = "/player/";
        })
        .catch(function () {
          openModal(key);
        });
    }

    homeBtn.addEventListener("click", function () { switchDevice("home"); });
    mobileBtn.addEventListener("click", function () { switchDevice("mobile"); });
    configBtn.addEventListener("click", function () { openModal(state.activeDevice || "home"); });
    closeBtn.addEventListener("click", closeModal);
    cancelBtn.addEventListener("click", closeModal);
    backdrop.addEventListener("click", function (ev) {
      if (ev.target === backdrop) closeModal();
    });

    toggleBtn.addEventListener("click", function () {
      var collapsed = dock.classList.toggle("is-collapsed");
      toggleBtn.textContent = collapsed ? "🎵" : "－";
    });

    tabHome.addEventListener("click", function () { loadTabForm("home"); });
    tabMobile.addEventListener("click", function () { loadTabForm("mobile"); });

    testBtn.addEventListener("click", function () {
      testBtn.disabled = true;
      setStatus("正在从 Error酱 服务器探测手机 Navidrome...", "");
      fetch("/api/player/test", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device: state.editDevice,
          url: urlInput.value.trim(),
          username: userInput.value.trim(),
          password: passInput.value
        })
      })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          setStatus(data.message || (data.ok ? "连接成功" : "连接失败"), data.ok ? "ok" : "err");
        })
        .catch(function (err) {
          setStatus("测试请求异常：" + err.message, "err");
        })
        .finally(function () {
          testBtn.disabled = false;
        });
    });

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var key = state.editDevice;
      var payload = {
        active_device: key,
        devices: {}
      };
      payload.devices[key] = {
        url: urlInput.value.trim(),
        username: userInput.value.trim(),
        password: passInput.value
      };
      saveBtn.disabled = true;
      setStatus("正在保存到 Error酱 服务器...", "");
      fetch("/api/player/config", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) throw new Error(body.error || "保存失败");
            return body;
          });
        })
        .then(function (data) {
          state.activeDevice = data.active_device || key;
          state.configured = Boolean(data.configured);
          state.devices = data.devices || state.devices;
          renderDock();
          clearAonsokuCachedAuth();
          setStatus("保存成功，正在自动进入中文播放器...", "ok");
          window.setTimeout(function () {
            window.location.href = "/player/";
          }, 350);
        })
        .catch(function (err) {
          setStatus(err.message || "保存失败", "err");
          saveBtn.disabled = false;
        });
    });

    fetchConfig()
      .then(function () {
        renderDock();
        if (!state.configured) {
          openModal("home");
        }
      })
      .catch(function () {
        renderDock();
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", buildUI, { once: true });
  } else {
    buildUI();
  }
})();
