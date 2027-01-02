/*
 * 起始页：时钟、四引擎搜索、最近搜索、每日一句、玻璃 Dock、7×3 捷径卡片、云同步与壁纸偏好。
 * 版式对齐青柠起始页；登录账号的新增/修改自动保存到服务器，换设备可点击全屏捷径「同步」拉取或再次点击清除本机；
 * 游客、壁纸和搜索历史仅保存在本机。内置壁纸 URL 由 /api/start/wallpaper 从 Bing 每日图取回。
 */
(function () {
  "use strict";

  var ENGINE_KEY = "errorStartEngine";
  var SHORTCUTS_KEY = "errorStartShortcutsV2";
  var CLOUD_SYNC_KEY_PREFIX = "errorStartCloudSyncV1:";
  var HISTORY_KEY = "errorStartHistoryV1";
  var THEME_KEY = "errorStartTheme";
  var WALLPAPER_KEY = "errorStartWallpaper";
  var CUSTOM_WALLPAPER_KEY = "errorStartCustomWallpaper";
  var DAILY_WALLPAPER_KEY = "errorStartDailyWallpaper";
  var DAILY_WALLPAPER_PICK_KEY = "errorStartDailyWallpaperPick";
  var FOOTER_HIDDEN_KEY = "errorStartFooterHidden";
  var HISTORY_LIMIT = 8;
  var SUGGEST_LIMIT = 8;
  var CUSTOM_LIMIT = 16;
  var DOCK_LIMIT = 24;
  var SHORTCUT_SORT_DELAY = 150;
  var FALLBACK_ICON = "tabler-world";
  var TABLER_ICON_PREFIX = "tabler-";

  var ENGINES = [
    {
      id: "baidu",
      name: "百度",
      url: "https://www.baidu.com/s?wd=",
      icon:
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><ellipse cx="6.2" cy="10.2" rx="2.05" ry="2.75" transform="rotate(-18 6.2 10.2)"/><ellipse cx="10.1" cy="6.6" rx="2.05" ry="2.8" transform="rotate(-7 10.1 6.6)"/><ellipse cx="14.5" cy="6.7" rx="2.05" ry="2.8" transform="rotate(8 14.5 6.7)"/><ellipse cx="18.1" cy="10.5" rx="2.05" ry="2.75" transform="rotate(18 18.1 10.5)"/><path d="M12.1 11.2c-3.15 0-5.85 2.45-6.05 5.3-.18 2.42 1.68 4.1 4.05 4.1 1.02 0 1.65-.32 2.15-.32s1.12.32 2.12.32c2.38 0 4.22-1.72 4.03-4.15-.22-2.82-3.12-5.25-6.3-5.25Z"/></svg>'
    },
    {
      id: "bing",
      name: "必应",
      url: "https://www.bing.com/search?q=",
      icon:
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M5.4 3.2 9.2 4.55v11.65l5.45-3.15-2.65-1.25-1.65-4.1 8.45 2.95v4.3L9.2 20.8 5.4 18.65V3.2Z"/></svg>'
    },
    {
      id: "google",
      name: "谷歌",
      url: "https://www.google.com/search?q=",
      icon:
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12.24 10.28v3.62h5.12c-.22 1.18-.88 2.18-1.88 2.84l3.04 2.36c1.77-1.64 2.8-4.05 2.8-6.92 0-.66-.06-1.3-.18-1.9H12.24Z"/><path d="M12.24 21.5c2.56 0 4.72-.85 6.29-2.3l-3.04-2.36c-.85.57-1.93.92-3.25.92-2.5 0-4.62-1.69-5.38-3.96l-3.14 2.43C5.28 19.35 8.51 21.5 12.24 21.5Z"/><path d="M6.86 13.8a5.65 5.65 0 0 1 0-3.6L3.72 7.77a9.48 9.48 0 0 0 0 8.46l3.14-2.43Z"/><path d="M12.24 6.24c1.4 0 2.65.48 3.64 1.42l2.73-2.73C16.95 3.38 14.8 2.5 12.24 2.5 8.51 2.5 5.28 4.65 3.72 7.77l3.14 2.43c.76-2.27 2.88-3.96 5.38-3.96Z"/></svg>'
    },
    {
      id: "yandex",
      name: "Yandex",
      url: "https://yandex.com/search/?text=",
      icon:
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M14.35 3.2h2.35l-4.25 10.05V20.8h-2.1v-7.55L6.1 3.2h2.4l3.1 7.75L14.35 3.2Z"/></svg>'
    }
  ];

  var SHORTCUT_ICONS = {
    home: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.4 3.4 10.5a1 1 0 0 0 .64 1.77H5v7.23a1 1 0 0 0 1 1h4v-4.8h4v4.8h4a1 1 0 0 0 1-1v-7.23h.96a1 1 0 0 0 .64-1.77z" fill="#ff7288"/><path d="M9.8 20.5v-4.8h4.4v4.8" fill="#ffe4e9"/></svg>',
    github: '<svg class="ls-flat-icon ls-flat-github" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>',
    moon: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.4 15.2A8.6 8.6 0 0 1 8.8 3.6a8.6 8.6 0 1 0 11.6 11.6Z" fill="#fbbf24"/><circle cx="17.8" cy="6.3" r="1" fill="#fde68a"/></svg>',
    sun: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.2" fill="#fbbf24"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" fill="none" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round"/></svg>',
    music: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 18V4.8l11-2v13.4" fill="none" stroke="#fb7185" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.3" cy="18" r="3.2" fill="#fb7185"/><circle cx="17.3" cy="16.2" r="3.2" fill="#fb7185"/></svg>',
    image: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4.5" width="18" height="15" rx="3.2" fill="#60a5fa"/><circle cx="8.5" cy="9.5" r="1.7" fill="#eff6ff"/><path d="m4.8 17.5 4.8-4.9 3.3 3 2.5-2.2 4.1 4.3z" fill="#dbeafe"/></svg>',
    tv: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 2.8 10.6 5.7M16 2.8l-2.6 2.9" fill="none" stroke="#fb7299" stroke-width="2.2" stroke-linecap="round"/><rect x="3.2" y="5.8" width="17.6" height="13.2" rx="4" fill="#fb7299"/><rect x="7.3" y="10" width="2.2" height="3.7" rx="1.1" fill="#fff"/><rect x="14.5" y="10" width="2.2" height="3.7" rx="1.1" fill="#fff"/><path d="M10.5 15.1h3" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>',
    link: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.6 14.4a4.2 4.2 0 0 0 5.9 0l2.3-2.3a4.2 4.2 0 1 0-5.9-5.9l-1.1 1.1M14.4 9.6a4.2 4.2 0 0 0-5.9 0l-2.3 2.3a4.2 4.2 0 1 0 5.9 5.9l1.1-1.1" fill="none" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"/></svg>',
    star: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" fill="#fbbf24"/></svg>',
    folder: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h4.6l2 2h7A2.2 2.2 0 0 1 21 9.2v7.6a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 16.8z" fill="#f59e0b"/><path d="M3.4 9.3h17.2" stroke="#fde68a" stroke-width="1.3"/></svg>',
    mail: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="14" rx="3" fill="#60a5fa"/><path d="m4.5 7.6 7.5 5.7 7.5-5.7" fill="none" stroke="#eff6ff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chat: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 6.2A2.2 2.2 0 0 1 6.2 4h11.6A2.2 2.2 0 0 1 20 6.2v7.6a2.2 2.2 0 0 1-2.2 2.2H11l-4.8 3.4V16H6.2A2.2 2.2 0 0 1 4 13.8z" fill="#34d399"/><circle cx="8.2" cy="10" r="1.2" fill="#ecfdf5"/><circle cx="12" cy="10" r="1.2" fill="#ecfdf5"/><circle cx="15.8" cy="10" r="1.2" fill="#ecfdf5"/></svg>',
    play: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="17" height="17" rx="4.2" fill="#a78bfa"/><path d="m10 8.1 6 3.9-6 3.9z" fill="#fff"/></svg>',
    code: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 7.8-4.2 4.2L9 16.2M15 7.8l4.2 4.2L15 16.2M13.2 5.6l-2.4 12.8" fill="none" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    sync: '<svg class="ls-flat-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 12a8 8 0 0 0-13.66-5.66L4 8.7M4 4v4.7h4.7M4 12a8 8 0 0 0 13.66 5.66L20 15.3M20 20v-4.7h-4.7" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  var ICON_LIBRARY = Array.isArray(window.ErrorStartIconLibrary)
    ? window.ErrorStartIconLibrary.filter(function (item) {
        return item && typeof item.id === "string" && typeof item.svg === "string";
      })
    : [];
  var CUSTOM_ICON_KEYS = [];
  ICON_LIBRARY.forEach(function (item) {
    var key = TABLER_ICON_PREFIX + item.id;
    CUSTOM_ICON_KEYS.push(key);
    SHORTCUT_ICONS[key] = item.svg;
  });

  var BUILTIN_SHORTCUTS = [
    {
      id: "errorjiang",
      custom: false,
      action: "link",
      name: "Error酱",
      url: "/",
      icon: "home"
    },
    {
      id: "theme",
      custom: false,
      action: "theme",
      name: "主题",
      icon: "moon"
    },
    {
      id: "wallpaper",
      custom: false,
      action: "wallpaper",
      name: "壁纸",
      icon: "image"
    }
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
  var historyTitle = document.getElementById("spHistoryTitle");
  var historyList = document.getElementById("spHistoryList");
  var historyClear = document.getElementById("spHistoryClear");
  var timeEl = document.getElementById("spTime");
  var quote = document.getElementById("spQuote");
  var quoteText = document.getElementById("spQuoteText");
  var quoteSource = document.getElementById("spQuoteSource");
  var quoteNext = document.getElementById("spQuoteNext");
  var dock = document.getElementById("spDock");
  var grid = document.getElementById("spGrid");
  var shortcutBoard = document.getElementById("spShortcutBoard");
  var overlay = document.getElementById("spPanelBackdrop");
  var shortcutGrid = document.getElementById("spShortcutGrid");
  var form = document.getElementById("spLinkForm");
  var iconInput = document.getElementById("spLinkIcon");
  var iconPreview = document.getElementById("spIconPreview");
  var iconUseFavicon = document.getElementById("spIconUseFavicon");
  var iconOpenLibrary = document.getElementById("spIconOpenLibrary");
  var iconLibrary = document.getElementById("spIconLibrary");
  var iconLibraryGrid = document.getElementById("spIconLibraryGrid");
  var nameInput = document.getElementById("spLinkName");
  var urlInput = document.getElementById("spLinkUrl");
  var errorEl = document.getElementById("spLinkError");
  var cancelBtn = document.getElementById("spLinkCancel");
  var saveBtn = document.getElementById("spLinkSave");
  var shortcutContext = document.getElementById("spShortcutContext");
  var shortcutEditButton = document.getElementById("spShortcutEdit");
  var wallpaperPanel = document.getElementById("spWallpaperPanel");
  var wallpaperClose = document.getElementById("spWallpaperClose");
  var wallpaperGrid = document.getElementById("spWallpaperGrid");
  var wallpaperCustom = document.getElementById("spWallpaperCustom");
  var wallpaperFile = document.getElementById("spWallpaperFile");
  var wallpaper = document.getElementById("spWallpaper");
  var wallpaperCredit = document.getElementById("spWallpaperCredit");
  var wallpaperDaily = document.getElementById("spWallpaperDaily");
  var wallpaperCurrent = document.getElementById("spWallpaperCurrent");
  var footer = document.getElementById("spFooter");
  var footerClose = document.getElementById("spFooterClose");
  var toast = document.getElementById("spToast");
  var allShortcutsBtn = document.getElementById("spAllShortcuts");
  var activePanel = null;
  var keyboardMode = false;
  var skipHistoryOnFocus = false;

  var access = {
    ready: false,
    enabled: false,
    authenticated: false,
    userId: null,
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
    shortcuts: [],
    customShortcuts: [],
    shortcutOrder: [],
    identityScope: null,
    shortcutsReady: false,
    cloudSynced: false,
    cloudSyncBusy: false,
    history: [],
    suggestions: [],
    suggestTimer: null,
    suggestSeq: 0,
    suggestCache: {},
    wallpapers: [],
    wallpaperIndex: 0,
    wallpaperMode: "builtin",
    wallpaperDaily: false,
    wallpaperDateKey: "",
    dailyOffset: 0,
    customWallpaper: "",
    quoteIndex: 0,
    menuTimer: null,
    historyTimer: null,
    panelTimer: null,
    editingShortcutId: null,
    formIconMode: "favicon",
    formLibraryIcon: FALLBACK_ICON,
    formFavicon: "",
    formFaviconUrl: "",
    formFaviconLoading: false,
    formIconSeq: 0,
    formIconTimer: null,
    iconLibraryOpen: false,
    contextShortcutId: null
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

  function scopeForAccess(source) {
    if (!source.enabled || !source.authenticated) return "guest";
    if (source.owner) return "owner";
    var id =
      source.userId != null
        ? String(source.userId)
        : String(source.username || "unknown");
    return (source.admin ? "admin:" : "member:") + id;
  }

  function currentIdentityScope() {
    return scopeForAccess(access);
  }

  function isServerShortcutScope() {
    return Boolean(
      state.identityScope &&
        state.identityScope !== "guest" &&
        access.enabled &&
        access.authenticated
    );
  }

  function historyStorageKey() {
    return HISTORY_KEY + ":" + (state.identityScope || "guest");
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

  function normalizeCustomIcon(value) {
    var raw = String(value || "").trim();
    if (CUSTOM_ICON_KEYS.indexOf(raw) >= 0) return raw;
    var legacy = {
      globe: FALLBACK_ICON,
      "🌐": FALLBACK_ICON,
      link: "link",
      "🔗": "link",
      star: "star",
      "⭐": "star",
      folder: "folder",
      "📁": "folder",
      mail: "mail",
      "✉️": "mail",
      chat: "chat",
      "💬": "chat",
      play: "play",
      "▶️": "play",
      code: "code",
      "💻": "code"
    };
    return legacy[raw] || FALLBACK_ICON;
  }

  function sanitizeLink(item) {
    if (!item || typeof item !== "object") return null;
    var name = String(item.name || "").trim().slice(0, 24);
    var url = normalizeLink(item.url);
    if (!name || !url) return null;
    var icon = normalizeCustomIcon(item.icon);
    return { name: name, url: url, icon: icon };
  }

  function sanitizeCustomShortcut(item) {
    var link = sanitizeLink(item);
    if (!link || !item) return null;
    var id = String(item.id || "").trim();
    if (!/^custom-[a-z0-9-]{1,48}$/.test(id)) return null;
    var useFavicon = Boolean(item.useFavicon);
    var favicon = "";
    if (
      useFavicon &&
      typeof item.favicon === "string" &&
      ((item.favicon.indexOf("data:image/") === 0 &&
        item.favicon.length <= 300000) ||
        item.favicon === "/static/site/error-chan-favicon.png")
    ) {
      favicon = item.favicon;
    }
    return {
      id: id,
      custom: true,
      action: "link",
      name: link.name,
      url: link.url,
      icon: link.icon,
      useFavicon: useFavicon,
      favicon: favicon
    };
  }

  function sanitizeCustomShortcuts(list) {
    if (!Array.isArray(list)) return [];
    var shortcuts = [];
    var seen = {};
    list.slice(0, CUSTOM_LIMIT).forEach(function (item) {
      var shortcut = sanitizeCustomShortcut(item);
      if (!shortcut || seen[shortcut.id]) return;
      seen[shortcut.id] = true;
      shortcuts.push(shortcut);
    });
    return shortcuts;
  }

  function copyShortcut(item) {
    var copy = {};
    for (var key in item) {
      if (Object.prototype.hasOwnProperty.call(item, key)) copy[key] = item[key];
    }
    return copy;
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

  function cloneBuiltinShortcuts() {
    return BUILTIN_SHORTCUTS.map(copyShortcut);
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

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark"
      ? "dark"
      : "light";
  }

  function linkThemeLabel() {
    return currentTheme() === "light" ? "深色主题" : "浅色主题";
  }

  function linkThemeIcon() {
    return currentTheme() === "light" ? "moon" : "sun";
  }

  function applyTheme(pref) {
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
    refreshThemeShortcut();
  }

  function toggleTheme() {
    applyTheme(currentTheme() === "dark" ? "light" : "dark");
  }

  function refreshThemeShortcut() {
    var label = linkThemeLabel();
    var icon = linkThemeIcon();
    Array.prototype.forEach.call(
      document.querySelectorAll('[data-shortcut-id="theme"]'),
      function (item) {
        item.setAttribute("data-label", label);
        item.setAttribute("aria-label", label);
        item.title = label;
        var control = item.classList.contains("ls-tile")
          ? item
          : item.querySelector(".ls-shortcut-card");
        if (control) {
          control.setAttribute("data-label", label);
          control.setAttribute("aria-label", label);
          control.title = label;
        }
        var iconNode = item.classList.contains("ls-tile")
          ? item.querySelector(".ls-tile-emoji")
          : item.querySelector(".ls-shortcut-icon");
        if (iconNode) iconNode.innerHTML = SHORTCUT_ICONS[icon];
        var nameNode = item.querySelector(".ls-shortcut-name");
        if (nameNode) nameNode.textContent = label;
      }
    );
  }

  window.addEventListener("storage", function (event) {
    if (event.key === THEME_KEY) applyTheme(event.newValue || "auto");
  });

  if (window.matchMedia) {
    var themeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    var onSystemThemeChange = function () {
      if (themePref() === "auto") applyTheme("auto");
    };
    if (themeQuery.addEventListener) themeQuery.addEventListener("change", onSystemThemeChange);
    else if (themeQuery.addListener) themeQuery.addListener(onSystemThemeChange);
  }

  /* ---------- 备案号隐藏 ---------- */

  function applyFooterHidden(hidden) {
    if (hidden) document.documentElement.setAttribute("data-footer-hidden", "1");
    else document.documentElement.removeAttribute("data-footer-hidden");
  }

  function footerIsHidden() {
    return document.documentElement.getAttribute("data-footer-hidden") === "1";
  }

  function setFooterHidden(hidden) {
    applyFooterHidden(hidden);
    writeText(FOOTER_HIDDEN_KEY, hidden ? "1" : "0");
  }

  footerClose.addEventListener("click", function () {
    setFooterHidden(true);
  });

  /* ---------- 页面权限 ---------- */

  function pageRuleFor(path) {
    if (!path) return null;
    if (path === "/" || path === "/index.html" || path === "/start") return null;
    if (path === "/login" || path === "/register") {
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
    if (!link.closest("#spDock") && !link.closest("#spShortcutGrid")) return;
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
    return fetch("/api/auth/status", {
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
        var previousScope = state.identityScope;
        access.enabled = Boolean(status.enabled);
        access.authenticated = Boolean(status.authenticated);
        access.userId =
          status.user_id === null || status.user_id === undefined
            ? null
            : Number(status.user_id);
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
        var nextScope = currentIdentityScope();
        if (nextScope !== previousScope) {
          state.identityScope = nextScope;
          if (previousScope !== null) {
            closeShortcutForm();
            if (isShortcutBoardOpen()) closeShortcutBoard();
          }
          loadIdentityData();
        }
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
    ENGINES.forEach(function (engine) {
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
      badge.setAttribute("aria-hidden", "true");
      badge.innerHTML = engine.icon;

      var name = document.createElement("span");
      name.className = "ls-engine-name";
      name.textContent = engine.name;

      option.append(badge, name);
      engineMenu.append(option);
    });
  }

  function setEngine(id) {
    state.engine = engineById(id).id;
    var engine = engineById(state.engine);
    engineName.innerHTML = engine.icon;
    engineBtn.setAttribute("aria-label", "搜索引擎：" + engine.name);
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
    var wasHidden = menu.hidden;
    menu.hidden = false;
    if (wasHidden) void menu.offsetHeight;
    menu.classList.add("is-open");
  }

  function hideMenu(menu, timerName) {
    if (menu.hidden) return;
    menu.classList.remove("is-open");
    state[timerName] = window.setTimeout(function () {
      menu.hidden = true;
      state[timerName] = null;
    }, 110);
  }

  function openEngineMenu(focusOption) {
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

  function closeEngineMenu(focusButton, keepSearching) {
    if (engineMenu.hidden) return;
    hideMenu(engineMenu, "menuTimer");
    engineBtn.setAttribute("aria-expanded", "false");
    if (focusButton) engineBtn.focus({ preventScroll: true });
    if (keepSearching) {
      setSearching(true);
      return;
    }
    window.setTimeout(function () {
      if (
        !searchForm.contains(document.activeElement) &&
        historyMenu.hidden &&
        !isAnyPanelOpen()
      ) {
        setSearching(false);
      }
    }, 0);
  }

  engineBtn.addEventListener("click", function (event) {
    event.stopPropagation();
    if (engineMenu.hidden) {
      openEngineMenu(false);
    } else {
      closeEngineMenu(false, true);
      input.focus({ preventScroll: true });
    }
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
    event.stopPropagation();
    setEngine(option.getAttribute("data-engine"));
    closeEngineMenu(false, true);
    setSearching(true);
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

  function loadHistoryForIdentity() {
    var scope = state.identityScope || "guest";
    var key = HISTORY_KEY + ":" + scope;
    var stored = readJSON(key, null);
    if (stored === null && scope === "guest") {
      var legacy = readJSON(HISTORY_KEY, null);
      if (Array.isArray(legacy)) {
        stored = legacy;
        writeJSON(key, sanitizeHistory(legacy));
      }
    }
    state.history = sanitizeHistory(stored || []);
    hideHistory();
    renderHistory();
  }

  function rememberSearch(query) {
    state.history = [query]
      .concat(
        state.history.filter(function (item) {
          return item !== query;
        })
      )
      .slice(0, HISTORY_LIMIT);
    writeJSON(historyStorageKey(), state.history);
    renderHistory();
  }

  function runSearch() {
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
    window.open(url, "_blank", "noopener");
    input.value = "";
    resetSuggestions();
    state.suggestions = [];
    updateSubmitLabel();
    hideHistory();
    closeEngineMenu(false);
    if (document.activeElement === input) input.blur();
    setSearching(false);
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
    updateSubmitLabel();
    var value = input.value.trim();
    if (!value) {
      resetSuggestions();
      state.suggestions = [];
      if (document.activeElement === input) showHistory();
      else hideHistory();
      return;
    }
    if (looksLikeUrl(value)) {
      resetSuggestions();
      state.suggestions = [];
      hideHistory();
      return;
    }
    state.suggestions = [];
    requestSuggestions(value, false);
  });

  input.addEventListener("focus", function () {
    setSearching(true);
    if (skipHistoryOnFocus) {
      skipHistoryOnFocus = false;
      return;
    }
    if (input.value.trim()) requestSuggestions(input.value, true);
    else showHistory();
  });

  input.addEventListener("blur", function () {
    window.setTimeout(function () {
      var active = document.activeElement;
      if (searchForm.contains(active)) return;
      if (active && active.closest && active.closest(".ls-quote-next")) return;
      if (isAnyPanelOpen()) return;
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

  searchForm.addEventListener("pointerdown", function (event) {
    if (event.button !== undefined && event.button !== 0) return;
    var wasSearching = body.classList.contains("is-searching");
    setSearching(true);
    if (
      !engineMenu.hidden &&
      !engineMenu.contains(event.target) &&
      !engineBtn.contains(event.target)
    ) {
      closeEngineMenu(false, true);
    }
    if (!wasSearching && event.target !== input) {
      input.focus({ preventScroll: true });
    }
  });

  searchForm.addEventListener("click", function (event) {
    if (event.target.closest("button")) return;
    if (event.target === input) return;
    setSearching(true);
    input.focus({ preventScroll: true });
  });

  document.addEventListener(
    "pointerdown",
    function (event) {
      if (isAnyPanelOpen()) return;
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
        !isAnyPanelOpen() &&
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
    resetSuggestions();
    state.suggestions = [];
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

  /* ---------- 最近搜索与搜索联想 ---------- */

  function searchMenuIcon(kind) {
    var icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("fill", "none");
    icon.setAttribute("stroke", "currentColor");
    icon.setAttribute("stroke-width", "2");
    icon.setAttribute("stroke-linecap", "round");
    icon.setAttribute("stroke-linejoin", "round");
    icon.setAttribute("aria-hidden", "true");
    if (kind === "history") {
      var circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", "12");
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "9");
      var hand = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hand.setAttribute("d", "M12 7v5l3 2");
      icon.append(circle, hand);
    } else {
      var lens = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      lens.setAttribute("cx", "11");
      lens.setAttribute("cy", "11");
      lens.setAttribute("r", "7");
      var handle = document.createElementNS("http://www.w3.org/2000/svg", "path");
      handle.setAttribute("d", "m20 20-4.3-4.3");
      icon.append(lens, handle);
    }
    return icon;
  }

  function searchMenuItem(query, suggestion) {
    var item = document.createElement("button");
    item.type = "button";
    item.className = "ls-history-item" + (suggestion ? " is-suggestion" : "");
    item.title = (suggestion ? "搜索联想：" : "搜索：") + query;
    var text = document.createElement("span");
    text.textContent = query;
    item.append(searchMenuIcon(suggestion ? "suggestion" : "history"), text);
    item.addEventListener("click", function () {
      input.value = query;
      state.suggestions = [];
      hideHistory();
      runSearch(false);
    });
    return item;
  }

  function renderHistory() {
    historyTitle.textContent = "最近搜索";
    historyClear.hidden = false;
    historyMenu.classList.remove("is-suggestions");
    historyList.textContent = "";
    state.history.forEach(function (query) {
      historyList.append(searchMenuItem(query, false));
    });
  }

  function renderSuggestions() {
    historyTitle.textContent = "搜索联想";
    historyClear.hidden = true;
    historyMenu.classList.add("is-suggestions");
    historyList.textContent = "";
    state.suggestions.forEach(function (query) {
      historyList.append(searchMenuItem(query, true));
    });
  }

  function showHistory() {
    if (!state.history.length) return;
    renderHistory();
    showMenu(historyMenu, "historyTimer");
  }

  function showSuggestions() {
    if (!state.suggestions.length || !input.value.trim()) return;
    renderSuggestions();
    showMenu(historyMenu, "historyTimer");
  }

  function resetSuggestions() {
    state.suggestSeq += 1;
    if (state.suggestTimer) {
      clearTimeout(state.suggestTimer);
      state.suggestTimer = null;
    }
  }

  function requestSuggestions(rawValue, immediate) {
    var value = String(rawValue || "").trim().slice(0, 60);
    if (state.suggestTimer) {
      clearTimeout(state.suggestTimer);
      state.suggestTimer = null;
    }
    if (!value || looksLikeUrl(value)) {
      state.suggestions = [];
      return;
    }
    if (Object.prototype.hasOwnProperty.call(state.suggestCache, value)) {
      state.suggestions = state.suggestCache[value].slice(0, SUGGEST_LIMIT);
      if (state.suggestions.length) showSuggestions();
      else hideHistory();
      return;
    }
    var seq = ++state.suggestSeq;
    var run = function () {
      state.suggestTimer = null;
      fetch("/api/start/suggest?q=" + encodeURIComponent(value), {
        headers: { Accept: "application/json" },
        cache: "no-store"
      })
        .then(function (response) {
          if (!response.ok) throw new Error("suggest");
          return response.json();
        })
        .then(function (data) {
          if (seq !== state.suggestSeq || input.value.trim() !== value) return;
          var clean = [];
          var seen = {};
          var items = data && Array.isArray(data.items) ? data.items : [];
          items.forEach(function (item) {
            var text = String(item || "").trim().slice(0, 80);
            if (!text || seen[text]) return;
            seen[text] = true;
            clean.push(text);
          });
          clean = clean.slice(0, SUGGEST_LIMIT);
          state.suggestCache[value] = clean;
          state.suggestions = clean;
          if (clean.length) showSuggestions();
          else hideHistory();
        })
        .catch(function () {
          if (seq !== state.suggestSeq || input.value.trim() !== value) return;
          state.suggestions = [];
          hideHistory();
        });
    };
    if (immediate) run();
    else state.suggestTimer = window.setTimeout(run, 160);
  }

  function hideHistory() {
    if (historyMenu.hidden) return;
    hideMenu(historyMenu, "historyTimer");
  }

  historyClear.addEventListener("click", function () {
    state.history = [];
    writeJSON(historyStorageKey(), []);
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

  function wallpaperTodayKey() {
    var now = new Date();
    return (
      now.getFullYear() +
      "-" +
      pad2(now.getMonth() + 1) +
      "-" +
      pad2(now.getDate())
    );
  }

  function readDailyWallpaperPreference() {
    var stored = readText(DAILY_WALLPAPER_KEY).trim();
    if (stored === "1") return true;
    if (stored === "0") return false;
    return !readText(WALLPAPER_KEY).trim();
  }

  function dailyWallpaperDateLabel(date) {
    var value = String(date || "").trim();
    if (!/^\d{8}$/.test(value)) return "每日一图";
    var year = parseInt(value.slice(0, 4), 10);
    var month = parseInt(value.slice(4, 6), 10);
    var day = parseInt(value.slice(6, 8), 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return "每日一图";
    return (
      "每日一图 · " +
      (year === new Date().getFullYear() ? "" : year + "年") +
      month +
      "月" +
      day +
      "日"
    );
  }

  function clearDailyWallpaperPick() {
    try {
      localStorage.removeItem(DAILY_WALLPAPER_PICK_KEY);
    } catch (err) {}
  }

  function saveDailyWallpaperPick(url) {
    writeJSON(DAILY_WALLPAPER_PICK_KEY, {
      date: wallpaperTodayKey(),
      url: url
    });
  }

  function readDailyWallpaperPickIndex() {
    var pick = readJSON(DAILY_WALLPAPER_PICK_KEY, null);
    if (
      !pick ||
      typeof pick !== "object" ||
      pick.date !== wallpaperTodayKey() ||
      typeof pick.url !== "string"
    ) {
      clearDailyWallpaperPick();
      return 0;
    }
    // 首次加载时壁纸列表还没回来，先保留当天选择，等列表加载后再解析。
    if (!state.wallpapers.length) return 0;
    for (var index = 0; index < state.wallpapers.length; index++) {
      if (state.wallpapers[index].url === pick.url) return index;
    }
    clearDailyWallpaperPick();
    return 0;
  }

  function changeDailyWallpaper() {
    if (!state.wallpaperDaily || state.wallpapers.length < 2) return;
    var next = (state.dailyOffset + 1) % state.wallpapers.length;
    state.dailyOffset = next;
    if (next === 0) clearDailyWallpaperPick();
    else saveDailyWallpaperPick(state.wallpapers[next].url);
    applyWallpaper(true);
    renderWallpaperPanel();
  }

  function activeWallpaperItem() {
    if (state.wallpaperDaily) {
      if (!state.wallpapers.length) return null;
      var dailyIndex = state.dailyOffset;
      if (!(dailyIndex >= 0 && dailyIndex < state.wallpapers.length)) dailyIndex = 0;
      var today = state.wallpapers[dailyIndex];
      return {
        url: today.url,
        credit: today.copyright ? "壁纸：" + today.copyright : "壁纸：Bing 每日一图",
        title: today.title || "Bing 每日一图",
        copyright: today.copyright || "",
        date: today.date || "",
        custom: false,
        daily: true,
        latest: dailyIndex === 0
      };
    }
    if (state.wallpaperMode === "custom" && state.customWallpaper) {
      return {
        url: state.customWallpaper,
        credit: "壁纸：本地图片（仅保存在当前浏览器）",
        title: "本地图片",
        copyright: "仅保存在当前浏览器",
        custom: true
      };
    }
    if (!state.wallpapers.length) return null;
    var index = state.wallpaperIndex;
    if (!(index >= 0 && index < state.wallpapers.length)) index = 0;
    var item = state.wallpapers[index];
    return {
      url: item.url,
      credit: item.copyright ? "壁纸：" + item.copyright : "壁纸：Bing 每日一图",
      title: item.title || "Bing 每日一图",
      copyright: item.copyright || "",
      date: item.date || "",
      custom: false
    };
  }

  function applyWallpaper(fade) {
    var item = activeWallpaperItem();
    if (!item) {
      wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
      wallpaperCredit.hidden = false;
      wallpaper.classList.remove("is-ready");
      return;
    }
    wallpaperCredit.textContent = item.credit;
    wallpaper.classList.remove("is-ready");
    var setSource = function () {
      wallpaper.onload = function () {
        wallpaper.classList.add("is-ready");
      };
      wallpaper.onerror = function () {
        wallpaper.classList.remove("is-ready");
        if (item.custom) {
          state.customWallpaper = "";
          state.wallpaperMode = "builtin";
          writeText(WALLPAPER_KEY, "0");
          try {
            localStorage.removeItem(CUSTOM_WALLPAPER_KEY);
          } catch (err) {}
          applyWallpaper(false);
          renderWallpaperPanel();
          showToast("本地壁纸加载失败，已切回内置壁纸。");
        } else {
          wallpaperCredit.textContent = "壁纸加载失败，已使用渐变背景";
          wallpaperCredit.hidden = false;
        }
      };
      wallpaper.src = item.url;
    };
    if (fade) window.setTimeout(setSource, 200);
    else setSource();
  }

  function selectWallpaperMode() {
    if (state.wallpaperDaily) {
      state.dailyOffset = readDailyWallpaperPickIndex();
      return;
    }
    var raw = readText(WALLPAPER_KEY).trim();
    if (raw === "custom" && state.customWallpaper) {
      state.wallpaperMode = "custom";
      state.wallpaperIndex = 0;
      return;
    }
    state.wallpaperMode = "builtin";
    var stored = parseInt(raw, 10);
    state.wallpaperIndex =
      Number.isFinite(stored) &&
      stored >= 0 &&
      stored < state.wallpapers.length
        ? stored
        : 0;
  }

  function loadWallpapers() {
    state.customWallpaper = readText(CUSTOM_WALLPAPER_KEY);
    state.wallpaperDaily = readDailyWallpaperPreference();
    selectWallpaperMode();
    state.wallpaperDateKey = wallpaperTodayKey();
    if (!state.wallpaperDaily && state.wallpaperMode === "custom") {
      applyWallpaper(false);
    }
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
        selectWallpaperMode();
        applyWallpaper(false);
        if (activePanel === wallpaperPanel) renderWallpaperPanel();
      })
      .catch(function () {
        if (
          !state.wallpaperDaily &&
          state.wallpaperMode === "custom" &&
          state.customWallpaper
        ) {
          applyWallpaper(false);
        } else {
          wallpaperCredit.textContent = "背景：渐变（Bing 壁纸暂不可用）";
        }
        if (activePanel === wallpaperPanel) renderWallpaperPanel();
      });
  }

  function chooseBuiltinWallpaper(index) {
    if (!Number.isFinite(index) || index < 0 || index >= state.wallpapers.length) return;
    state.wallpaperDaily = false;
    writeText(DAILY_WALLPAPER_KEY, "0");
    clearDailyWallpaperPick();
    state.dailyOffset = 0;
    state.wallpaperMode = "builtin";
    state.wallpaperIndex = index;
    writeText(WALLPAPER_KEY, String(index));
    applyWallpaper(true);
    renderWallpaperPanel();
  }

  function chooseCustomWallpaper() {
    if (!state.customWallpaper) return;
    state.wallpaperDaily = false;
    writeText(DAILY_WALLPAPER_KEY, "0");
    clearDailyWallpaperPick();
    state.dailyOffset = 0;
    state.wallpaperMode = "custom";
    writeText(WALLPAPER_KEY, "custom");
    applyWallpaper(true);
    renderWallpaperPanel();
  }

  function readWallpaperFile(file) {
    if (!file || !/^image\//.test(String(file.type || ""))) {
      showToast("请选择图片文件。");
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () {
      showToast("图片读取失败，请重试。");
    };
    reader.onload = function () {
      var image = new Image();
      image.onload = function () {
        if (!image.naturalWidth || !image.naturalHeight) {
          showToast("这张图片无法读取，请换一张试试。");
          return;
        }
        var maxWidth = 1920;
        var maxHeight = 1200;
        var scale = Math.min(
          1,
          maxWidth / image.naturalWidth,
          maxHeight / image.naturalHeight
        );
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        var context = canvas.getContext("2d");
        if (!context) {
          showToast("当前浏览器无法处理这张图片，请换一张试试。");
          return;
        }
        context.fillStyle = "#111";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        var dataUrl;
        try {
          dataUrl = canvas.toDataURL("image/jpeg", 0.84);
        } catch (err) {
          showToast("这张图片无法保存，请换一张试试。");
          return;
        }
        try {
          localStorage.setItem(CUSTOM_WALLPAPER_KEY, dataUrl);
        } catch (err) {
          showToast("图片太大，浏览器无法保存为壁纸，请选择较小的图片。");
          return;
        }
        state.customWallpaper = dataUrl;
        state.wallpaperDaily = false;
        writeText(DAILY_WALLPAPER_KEY, "0");
        clearDailyWallpaperPick();
        state.dailyOffset = 0;
        state.wallpaperMode = "custom";
        state.wallpaperIndex = 0;
        writeText(WALLPAPER_KEY, "custom");
        applyWallpaper(true);
        renderWallpaperPanel();
        showToast("已设为壁纸");
      };
      image.onerror = function () {
        showToast("这张图片无法读取，请换一张试试。");
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function wallpaperCheckNode() {
    var check = document.createElement("span");
    check.className = "ls-wallpaper-pick-check";
    check.setAttribute("aria-hidden", "true");
    check.textContent = "✓";
    return check;
  }

  function wallpaperInfoParts(copyright) {
    var text = String(copyright || "").trim();
    var match = text.match(/^(.*?)\s*(\((?:©|\(c\)).*\))$/i);
    if (match) {
      return {
        place: match[1].trim(),
        author: match[2].trim()
      };
    }
    return { place: text, author: "" };
  }

  function renderWallpaperCurrent(current) {
    if (!wallpaperCurrent) return;
    wallpaperCurrent.textContent = "";
    if (!current) {
      wallpaperCurrent.hidden = true;
      if (wallpaperCredit) wallpaperCredit.hidden = false;
      return;
    }
    var label = document.createElement("p");
    label.className = "ls-wallpaper-current-label";
    label.textContent = current.custom
      ? "当前壁纸"
      : current.daily
        ? current.latest
          ? "今日"
          : dailyWallpaperDateLabel(current.date)
        : "当前壁纸";
    var feature = document.createElement("div");
    feature.className = "ls-wallpaper-feature";
    var thumb = document.createElement("div");
    thumb.className = "ls-wallpaper-feature-thumb";
    var image = document.createElement("img");
    image.src = current.url;
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    thumb.append(image);
    var copy = document.createElement("div");
    copy.className = "ls-wallpaper-feature-copy";
    var title = document.createElement("h3");
    title.textContent = current.title || "Bing 每日一图";
    copy.append(title);
    var parts = wallpaperInfoParts(current.copyright);
    if (parts.place) {
      var place = document.createElement("p");
      place.className = "ls-wallpaper-feature-place";
      place.textContent = parts.place;
      copy.append(place);
    }
    if (parts.author) {
      var author = document.createElement("p");
      author.className = "ls-wallpaper-feature-author";
      author.textContent = parts.author;
      copy.append(author);
    }
    if (!current.custom) {
      var actions = document.createElement("div");
      actions.className = "ls-wallpaper-feature-actions";
      var source = document.createElement("span");
      source.textContent = "图片来源：必应";
      var download = document.createElement("a");
      download.href = current.url;
      download.target = "_blank";
      download.rel = "noopener noreferrer";
      download.textContent = "下载原图";
      actions.append(source);
      if (current.daily && state.wallpapers.length > 1) {
        var change = document.createElement("button");
        change.type = "button";
        change.className = "ls-wallpaper-change";
        change.setAttribute("data-wallpaper-change", "1");
        change.textContent = "换一张";
        actions.append(change);
      }
      actions.append(download);
      copy.append(actions);
    }
    feature.append(thumb, copy);
    wallpaperCurrent.append(label, feature);
    wallpaperCurrent.hidden = false;
    if (wallpaperCredit) wallpaperCredit.hidden = true;
  }

  function renderWallpaperPanel() {
    if (!wallpaperGrid || !wallpaperCustom) return;
    wallpaperCustom.textContent = "";

    var row = document.createElement("div");
    row.className = "ls-wallpaper-custom-row";
    var tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ls-wallpaper-custom-tile";
    var copy = document.createElement("div");
    copy.className = "ls-wallpaper-custom-copy";
    var lead = document.createElement("p");
    lead.className = "ls-wallpaper-lead";
    lead.textContent = "将喜爱的图片设为壁纸";
    var note = document.createElement("p");
    note.className = "ls-wallpaper-note";
    note.textContent =
      "支持 JPG、PNG、WebP；图片仅保存在当前浏览器，不会上传到服务器。";
    var actions = document.createElement("div");
    actions.className = "ls-wallpaper-custom-actions";
    var upload = document.createElement("button");
    upload.type = "button";
    upload.className = "ls-btn";
    upload.setAttribute("data-wallpaper-upload", "1");

    if (state.customWallpaper) {
      var customActive =
        !state.wallpaperDaily && state.wallpaperMode === "custom";
      tile.setAttribute("data-wallpaper-custom", "1");
      tile.setAttribute("aria-label", "使用本地壁纸");
      tile.setAttribute("aria-pressed", customActive ? "true" : "false");
      if (customActive) tile.classList.add("is-active");
      var customImage = document.createElement("img");
      customImage.src = state.customWallpaper;
      customImage.alt = "";
      tile.append(customImage);
      if (customActive) tile.append(wallpaperCheckNode());
      upload.textContent = "更换本地图片";
    } else {
      tile.setAttribute("data-wallpaper-upload", "1");
      tile.setAttribute("aria-label", "上传本地图片作为壁纸");
      var plus = document.createElement("span");
      plus.className = "ls-wallpaper-upload-plus";
      plus.setAttribute("aria-hidden", "true");
      plus.textContent = "＋";
      var pick = document.createElement("span");
      pick.className = "ls-wallpaper-upload-label";
      pick.textContent = "选择图片";
      tile.append(plus, pick);
      upload.textContent = "上传本地图片";
    }

    actions.append(upload);
    copy.append(lead, note, actions);
    row.append(tile, copy);
    wallpaperCustom.append(row);

    wallpaperGrid.textContent = "";
    if (!state.wallpapers.length) {
      var empty = document.createElement("p");
      empty.className = "ls-wallpaper-empty";
      empty.textContent = "内置壁纸暂不可用，仍可上传本地图片。";
      wallpaperGrid.append(empty);
    } else {
      state.wallpapers.forEach(function (item, index) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "ls-wallpaper-tile";
        button.setAttribute("data-wallpaper-index", String(index));
        var active =
          !state.wallpaperDaily &&
          state.wallpaperMode === "builtin" &&
          state.wallpaperIndex === index;
        if (active) button.classList.add("is-active");
        button.setAttribute("aria-pressed", active ? "true" : "false");
        button.setAttribute("aria-label", "使用壁纸：" + (item.title || "Bing 每日一图"));
        if (item.copyright) button.title = item.copyright;
        var thumb = document.createElement("img");
        thumb.src = item.url;
        thumb.alt = "";
        thumb.loading = "lazy";
        thumb.referrerPolicy = "no-referrer";
        button.append(thumb);
        if (active) button.append(wallpaperCheckNode());
        wallpaperGrid.append(button);
      });
    }
    var current = activeWallpaperItem();
    wallpaperCredit.textContent = current
      ? current.credit
      : "背景：渐变（内置壁纸暂不可用）";
    if (wallpaperDaily) {
      wallpaperDaily.checked = Boolean(state.wallpaperDaily);
      wallpaperDaily.disabled = !state.wallpapers.length;
    }
    renderWallpaperCurrent(current);
  }

  if (wallpaperDaily) {
    wallpaperDaily.addEventListener("change", function () {
      if (wallpaperDaily.checked && !state.wallpapers.length) {
        wallpaperDaily.checked = false;
        state.wallpaperDaily = false;
        writeText(DAILY_WALLPAPER_KEY, "0");
        showToast("Bing 壁纸暂不可用，请稍后再试。");
        return;
      }
      state.wallpaperDaily = wallpaperDaily.checked;
      writeText(DAILY_WALLPAPER_KEY, state.wallpaperDaily ? "1" : "0");
      clearDailyWallpaperPick();
      state.dailyOffset = 0;
      if (state.wallpaperDaily) {
        state.wallpaperDateKey = wallpaperTodayKey();
      } else {
        selectWallpaperMode();
      }
      applyWallpaper(true);
      renderWallpaperPanel();
    });
  }

  function checkWallpaperDayChange() {
    if (!state.wallpaperDaily) return;
    var today = wallpaperTodayKey();
    if (today === state.wallpaperDateKey) return;
    state.wallpaperDateKey = today;
    clearDailyWallpaperPick();
    state.dailyOffset = 0;
    loadWallpapers();
  }

  wallpaperCustom.addEventListener("click", function (event) {
    if (event.target.closest("[data-wallpaper-upload]")) {
      wallpaperFile.click();
      return;
    }
    if (event.target.closest("[data-wallpaper-custom]")) {
      chooseCustomWallpaper();
    }
  });

  wallpaperGrid.addEventListener("click", function (event) {
    var button = event.target.closest("[data-wallpaper-index]");
    if (!button) return;
    chooseBuiltinWallpaper(parseInt(button.getAttribute("data-wallpaper-index"), 10));
  });

  wallpaperCurrent.addEventListener("click", function (event) {
    var button = event.target.closest("[data-wallpaper-change]");
    if (!button) return;
    changeDailyWallpaper();
  });

  wallpaperFile.addEventListener("change", function () {
    var file = wallpaperFile.files && wallpaperFile.files[0];
    wallpaperFile.value = "";
    readWallpaperFile(file);
  });

  /* ---------- Dock 与捷径 ---------- */

  function shortcutDisplayName(shortcut) {
    if (shortcut.action === "theme") return linkThemeLabel();
    return shortcut.name;
  }

  function shortcutDisplayIcon(shortcut) {
    if (shortcut.action === "theme") return linkThemeIcon();
    return SHORTCUT_ICONS[shortcut.icon] ? shortcut.icon : FALLBACK_ICON;
  }

  function shortcutIconNode(shortcut, className) {
    var icon = document.createElement("span");
    icon.className = className;
    icon.setAttribute("aria-hidden", "true");
    var fallback = function () {
      icon.innerHTML =
        SHORTCUT_ICONS[shortcutDisplayIcon(shortcut)] || SHORTCUT_ICONS[FALLBACK_ICON];
    };
    if (shortcut.custom && shortcut.useFavicon && shortcut.favicon) {
      var image = document.createElement("img");
      image.className = "ls-shortcut-favicon";
      image.src = shortcut.favicon;
      image.alt = "";
      image.draggable = false;
      image.decoding = "async";
      image.addEventListener("error", fallback);
      icon.append(image);
    } else {
      fallback();
    }
    return icon;
  }

  function shortcutControl(shortcut, compact) {
    var label = shortcutDisplayName(shortcut);
    var node = document.createElement(shortcut.action === "link" ? "a" : "button");
    node.className = compact ? "ls-tile" : "ls-shortcut-card";
    node.setAttribute("data-shortcut-id", shortcut.id);
    node.setAttribute("data-label", label);
    node.setAttribute("aria-label", label);
    node.title = label;
    if (shortcut.custom) node.setAttribute("data-shortcut-custom", "1");
    if (shortcut.action === "link") {
      node.href = shortcut.url;
      node.draggable = false;
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    } else {
      node.type = "button";
    }
    node.append(shortcutIconNode(shortcut, compact ? "ls-tile-emoji" : "ls-shortcut-icon"));
    if (!compact) {
      var name = document.createElement("span");
      name.className = "ls-shortcut-name";
      name.textContent = label;
      node.append(name);
    }
    if (shortcut.action !== "link") {
      node.addEventListener("click", function (event) {
        event.preventDefault();
        if (shortcut.action === "theme") {
          toggleTheme();
        } else if (shortcut.action === "wallpaper") {
          openWallpaperPanel();
        }
      });
    }
    return node;
  }

  function rebuildShortcuts() {
    var lookup = {};
    var seen = {};
    BUILTIN_SHORTCUTS.forEach(function (item) {
      lookup[item.id] = item;
    });
    state.customShortcuts.forEach(function (item) {
      lookup[item.id] = item;
    });
    var ordered = [];
    state.shortcutOrder.forEach(function (id) {
      var item = lookup[id];
      if (!item || seen[id]) return;
      seen[id] = true;
      ordered.push(item);
    });
    BUILTIN_SHORTCUTS.forEach(function (item) {
      if (!seen[item.id]) {
        seen[item.id] = true;
        ordered.push(item);
      }
    });
    state.customShortcuts.forEach(function (item) {
      if (!seen[item.id]) {
        seen[item.id] = true;
        ordered.push(item);
      }
    });
    state.shortcuts = ordered;
    state.shortcutOrder = ordered.map(function (item) {
      return item.id;
    });
  }

  var shortcutSaveChain = Promise.resolve(true);
  var shortcutSaveRevision = 0;

  function sanitizeShortcutOrder(rawOrder) {
    var normalized = [];
    if (!Array.isArray(rawOrder)) return normalized;
    rawOrder.slice(0, 64).forEach(function (id) {
      if (typeof id !== "string") return;
      if (id === "theme-dark" || id === "theme-light") id = "theme";
      if (!/^[a-z0-9-]{1,64}$/.test(id)) return;
      if (normalized.indexOf(id) < 0) normalized.push(id);
    });
    return normalized;
  }

  function copyShortcutPayload(payload) {
    var source =
      payload && typeof payload === "object" && !Array.isArray(payload)
        ? payload
        : {};
    return {
      order: sanitizeShortcutOrder(source.order),
      custom: sanitizeCustomShortcuts(source.custom)
    };
  }

  function applyShortcutPayload(payload) {
    var clean = copyShortcutPayload(payload);
    state.customShortcuts = clean.custom;
    state.shortcutOrder = clean.order;
    rebuildShortcuts();
  }

  function snapshotShortcutPayload() {
    return {
      order: state.shortcutOrder.slice(),
      custom: state.customShortcuts.map(copyShortcut)
    };
  }

  function readGuestShortcutPayload() {
    return copyShortcutPayload(readJSON(SHORTCUTS_KEY, null));
  }

  function postServerShortcuts(payload) {
    return fetch("/api/start/shortcuts", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        if (!response.ok) throw new Error("shortcuts");
        return response.json();
      })
      .then(function (data) {
        if (!data || !data.ok) throw new Error("shortcuts");
        return copyShortcutPayload(data);
      });
  }

  function cloudSyncStorageKey() {
    return CLOUD_SYNC_KEY_PREFIX + (state.identityScope || "guest");
  }

  function isCloudSyncOptedIn() {
    return isServerShortcutScope() && readText(cloudSyncStorageKey()) === "1";
  }

  function saveShortcutState() {
    if (!state.shortcutsReady) return Promise.resolve(false);
    var payload = snapshotShortcutPayload();
    if (!isServerShortcutScope()) {
      writeJSON(SHORTCUTS_KEY, payload);
      return Promise.resolve(true);
    }
    var scope = state.identityScope;
    var revision = ++shortcutSaveRevision;
    state.cloudSynced = true;
    writeText(cloudSyncStorageKey(), "1");
    shortcutSaveChain = shortcutSaveChain
      .catch(function () {})
      .then(function () {
        if (scope !== state.identityScope || !isServerShortcutScope()) {
          return false;
        }
        return postServerShortcuts(payload)
          .then(function () {
            return true;
          })
          .catch(function () {
            if (
              revision === shortcutSaveRevision &&
              scope === state.identityScope
            ) {
              showToast("快捷方式保存失败，已恢复服务器上的数据。");
              loadServerShortcutState({ retryFavicons: false, silent: true });
            }
            return false;
          });
      });
    return shortcutSaveChain;
  }

  function loadServerShortcutState(options) {
    options = options || {};
    var scope = state.identityScope;
    if (!isServerShortcutScope()) return Promise.resolve(false);
    return fetch("/api/start/shortcuts", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store"
    })
      .then(function (response) {
        if (!response.ok) throw new Error("shortcuts");
        return response.json();
      })
      .then(function (data) {
        if (scope !== state.identityScope) return null;
        if (!data || !data.ok) throw new Error("shortcuts");
        return copyShortcutPayload(data);
      })
      .then(function (payload) {
        if (!payload || scope !== state.identityScope) return false;
        applyShortcutPayload(payload);
        state.shortcutsReady = true;
        state.cloudSynced = true;
        writeText(cloudSyncStorageKey(), "1");
        document.documentElement.setAttribute("data-shortcuts-ready", "1");
        renderDock();
        renderShortcutBoard();
        if (options.retryFavicons !== false) retryMissingFavicons();
        if (options.announce) {
          if (payload.custom.length > 0) {
            showToast("已从服务器同步 " + payload.custom.length + " 个快捷方式。");
          } else {
            showToast("已开启云同步，当前账号在服务器暂无自定义快捷方式。");
          }
        }
        return true;
      })
      .catch(function () {
        if (scope !== state.identityScope) return false;
        if (!options.silent) {
          showToast("无法加载服务器快捷方式，请稍后重试。");
        }
        return false;
      });
  }

  function handleShortcutSyncClick() {
    if (!isServerShortcutScope()) {
      showToast("请先登录 Error酱 账号后再同步快捷方式。");
      return;
    }
    if (state.cloudSyncBusy) return;
    if (state.cloudSynced) {
      closeShortcutForm();
      state.cloudSynced = false;
      writeText(cloudSyncStorageKey(), "0");
      applyShortcutPayload({ order: [], custom: [] });
      renderDock();
      renderShortcutBoard();
      showToast("已清除本机同步的快捷方式（服务器备份已保留）。");
      return;
    }
    state.cloudSyncBusy = true;
    renderShortcutBoard();
    loadServerShortcutState({ announce: true }).then(function () {
      state.cloudSyncBusy = false;
      renderShortcutBoard();
    });
  }

  function loadIdentityData() {
    if (!state.identityScope) return;
    state.shortcutsReady = false;
    state.cloudSynced = false;
    state.cloudSyncBusy = false;
    document.documentElement.setAttribute("data-shortcuts-ready", "0");
    state.customShortcuts = [];
    state.shortcutOrder = [];
    rebuildShortcuts();
    renderDock();
    renderShortcutBoard();
    loadHistoryForIdentity();
    if (isServerShortcutScope()) {
      if (isCloudSyncOptedIn()) {
        loadServerShortcutState();
      } else {
        applyShortcutPayload({ order: [], custom: [] });
        state.shortcutsReady = true;
        document.documentElement.setAttribute("data-shortcuts-ready", "1");
        renderDock();
        renderShortcutBoard();
      }
      return;
    }
    applyShortcutPayload(readGuestShortcutPayload());
    writeJSON(SHORTCUTS_KEY, snapshotShortcutPayload());
    state.shortcutsReady = true;
    document.documentElement.setAttribute("data-shortcuts-ready", "1");
    renderDock();
    renderShortcutBoard();
    retryMissingFavicons();
  }

  function renderDock() {
    if (!grid) return;
    grid.textContent = "";
    state.shortcuts.slice(0, DOCK_LIMIT).forEach(function (shortcut) {
      grid.append(shortcutControl(shortcut, true));
    });
    if (allShortcutsBtn) {
      allShortcutsBtn.setAttribute(
        "aria-expanded",
        isShortcutBoardOpen() ? "true" : "false"
      );
    }
  }

  /* ---------- 所有捷径展开区 ---------- */

  var shortcutRemoveTimer = null;
  var shortcutBoardTimer = null;
  var shortcutBoardClickGuardUntil = 0;

  function customShortcutById(id) {
    for (var i = 0; i < state.customShortcuts.length; i += 1) {
      if (state.customShortcuts[i].id === id) return state.customShortcuts[i];
    }
    return null;
  }

  function clearFormFaviconTimer() {
    if (state.formIconTimer) {
      clearTimeout(state.formIconTimer);
      state.formIconTimer = null;
    }
  }

  function renderIconLibrary() {
    if (!iconLibraryGrid) return;
    var selected = normalizeCustomIcon(state.formLibraryIcon);
    iconLibraryGrid.textContent = "";
    ICON_LIBRARY.forEach(function (item) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "ls-icon-library-item";
      button.setAttribute("data-icon-id", item.id);
      button.setAttribute("role", "option");
      button.setAttribute(
        "aria-selected",
        TABLER_ICON_PREFIX + item.id === selected ? "true" : "false"
      );
      button.setAttribute("aria-label", item.label);
      button.title = item.label;
      button.innerHTML = item.svg;
      var label = document.createElement("span");
      label.textContent = item.label;
      button.append(label);
      iconLibraryGrid.append(button);
    });
  }

  function renderIconPicker() {
    if (!iconPreview) return;
    var libraryKey = normalizeCustomIcon(state.formLibraryIcon);
    var showFavicon =
      state.formIconMode === "favicon" &&
      Boolean(state.formFavicon) &&
      state.formFaviconUrl === normalizeLink(urlInput.value);
    iconPreview.classList.toggle("is-favicon", showFavicon);
    iconPreview.classList.toggle(
      "is-loading",
      state.formIconMode === "favicon" && state.formFaviconLoading
    );
    iconPreview.textContent = "";
    if (showFavicon) {
      var image = document.createElement("img");
      image.src = state.formFavicon;
      image.alt = "";
      image.draggable = false;
      image.addEventListener("error", function () {
        state.formFavicon = "";
        renderIconPicker();
      });
      iconPreview.append(image);
    } else {
      iconPreview.innerHTML = SHORTCUT_ICONS[libraryKey] || SHORTCUT_ICONS[FALLBACK_ICON];
    }
    iconInput.value = libraryKey;
    iconUseFavicon.classList.toggle("is-active", state.formIconMode === "favicon");
    iconUseFavicon.setAttribute(
      "aria-pressed",
      state.formIconMode === "favicon" ? "true" : "false"
    );
    iconOpenLibrary.classList.toggle(
      "is-active",
      state.iconLibraryOpen || state.formIconMode === "library"
    );
    iconOpenLibrary.setAttribute("aria-expanded", state.iconLibraryOpen ? "true" : "false");
    if (iconLibrary) iconLibrary.hidden = !state.iconLibraryOpen;
    if (state.iconLibraryOpen) renderIconLibrary();
  }

  function fetchFaviconForForm(rawUrl, showLoading) {
    var url = normalizeLink(rawUrl);
    clearFormFaviconTimer();
    var seq = ++state.formIconSeq;
    state.formFaviconUrl = url;
    state.formFaviconLoading = Boolean(url);
    if (!url) {
      state.formFavicon = "";
      state.formFaviconLoading = false;
      if (showLoading) renderIconPicker();
      return Promise.resolve("");
    }
    if (url.charAt(0) === "/") {
      state.formFavicon = "/static/site/error-chan-favicon.png";
      state.formFaviconLoading = false;
      if (showLoading) renderIconPicker();
      return Promise.resolve(state.formFavicon);
    }
    if (showLoading) renderIconPicker();
    return fetch("/api/start/favicon?url=" + encodeURIComponent(url), {
      headers: { Accept: "application/json" },
      cache: "no-store"
    })
      .then(function (response) {
        if (!response.ok) throw new Error("favicon");
        return response.json();
      })
      .then(function (data) {
        if (seq !== state.formIconSeq) return state.formFavicon;
        state.formFaviconLoading = false;
        state.formFavicon =
          data && typeof data.icon === "string" && data.icon.indexOf("data:image/") === 0
            ? data.icon
            : "";
        state.formFaviconUrl = url;
        if (!form.hidden) renderIconPicker();
        return state.formFavicon;
      })
      .catch(function () {
        if (seq !== state.formIconSeq) return state.formFavicon;
        state.formFaviconLoading = false;
        state.formFavicon = "";
        state.formFaviconUrl = url;
        if (!form.hidden) renderIconPicker();
        return "";
      });
  }

  function applyShortcutFavicon(id, url, favicon, scope) {
    if (scope && scope !== state.identityScope) return;
    var shortcut = customShortcutById(id);
    if (
      !shortcut ||
      !shortcut.useFavicon ||
      shortcut.url !== url ||
      shortcut.favicon
    ) {
      return;
    }
    shortcut.favicon = favicon;
    rebuildShortcuts();
    saveShortcutState();
    renderDock();
    renderShortcutBoard();
    if (
      state.editingShortcutId === id &&
      form &&
      !form.hidden &&
      state.formIconMode === "favicon" &&
      normalizeLink(urlInput.value) === url &&
      !state.formFavicon
    ) {
      state.formFavicon = favicon;
      state.formFaviconUrl = url;
      renderIconPicker();
    }
  }

  function retryMissingFavicons() {
    if (!state.shortcutsReady) return;
    var scope = state.identityScope;
    state.customShortcuts.slice().forEach(function (item) {
      if (!item.useFavicon || item.favicon) return;
      var url = normalizeLink(item.url);
      if (!url) return;
      if (url.charAt(0) === "/") {
        applyShortcutFavicon(
          item.id,
          url,
          "/static/site/error-chan-favicon.png",
          scope
        );
        return;
      }
      fetch("/api/start/favicon?url=" + encodeURIComponent(url), {
        headers: { Accept: "application/json" },
        cache: "no-store"
      })
        .then(function (response) {
          if (!response.ok) throw new Error("favicon");
          return response.json();
        })
        .then(function (data) {
          if (scope !== state.identityScope) return;
          if (
            !data ||
            typeof data.icon !== "string" ||
            data.icon.indexOf("data:image/") !== 0
          ) {
            return;
          }
          applyShortcutFavicon(item.id, url, data.icon, scope);
        })
        .catch(function () {});
    });
  }

  function scheduleFaviconLookup() {
    if (state.formIconMode !== "favicon") return;
    clearFormFaviconTimer();
    var url = normalizeLink(urlInput.value);
    if (url !== state.formFaviconUrl) {
      state.formIconSeq += 1;
      state.formFavicon = "";
      state.formFaviconUrl = "";
      state.formFaviconLoading = false;
      renderIconPicker();
    }
    if (!url) return;
    state.formIconTimer = window.setTimeout(function () {
      state.formIconTimer = null;
      if (state.formIconMode !== "favicon") return;
      if (normalizeLink(urlInput.value) !== url) return;
      if (state.formFavicon && state.formFaviconUrl === url) return;
      fetchFaviconForForm(url, true);
    }, 450);
  }

  function positionShortcutForm() {
    if (!form || form.hidden || !shortcutBoard) return;
    var viewportHeight =
      window.innerHeight || document.documentElement.clientHeight || 0;
    var timeRect = timeEl ? timeEl.getBoundingClientRect() : null;
    var dockRect = dock ? dock.getBoundingClientRect() : null;
    var topLimit = timeRect ? timeRect.bottom + 16 : 80;
    var bottomLimit =
      dockRect && dockRect.height > 0 ? dockRect.top - 16 : viewportHeight - 80;
    topLimit = Math.max(12, topLimit);
    bottomLimit = Math.min(viewportHeight - 12, bottomLimit);
    if (bottomLimit <= topLimit) {
      topLimit = 12;
      bottomLimit = viewportHeight - 12;
    }
    var maxHeight = Math.max(120, bottomLimit - topLimit);
    shortcutBoard.style.setProperty(
      "--ls-form-center",
      (topLimit + bottomLimit) / 2 + "px"
    );
    shortcutBoard.style.setProperty("--ls-form-max-height", maxHeight + "px");
  }

  function openShortcutForm(editId) {
    if (!form) return;
    if (!state.shortcutsReady) {
      showToast("正在加载你的快捷方式，请稍候。");
      return;
    }
    hideShortcutContext();
    var existing = editId ? customShortcutById(editId) : null;
    if (!existing && state.customShortcuts.length >= CUSTOM_LIMIT) {
      showToast("最多可添加 " + CUSTOM_LIMIT + " 个自定义网站。");
      return;
    }
    clearFormFaviconTimer();
    state.formIconSeq += 1;
    state.editingShortcutId = existing ? existing.id : null;
    state.formIconMode = existing && !existing.useFavicon ? "library" : "favicon";
    state.formLibraryIcon = existing
      ? normalizeCustomIcon(existing.icon)
      : FALLBACK_ICON;
    state.formFavicon =
      existing && existing.useFavicon ? existing.favicon || "" : "";
    state.formFaviconUrl = existing ? existing.url : "";
    state.formFaviconLoading = false;
    state.iconLibraryOpen = false;
    saveBtn.textContent = existing ? "保存修改" : "保存";
    iconInput.value = state.formLibraryIcon;
    nameInput.value = existing ? existing.name : "";
    urlInput.value = existing ? existing.url : "";
    errorEl.hidden = true;
    errorEl.textContent = "";
    form.hidden = false;
    body.classList.add("is-shortcut-form-open");
    positionShortcutForm();
    renderIconPicker();
    if (existing && state.formIconMode === "favicon" && !state.formFavicon) {
      fetchFaviconForForm(existing.url, true);
    }
    nameInput.focus({ preventScroll: true });
  }

  function closeShortcutForm() {
    if (!form) return;
    clearFormFaviconTimer();
    state.formIconSeq += 1;
    state.editingShortcutId = null;
    state.iconLibraryOpen = false;
    state.formFaviconLoading = false;
    form.hidden = true;
    body.classList.remove("is-shortcut-form-open");
    if (shortcutBoard) {
      shortcutBoard.style.removeProperty("--ls-form-center");
      shortcutBoard.style.removeProperty("--ls-form-max-height");
    }
    errorEl.hidden = true;
    errorEl.textContent = "";
  }

  function showFormError(message, field) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    if (field) field.focus({ preventScroll: true });
  }

  iconUseFavicon.addEventListener("click", function () {
    state.formIconMode = "favicon";
    state.iconLibraryOpen = false;
    var url = normalizeLink(urlInput.value);
    if (!url) {
      state.formFavicon = "";
      state.formFaviconUrl = "";
      state.formFaviconLoading = false;
      renderIconPicker();
      return;
    }
    if (state.formFavicon && state.formFaviconUrl === url) {
      renderIconPicker();
      return;
    }
    fetchFaviconForForm(url, true);
  });

  iconOpenLibrary.addEventListener("click", function () {
    state.iconLibraryOpen = !state.iconLibraryOpen;
    renderIconPicker();
  });

  iconLibraryGrid.addEventListener("click", function (event) {
    var button = event.target.closest("[data-icon-id]");
    if (!button) return;
    state.formLibraryIcon = normalizeCustomIcon(
      TABLER_ICON_PREFIX + button.getAttribute("data-icon-id")
    );
    state.formIconMode = "library";
    state.iconLibraryOpen = false;
    renderIconPicker();
  });

  urlInput.addEventListener("input", scheduleFaviconLookup);

  urlInput.addEventListener("blur", function () {
    if (state.formIconMode !== "favicon") return;
    if (state.formFavicon || state.formFaviconLoading || state.formIconTimer) return;
    var url = normalizeLink(urlInput.value);
    if (url) fetchFaviconForForm(url, true);
  });

  window.addEventListener("resize", function () {
    if (form && !form.hidden) positionShortcutForm();
  });

  function requestRemoveCustomShortcut(id, button) {
    if (button.getAttribute("data-confirm") !== "1") {
      button.setAttribute("data-confirm", "1");
      button.textContent = "确认";
      button.classList.add("is-confirm");
      if (shortcutRemoveTimer) clearTimeout(shortcutRemoveTimer);
      shortcutRemoveTimer = window.setTimeout(function () {
        shortcutRemoveTimer = null;
        if (!button.isConnected) return;
        button.removeAttribute("data-confirm");
        button.textContent = "×";
        button.classList.remove("is-confirm");
      }, 2500);
      return;
    }
    if (shortcutRemoveTimer) {
      clearTimeout(shortcutRemoveTimer);
      shortcutRemoveTimer = null;
    }
    removeCustomShortcut(id);
  }

  function removeCustomShortcut(id) {
    if (state.editingShortcutId === id) closeShortcutForm();
    state.customShortcuts = state.customShortcuts.filter(function (item) {
      return item.id !== id;
    });
    state.shortcutOrder = state.shortcutOrder.filter(function (itemId) {
      return itemId !== id;
    });
    rebuildShortcuts();
    var saved = saveShortcutState();
    renderShortcutBoard();
    renderDock();
    saved.then(function (ok) {
      if (ok) showToast("已删除自定义捷径。");
    });
  }

  function renderShortcutBoard() {
    if (!shortcutGrid) return;
    shortcutGrid.textContent = "";
    state.shortcuts.forEach(function (shortcut) {
      var entry = document.createElement("div");
      entry.className = "ls-shortcut-entry";
      entry.setAttribute("data-shortcut-id", shortcut.id);
      if (shortcut.custom) entry.setAttribute("data-shortcut-custom", "1");
      var control = shortcutControl(shortcut, false);
      control.removeAttribute("data-shortcut-id");
      entry.append(control);
      if (shortcut.custom) {
        var remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ls-shortcut-delete";
        remove.textContent = "×";
        remove.title = "删除 " + shortcut.name;
        remove.setAttribute("aria-label", "删除 " + shortcut.name);
        remove.addEventListener("click", function (event) {
          event.preventDefault();
          event.stopPropagation();
          requestRemoveCustomShortcut(shortcut.id, remove);
        });
        entry.append(remove);
      }
      shortcutGrid.append(entry);
    });

    var sync = document.createElement("button");
    sync.type = "button";
    sync.id = "spShortcutSync";
    sync.className =
      "ls-shortcut-card ls-shortcut-sync" +
      (state.cloudSynced ? " is-synced" : "") +
      (state.cloudSyncBusy ? " is-busy" : "");
    sync.disabled = Boolean(state.cloudSyncBusy);
    sync.setAttribute("aria-pressed", state.cloudSynced ? "true" : "false");
    sync.setAttribute(
      "aria-label",
      state.cloudSynced ? "已同步，点击清除本机已同步快捷方式" : "同步服务器快捷方式"
    );
    sync.title = state.cloudSynced
      ? "已开启云同步（再次点击清除本机已同步快捷方式）"
      : "从 Error酱 服务器同步快捷方式";
    var syncIcon = document.createElement("span");
    syncIcon.className = "ls-shortcut-icon";
    syncIcon.setAttribute("aria-hidden", "true");
    syncIcon.innerHTML = SHORTCUT_ICONS.sync;
    var syncName = document.createElement("span");
    syncName.className = "ls-shortcut-name";
    syncName.textContent = state.cloudSyncBusy
      ? "同步中"
      : state.cloudSynced
      ? "已同步"
      : "同步";
    sync.append(syncIcon, syncName);
    sync.addEventListener("click", handleShortcutSyncClick);
    shortcutGrid.append(sync);

    var add = document.createElement("button");
    add.type = "button";
    add.id = "spShortcutAdd";
    add.className = "ls-shortcut-card ls-shortcut-add";
    add.setAttribute("aria-label", "添加快捷方式");
    add.title = "添加快捷方式";
    var addIcon = document.createElement("span");
    addIcon.className = "ls-shortcut-icon";
    addIcon.setAttribute("aria-hidden", "true");
    addIcon.innerHTML = SHORTCUT_ICONS.plus;
    var addName = document.createElement("span");
    addName.className = "ls-shortcut-name";
    addName.textContent = "添加网站";
    add.append(addIcon, addName);
    add.addEventListener("click", function () {
      openShortcutForm(null);
    });
    shortcutGrid.append(add);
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
    var existing = state.editingShortcutId
      ? customShortcutById(state.editingShortcutId)
      : null;
    if (!existing && state.customShortcuts.length >= CUSTOM_LIMIT) {
      showFormError("自定义网站数量已达上限。", nameInput);
      return;
    }
    var finish = function () {
      var icon = normalizeCustomIcon(state.formLibraryIcon);
      var useFavicon = state.formIconMode === "favicon";
      var favicon = "";
      if (
        useFavicon &&
        state.formFavicon &&
        (state.formFavicon.indexOf("data:image/") === 0 ||
          state.formFavicon === "/static/site/error-chan-favicon.png")
      ) {
        favicon = state.formFavicon;
      }
      if (existing) {
        existing.name = name;
        existing.url = url;
        existing.icon = icon;
        existing.useFavicon = useFavicon;
        existing.favicon = favicon;
      } else {
        var id =
          "custom-" +
          Date.now().toString(36) +
          "-" +
          Math.floor(Math.random() * 46656).toString(36);
        state.customShortcuts.push({
          id: id,
          custom: true,
          action: "link",
          name: name,
          url: url,
          icon: icon,
          useFavicon: useFavicon,
          favicon: favicon
        });
        state.shortcutOrder.push(id);
      }
      rebuildShortcuts();
      var saved = saveShortcutState();
      closeShortcutForm();
      renderShortcutBoard();
      renderDock();
      saved.then(function (ok) {
        if (ok) showToast(existing ? "已保存修改。" : "已添加快捷方式。");
      });
    };
    if (state.formIconMode === "favicon") {
      if (url.charAt(0) === "/") {
        state.formFavicon = "/static/site/error-chan-favicon.png";
        state.formFaviconUrl = url;
        state.formFaviconLoading = false;
        finish();
        return;
      }
      if (!state.formFavicon || state.formFaviconUrl !== url) {
        saveBtn.disabled = true;
        fetchFaviconForForm(url, true).then(function () {
          saveBtn.disabled = false;
          if (form.hidden) return;
          if (normalizeLink(urlInput.value) !== url) return;
          finish();
        });
        return;
      }
    }
    finish();
  });

  cancelBtn.addEventListener("click", closeShortcutForm);

  form.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (state.iconLibraryOpen) {
        state.iconLibraryOpen = false;
        renderIconPicker();
      } else {
        closeShortcutForm();
      }
    }
  });

  /* ---------- 自定义捷径右键编辑 ---------- */

  function hideShortcutContext() {
    if (!shortcutContext) return;
    shortcutContext.hidden = true;
    state.contextShortcutId = null;
  }

  function openShortcutContext(id, x, y) {
    if (!shortcutContext || !customShortcutById(id)) return;
    hideShortcutContext();
    state.contextShortcutId = id;
    shortcutContext.hidden = false;
    var width = shortcutContext.offsetWidth || 84;
    var height = shortcutContext.offsetHeight || 40;
    var left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
    var top = Math.max(8, Math.min(y, window.innerHeight - height - 8));
    shortcutContext.style.left = left + "px";
    shortcutContext.style.top = top + "px";
  }

  shortcutEditButton.addEventListener("click", function (event) {
    event.preventDefault();
    event.stopPropagation();
    var id = state.contextShortcutId;
    hideShortcutContext();
    if (!id || !customShortcutById(id)) return;
    if (!isShortcutBoardOpen()) openShortcutBoard();
    openShortcutForm(id);
  });

  document.addEventListener("click", function (event) {
    if (shortcutContext && !shortcutContext.hidden && !event.target.closest("#spShortcutContext")) {
      hideShortcutContext();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && shortcutContext && !shortcutContext.hidden) {
      event.preventDefault();
      event.stopPropagation();
      hideShortcutContext();
    }
  });

  /* ---------- 长按拖动排序（SortableJS） ---------- */

  var sortableInstances = [];

  function shortcutOrderFrom(container) {
    return Array.prototype.map.call(
      container.querySelectorAll("[data-shortcut-id]"),
      function (item) {
        return item.getAttribute("data-shortcut-id");
      }
    );
  }

  function handleShortcutSortEnd(event) {
    var order = shortcutOrderFrom(event.from);
    if (!order.length) return;
    shortcutBoardClickGuardUntil = Date.now() + 360;
    if (order.join("|") === state.shortcutOrder.join("|")) return;
    state.shortcutOrder = order;
    rebuildShortcuts();
    saveShortcutState();
    renderDock();
    renderShortcutBoard();
  }

  function sortableOptions(draggableSelector, filterSelector) {
    var options = {
      animation: 260,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      delay: SHORTCUT_SORT_DELAY,
      delayOnTouchOnly: false,
      touchStartThreshold: 3,
      forceFallback: true,
      fallbackOnBody: true,
      fallbackTolerance: 3,
      fallbackClass: "ls-sortable-fallback",
      ghostClass: "ls-sortable-ghost",
      chosenClass: "ls-sortable-chosen",
      dragClass: "ls-sortable-drag",
      swapThreshold: 0.62,
      invertSwap: true,
      emptyInsertThreshold: 16,
      scroll: false,
      draggable: draggableSelector,
      preventOnFilter: false,
      onEnd: handleShortcutSortEnd
    };
    if (filterSelector) options.filter = filterSelector;
    return options;
  }

  function initShortcutSorting() {
    if (!window.Sortable) return;
    sortableInstances.forEach(function (instance) {
      try {
        instance.destroy();
      } catch (err) {}
    });
    sortableInstances = [];
    if (shortcutGrid) {
      sortableInstances.push(
        Sortable.create(
          shortcutGrid,
          sortableOptions(".ls-shortcut-entry", ".ls-shortcut-delete")
        )
      );
    }
  }

  /* ---------- 展开区开关 / 右键入口 / 壁纸面板 ---------- */

  function isShortcutBoardOpen() {
    return Boolean(
      shortcutBoard &&
        !shortcutBoard.hidden &&
        !shortcutBoard.classList.contains("is-closing")
    );
  }

  function isAnyPanelOpen() {
    return activePanel !== null || isShortcutBoardOpen();
  }

  function openShortcutBoard() {
    if (isShortcutBoardOpen()) return;
    if (shortcutBoardTimer) {
      clearTimeout(shortcutBoardTimer);
      shortcutBoardTimer = null;
    }
    if (activePanel) closePanel();
    closeEngineMenu(false);
    hideHistory();
    if (document.activeElement === input) input.blur();
    setSearching(false);
    closeShortcutForm();
    shortcutBoard.classList.remove("is-closing", "is-open");
    shortcutBoard.hidden = false;
    renderShortcutBoard();
    void shortcutBoard.offsetWidth;
    body.classList.add("is-shortcuts-open");
    if (allShortcutsBtn) allShortcutsBtn.setAttribute("aria-expanded", "true");
    window.requestAnimationFrame(function () {
      if (shortcutBoard.hidden || shortcutBoard.classList.contains("is-closing")) return;
      shortcutBoard.classList.add("is-open");
    });
  }

  function closeShortcutBoard() {
    if (!shortcutBoard || shortcutBoard.hidden || shortcutBoard.classList.contains("is-closing")) return;
    closeShortcutForm();
    shortcutBoard.classList.remove("is-open");
    shortcutBoard.classList.add("is-closing");
    body.classList.remove("is-shortcuts-open");
    if (allShortcutsBtn) allShortcutsBtn.setAttribute("aria-expanded", "false");
    if (shortcutBoardTimer) clearTimeout(shortcutBoardTimer);
    shortcutBoardTimer = window.setTimeout(function () {
      shortcutBoardTimer = null;
      if (isShortcutBoardOpen()) return;
      shortcutBoard.hidden = true;
      shortcutBoard.classList.remove("is-closing");
    }, 100);
  }

  function toggleShortcutBoard() {
    if (isShortcutBoardOpen()) closeShortcutBoard();
    else openShortcutBoard();
  }

  function focusableInPanel(targetPanel) {
    return Array.prototype.filter.call(
      targetPanel.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
      function (element) {
        return !element.closest("[hidden]") && element.offsetParent !== null;
      }
    );
  }

  function openWallpaperPanel() {
    if (activePanel === wallpaperPanel) return;
    closeShortcutBoard();
    if (state.panelTimer) {
      clearTimeout(state.panelTimer);
      state.panelTimer = null;
    }
    closeEngineMenu(false);
    hideHistory();
    if (document.activeElement === input) input.blur();
    setSearching(false);
    activePanel = wallpaperPanel;
    overlay.hidden = false;
    wallpaperPanel.hidden = false;
    void wallpaperPanel.offsetHeight;
    overlay.classList.add("is-open");
    wallpaperPanel.classList.add("is-open");
    body.classList.add("is-panel-open");
    renderWallpaperPanel();
    wallpaperClose.focus({ preventScroll: true });
  }

  function closePanel() {
    if (!activePanel) return;
    var closing = activePanel;
    closing.classList.remove("is-open");
    overlay.classList.remove("is-open");
    body.classList.remove("is-panel-open");
    activePanel = null;
    if (state.panelTimer) clearTimeout(state.panelTimer);
    state.panelTimer = window.setTimeout(function () {
      state.panelTimer = null;
      if (activePanel) return;
      wallpaperPanel.hidden = true;
      overlay.hidden = true;
      var active = document.activeElement;
      if (
        keyboardMode &&
        allShortcutsBtn &&
        ((closing && closing.contains(active)) || active === document.body)
      ) {
        allShortcutsBtn.focus({ preventScroll: true });
      } else if (active && closing && closing.contains(active) && active.blur) {
        active.blur();
      }
    }, 260);
  }

  function bindPanelKeyboard(targetPanel) {
    targetPanel.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePanel();
        return;
      }
      if (event.key !== "Tab") return;
      var items = focusableInPanel(targetPanel);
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

  var allShortcutsLastClickAt = 0;
  var shortcutRestoreClickWindow = 320;

  function handleAllShortcutsClick() {
    var now = Date.now();
    var isSecondClick =
      now - allShortcutsLastClickAt <= shortcutRestoreClickWindow;
    allShortcutsLastClickAt = isSecondClick ? 0 : now;
    // 备案号隐藏后，快速二次点击恢复；单击始终立即响应，不等待双击判定。
    if (isSecondClick && footerIsHidden()) {
      setFooterHidden(false);
      closeShortcutBoard();
      return;
    }
    toggleShortcutBoard();
  }

  if (allShortcutsBtn) {
    allShortcutsBtn.addEventListener("click", handleAllShortcutsClick);
  }
  wallpaperClose.addEventListener("click", closePanel);
  overlay.addEventListener("click", closePanel);
  bindPanelKeyboard(wallpaperPanel);

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && isShortcutBoardOpen()) {
      event.preventDefault();
      closeShortcutBoard();
    }
  });

  document.addEventListener("click", function (event) {
    if (!isShortcutBoardOpen()) return;
    if (Date.now() < shortcutBoardClickGuardUntil) return;
    var boardSelector =
      ".ls-shortcut-card, .ls-shortcut-add, .ls-shortcut-delete, #spLinkForm, #spAllShortcuts, #spShortcutContext";
    var keepBoardOpen = false;
    if (typeof event.composedPath === "function") {
      // 分类按钮会在自己的 click 处理里重绘并脱离 DOM，冒泡到 document 时
      // target 已不在表单里；用 composedPath 识别它原本属于表单。
      keepBoardOpen = event.composedPath().some(function (node) {
        return node && node.nodeType === 1 && node.matches(boardSelector);
      });
    }
    if (
      !keepBoardOpen &&
      event.target.closest &&
      event.target.closest(boardSelector)
    ) {
      keepBoardOpen = true;
    }
    if (keepBoardOpen) return;
    closeShortcutBoard();
  });

  document.addEventListener("contextmenu", function (event) {
    event.preventDefault();
    if (activePanel) return;
    var target = event.target;
    if (target && target.closest && target.closest("#spShortcutContext")) return;
    var shortcutNode =
      target && target.closest ? target.closest("[data-shortcut-id]") : null;
    var customId = shortcutNode
      ? shortcutNode.getAttribute("data-shortcut-id")
      : "";
    if (customId && customShortcutById(customId)) {
      openShortcutContext(customId, event.clientX, event.clientY);
      return;
    }
    hideShortcutContext();
    if (isShortcutBoardOpen() || activePanel) return;
    if (
      target &&
      target.closest &&
      target.closest(
        "a, button, input, textarea, select, label, form, .ls-dock, .ls-footer, .ls-quote, .ls-menu"
      )
    ) {
      return;
    }
    openShortcutBoard();
  });

  /* ---------- 全局快捷键 ---------- */

  document.addEventListener("keydown", function (event) {
    if (isAnyPanelOpen()) return;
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

    if (event.altKey && !event.ctrlKey && !event.metaKey && /^[1-4]$/.test(event.key)) {
      var engineIndex = Number(event.key) - 1;
      if (ENGINES[engineIndex]) {
        event.preventDefault();
        setEngine(ENGINES[engineIndex].id);
        setSearching(true);
        input.focus({ preventScroll: true });
      }
    }
  });

  /* ---------- 启动 ---------- */

  rebuildShortcuts();
  state.engine = engineById(readText(ENGINE_KEY)).id;
  state.quoteIndex = Math.floor(Date.now() / 86400000) % QUOTES.length;

  setEngine(state.engine);
  applyTheme(themePref());
  renderClock();
  renderHistory();
  renderQuote(false);
  renderDock();
  renderShortcutBoard();
  initShortcutSorting();
  updateSubmitLabel();
  applyFooterHidden(readText(FOOTER_HIDDEN_KEY) === "1");
  loadWallpapers();
  loadAuthStatus();

  window.setInterval(renderClock, 15000);
  window.setInterval(checkWallpaperDayChange, 60000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      renderClock();
      loadAuthStatus();
      checkWallpaperDayChange();
    }
  });
})();
