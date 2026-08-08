import {
  alignViewportToPixel,
  annotateSameYearGroups,
  boundChatHistory,
  buildRelations,
  computeLaneHeights,
  createLoadGeneration,
  densityPointerToCenter,
  exceedsDragThreshold,
  fitLaneScaleToHeight,
  filterPapers,
  getConnectedIds,
  getPaperTitle,
  horizontalEdgeOpacity,
  layoutYearGroupOffsets,
  nearestPaperNodeId,
  normalizePaper,
  paperNodeHitRadius,
  parseCSV,
  relationEdgeOpacity,
  resolveTitleLanguage,
  shouldRenderChatCompletion,
  splitVisibleItems,
  summarizePapers,
  togglePaperSelection,
  zoomViewport2D,
} from "./timeline-core.js?v=20260808-full-release-r2";

const NS = "http://www.w3.org/2000/svg";
const DATA_CACHE_VERSION = "20260808-full-release-r2";
const profileLoadGeneration = createLoadGeneration();
const TYPE_LABELS = { theory: "理论", algorithm: "算法", extension: "扩展", application: "应用" };
const RELATION_LABELS = {
  "method-inheritance": "方法继承",
  "method-extension": "方法扩展",
  "model-extension": "模型扩展",
  "application-transfer": "应用迁移",
  "empirical-comparison": "实验比较",
  "thematic-series": "同主题延续",
};
const INNOVATION_LEVELS = [
  { id: "核心创新", tone: "core" },
  { id: "显著扩展", tone: "major" },
  { id: "增量改进", tone: "incremental" },
  { id: "应用迁移", tone: "application" },
  { id: "证据不足", tone: "uncertain" },
];
const DEFAULT_STAGES = [
  { label: "早期探索", start: 2006, end: 2010 },
  { label: "方向拓展", start: 2011, end: 2015 },
  { label: "方法融合", start: 2016, end: 2020 },
  { label: "深化创新", start: 2021, end: 2026 },
];
const DEFAULT_FEATURES = { insights: true, laneRelations: false, sourceCoverage: false, sourceAbstracts: false, typedRelations: false };

const state = {
  profiles: [],
  profile: null,
  stages: DEFAULT_STAGES,
  features: DEFAULT_FEATURES,
  laneRelations: null,
  sourceCoverage: {},
  sourceAbstracts: {},
  typedRelations: [],
  citations: {},
  papers: [],
  insights: {},
  directions: [],
  allRelations: [],
  selectedDirections: new Set(),
  selectedTypes: new Set(Object.keys(TYPE_LABELS)),
  selectedInnovations: new Set(INNOVATION_LEVELS.map((level) => level.id)),
  representativeOnly: false,
  search: "",
  yearStart: 2006,
  yearEnd: 2026,
  viewStart: 2005.5,
  viewEnd: 2026.5,
  verticalScale: 1,
  fullMin: 2006,
  fullMax: 2026,
  selectedId: null,
  selectionActive: false,
  showRelations: true,
  drag: null,
  densityDrag: null,
  detailReturnFocusId: null,
  chatHistory: new Map(),
  chatRequestGeneration: new Map(),
  titleLanguage: "en",
};

const elements = {};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  cacheElements();
  bindStaticEvents();
  await setupProfiles();
}

async function setupProfiles() {
  try {
    const response = await fetch(`data/profiles.json?v=${DATA_CACHE_VERSION}`);
    state.profiles = response.ok ? await response.json() : [];
  } catch {
    state.profiles = [];
  }
  if (!Array.isArray(state.profiles) || !state.profiles.length) {
    // 回退：无注册表时退化为单一默认图谱（现有 data/ 目录）。
    state.profiles = [{ id: "optimization", name: "唐玉超 教授", role: "学术研究脉络", avatar: "唐", brandTitle: "优化算法研究图谱", accent: "#0756c9", dataDir: "data", features: { insights: true }, stages: DEFAULT_STAGES }];
  }
  buildProfileSwitcher();
  await loadProfile(resolveInitialProfileId());
}

function resolveInitialProfileId() {
  const fromUrl = new URLSearchParams(location.search).get("profile");
  if (fromUrl && state.profiles.some((profile) => profile.id === fromUrl)) return fromUrl;
  try {
    const stored = localStorage.getItem("active-profile");
    if (stored && state.profiles.some((profile) => profile.id === stored)) return stored;
  } catch {
    // localStorage 不可用时忽略，使用默认图谱。
  }
  return state.profiles[0].id;
}

async function loadProfile(profileId) {
  const loadGeneration = profileLoadGeneration.begin();
  const profile = state.profiles.find((item) => item.id === profileId) || state.profiles[0];
  state.profile = profile;
  state.features = { ...DEFAULT_FEATURES, ...(profile.features || {}) };
  state.stages = Array.isArray(profile.stages) && profile.stages.length ? profile.stages : DEFAULT_STAGES;
  applyProfileChrome(profile);
  syncProfileMenu();
  resetStateForLoad();
  elements.empty.hidden = true;
  elements.timelineStatus.textContent = "正在加载真实论文数据…";
  const dir = (profile.dataDir || "data").replace(/\/+$/, "");
  const bust = `?v=${DATA_CACHE_VERSION}`;
  try {
    const [directionsResponse, papersResponse, insights, pdfManifest, markdownManifest, titleTranslations, laneRelations, sourceCoverage, sourceAbstracts, typedRelations, citations] = await Promise.all([
      fetch(`${dir}/directions.json${bust}`),
      fetch(`${dir}/papers.csv${bust}`),
      state.features.insights
        ? fetch(`${dir}/paper-insights.json${bust}`).then((response) => response.ok ? response.json() : {}).catch(() => ({}))
        : Promise.resolve({}),
      fetch(`${dir}/pdf-manifest.json${bust}`).then((response) => response.ok ? response.json() : { available: [] }).catch(() => ({ available: [] })),
      fetch(`${dir}/markdown-manifest.json${bust}`).then((response) => response.ok ? response.json() : { available: [] }).catch(() => ({ available: [] })),
      state.features.insights
        ? fetch(`${dir}/paper-titles-zh.json${bust}`).then((response) => response.ok ? response.json() : { titles: {} }).catch(() => ({ titles: {} }))
        : Promise.resolve({ titles: {} }),
      state.features.laneRelations
        ? fetch(`${dir}/lane-relations.json${bust}`).then((response) => response.ok ? response.json() : null).catch(() => null)
        : Promise.resolve(null),
      state.features.sourceCoverage
        ? fetch(`${dir}/source-coverage.json${bust}`).then((response) => response.ok ? response.json() : { sources: {} }).catch(() => ({ sources: {} }))
        : Promise.resolve({ sources: {} }),
      state.features.sourceAbstracts
        ? fetch(`${dir}/source-abstracts.json${bust}`).then((response) => response.ok ? response.json() : { abstracts: {} }).catch(() => ({ abstracts: {} }))
        : Promise.resolve({ abstracts: {} }),
      state.features.typedRelations
        ? fetch(`${dir}/relations.json${bust}`).then((response) => response.ok ? response.json() : { relations: [] }).catch(() => ({ relations: [] }))
        : Promise.resolve({ relations: [] }),
      state.features.typedRelations
        ? fetch(`${dir}/citations.json${bust}`).then((response) => response.ok ? response.json() : {}).catch(() => ({}))
        : Promise.resolve({}),
    ]);
    if (!directionsResponse.ok || !papersResponse.ok) throw new Error("数据文件无法读取");
    const [directions, papersText] = await Promise.all([
      directionsResponse.json(),
      papersResponse.text(),
    ]);
    if (!profileLoadGeneration.isCurrent(loadGeneration)) return;
    state.directions = directions;
    state.insights = insights || {};
    state.laneRelations = laneRelations || null;
    state.sourceCoverage = sourceCoverage?.sources || {};
    state.sourceAbstracts = sourceAbstracts?.abstracts || {};
    state.typedRelations = Array.isArray(typedRelations?.relations) ? typedRelations.relations : [];
    state.citations = citations || {};
    const pdfAvailableIds = new Set(pdfManifest?.available || []);
    const markdownAvailableIds = new Set(markdownManifest?.available || []);
    state.papers = parseCSV(papersText)
      .map((paper) => normalizePaper({
        ...paper,
        titleZh: titleTranslations?.titles?.[paper.id] || "",
        innovationClass: state.insights[paper.id]?.innovation?.classification || "证据不足",
        pdfAvailable: pdfAvailableIds.has(paper.id),
        markdownAvailable: markdownAvailableIds.has(paper.id),
        sourceInfo: state.sourceCoverage[paper.id] || null,
        sourceAbstract: state.sourceAbstracts[paper.id] || null,
      }))
      .filter((paper) => paper.id && paper.year);
    if (state.features.typedRelations) {
      const parentsByTarget = new Map();
      state.typedRelations.forEach((relation) => {
        if (!parentsByTarget.has(relation.target)) parentsByTarget.set(relation.target, []);
        parentsByTarget.get(relation.target).push(relation.source);
      });
      state.papers.forEach((paper) => { paper.parents = parentsByTarget.get(paper.id) || []; });
      state.allRelations = state.typedRelations.map((relation) => ({
        source: relation.source,
        target: relation.target,
        crossDirection: state.papers.find((paper) => paper.id === relation.source)?.direction !== state.papers.find((paper) => paper.id === relation.target)?.direction,
      }));
    } else {
      state.allRelations = buildRelations(state.papers);
    }
    state.selectedDirections = new Set(state.directions.map((direction) => direction.id));
    const summary = summarizePapers(state.papers);
    state.fullMin = summary.minYear;
    state.fullMax = summary.maxYear;
    state.yearStart = summary.minYear;
    state.yearEnd = summary.maxYear;
    state.viewStart = summary.minYear - 0.5;
    state.viewEnd = summary.maxYear + 0.5;
    state.titleLanguage = readStoredTitleLanguage();
    configureYearControls(summary);
    buildFilterControls(summary);
    applyFeatureVisibility();
    state.verticalScale = getFittedLaneScale(state.papers);
    alignDefaultViewport();
    render();
    renderLaneRelations();
    persistActiveProfile(profile.id);
  } catch (error) {
    if (!profileLoadGeneration.isCurrent(loadGeneration)) return;
    elements.timelineStatus.textContent = `数据加载失败：${error.message}`;
    elements.empty.hidden = false;
    elements.empty.querySelector("strong").textContent = "数据加载失败";
    elements.empty.querySelector("p").textContent = "请通过 HTTP 服务访问本站。";
  }
}

