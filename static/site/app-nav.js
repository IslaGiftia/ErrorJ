/*
 * 共享应用栏的模块切换菜单：点击别处或按 Esc 收起。
 * 只处理 details 的开合，不接管模块链接的跳转。
 */
(function () {
  "use strict";

  var switches = Array.prototype.slice.call(
    document.querySelectorAll("details.ea-module-switch")
  );
  if (!switches.length) return;

  document.addEventListener("click", function (event) {
    switches.forEach(function (item) {
      if (item.open && !item.contains(event.target)) item.open = false;
    });
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    switches.forEach(function (item) {
      if (!item.open) return;
      item.open = false;
      var summary = item.querySelector("summary");
      if (summary) summary.focus();
    });
  });

  switches.forEach(function (item) {
    item.addEventListener("toggle", function () {
      if (!item.open) return;
      switches.forEach(function (other) {
        if (other !== item) other.open = false;
      });
    });
  });
})();
