(function () {
  "use strict";

  if (window.ErrorLinkify) return;

  // 只吃 ASCII URL 字符，避免把紧跟链接的中文标点和正文一起吞进锚点。
  var URL_RE = /(?:https?:\/\/|www\.)[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+/gi;
  var TRAILING_PUNCTUATION = ".,;:!?。，；：！？、…\"'”’」』】》〉";
  var OPENERS = { ")": "(", "]": "[", "}": "{" };

  function countChar(text, value) {
    var count = 0;
    for (var index = 0; index < text.length; index += 1) {
      if (text.charAt(index) === value) count += 1;
    }
    return count;
  }

  function trimTrailing(raw) {
    var value = String(raw || "");
    while (value.length) {
      var last = value.charAt(value.length - 1);
      if (TRAILING_PUNCTUATION.indexOf(last) >= 0) {
        value = value.slice(0, -1);
        continue;
      }
      if (OPENERS[last]) {
        var opener = OPENERS[last];
        if (countChar(value, opener) < countChar(value, last)) {
          value = value.slice(0, -1);
          continue;
        }
      }
      break;
    }
    return value;
  }

  function previousBlocksLink(text, index) {
    if (index <= 0) return false;
    var previous = text.charAt(index - 1);
    return /[A-Za-z0-9_@./]/.test(previous);
  }

  function httpHref(raw) {
    var value = String(raw || "");
    if (/^www\./i.test(value)) value = "https://" + value;
    try {
      var parsed = new URL(value);
      if (!/^https?:$/i.test(parsed.protocol)) return "";
      if (!parsed.hostname || parsed.hostname === "www") return "";
      return parsed.href;
    } catch (error) {
      return "";
    }
  }

  function createFragment(text) {
    var source = String(text === undefined || text === null ? "" : text);
    var fragment = document.createDocumentFragment();
    var cursor = 0;
    var match;
    URL_RE.lastIndex = 0;
    while ((match = URL_RE.exec(source))) {
      if (previousBlocksLink(source, match.index)) continue;
      var visible = trimTrailing(match[0]);
      if (!visible) continue;
      var href = httpHref(visible);
      if (!href) continue;
      if (match.index > cursor) {
        fragment.appendChild(document.createTextNode(source.slice(cursor, match.index)));
      }
      var link = document.createElement("a");
      link.className = "inline-link";
      link.href = href;
      link.textContent = visible;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      fragment.appendChild(link);
      cursor = match.index + visible.length;
    }
    if (cursor < source.length) {
      fragment.appendChild(document.createTextNode(source.slice(cursor)));
    }
    return fragment;
  }

  function render(element, text) {
    if (!element) return;
    element.textContent = "";
    element.appendChild(createFragment(text));
  }

  window.ErrorLinkify = {
    createFragment: createFragment,
    render: render,
    trimTrailing: trimTrailing,
  };
})();