function resetStateForLoad() {
  state.selectedId = null;
  state.selectionActive = false;
  state.representativeOnly = false;
  state.search = "";
  state.showRelations = true;
  state.selectedTypes = new Set(Object.keys(TYPE_LABELS));
  state.selectedInnovations = new Set(INNOVATION_LEVELS.map((level) => level.id));
  state.chatHistory = new Map();
  state.chatRequestGeneration = new Map();
  state.drag = null;
  state.densityDrag = null;
  state.detailReturnFocusId = null;
  setMobileModalBackground(false);
  elements.search.value = "";
  elements.detailPanel.classList.remove("open");
  elements.detailPanel.removeAttribute("role");
  elements.detailPanel.removeAttribute("aria-modal");
  elements.workspace.classList.add("detail-closed");
  elements.detailContent.hidden = true;
  elements.detailEmpty.hidden = false;
  const relationButton = document.querySelector("#toggle-relations");
  relationButton.classList.add("active");
  relationButton.setAttribute("aria-pressed", "true");
  elements.timelineScroll.scrollTop = 0;
}

function applyProfileChrome(profile) {
  document.title = profile.brandTitle || "研究图谱";
  const brandHeading = document.querySelector(".brand h1");
  if (brandHeading && profile.brandTitle) brandHeading.textContent = profile.brandTitle;
  const metaDescription = document.querySelector('meta[name="description"]');
  if (metaDescription && profile.description) metaDescription.setAttribute("content", profile.description);
  if (elements.profileName) elements.profileName.textContent = profile.name || "";
  if (elements.profileRole) elements.profileRole.textContent = profile.role || "";
  if (elements.profileAvatar) elements.profileAvatar.textContent = profile.avatar || "研";
  if (elements.footerNote) elements.footerNote.textContent = `${profile.brandTitle || "研究图谱"} · 数据仅用于学术检索与个人学习`;
  if (profile.accent) document.documentElement.style.setProperty("--profile-accent", profile.accent);
  if (elements.profileSwitch) elements.profileSwitch.title = `切换研究图谱（当前：${profile.name || ""}）`;
}

function applyFeatureVisibility() {
  const innovationSection = document.querySelector(".innovation-section");
  if (innovationSection) innovationSection.hidden = !state.features.insights;
  if (elements.titleLanguageButton) elements.titleLanguageButton.hidden = !state.features.insights;
}

function persistActiveProfile(profileId) {
  try {
    localStorage.setItem("active-profile", profileId);
  } catch {
    // 存储不可用时仅本次会话生效。
  }
  const url = new URL(location.href);
  url.searchParams.set("profile", profileId);
  history.replaceState(null, "", url);
}

function buildProfileSwitcher() {
  if (!elements.profileMenu) return;
  elements.profileMenu.innerHTML = state.profiles.map((profile) => `
    <button class="profile-option" type="button" role="option" data-profile="${escapeHTML(profile.id)}" style="--profile-accent:${escapeHTML(profile.accent || "#0756c9")}">
      <span class="profile-option-avatar">${escapeHTML(profile.avatar || "研")}</span>
      <span class="profile-option-id"><strong>${escapeHTML(profile.name || profile.id)}</strong><span>${escapeHTML(profile.role || "")}</span></span>
      <span class="material-symbols-rounded profile-option-check" aria-hidden="true">check</span>
    </button>`).join("");
  elements.profileMenu.querySelectorAll("[data-profile]").forEach((button) => button.addEventListener("click", () => {
    const id = button.dataset.profile;
    closeProfileMenu();
    if (id !== state.profile?.id) loadProfile(id);
  }));
}

function syncProfileMenu() {
  elements.profileMenu?.querySelectorAll("[data-profile]").forEach((button) => {
    const active = button.dataset.profile === state.profile?.id;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
}

function toggleProfileMenu() {
  if (!elements.profileMenu) return;
  elements.profileMenu.hidden ? openProfileMenu() : closeProfileMenu();
}

function openProfileMenu() {
  if (!elements.profileMenu) return;
  elements.profileMenu.hidden = false;
  elements.profileSwitch?.setAttribute("aria-expanded", "true");
}

function closeProfileMenu() {
  if (!elements.profileMenu) return;
  elements.profileMenu.hidden = true;
  elements.profileSwitch?.setAttribute("aria-expanded", "false");
}

function cacheElements() {
  Object.assign(elements, {
    app: document.querySelector("#app"),
    topbar: document.querySelector(".topbar"),
    workspace: document.querySelector(".workspace"),
    sidebar: document.querySelector("#sidebar"),
    mainView: document.querySelector(".main-view"),
    detailPanel: document.querySelector("#detail-panel"),
    detailClose: document.querySelector("#close-detail"),
    detailEmpty: document.querySelector("#detail-empty"),
    detailContent: document.querySelector("#detail-content"),
    scrim: document.querySelector("#scrim"),
    timeline: document.querySelector("#timeline"),
    timelineScroll: document.querySelector("#timeline-scroll"),
    canvasTools: document.querySelector(".canvas-tools"),
    canvasToolActions: document.querySelector(".canvas-tool-actions"),
    canvasToolToggle: document.querySelector("#toggle-canvas-tools"),
    timelineStatus: document.querySelector("#timeline-status"),
    empty: document.querySelector("#empty-state"),
    tooltip: document.querySelector("#tooltip"),
    search: document.querySelector("#search-input"),
    yearStart: document.querySelector("#year-start"),
    yearEnd: document.querySelector("#year-end"),
    yearStartLabel: document.querySelector("#year-start-label"),
    yearEndLabel: document.querySelector("#year-end-label"),
    directionList: document.querySelector("#direction-list"),
    typeList: document.querySelector("#type-list"),
    innovationList: document.querySelector("#innovation-list"),
    stageBand: document.querySelector("#stage-band"),
    stageCards: document.querySelector("#stage-cards"),
    summaryBody: document.querySelector("#summary-body"),
    densityStrip: document.querySelector("#density-strip"),
    viewportWindow: document.querySelector("#viewport-window"),
    exportButton: document.querySelector("#export-button"),
    exportMenu: document.querySelector("#export-menu"),
    titleLanguageButton: document.querySelector("#toggle-title-language"),
    profileSwitch: document.querySelector("#profile-switch"),
    profileMenu: document.querySelector("#profile-menu"),
    profileName: document.querySelector("#profile-name"),
    profileRole: document.querySelector("#profile-role"),
    profileAvatar: document.querySelector("#profile-avatar"),
    laneRelations: document.querySelector("#lane-relations"),
    laneRelationsSvg: document.querySelector("#lane-relations-svg"),
    laneRelationsLegend: document.querySelector("#lane-relations-legend"),
    footerNote: document.querySelector("#footer-note"),
  });
}

function configureYearControls(summary) {
  [elements.yearStart, elements.yearEnd].forEach((input) => {
    input.min = summary.minYear;
    input.max = summary.maxYear;
  });
  elements.yearStart.value = summary.minYear;
  elements.yearEnd.value = summary.maxYear;
  document.querySelector("#density-min").textContent = summary.minYear;
  document.querySelector("#density-max").textContent = summary.maxYear;
}

function buildFilterControls(summary) {
  elements.directionList.innerHTML = state.directions.map((direction) => `
    <button class="direction-filter active" type="button" data-direction="${direction.id}" style="--direction-color:${direction.color}" aria-pressed="true">
      <i aria-hidden="true"></i><span>${escapeHTML(direction.label)}</span><b>${summary.directionCounts.get(direction.id) || 0}</b>
    </button>`).join("");
  elements.typeList.innerHTML = Object.entries(TYPE_LABELS).map(([id, label]) => `
    <button class="type-filter active" type="button" data-type="${id}" aria-pressed="true"><i class="shape ${id}" aria-hidden="true"></i>${label}</button>`).join("");
  const innovationCounts = new Map();
  state.papers.forEach((paper) => innovationCounts.set(paper.innovationClass, (innovationCounts.get(paper.innovationClass) || 0) + 1));
  elements.innovationList.innerHTML = INNOVATION_LEVELS.map((level) => `
    <button class="innovation-filter active ${level.tone}" type="button" data-innovation="${level.id}" aria-pressed="true">
      <i aria-hidden="true"></i><span>${level.id}</span><b>${innovationCounts.get(level.id) || 0}</b>
    </button>`).join("");
  elements.stageBand.innerHTML = state.stages.map((stage) => `<div class="stage-pill"><span><strong>${stage.label}</strong>${stage.start}–${stage.end}</span></div>`).join("");
  document.querySelector("#total-count").textContent = summary.total;
  document.querySelector("#sidebar-total").textContent = summary.total;
  document.querySelector("#all-count").textContent = summary.total;
  document.querySelector("#representative-count").textContent = summary.representativeCount;
  document.querySelector("#featured-count").textContent = summary.representativeCount;
  document.querySelector("#year-span").textContent = summary.maxYear - summary.minYear + 1;
  document.querySelector("#relation-count").textContent = summary.relations.length;
}

function bindStaticEvents() {
  elements.search.addEventListener("input", () => {
    state.search = elements.search.value;
    render();
  });
  elements.yearStart.addEventListener("input", updateYearRange);
  elements.yearEnd.addEventListener("input", updateYearRange);
  elements.directionList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-direction]");
    if (!button) return;
    const id = button.dataset.direction;
    state.selectedDirections.has(id) ? state.selectedDirections.delete(id) : state.selectedDirections.add(id);
    syncFilterButtons();
    render();
  });
  elements.typeList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-type]");
    if (!button) return;
    const id = button.dataset.type;
    state.selectedTypes.has(id) ? state.selectedTypes.delete(id) : state.selectedTypes.add(id);
    syncFilterButtons();
    render();
  });
  elements.innovationList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-innovation]");
    if (!button) return;
    const id = button.dataset.innovation;
    if (state.selectedInnovations.has(id) && state.selectedInnovations.size === 1) return;
    state.selectedInnovations.has(id) ? state.selectedInnovations.delete(id) : state.selectedInnovations.add(id);
    syncFilterButtons();
    render();
  });
  document.querySelector("#all-directions").addEventListener("click", () => {
    state.selectedDirections = new Set(state.directions.map((direction) => direction.id));
    syncFilterButtons();
    render();
  });
  document.querySelector("#clear-directions").addEventListener("click", () => {
    state.selectedDirections = new Set(state.directions.map((direction) => direction.id));
    syncFilterButtons();
    render();
  });
  document.querySelector("#clear-types").addEventListener("click", () => {
    state.selectedTypes = new Set(Object.keys(TYPE_LABELS));
    syncFilterButtons();
    render();
  });
  document.querySelector("#clear-innovations").addEventListener("click", () => {
    state.selectedInnovations = new Set(INNOVATION_LEVELS.map((level) => level.id));
    syncFilterButtons();
    render();
  });
  document.querySelector("#representative-only").addEventListener("click", () => {
    state.representativeOnly = !state.representativeOnly;
    syncFilterButtons();
    render();
  });
  document.querySelector("#reset-all").addEventListener("click", resetAll);
  document.querySelector("#fit-view").addEventListener("click", fitView);
  document.querySelector("#zoom-in").addEventListener("click", () => zoomAt(0.78, 0.5, 0.5));
  document.querySelector("#zoom-out").addEventListener("click", () => zoomAt(1.25, 0.5, 0.5));
  document.querySelector("#toggle-relations").addEventListener("click", toggleRelations);
  elements.titleLanguageButton.addEventListener("click", toggleTitleLanguage);
  elements.profileSwitch?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleProfileMenu();
  });
  elements.canvasToolToggle.addEventListener("click", toggleCanvasTools);
  elements.canvasToolActions.addEventListener("click", () => {
    if (window.innerWidth <= 840) setCanvasToolsExpanded(false);
  });
  document.querySelector("#fullscreen").addEventListener("click", toggleFullscreen);
  document.querySelector("#close-detail").addEventListener("click", closeDetail);
  document.querySelector("#toggle-sidebar").addEventListener("click", () => openOverlay("sidebar"));
  document.querySelector("#close-sidebar").addEventListener("click", closeOverlays);
  elements.scrim.addEventListener("click", () => {
    if (elements.detailPanel.classList.contains("open")) closeDetail();
    else closeOverlays();
  });
  document.querySelector("#toggle-filter").addEventListener("click", () => {
    if (window.innerWidth <= 840) openOverlay("sidebar");
    else document.querySelector("#advanced-filters").scrollIntoView({ behavior: "smooth", block: "center" });
  });
  elements.exportButton.addEventListener("click", () => {
    const expanded = elements.exportButton.getAttribute("aria-expanded") === "true";
    elements.exportButton.setAttribute("aria-expanded", String(!expanded));
    elements.exportMenu.hidden = expanded;
  });
  document.querySelector("#export-svg").addEventListener("click", exportSVG);
  document.querySelector("#export-png").addEventListener("click", exportPNG);
  elements.timelineScroll.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  window.addEventListener("resize", debounce(() => {
    syncDetailModality();
    render();
  }, 100));
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".export-menu")) {
      elements.exportMenu.hidden = true;
      elements.exportButton.setAttribute("aria-expanded", "false");
    }
    if (!event.target.closest("#profile-menu") && !event.target.closest("#profile-switch")) closeProfileMenu();
  });
  elements.densityStrip.addEventListener("click", onDensityClick);
  elements.densityStrip.addEventListener("keydown", onDensityKeydown);
  elements.densityStrip.addEventListener("pointerdown", onDensityPointerDown);
  window.addEventListener("pointermove", onDensityPointerMove);
  window.addEventListener("pointerup", onDensityPointerUp);
  window.addEventListener("pointercancel", onDensityPointerUp);
}

function updateYearRange(event) {
  let start = Number(elements.yearStart.value);
  let end = Number(elements.yearEnd.value);
  if (start > end) {
    if (event.target === elements.yearStart) end = start;
    else start = end;
  }
  state.yearStart = start;
  state.yearEnd = end;
  elements.yearStart.value = start;
  elements.yearEnd.value = end;
  elements.yearStartLabel.value = start;
  elements.yearEndLabel.value = end;
  state.viewStart = start - 0.5;
  state.viewEnd = end + 0.5;
  render();
}

function syncFilterButtons() {
  elements.directionList.querySelectorAll("[data-direction]").forEach((button) => {
    const active = state.selectedDirections.has(button.dataset.direction);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  elements.typeList.querySelectorAll("[data-type]").forEach((button) => {
    const active = state.selectedTypes.has(button.dataset.type);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  elements.innovationList.querySelectorAll("[data-innovation]").forEach((button) => {
    const active = state.selectedInnovations.has(button.dataset.innovation);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const allActive = state.selectedDirections.size === state.directions.length;
  document.querySelector("#all-directions").classList.toggle("active", allActive && !state.representativeOnly);
  const representativeButton = document.querySelector("#representative-only");
  representativeButton.classList.toggle("active", state.representativeOnly);
  representativeButton.setAttribute("aria-pressed", String(state.representativeOnly));
}

function currentPapers() {
  return filterPapers(state.papers, {
    directions: state.selectedDirections,
    types: state.selectedTypes,
    innovations: state.selectedInnovations,
    representativeOnly: state.representativeOnly,
    search: state.search,
    yearStart: state.yearStart,
    yearEnd: state.yearEnd,
  });
}

function render() {
  if (!state.papers.length) return;
  const papers = currentPapers();
  if (state.selectedId && !papers.some((paper) => paper.id === state.selectedId)) closeDetail();
  document.querySelector("#result-count").textContent = papers.length;
  elements.timelineStatus.textContent = papers.length
    ? `${state.yearStart}–${state.yearEnd} · ${state.selectedDirections.size} 个方向 · 滚轮纵向滚动，缩放按钮调整视图，拖拽浏览`
    : "当前筛选条件下没有文献";
  elements.empty.hidden = papers.length > 0;
  drawTimeline(papers);
  renderDensity(papers);
  renderSummary(papers);
  syncTitleLanguageButton();
}

function paperTitle(paper) {
  return getPaperTitle(paper, state.titleLanguage);
}

function readStoredTitleLanguage() {
  const isMobile = window.matchMedia?.("(max-width: 840px)").matches ?? window.innerWidth <= 840;
  try {
    return resolveTitleLanguage(localStorage.getItem("paper-title-language"), isMobile);
  } catch {
    return resolveTitleLanguage(null, isMobile);
  }
}

function setCanvasToolsExpanded(expanded) {
  elements.canvasTools.classList.toggle("expanded", expanded);
  elements.canvasToolToggle.setAttribute("aria-expanded", String(expanded));
  elements.canvasToolToggle.setAttribute("aria-label", expanded ? "收起画布工具" : "展开画布工具");
  elements.canvasToolToggle.title = expanded ? "收起画布工具" : "展开画布工具";
}

function toggleCanvasTools() {
  setCanvasToolsExpanded(!elements.canvasTools.classList.contains("expanded"));
}

function toggleTitleLanguage() {
  state.titleLanguage = state.titleLanguage === "en" ? "zh" : "en";
  try {
    localStorage.setItem("paper-title-language", state.titleLanguage);
  } catch {
    // The switch still works for this session when storage is unavailable.
  }
  render();
  const selectedPaper = state.papers.find((paper) => paper.id === state.selectedId);
  if (selectedPaper && elements.detailPanel.classList.contains("open")) renderDetail(selectedPaper);
}

function syncTitleLanguageButton() {
  const showingChinese = state.titleLanguage === "zh";
  const targetLanguage = showingChinese ? "英文" : "中文";
  elements.titleLanguageButton.classList.toggle("active", showingChinese);
  elements.titleLanguageButton.setAttribute("aria-pressed", String(showingChinese));
  elements.titleLanguageButton.setAttribute("aria-label", `切换为${targetLanguage}标题`);
  elements.titleLanguageButton.title = `切换为${targetLanguage}标题`;
  elements.titleLanguageButton.querySelector("span").textContent = showingChinese ? "EN" : "中";
}

function drawTimeline(papers) {
  const width = Math.max(elements.timelineScroll.clientWidth, 760);
  const visibleDirections = state.directions.filter((direction) => state.selectedDirections.has(direction.id));
  const top = 34;
  const laneHeights = computeLaneHeights(visibleDirections, papers, state.verticalScale);
  const laneMetrics = new Map();
  let laneTop = top;
  visibleDirections.forEach((direction) => {
    const laneHeight = laneHeights.get(direction.id) || 72;
    laneMetrics.set(direction.id, { top: laneTop, height: laneHeight });
    laneTop += laneHeight;
  });
  const height = laneTop + 4;
  const margin = { left: width < 900 ? 128 : 150, right: 28 };
  const plotWidth = width - margin.left - margin.right;
  const x = (year) => margin.left + ((year - state.viewStart) / (state.viewEnd - state.viewStart)) * plotWidth;
  elements.timeline.setAttribute("viewBox", `0 0 ${width} ${height}`);
  elements.timeline.setAttribute("height", height);
  elements.timeline.innerHTML = "";
  addSvgDefinitions();

  visibleDirections.forEach((direction, laneIndex) => {
    const metric = laneMetrics.get(direction.id);
    const laneY = metric.top;
    const laneHeight = metric.height;
    const lanePapers = papers.filter((paper) => paper.direction === direction.id);
    elements.timeline.append(svg("rect", { x: 0, y: laneY, width, height: laneHeight, class: `lane-background ${laneIndex % 2 ? "alt" : ""}` }));
    elements.timeline.append(svg("line", { x1: 0, x2: width, y1: laneY + laneHeight, y2: laneY + laneHeight, class: "lane-divider" }));
    elements.timeline.append(svg("line", { x1: margin.left, x2: width - margin.right, y1: laneY + laneHeight / 2, y2: laneY + laneHeight / 2, class: "lane-center" }));
    const label = svg("text", { x: 16, y: laneY + 27, class: "lane-label", fill: direction.color });
    label.textContent = direction.label;
    const count = svg("text", { x: 16, y: laneY + 45, class: "lane-count" });
    count.textContent = `${lanePapers.length} 篇 · ${truncate(direction.description, width < 900 ? 11 : 16)}`;
    elements.timeline.append(label, count);
  });

  for (let year = Math.ceil(state.viewStart); year <= Math.floor(state.viewEnd); year += 1) {
    const yearX = x(year);
    if (yearX < margin.left || yearX > width - margin.right) continue;
    elements.timeline.append(svg("line", { x1: yearX, x2: yearX, y1: top - 5, y2: height, class: `year-line ${year % 5 === 0 ? "major" : ""}` }));
    const label = svg("text", { x: yearX, y: 20, class: "year-label", "text-anchor": "middle" });
    label.textContent = year;
    elements.timeline.append(label);
  }

  const positions = layoutNodes(papers, visibleDirections, x, laneMetrics);
  drawRelations(papers, positions, width, margin);
  const connected = getConnectedIds(state.allRelations, state.selectionActive ? state.selectedId : null);
  const cardIds = new Set(state.selectionActive && state.selectedId ? [state.selectedId] : []);
  positions.forEach((position, id) => drawPaperNode(position, papers.find((paper) => paper.id === id), width, margin, connected, cardIds.has(id)));
}

function addSvgDefinitions() {
  const defs = svg("defs");
  const marker = svg("marker", { id: "arrow", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" });
  marker.append(svg("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "#8fa0b6" }));
  defs.append(marker);
  elements.timeline.append(defs);
}

function layoutNodes(papers, directions, x, laneMetrics) {
  const positions = new Map();
  const sameYearGroups = annotateSameYearGroups(papers);
  directions.forEach((direction) => {
    const metric = laneMetrics.get(direction.id);
    const byYear = new Map();
    const offsetsByYear = new Map();
    papers.filter((paper) => paper.direction === direction.id)
      .sort((a, b) => a.year - b.year || b.importance - a.importance)
      .forEach((paper) => {
        const count = byYear.get(paper.year) || 0;
        byYear.set(paper.year, count + 1);
        const maxOffset = Math.max(18, metric.height / 2 - 15);
        const group = sameYearGroups.get(paper.id) || { size: 1, extra: 0 };
        if (!offsetsByYear.has(paper.year)) {
          offsetsByYear.set(paper.year, layoutYearGroupOffsets(group.size, maxOffset));
        }
        const offset = offsetsByYear.get(paper.year)[count] || { yearOffset: 0, yOffset: 0 };
        const center = metric.top + metric.height / 2;
        positions.set(paper.id, {
          x: x(paper.year + offset.yearOffset),
          y: center + offset.yOffset,
          slot: count,
          groupSize: group.size,
          groupExtra: group.extra,
        });
      });
  });
  return positions;
}

function drawRelations(papers, positions, width, margin) {
  if (!state.showRelations) return;
  const visibleIds = new Set(papers.map((paper) => paper.id));
  state.allRelations.forEach((relation) => {
    if (!visibleIds.has(relation.source) || !visibleIds.has(relation.target)) return;
    const source = positions.get(relation.source);
    const target = positions.get(relation.target);
    if (!source || !target) return;
    const edgeOpacity = relationEdgeOpacity(source.x, target.x, margin.left, width - margin.right);
    if (edgeOpacity <= 0) return;
    const midX = (source.x + target.x) / 2;
    const related = state.selectionActive && (relation.source === state.selectedId || relation.target === state.selectedId);
    const dimmed = state.selectionActive && !related;
    elements.timeline.append(svg("path", {
      d: `M ${source.x} ${source.y} C ${midX} ${source.y}, ${midX} ${target.y}, ${target.x} ${target.y}`,
      class: `relation-path ${relation.crossDirection ? "cross" : ""} ${related ? "related" : ""} ${dimmed ? "dimmed" : ""}`,
      style: `--edge-opacity:${edgeOpacity}`,
    }));
  });
}

function drawPaperNode(position, paper, width, margin, connected, showCard) {
  if (!paper) return;
  const edgeOpacity = horizontalEdgeOpacity(position.x, margin.left, width - margin.right);
  if (edgeOpacity <= 0) return;
  const direction = state.directions.find((item) => item.id === paper.direction);
  const radius = 4 + paper.importance * 1.1;
  const group = svg("g", {
    class: `paper-node ${paper.id === state.selectedId ? "selected" : ""} ${state.selectionActive && !connected.has(paper.id) ? "dimmed" : ""}`,
    tabindex: 0,
    role: "button",
    "aria-label": `${paper.year} 年，${paperTitle(paper)}`,
    style: `--edge-opacity:${edgeOpacity}`,
  });
  group.dataset.id = paper.id;
  group.dataset.x = String(position.x);
  group.dataset.y = String(position.y);
  group.append(svg("circle", {
    cx: position.x,
    cy: position.y,
    r: paperNodeHitRadius(radius),
    class: "node-hit-target",
    "aria-hidden": "true",
  }));
  group.append(svg("circle", { cx: position.x, cy: position.y, r: radius + 6, class: "selection-halo" }));
  if (paper.representative) group.append(svg("circle", { cx: position.x, cy: position.y, r: radius + 3.5, class: "representative-halo" }));
  group.append(createNodeShape(paper.type, position.x, position.y, radius, direction?.color || "#60748d"));

  if (showCard) group.append(createNodeCard(position, paper, radius, width));
  else if (position.groupExtra > 0 && position.slot === position.groupSize - 1) {
    const badge = svg("g", { class: "node-card" });
    const badgeTitle = svg("title");
    badgeTitle.textContent = `同一研究方向、同一年另有 ${position.groupExtra} 篇论文，所有节点均已显示`;
    badge.append(badgeTitle);
    badge.append(svg("circle", { cx: position.x + 14, cy: position.y, r: 9, class: "cluster-badge" }));
    const text = svg("text", { x: position.x + 14, y: position.y + 3, class: "cluster-text", "text-anchor": "middle" });
    text.textContent = `+${position.groupExtra}`;
    badge.append(text);
    group.append(badge);
  }
  group.addEventListener("pointerenter", (event) => showTooltip(event, paper, position.groupExtra));
  group.addEventListener("pointermove", moveTooltip);
  group.addEventListener("pointerleave", hideTooltip);
  group.addEventListener("focus", (event) => showTooltip(event, paper, position.groupExtra));
  group.addEventListener("blur", hideTooltip);
  group.addEventListener("click", (event) => {
    event.stopPropagation();
    const clickedCard = event.target.closest?.(".node-card");
    selectPaper(clickedCard ? paper.id : paperIdNearestPointer(event, paper.id));
  });
  group.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectPaper(paper.id);
    }
  });
  elements.timeline.append(group);
}

function paperIdNearestPointer(event, fallbackId) {
  const matrix = elements.timeline.getScreenCTM?.();
  if (!matrix) return fallbackId;
  const point = elements.timeline.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const local = point.matrixTransform(matrix.inverse());
  const nodes = [...elements.timeline.querySelectorAll(".paper-node")].map((node) => ({
    id: node.dataset.id,
    x: Number(node.dataset.x),
    y: Number(node.dataset.y),
  }));
  return nearestPaperNodeId(nodes, local.x, local.y) || fallbackId;
}

function createNodeShape(type, x, y, radius, color) {
  let shape;
  if (type === "theory") shape = svg("circle", { cx: x, cy: y, r: radius });
  else if (type === "extension") shape = svg("path", { d: `M ${x} ${y-radius} L ${x+radius} ${y} L ${x} ${y+radius} L ${x-radius} ${y} Z` });
  else if (type === "application") shape = svg("path", { d: `M ${x-radius} ${y} L ${x-radius/2} ${y-radius*.86} L ${x+radius/2} ${y-radius*.86} L ${x+radius} ${y} L ${x+radius/2} ${y+radius*.86} L ${x-radius/2} ${y+radius*.86} Z` });
  else shape = svg("rect", { x: x-radius, y: y-radius, width: radius*2, height: radius*2, rx: 1.5 });
  shape.setAttribute("fill", color);
  shape.setAttribute("stroke", darken(color));
  shape.setAttribute("class", "node-shape");
  return shape;
}

function createNodeCard(position, paper, radius, width) {
  const cardWidth = paper.importance >= 5 ? 174 : 154;
  const cardHeight = 34;
  const placeLeft = position.x + radius + 8 + cardWidth > width - 18;
  const cardX = placeLeft ? position.x - radius - 8 - cardWidth : position.x + radius + 8;
  const cardY = position.y - cardHeight / 2;
  const group = svg("g", { class: `node-card ${paper.representative ? "representative" : ""}` });
  group.append(svg("rect", { x: cardX, y: cardY, width: cardWidth, height: cardHeight, rx: 4, class: "node-card-bg" }));
  const title = svg("text", { x: cardX + 8, y: cardY + 13, class: "node-card-title" });
  title.textContent = truncate(paperTitle(paper), cardWidth > 160 ? 25 : 21);
  const meta = svg("text", { x: cardX + 8, y: cardY + 26, class: "node-card-meta" });
  meta.textContent = `${paper.year} · ${TYPE_LABELS[paper.type] || paper.type}${paper.representative ? " · 代表作" : ""}`;
  group.append(title, meta);
  return group;
}

function selectPaper(id) {
  const nextSelection = togglePaperSelection(state.selectedId, id);
  if (!nextSelection.open) {
    closeDetail();
    return;
  }
  state.selectedId = nextSelection.selectedId;
  state.selectionActive = true;
  const paper = state.papers.find((item) => item.id === id);
  if (!paper) return;
  renderDetail(paper);
  elements.workspace.classList.remove("detail-closed");
  elements.detailPanel.classList.add("open");
  if (window.innerWidth <= 1120) {
    state.detailReturnFocusId = id;
    syncDetailModality();
    elements.detailClose.focus({ preventScroll: true });
  } else {
    state.detailReturnFocusId = null;
    syncDetailModality();
  }
  render();
}

function renderInsightList(items, emptyText = "暂无可核验信息") {
  const values = Array.isArray(items) ? items.filter(Boolean) : [];
  return values.length
    ? `<ul class="insight-list">${values.map((item) => `<li>${escapeHTML(item)}</li>`).join("")}</ul>`
    : `<p class="insight-empty">${emptyText}</p>`;
}

function renderInsightText(label, value) {
  if (!value) return "";
  return `<div class="insight-block"><h5>${label}</h5><p>${escapeHTML(value)}</p></div>`;
}

function insightModelLabel(generatedBy) {
  const model = String(generatedBy || "").toLowerCase();
  if (model.includes("gemini-3.1-pro")) return "ANTIGRAVITY · GEMINI 3.1 PRO";
  if (model.includes("grok-4.5")) return "GROK 4.5";
  return "AI PAPER REVIEW";
}

function renderInsightDetails(insight) {
  if (!insight?.innovation || !insight?.overview) {
    return `<section class="detail-section insight-unavailable"><h4>AI 论文精读</h4><p>当前论文的结构化精读数据暂不可用，原始摘要与演化关系仍可正常查看。</p></section>`;
  }
  const { innovation, overview } = insight;
  const score = Math.max(1, Math.min(5, Number(innovation.score) || 1));
  const confidence = Math.round((Number(innovation.confidence) || 0) * 100);
  const sourceLabel = insight.source_mode === "fulltext"
    ? "全文精读"
    : insight.source_mode === "metadata-only" ? "元数据判断" : "摘要判断";
  const sourceClass = insight.source_mode === "fulltext" ? "fulltext" : "abstract-only";
  const classTone = {
    "核心创新": "core",
    "显著扩展": "major",
    "增量改进": "incremental",
    "应用迁移": "application",
    "证据不足": "uncertain",
  }[innovation.classification] || "uncertain";
  const meter = Array.from({ length: 5 }, (_, index) => `<i class="${index < score ? "active" : ""}"></i>`).join("");

  return `
    <section class="innovation-card ${classTone}" aria-label="创新性判断">
      <div class="innovation-heading">
        <div><span class="eyebrow">${insightModelLabel(insight.generated_by)} · NOVELTY REVIEW</span><h4>创新性判断</h4></div>
        <span class="innovation-badge">${escapeHTML(innovation.classification || "证据不足")}</span>
      </div>
      <p class="innovation-verdict">${escapeHTML(innovation.verdict || overview.one_sentence_contribution || "暂无判断")}</p>
      <div class="innovation-metrics">
        <span class="source-badge ${sourceClass}">${sourceLabel}</span>
        <span class="innovation-score" aria-label="创新性评分 ${score} / 5">${meter}<b>${score}/5</b></span>
        <span>置信度 ${confidence}%</span>
      </div>
    </section>

    <details class="insight-details" open>
      <summary><span>创新从哪里来</span><small>继承、增量与核心创新</small></summary>
      <div class="insight-details-body">
        <div class="insight-grid">
          <section><h5>继承基础</h5>${renderInsightList(innovation.inherited_foundations)}</section>
          <section><h5>增量推进</h5>${renderInsightList(innovation.incremental_advances)}</section>
        </div>
        <section class="core-innovation-list"><h5>核心创新点</h5>${renderInsightList(innovation.core_innovations)}</section>
        <section><h5>实现与实验变化</h5>${renderInsightList(innovation.implementation_or_experimental_changes)}</section>
        <aside class="evidence-note"><b>证据边界</b><p>${escapeHTML(innovation.evidence_boundary || "未提供证据边界说明")}</p></aside>
      </div>
    </details>

    <details class="insight-details">
      <summary><span>论文精读</span><small>问题、方法与主要结论</small></summary>
      <div class="insight-details-body">
        <p class="insight-callout">${escapeHTML(overview.one_sentence_contribution || "暂无一句话贡献")}</p>
        ${renderInsightText("研究问题", overview.research_problem)}
        ${renderInsightText("核心方法", overview.core_method)}
        <section><h5>主要发现</h5>${renderInsightList(overview.main_findings)}</section>
      </div>
    </details>

    <details class="insight-details">
      <summary><span>理论、实验与边界</span><small>保证、验证与局限</small></summary>
      <div class="insight-details-body">
        ${renderInsightText("理论保证", overview.theoretical_guarantee)}
        ${renderInsightText("实验或算例", overview.experiments_or_examples)}
        ${renderInsightText("局限性", overview.limitations)}
      </div>
    </details>

    <details class="insight-details">
      <summary><span>研究脉络</span><small>前序基础与谱系位置</small></summary>
      <div class="insight-details-body">
        ${renderInsightText("谱系位置", insight.lineage_position)}
        <section><h5>比较依据</h5>${renderInsightList(innovation.comparison_basis)}</section>
      </div>
    </details>`;
}

function renderDetail(paper) {
  const direction = state.directions.find((item) => item.id === paper.direction);
  const insight = state.insights[paper.id];
  const relations = state.features.typedRelations
    ? state.typedRelations.filter((relation) => relation.source === paper.id || relation.target === paper.id).map((relation) => {
      const incoming = relation.target === paper.id;
      const relatedId = incoming ? relation.source : relation.target;
      return {
        paper: state.papers.find((item) => item.id === relatedId),
        icon: incoming ? "subdirectory_arrow_left" : "subdirectory_arrow_right",
        label: `${incoming ? "承接" : "延伸"} · ${RELATION_LABELS[relation.type] || relation.type}`,
        evidence: relation.evidence || "",
      };
    }).filter((relation) => relation.paper)
    : [
      ...paper.parents.map((id) => state.papers.find((item) => item.id === id)).filter(Boolean).map((item) => ({ paper: item, icon: "subdirectory_arrow_left", label: "继承自", evidence: "" })),
      ...state.papers.filter((item) => item.parents.includes(paper.id)).map((item) => ({ paper: item, icon: "subdirectory_arrow_right", label: "延伸至", evidence: "" })),
    ];
  const citationIncoming = (state.citations[paper.id] || []).map((id) => state.papers.find((item) => item.id === id)).filter(Boolean);
  const citationOutgoing = Object.entries(state.citations)
    .filter(([, sourceIds]) => Array.isArray(sourceIds) && sourceIds.includes(paper.id))
    .map(([id]) => state.papers.find((item) => item.id === id)).filter(Boolean);
  const sourceInfo = paper.sourceInfo || {};
  const evidenceLabel = {
    fulltext: "本地全文精读",
    "open-access-fulltext": "开放获取全文",
    abstract: "论文摘要",
    "doi-metadata": "DOI 元数据/摘要",
    "bibliographic-metadata": "书目信息",
  }[sourceInfo.evidenceMode] || "来源待核验";
  const doiUrl = paper.doi ? `https://doi.org/${encodeURIComponent(paper.doi)}` : "";
  const externalUrl = (paper.url && paper.url.trim()) || doiUrl;
  const pdfUrl = paper.pdfAvailable ? `/api/papers/${paper.id}/pdf` : "";
  const markdownUrl = paper.markdownAvailable ? `/api/papers/${paper.id}/md` : "";
  const chatHistory = state.chatHistory.get(paper.id) || [];
  const sourceAbstractText = paper.sourceAbstract?.text || "";
  const displaySummary = sourceAbstractText || paper.summary || "暂无摘要";
  const summaryHeading = sourceAbstractText ? "原文摘要" : "内容摘要";
  const abstractSource = sourceAbstractText && paper.sourceAbstract?.provider
    ? `<small class="abstract-source">来源：${escapeHTML(paper.sourceAbstract.provider)}</small>`
    : "";
  elements.detailEmpty.hidden = true;
  elements.detailContent.hidden = false;
  elements.detailContent.innerHTML = `
    <div class="detail-tags">
      <span class="detail-tag" style="color:${direction?.color || "#5b6d83"}">${escapeHTML(direction?.label || paper.direction)}</span>
      <span class="detail-tag">${paper.year}</span>
      <span class="detail-tag">${TYPE_LABELS[paper.type] || escapeHTML(paper.type)}</span>
      ${paper.representative ? '<span class="detail-tag representative">代表作</span>' : ""}
    </div>
    <h3>${escapeHTML(paperTitle(paper))}</h3>
    <dl class="detail-meta">
      <dt>作者</dt><dd>${escapeHTML(paper.authors || "—")}</dd>
      ${paper.center_members || sourceInfo.member ? `<dt>中心成员</dt><dd>${escapeHTML((paper.center_members || sourceInfo.member).replace(/\|/gu, "、"))}</dd>` : ""}
      ${paper.relevance ? `<dt>相关性</dt><dd>${escapeHTML(paper.relevance)}</dd>` : ""}
      ${state.features.sourceCoverage ? `<dt>证据来源</dt><dd>${escapeHTML(evidenceLabel)}</dd>` : ""}
      <dt>期刊</dt><dd>${escapeHTML(paper.journal || "—")}</dd>
      <dt>DOI</dt><dd>${doiUrl ? `<a href="${doiUrl}" target="_blank" rel="noopener">${escapeHTML(paper.doi)}</a>` : "—"}</dd>
    </dl>
    ${state.features.insights ? renderInsightDetails(insight) : ""}
    <section class="detail-section"><h4>${summaryHeading}</h4>${abstractSource}<p>${escapeHTML(displaySummary)}</p></section>
    <section class="detail-section"><h4>关键词</h4><div class="keyword-list">${(paper.keywords || "暂无关键词").split(/[,，]/).map((keyword) => `<span>${escapeHTML(keyword.trim())}</span>`).join("")}</div></section>
    <section class="detail-section"><h4>演化关系 · ${relations.length}</h4><div class="relation-list">${relations.length ? relations.map((relation) => `
      <button class="relation-item" type="button" data-paper-id="${relation.paper.id}">
        <span class="material-symbols-rounded" aria-hidden="true">${relation.icon}</span><span><b>${relation.label}</b> · ${relation.paper.year}<br>${escapeHTML(paperTitle(relation.paper))}${relation.evidence ? `<small>${escapeHTML(relation.evidence)}</small>` : ""}</span>
      </button>`).join("") : "<p>当前数据中未标注直接关联论文。</p>"}</div></section>
    ${state.features.typedRelations ? `<details class="detail-section citation-details"><summary>语料库内引用 · ${citationIncoming.length + citationOutgoing.length}</summary><div class="relation-list">
      ${renderCitationItems(citationIncoming, "引用自", "format_quote")}
      ${renderCitationItems(citationOutgoing, "被引用", "reply")}
      ${citationIncoming.length + citationOutgoing.length ? "" : "<p>OpenAlex 数据中未发现语料库内引用。</p>"}
    </div></details>` : ""}
    <div class="detail-actions ${pdfUrl ? "has-pdf" : ""}">
      ${pdfUrl ? `<a class="primary-link full-width" href="${pdfUrl}" target="_blank" rel="noopener"><span class="material-symbols-rounded">menu_book</span>阅读 PDF</a>` : ""}
      ${markdownUrl ? `<a class="secondary-link" href="${markdownUrl}" target="_blank" rel="noopener"><span class="material-symbols-rounded">article</span>查看 MD</a>` : ""}
      ${externalUrl ? `<a class="${pdfUrl ? "secondary-link" : "primary-link"}" href="${externalUrl}" target="_blank" rel="noopener"><span class="material-symbols-rounded">open_in_new</span>访问论文</a>` : `<span class="${pdfUrl ? "secondary-link" : "primary-link"}" aria-disabled="true">暂无链接</span>`}
    </div>
    ${paper.markdownAvailable ? `
    <section class="paper-chat" data-paper-chat="${paper.id}">
      <div class="paper-chat-heading">
        <div><span class="eyebrow">GLM-4.7-FLASH</span><h4>围绕当前论文提问</h4></div>
        <small>自动引用当前文章 MD 与本轮对话</small>
      </div>
      <div class="paper-chat-messages" aria-live="polite">${renderChatMessages(chatHistory)}</div>
      <form class="paper-chat-form" data-chat-form="${paper.id}">
        <textarea name="message" rows="3" placeholder="例如：这篇文章相对前序工作的增量在哪里？"></textarea>
        <button type="submit"><span class="material-symbols-rounded">send</span>发送</button>
      </form>
    </section>` : ""}`;
  elements.detailContent.querySelectorAll("[data-paper-id]").forEach((button) => button.addEventListener("click", () => selectPaper(button.dataset.paperId)));
  elements.detailContent.querySelectorAll("[data-chat-form]").forEach((form) => form.addEventListener("submit", (event) => sendPaperChatMessage(event, paper)));
}

function renderCitationItems(items, label, icon) {
  const { visible, remaining } = splitVisibleItems(items, 20);
  const renderItem = (item) => `<button class="relation-item" type="button" data-paper-id="${item.id}"><span class="material-symbols-rounded" aria-hidden="true">${icon}</span><span><b>${label}</b> · ${item.year}<br>${escapeHTML(paperTitle(item))}</span></button>`;
  return `${visible.map(renderItem).join("")}${remaining.length ? `
    <details class="citation-overflow">
      <summary>展开剩余 ${remaining.length} 条</summary>
      ${remaining.map(renderItem).join("")}
    </details>` : ""}`;
}

function renderChatMessages(messages) {
  if (!messages.length) return '<p class="paper-chat-empty">问题会自动带上当前论文信息、MinerU Markdown 摘录和本轮对话上下文。</p>';
  return messages.map((message) => `
    <div class="paper-chat-message ${message.role}">
      <b>${message.role === "user" ? "你" : "GLM"}</b>
      <p>${escapeHTML(message.content)}</p>
    </div>`).join("");
}

function paperChatPayload(paper, message, history) {
  return {
    message,
    history,
    paper: {
      id: paper.id,
      title: paper.title,
      year: paper.year,
      authors: paper.authors,
      journal: paper.journal,
      doi: paper.doi,
      summary: paper.summary,
    },
  };
}

async function sendPaperChatMessage(event, paper) {
  event.preventDefault();
  const form = event.currentTarget;
  const textarea = form.elements.message;
  const button = form.querySelector("button");
  const message = textarea.value.trim();
  if (!message) return;

  const requestGeneration = (state.chatRequestGeneration.get(paper.id) || 0) + 1;
  state.chatRequestGeneration.set(paper.id, requestGeneration);
  const history = boundChatHistory([...(state.chatHistory.get(paper.id) || []), { role: "user", content: message }]);
  state.chatHistory.set(paper.id, history);
  renderDetail(paper);

  try {
    const activeForm = elements.detailContent.querySelector(`[data-chat-form="${paper.id}"]`);
    const activeButton = activeForm?.querySelector("button");
    if (activeButton) {
      activeButton.disabled = true;
      activeButton.innerHTML = '<span class="material-symbols-rounded">hourglass_top</span>思考中';
    }
    const response = await fetch(`/api/papers/${paper.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(paperChatPayload(paper, message, history.slice(0, -1))),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (state.chatRequestGeneration.get(paper.id) !== requestGeneration) return;
    state.chatHistory.set(paper.id, boundChatHistory([...history, { role: "assistant", content: payload.reply || "GLM 未返回内容。" }]));
  } catch (error) {
    if (state.chatRequestGeneration.get(paper.id) !== requestGeneration) return;
    state.chatHistory.set(paper.id, boundChatHistory([...history, { role: "assistant", content: `请求失败：${error.message}` }]));
  }
  if (shouldRenderChatCompletion({
    selectedPaperId: state.selectedId,
    requestedPaperId: paper.id,
    activeGeneration: state.chatRequestGeneration.get(paper.id),
    requestGeneration,
    detailOpen: elements.detailPanel.classList.contains("open"),
  })) renderDetail(paper);
}

function closeDetail() {
  const returnFocusId = state.detailReturnFocusId;
  state.detailReturnFocusId = null;
  state.selectedId = null;
  state.selectionActive = false;
  elements.detailPanel.classList.remove("open");
  elements.detailPanel.removeAttribute("role");
  elements.detailPanel.removeAttribute("aria-modal");
  setMobileModalBackground(false);
  elements.workspace.classList.add("detail-closed");
  elements.detailContent.hidden = true;
  elements.detailEmpty.hidden = false;
  closeOverlays();
  if (state.papers.length) render();
  if (returnFocusId) focusPaperNode(returnFocusId);
}

function focusPaperNode(id) {
  const node = [...elements.timeline.querySelectorAll(".paper-node")]
    .find((item) => item.dataset.id === id);
  node?.focus({ preventScroll: true });
}

function setMobileModalBackground(hidden) {
  [elements.topbar, elements.sidebar, elements.mainView].filter(Boolean).forEach((background) => {
    background.inert = hidden;
    if (hidden) background.setAttribute("aria-hidden", "true");
    else background.removeAttribute("aria-hidden");
  });
}

function syncDetailModality() {
  const isMobileDialog = window.innerWidth <= 1120
    && Boolean(state.selectedId)
    && elements.detailPanel.classList.contains("open");
  if (isMobileDialog) {
    elements.detailPanel.setAttribute("role", "dialog");
    elements.detailPanel.setAttribute("aria-modal", "true");
    elements.scrim.hidden = false;
    document.body.style.overflow = "hidden";
    setMobileModalBackground(true);
    return;
  }
  elements.detailPanel.removeAttribute("role");
  elements.detailPanel.removeAttribute("aria-modal");
  setMobileModalBackground(false);
  if (!elements.sidebar.classList.contains("open")) {
    elements.scrim.hidden = true;
    document.body.style.overflow = "";
  }
}

function trapDetailFocus(event) {
  if (window.innerWidth > 1120 || !state.selectedId || !elements.detailPanel.classList.contains("open")) return false;
  const focusable = [...elements.detailPanel.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
    .filter((item) => !item.hidden && item.getAttribute("aria-hidden") !== "true");
  if (!focusable.length) {
    event.preventDefault();
    elements.detailPanel.focus({ preventScroll: true });
    return true;
  }
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && (document.activeElement === first || !elements.detailPanel.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !elements.detailPanel.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
  return true;
}

function renderDensity(papers) {
  const counts = new Map();
  papers.forEach((paper) => counts.set(paper.year, (counts.get(paper.year) || 0) + 1));
  const peak = Math.max(1, ...counts.values());
  elements.densityStrip.innerHTML = Array.from({ length: state.fullMax - state.fullMin + 1 }, (_, index) => {
    const year = state.fullMin + index;
    const count = counts.get(year) || 0;
    return `<i title="${year} 年：${count} 篇" style="height:${Math.max(2, count / peak * 22)}px"></i>`;
  }).join("");
  const leftInset = 66;
  const rightInset = 66;
  const usableWidth = Math.max(20, elements.densityStrip.parentElement.clientWidth - leftInset - rightInset);
  const fullSpan = Math.max(1, state.fullMax - state.fullMin);
  const left = clamp((state.viewStart - state.fullMin) / fullSpan, 0, 1);
  const right = clamp((state.viewEnd - state.fullMin) / fullSpan, 0, 1);
  elements.viewportWindow.style.left = `${leftInset + left * usableWidth}px`;
  elements.viewportWindow.style.width = `${Math.max(12, (right - left) * usableWidth)}px`;
  const center = clamp((state.viewStart + state.viewEnd) / 2, state.fullMin, state.fullMax);
  elements.densityStrip.setAttribute("aria-valuemin", String(state.fullMin));
  elements.densityStrip.setAttribute("aria-valuemax", String(state.fullMax));
  elements.densityStrip.setAttribute("aria-valuenow", String(Math.round(center)));
  elements.densityStrip.setAttribute("aria-valuetext", `${center.toFixed(1)} 年附近`);
}

function renderSummary(papers) {
  const summary = summarizePapers(papers);
  const activeStages = state.stages.map((stage) => ({
    ...stage,
    count: papers.filter((paper) => paper.year >= stage.start && paper.year <= stage.end).length,
  }));
  const busiest = [...activeStages].sort((a, b) => b.count - a.count)[0];
  const activeDirections = summary.directionCounts.size;
  elements.stageCards.innerHTML = `
    <div class="stage-card"><span>成果跨度</span><strong>${summary.minYear ?? "—"}–${summary.maxYear ?? "—"}</strong><p>${summary.total ? `${summary.maxYear - summary.minYear + 1} 个自然年份` : "当前无结果"}</p></div>
    <div class="stage-card"><span>当前成果</span><strong>${summary.total}</strong><p>来自 ${activeDirections} 个研究方向</p></div>
    <div class="stage-card"><span>代表性成果</span><strong>${summary.representativeCount}</strong><p>由真实数据中的代表作标记确定</p></div>
    <div class="stage-card"><span>高产阶段</span><strong>${busiest?.count || 0}</strong><p>${busiest?.label || "—"} · ${busiest?.start || "—"}–${busiest?.end || "—"}</p></div>`;

  const visibleIds = new Set(papers.map((paper) => paper.id));
  elements.summaryBody.innerHTML = state.directions.filter((direction) => state.selectedDirections.has(direction.id)).map((direction) => {
    const directionPapers = papers.filter((paper) => paper.direction === direction.id);
    if (!directionPapers.length) return "";
    const years = directionPapers.map((paper) => paper.year);
    const representative = [...directionPapers].sort((a, b) => Number(b.representative) - Number(a.representative) || b.importance - a.importance)[0];
    const relationCount = state.allRelations.filter((relation) => visibleIds.has(relation.source) && visibleIds.has(relation.target) && (directionPapers.some((paper) => paper.id === relation.source) || directionPapers.some((paper) => paper.id === relation.target))).length;
    return `<tr><td><span class="summary-direction"><i style="background:${direction.color}"></i>${escapeHTML(direction.label)}</span></td><td>${Math.min(...years)}–${Math.max(...years)}</td><td>${directionPapers.length}</td><td>${escapeHTML(truncate(paperTitle(representative), 34))}</td><td>${relationCount}</td></tr>`;
  }).join("") || '<tr><td colspan="5">当前筛选条件下没有可汇总的数据。</td></tr>';
}

function renderLaneRelations() {
  const container = elements.laneRelations;
  if (!container) return;
  const data = state.laneRelations;
  if (!state.features.laneRelations || !data || !Array.isArray(data.nodes) || !data.nodes.length) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  drawLaneRelations(data);
  renderLaneRelationsLegend(data);
}

function drawLaneRelations(data) {
  const svgEl = elements.laneRelationsSvg;
  const width = 760;
  const height = 440;
  const cx = width / 2;
  const cy = height / 2 + 4;
  const radius = 148;
  svgEl.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svgEl.innerHTML = "";

  const defs = svg("defs");
  const marker = svg("marker", { id: "lane-arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto" });
  marker.append(svg("path", { d: "M 0 0 L 10 5 L 0 10 z", class: "lane-arrow-head" }));
  defs.append(marker);
  svgEl.append(defs);

  const labelOf = Object.fromEntries(data.nodes.map((node) => [node.id, node.label]));
  const nodeCount = data.nodes.length;
  const maxPapers = Math.max(1, ...data.nodes.map((node) => node.papers || 0));
  const edgeWeight = (edge) => (edge.citations ?? edge.coauthored ?? 0);
  const maxWeight = Math.max(1, ...data.edges.map(edgeWeight));
  const positions = new Map();
  data.nodes.forEach((node, index) => {
    const angle = -Math.PI / 2 + index * ((2 * Math.PI) / nodeCount);
    positions.set(node.id, { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle), angle, node });
  });

  const drawEdge = (edge, methodPass) => {
    const isMethod = Boolean(edge.methodFlow);
    if (isMethod !== methodPass) return;
    const source = positions.get(edge.source);
    const target = positions.get(edge.target);
    if (!source || !target) return;
    const strokeWidth = 1.4 + (edgeWeight(edge) / maxWeight) * 8;
    const midX = (source.x + target.x) / 2;
    const midY = (source.y + target.y) / 2;
    const controlX = cx + (midX - cx) * 0.35;
    const controlY = cy + (midY - cy) * 0.35;
    let start = source;
    let end = target;
    if (isMethod && edge.methodFlow === edge.target) { start = target; end = source; }
    const path = svg("path", {
      d: `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} Q ${controlX.toFixed(1)} ${controlY.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
      class: `lane-edge ${isMethod ? "method" : ""}`,
      "stroke-width": strokeWidth.toFixed(1),
    });
    if (isMethod) path.setAttribute("marker-end", "url(#lane-arrow)");
    const title = svg("title");
    title.textContent = `${labelOf[edge.source]} × ${labelOf[edge.target]} · 跨泳道引用 ${edge.citations ?? 0} 次 · 跨方向成果 ${edge.coauthored ?? 0} 篇${isMethod ? ` · ${labelOf[edge.methodFlow]}提供方法` : ""}`;
    path.append(title);
    svgEl.append(path);
  };
  data.edges.forEach((edge) => drawEdge(edge, false));
  data.edges.forEach((edge) => drawEdge(edge, true));

  data.nodes.forEach((node) => {
    const point = positions.get(node.id);
    const nodeRadius = 15 + Math.sqrt((node.papers || 0) / maxPapers) * 20;
    const group = svg("g", { class: "lane-rel-node" });
    const title = svg("title");
    title.textContent = `${node.label} · ${node.papers} 篇${node.methodSupply ? ` · 方法供给 ${node.methodSupply} 篇` : ""}`;
    group.append(title);
    group.append(svg("circle", { cx: point.x, cy: point.y, r: nodeRadius, fill: node.color, class: "lane-rel-disc" }));
    const count = svg("text", { x: point.x, y: point.y + 4, class: "lane-rel-count", "text-anchor": "middle" });
    count.textContent = node.papers;
    group.append(count);
    svgEl.append(group);

    const cos = Math.cos(point.angle);
    const sin = Math.sin(point.angle);
    const labelX = cx + (radius + nodeRadius + 14) * cos;
    const labelY = cy + (radius + nodeRadius + 14) * sin + (sin > 0.3 ? 6 : 0);
    const anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
    const label = svg("text", { x: labelX.toFixed(1), y: labelY.toFixed(1), class: "lane-rel-label", "text-anchor": anchor });
    label.textContent = node.label;
    svgEl.append(label);
    if (node.methodSupply) {
      const supply = svg("text", { x: labelX.toFixed(1), y: (labelY + 14).toFixed(1), class: "lane-rel-sublabel", "text-anchor": anchor });
      supply.textContent = `方法供给 ${node.methodSupply} 篇`;
      svgEl.append(supply);
    }
  });
}

function renderLaneRelationsLegend(data) {
  const maxCitations = Math.max(0, ...data.edges.map((edge) => edge.citations || 0));
  elements.laneRelationsLegend.innerHTML = `
    <span><i class="lane-legend-line"></i>连线粗细＝跨泳道引用次数（最粗 ${maxCitations} 次）</span>
    <span><i class="lane-legend-arrow">➜</i>箭头＝方法供给方向</span>
    <span><i class="lane-legend-disc"></i>节点大小＝方向论文数</span>
    <span class="lane-legend-note">引用来自 OpenAlex 语料库内引用匹配；悬停连线可同时查看跨方向成果数</span>`;
}

function showTooltip(event, paper, groupExtra = 0) {
  const groupNote = groupExtra > 0 ? ` · 同年同方向另有 ${groupExtra} 篇（均已显示）` : "";
  elements.tooltip.innerHTML = `<strong>${escapeHTML(paperTitle(paper))}</strong><span>${paper.year} · ${escapeHTML(paper.journal || "期刊未标注")} · ${TYPE_LABELS[paper.type] || paper.type}${groupNote}</span>`;
  elements.tooltip.hidden = false;
  moveTooltip(event);
}

function moveTooltip(event) {
  if (!event.clientX || elements.tooltip.hidden) return;
  const padding = 12;
  const box = elements.tooltip.getBoundingClientRect();
  let left = event.clientX + 14;
  let top = event.clientY + 14;
  if (left + box.width > window.innerWidth - padding) left = event.clientX - box.width - 14;
  if (top + box.height > window.innerHeight - padding) top = event.clientY - box.height - 14;
  elements.tooltip.style.left = `${Math.max(padding, left)}px`;
  elements.tooltip.style.top = `${Math.max(padding, top)}px`;
}

function hideTooltip() { elements.tooltip.hidden = true; }

function zoomAt(factor, horizontalRatio, verticalRatio) {
  const oldScale = state.verticalScale;
  const anchorY = verticalRatio * elements.timelineScroll.clientHeight;
  const contentAnchorY = elements.timelineScroll.scrollTop + anchorY;
  const nextViewport = zoomViewport2D(state, factor, horizontalRatio);
  state.viewStart = nextViewport.viewStart;
  state.viewEnd = nextViewport.viewEnd;
  state.verticalScale = nextViewport.verticalScale;
  render();
  const scaleRatio = state.verticalScale / oldScale;
  elements.timelineScroll.scrollTop = Math.max(0, contentAnchorY * scaleRatio - anchorY);
}

function onPointerDown(event) {
  if (event.target.closest(".paper-node") || event.target.closest(".canvas-tools")) return;
  state.drag = {
    pointerId: event.pointerId,
    active: false,
    x: event.clientX,
    y: event.clientY,
    start: state.viewStart,
    end: state.viewEnd,
    scrollTop: elements.timelineScroll.scrollTop,
  };
  elements.timelineScroll.setPointerCapture?.(event.pointerId);
}

function onPointerMove(event) {
  if (!state.drag || event.pointerId !== state.drag.pointerId) return;
  if (!state.drag.active) {
    if (!exceedsDragThreshold(state.drag.x, state.drag.y, event.clientX, event.clientY)) return;
    state.drag.active = true;
    elements.timelineScroll.classList.add("dragging");
  }
  const horizontalDelta = (event.clientX - state.drag.x) / elements.timelineScroll.clientWidth * (state.drag.end - state.drag.start);
  const verticalDelta = event.clientY - state.drag.y;
  state.viewStart = state.drag.start - horizontalDelta;
  state.viewEnd = state.viewStart + (state.drag.end - state.drag.start);
  render();
  elements.timelineScroll.scrollTop = Math.max(0, state.drag.scrollTop - verticalDelta);
}

function onPointerUp(event) {
  if (!state.drag || (event?.pointerId != null && event.pointerId !== state.drag.pointerId)) return;
  elements.timelineScroll.releasePointerCapture?.(state.drag.pointerId);
  state.drag = null;
  elements.timelineScroll.classList.remove("dragging");
}

function onDensityClick(event) {
  setDensityViewportCenter(event.clientX);
}

function setDensityViewportCenter(clientX) {
  const rect = elements.densityStrip.getBoundingClientRect();
  const center = densityPointerToCenter(clientX, rect.left, rect.width, state.fullMin, state.fullMax);
  setViewportCenter(center);
}

function setViewportCenter(center) {
  const span = state.viewEnd - state.viewStart;
  state.viewStart = center - span / 2;
  state.viewEnd = center + span / 2;
  render();
}

function onDensityKeydown(event) {
  const current = (state.viewStart + state.viewEnd) / 2;
  let center = current;
  if (event.key === "Home") center = state.fullMin;
  else if (event.key === "End") center = state.fullMax;
  else if (event.key === "ArrowLeft" || event.key === "ArrowDown") center -= 1;
  else if (event.key === "ArrowRight" || event.key === "ArrowUp") center += 1;
  else if (event.key === "PageDown") center -= 5;
  else if (event.key === "PageUp") center += 5;
  else return;
  event.preventDefault();
  setViewportCenter(clamp(center, state.fullMin, state.fullMax));
}

function onDensityPointerDown(event) {
  state.densityDrag = { pointerId: event.pointerId };
  elements.densityStrip.setPointerCapture?.(event.pointerId);
  elements.densityStrip.classList.add("dragging");
  setDensityViewportCenter(event.clientX);
}

function onDensityPointerMove(event) {
  if (!state.densityDrag || event.pointerId !== state.densityDrag.pointerId) return;
  setDensityViewportCenter(event.clientX);
}

function onDensityPointerUp(event) {
  if (!state.densityDrag || (event?.pointerId != null && event.pointerId !== state.densityDrag.pointerId)) return;
  elements.densityStrip.releasePointerCapture?.(state.densityDrag.pointerId);
  state.densityDrag = null;
  elements.densityStrip.classList.remove("dragging");
}

function fitView() {
  state.viewStart = state.yearStart - 0.5;
  state.viewEnd = state.yearEnd + 0.5;
  state.verticalScale = getFittedLaneScale(currentPapers());
  render();
  elements.timelineScroll.scrollTop = 0;
}

function alignDefaultViewport() {
  const width = Math.max(elements.timelineScroll.clientWidth, 760);
  const marginLeft = width < 900 ? 128 : 150;
  const marginRight = 28;
  const span = state.yearEnd - state.yearStart + 1;
  const targetX = elements.canvasTools.offsetLeft || width - 16 - elements.canvasTools.offsetWidth;
  const viewport = alignViewportToPixel({
    targetYear: state.fullMax,
    span,
    width,
    targetX,
    marginLeft,
    marginRight,
  });
  state.viewStart = viewport.viewStart;
  state.viewEnd = viewport.viewEnd;
}

function getFittedLaneScale(papers) {
  const visibleDirections = state.directions.filter((direction) => state.selectedDirections.has(direction.id));
  return fitLaneScaleToHeight(visibleDirections, papers, elements.timelineScroll.clientHeight || 548);
}

function toggleRelations() {
  state.showRelations = !state.showRelations;
  const button = document.querySelector("#toggle-relations");
  button.classList.toggle("active", state.showRelations);
  button.setAttribute("aria-pressed", String(state.showRelations));
  render();
}

async function toggleFullscreen() {
  const shell = document.querySelector(".timeline-shell");
  if (!document.fullscreenElement) await shell.requestFullscreen?.();
  else await document.exitFullscreen?.();
}

function resetAll() {
  state.selectedDirections = new Set(state.directions.map((direction) => direction.id));
  state.selectedTypes = new Set(Object.keys(TYPE_LABELS));
  state.selectedInnovations = new Set(INNOVATION_LEVELS.map((level) => level.id));
  state.representativeOnly = false;
  state.search = "";
  state.yearStart = state.fullMin;
  state.yearEnd = state.fullMax;
  state.verticalScale = getFittedLaneScale(currentPapers());
  state.showRelations = true;
  elements.search.value = "";
  elements.yearStart.value = state.fullMin;
  elements.yearEnd.value = state.fullMax;
  elements.yearStartLabel.value = state.fullMin;
  elements.yearEndLabel.value = state.fullMax;
  document.querySelector("#toggle-relations").classList.add("active");
  closeDetail();
  alignDefaultViewport();
  syncFilterButtons();
  render();
}

function openOverlay(target) {
  closeOverlays();
  elements[target].classList.add("open");
  elements.scrim.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeOverlays() {
  elements.sidebar.classList.remove("open");
  if (window.innerWidth <= 1120 && !state.selectedId) elements.detailPanel.classList.remove("open");
  elements.scrim.hidden = true;
  document.body.style.overflow = "";
}

function onKeydown(event) {
  if (event.key === "Tab" && trapDetailFocus(event)) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    elements.search.focus();
  }
  if (event.key === "Escape") {
    elements.exportMenu.hidden = true;
    closeProfileMenu();
    closeDetail();
    closeOverlays();
  }
}

function serializedSVG() {
  const clone = elements.timeline.cloneNode(true);
  clone.setAttribute("xmlns", NS);
  clone.querySelectorAll("[tabindex]").forEach((node) => node.removeAttribute("tabindex"));
  const style = document.createElementNS(NS, "style");
  style.textContent = [...document.styleSheets].flatMap((sheet) => {
    try { return [...sheet.cssRules].map((rule) => rule.cssText); } catch { return []; }
  }).join("\n");
  clone.insertBefore(style, clone.firstChild);
  return new XMLSerializer().serializeToString(clone);
}

function exportSVG() {
  download(new Blob([serializedSVG()], { type: "image/svg+xml;charset=utf-8" }), "tang-research-timeline.svg");
  elements.exportMenu.hidden = true;
}

function exportPNG() {
  const source = new Blob([serializedSVG()], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(source);
  const image = new Image();
  image.onload = () => {
    const box = elements.timeline.viewBox.baseVal;
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = box.width * scale;
    canvas.height = box.height * scale;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fbfcfe";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.drawImage(image, 0, 0);
    URL.revokeObjectURL(url);
    canvas.toBlob((blob) => download(blob, "tang-research-timeline.png"), "image/png");
  };
  image.src = url;
  elements.exportMenu.hidden = true;
}

function download(blob, filename) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(blob);
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function svg(name, attributes = {}) {
  const element = document.createElementNS(NS, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
  return element;
}

function darken(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = Math.max(0, (value >> 16) - 28);
  const green = Math.max(0, ((value >> 8) & 255) - 28);
  const blue = Math.max(0, (value & 255) - 28);
  return `rgb(${red},${green},${blue})`;
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[character]));
}

function truncate(value = "", limit = 24) { return value.length > limit ? `${value.slice(0, limit - 1)}…` : value; }
function clamp(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, value)); }
function debounce(callback, delay) { let timeout; return (...args) => { clearTimeout(timeout); timeout = setTimeout(() => callback(...args), delay); }; }
