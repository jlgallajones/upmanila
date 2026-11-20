const FALLBACK_API_BASE_URL = "/api";
const RESPONSE_TIMELINE_SESSION_DRAFT_KEY =
  "dcms.admin.responseTimelineSessionDraft";
const SESSION_EXPIRED_NOTICE_KEY = "dcms.admin.sessionExpiredNotice";
const THEME_STORAGE_KEY = "dcms.admin.themeMode";
const ACCESS_TOKEN_KEY = "dcms.admin.accessToken";
const REFRESH_TOKEN_KEY = "dcms.admin.refreshToken";
const SESSION_STARTED_AT_KEY = "dcms.admin.sessionStartedAt";
const WEB_SESSION_DURATION_MS = 3 * 60 * 60 * 1000;
const TOKEN_REFRESH_RETRY_MS = 30 * 1000;
const DEPLOYMENT_VERSION_CHECK_INTERVAL_MS = 60 * 1000;
const DEFAULT_DEPLOYMENT_VERSION = "1.0.0";
// Data views refresh only when the user requests it. Session renewal remains automatic.
const ENABLE_WEB_DATA_AUTO_REFRESH = false;

let realtimeClient = null;
let dashboardRealtimeChannel = null;
let dashboardRealtimeRefreshTimer = null;
let dashboardRealtimeRefreshInFlight = false;
let dashboardRealtimeRefreshQueued = false;
let analyticsLiveRefreshTimer = null;
let analyticsLiveRefreshInFlight = false;
let auditLogsLiveRefreshTimer = null;
let auditLogsLiveRefreshInFlight = false;
let accountsLiveRefreshTimer = null;
let accountsLiveRefreshInFlight = false;
let webSessionRefreshTimer = null;
let webSessionRefreshPromise = null;
let deploymentVersionCheckTimer = null;

function getClientDeploymentVersion() {
  return String(
    window.DCMS_CONFIG?.deploymentVersion || DEFAULT_DEPLOYMENT_VERSION,
  ).trim();
}

function getDefaultApiBaseUrl() {
  if (typeof window === "undefined") {
    return FALLBACK_API_BASE_URL;
  }

  const configuredApiBaseUrl = String(
    window.DCMS_CONFIG?.apiBaseUrl || "",
  ).trim();

  if (configuredApiBaseUrl) {
    return configuredApiBaseUrl;
  }

  return FALLBACK_API_BASE_URL;
}

function getDashboardRealtimeConfig() {
  if (typeof window === "undefined") {
    return {
      supabaseUrl: "",
      supabasePublishableKey: "",
    };
  }

  return {
    supabaseUrl: String(
      window.DCMS_CONFIG?.supabaseUrl || "",
    ).trim(),
    supabasePublishableKey: String(
      window.DCMS_CONFIG?.supabasePublishableKey || "",
    ).trim(),
  };
}

function hasDashboardRealtimeConfig() {
  const config = getDashboardRealtimeConfig();
  return Boolean(config.supabaseUrl && config.supabasePublishableKey);
}

function isInvalidStoredApiBaseUrl(value) {
  if (!value) return true;

  if (
    value.includes("localhost") &&
    !["localhost", "127.0.0.1"].includes(window.location.hostname)
  ) {
    return true;
  }

  if (
    value.includes(".netlify.app:5000") ||
    value.includes(".netlify.app/api")
  ) {
    return true;
  }

  return false;
}

function getInitialApiBaseUrl() {
  const stored = localStorage.getItem("dcms.admin.apiBaseUrl");
  const defaultUrl = getDefaultApiBaseUrl();

  if (!isInvalidStoredApiBaseUrl(stored)) {
    return stored;
  }

  localStorage.setItem("dcms.admin.apiBaseUrl", defaultUrl);
  return defaultUrl;
}

function getSystemTheme() {
  if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }

  return "light";
}

function getInitialThemeMode() {
  const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);

  if (
    storedTheme === "system" ||
    storedTheme === "light" ||
    storedTheme === "dark"
  ) {
    return storedTheme;
  }

  return "system";
}

function resolveThemeMode(themeMode) {
  return themeMode === "system" ? getSystemTheme() : themeMode;
}

function applyTheme() {
  const theme = resolveThemeMode(state.themeMode);
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function toggleTheme() {
  state.themeMode = state.theme === "dark" ? "light" : "dark";
  state.theme = state.themeMode;
  localStorage.setItem(THEME_STORAGE_KEY, state.themeMode);
  applyTheme();
  updateThemeToggleButtons();
}

function updateThemeToggleButtons() {
  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    const iconOnly = button.classList.contains("theme-toggle-floating");
    const nextTheme = state.theme === "dark" ? "light" : "dark";
    button.setAttribute(
      "aria-label",
      `Switch to ${state.theme === "dark" ? "light" : "dark"} mode`,
    );
    button.setAttribute(
      "title",
      `Switch to ${state.theme === "dark" ? "light" : "dark"} mode`,
    );
    button.innerHTML = iconOnly
      ? `<span class="theme-toggle-icon" aria-hidden="true">${state.theme === "dark" ? "&#9728;" : "&#9790;"}</span>`
      : `<span class="theme-toggle-icon" aria-hidden="true">${nextTheme === "light" ? "&#9728;" : "&#9790;"}</span>`;
  });
}

function renderThemeToggle(className = "") {
  const nextTheme = state.theme === "dark" ? "light" : "dark";

  return `
    <button
      class="theme-toggle ${escapeHtml(className)}"
      type="button"
      data-theme-toggle
      aria-label="Switch to ${nextTheme} mode"
      title="Switch to ${nextTheme} mode"
    >
      ${className.includes("theme-toggle-floating")
        ? `<span class="theme-toggle-icon" aria-hidden="true">${state.theme === "dark" ? "&#9728;" : "&#9790;"}</span>`
        : `<span class="theme-toggle-icon" aria-hidden="true">${nextTheme === "light" ? "&#9728;" : "&#9790;"}</span>`}
    </button>
  `;
}

function bindThemeToggles() {
  document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", toggleTheme);
  });
}

function bindSystemThemeListener() {
  if (typeof window === "undefined" || !window.matchMedia) return;

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const handleSystemThemeChange = () => {
    if (state.themeMode !== "system") return;

    applyTheme();
    updateThemeToggleButtons();
  };

  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", handleSystemThemeChange);
  } else if (typeof mediaQuery.addListener === "function") {
    mediaQuery.addListener(handleSystemThemeChange);
  }
}

const state = {
  apiBaseUrl: getInitialApiBaseUrl(),
  user: readJson("dcms.admin.user"),
  accessToken: localStorage.getItem(ACCESS_TOKEN_KEY),
  refreshToken: localStorage.getItem(REFRESH_TOKEN_KEY),
  themeMode: getInitialThemeMode(),
  theme: "light",
  hasPassedLoginLanding: false,
  actingIcAssignments: [],
  sidebarCollapsed: localStorage.getItem("dcms.admin.sidebarCollapsed") === "true",
  activeView: localStorage.getItem("dcms.admin.activeView") || "home",
  incidentSearchQuery: "",
  incidentDateFilter: "",
  incidentStatusFilter: "all",
  casualtyRecordIncidentFocus: "all",
  casualtyRecordVerificationFilter: "all",
  casualtyRecordAccountTypeFilter: "all",
  casualtyRecordSortOrder: "desc",
  casualtyRecordDateFilter: "",
  verificationReviewIncidentFilter: "all",
  analyticsAdminScopeFilter: "all",
  accountSortOrder: "newest",
  accountAdminFilter: "all",
  accountRoleFilter: "all",
  incidentTimelineExpanded: false,
  matchCasingIncidentFilter: "all",
  selectedMatchCasingRecordIds: [],
  matchCasingPickerRole: null,
  matchCasingAttachments: {},
  matchCasingAttachmentsLoading: false,
  incidents: [],
  allIncidents: [],
  expandedIncidentId: null,
  analyticsIncidentId:
    localStorage.getItem("dcms.admin.analyticsIncidentId") || null,
  activeIncidentSectionModal: null,
  incidentManagementDetails: {},
  loadingIncidentManagementId: null,
  casualties: [],
  caseLinks: [],
  healthcareFacilities: [],
  callDownStaff: [],
  unitUsers: [],
  adminAccounts: [],
  auditLogs: [],
  auditLogDateFilter: "",
  formDrafts: [],
  draftToResume: null,
  dashboard: null,
  recentActivity: [],
  bulkImportPreviews: {},
  sitrepMetadata: {},
  restoredResponseTimelineDraftKey: null,
  responseTimelineFormSnapshot: null,
  responseTimelineFormSnapshotKey: null,
  updateAvailable: false,
  updateNoticeDismissed: false,
};

const dashboardRealtimeTables = [
  "casualties",
  "casualty_incidents",
  "casualty_triage_assessments",
  "casualty_transport_records",
  "casualty_treatments",
  "casualty_status_history",
  "casualty_verification_history",
  "casualty_case_links",
  "casualty_outcomes",
  "facility_encounters",
  "clinical_procedures",
  "icu_encounters",
  "incidents",
  "incident_response_timelines",
  "dmmp_staff_call_downs",
  "medical_coordination_assessments",
  "responder_safety_reports",
  "responder_safety_responses",
  "continuity_of_care_assessments",
  "facility_resource_snapshots",
  "ems_vehicle_arrivals",
  "evacuation_centers",
  "healthcare_facilities",
  "call_down_staff",
  "audit_logs",
  "users",
  "sitreps",
];

function mountApplicationUpdateNotice() {
  if (
    !state.updateAvailable ||
    state.updateNoticeDismissed ||
    document.getElementById("applicationUpdateNotice")
  ) {
    return;
  }

  document.body.insertAdjacentHTML(
    "beforeend",
    `
      <aside id="applicationUpdateNotice" class="application-update-notice" role="status" aria-live="polite">
        <div>
          <strong>Please update your application</strong>
          <span>A newer SCRIBER version is available.</span>
        </div>
        <button type="button" class="application-update-dismiss" aria-label="Dismiss update notice">Dismiss</button>
      </aside>
    `,
  );

  document
    .querySelector("#applicationUpdateNotice .application-update-dismiss")
    ?.addEventListener("click", () => {
      state.updateNoticeDismissed = true;
      document.getElementById("applicationUpdateNotice")?.remove();
    });
}

async function checkForApplicationUpdate() {
  if (!state.apiBaseUrl || state.updateAvailable) {
    mountApplicationUpdateNotice();
    return;
  }

  try {
    const response = await fetch(`${state.apiBaseUrl}/version`, {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "X-DCMS-Client": "web",
      },
    });

    if (!response.ok) return;

    const payload = await response.json();
    const serverVersion = String(payload?.data?.version || "").trim();

    if (
      serverVersion &&
      serverVersion !== getClientDeploymentVersion()
    ) {
      state.updateAvailable = true;
      mountApplicationUpdateNotice();
    }
  } catch {
    // The notice check is best-effort and must not interrupt login or dashboard use.
  }
}

function scheduleApplicationUpdateCheck() {
  void checkForApplicationUpdate();

  if (deploymentVersionCheckTimer) {
    clearInterval(deploymentVersionCheckTimer);
  }

  deploymentVersionCheckTimer = window.setInterval(() => {
    void checkForApplicationUpdate();
  }, DEPLOYMENT_VERSION_CHECK_INTERVAL_MS);
}

const hazardTypes = [
  "Volcanic Eruption",
  "Earthquake",
  "Tsunami",
  "Landslide",
  "Lahar / Volcanic Mudflow",
  "Sink Hole",
  "Geologic - Other",
  "Infectious Diseases",
  "Infestation",
  "Poisoning",
  "Biological - Other",
  "Typhoon",
  "Storm Surge",
  "LPA / ALPA",
  "Tropical Depression",
  "Monsoon Rain",
  "Flooding",
  "Flash Flood",
  "Lightning",
  "Drought",
  "Meteorological / Hydrological - Other",
  "Bombing",
  "Armed Conflict",
  "War",
  "Mass Gathering",
  "Ambush Incident",
  "Terrorist Activities",
  "Hostage Taking",
  "Coup d'etat",
  "Repatriation",
  "Civil Unrest",
  "Mass Shooting",
  "Societal - Other",
  "Fire",
  "Explosion",
  "Maritime Accident",
  "Air Accident",
  "Land Transportation Accident",
  "Trash Slide",
  "Technological - Other",
  "Other",
];

const facilityLevels = [
  "primary",
  "secondary",
  "tertiary",
  "specialized",
  "unknown",
];

const unitAccountRoles = [
  "field_responder",
  "sa_responder",
  "minor_incident_documenter",
  "documenter",
];

const editableUnitAccountRoles = [
  "responder",
  "medical_personnel",
  "responsible_officer",
  ...unitAccountRoles,
];

const editableAdminAccountRoles = [
  "admin",
  "administrator",
];

const superAdminViews = [
  ["home", "Homepage"],
  ["call-down-list", "Call Down List"],
  ["incident-management", "Incident Management"],
  ["incident-analytics", "Incident Analytics"],
  ["incidents", "Official Incidents"],
  ["facilities", "Healthcare Facilities"],
  ["users", "Accounts"],
  ["records", "Victim Records"],
  ["approvals", "Approvals"],
  ["match-casing", "Case Matching"],
  ["matched-cases", "Matched Cases"],
  ["registration", "Account Registration"],
  ["drafts", "Drafts"],
  ["history", "Incident History"],
  ["logs", "Action Logs"],
];

const adminViews = [
  ["home", "Homepage"],
  ["call-down-list", "Call Down List"],
  ["incident-management", "Incident Management"],
  ["incident-analytics", "Incident Analytics"],
  ["incidents", "Official Incidents"],
  ["facilities", "Healthcare Facilities"],
  ["users", "Accounts"],
  ["records", "Victim Records"],
  ["match-casing", "Case Matching"],
  ["matched-cases", "Matched Cases"],
  ["drafts", "Drafts"],
  ["verification", "Verification Review"],
  ["logs", "Action Logs"],
];

const actingIcViews = [
  ["acting-ic", "Incident Management"],
  ["acting-ic-analytics", "Incident Analytics"],
];

const unitUserRolesForWeb = [
  "responder",
  "field_responder",
  "sa_responder",
  "minor_incident_documenter",
  "documenter",
  "medical_personnel",
];

const responsibleOfficerRolesForWeb = ["responsible_officer"];

function isRestrictedWebRole(role) {
  return unitUserRolesForWeb.includes(role) || responsibleOfficerRolesForWeb.includes(role);
}

const superAdminNavGroups = [
  {
    id: "overview",
    label: "Overview",
    icon: "home",
    views: [["home", "Homepage"]],
  },
  {
    id: "incidents",
    label: "Incidents",
    icon: "incidents",
    views: [
      ["incidents", "Official Incidents"],
      ["incident-management", "Incident Management"],
      ["incident-analytics", "Incident Analytics"],
      ["call-down-list", "Call Down List"],
      ["history", "Incident History"],
    ],
  },
  {
    id: "casualties",
    label: "Victims",
    icon: "victims",
    views: [
      ["records", "Victim Records"],
      ["approvals", "Approvals"],
      ["match-casing", "Case Matching"],
      ["matched-cases", "Matched Cases"],
    ],
  },
  {
    id: "administration",
    label: "Administration",
    icon: "administration",
    views: [
      ["users", "Accounts"],
      ["facilities", "Healthcare Facilities"],
      ["registration", "Account Registration"],
      ["drafts", "Drafts"],
    ],
  },
  {
    id: "reports",
    label: "Reports & Logs",
    icon: "logs",
    views: [["logs", "Action Logs"]],
  },
];

const adminNavGroups = [
  {
    id: "overview",
    label: "Overview",
    icon: "home",
    views: [["home", "Homepage"]],
  },
  {
    id: "incidents",
    label: "Incidents",
    icon: "incidents",
    views: [
      ["incidents", "Official Incidents"],
      ["incident-management", "Incident Management"],
      ["incident-analytics", "Incident Analytics"],
      ["call-down-list", "Call Down List"],
    ],
  },
  {
    id: "casualties",
    label: "Victims",
    icon: "victims",
    views: [
      ["records", "Victim Records"],
      ["verification", "Verification Review"],
      ["match-casing", "Case Matching"],
      ["matched-cases", "Matched Cases"],
    ],
  },
  {
    id: "administration",
    label: "Administration",
    icon: "administration",
    views: [
      ["users", "Accounts"],
      ["facilities", "Healthcare Facilities"],
      ["drafts", "Drafts"],
    ],
  },
  {
    id: "reports",
    label: "Reports & Logs",
    icon: "logs",
    views: [["logs", "Action Logs"]],
  },
];

const matchCasingRequiredRoleSlots = [
  "field_responder",
  "sa_responder",
];
const matchCasingOptionalRoleSlots = ["documenter"];
const matchCasingRoleSlots = [
  ...matchCasingRequiredRoleSlots,
  ...matchCasingOptionalRoleSlots,
];

function getViewsForRole(role) {
  if (isRestrictedWebRole(role)) return actingIcViews;
  return role === "super_admin" ? superAdminViews : adminViews;
}

function isIncidentAnalyticsView() {
  return ["incident-analytics", "acting-ic-analytics"].includes(
    state.activeView,
  );
}

function isActingIcAnalyticsView() {
  return state.activeView === "acting-ic-analytics";
}

function isAssignmentScopedAnalyticsView() {
  return isActingIcAnalyticsView() && !responsibleOfficerRolesForWeb.includes(state.user?.role);
}

function getNavGroupsForRole(role) {
  if (isRestrictedWebRole(role)) {
    return [
      {
        id: "acting-ic",
        label: "Incident Command",
        icon: "IC",
        views: actingIcViews,
      },
    ];
  }
  return role === "super_admin" ? superAdminNavGroups : adminNavGroups;
}

function isViewAllowedForRole(view, role) {
  return getViewsForRole(role).some(([id]) => id === view);
}

function getStoredActiveViewForRole(role) {
  const stored = localStorage.getItem("dcms.admin.activeView");
  return isViewAllowedForRole(stored, role) ? stored : "home";
}

function setActiveView(view) {
  const nextView = isViewAllowedForRole(view, state.user?.role)
    ? view
    : "home";

  state.activeView = nextView;
  localStorage.setItem("dcms.admin.activeView", nextView);
  updateSidebarActiveState();
}

if (state.user) {
  state.activeView = getStoredActiveViewForRole(state.user.role);
}

function getNavInitials(label) {
  const words = String(label)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 1) {
    return words[0].charAt(0).toUpperCase();
  }

  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

function readJson(key) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function responseTimelineDraftKey(incidentId) {
  return `${RESPONSE_TIMELINE_SESSION_DRAFT_KEY}.${incidentId || "unknown"}`;
}

function getResponseTimelineSessionDraft() {
  return readJson(RESPONSE_TIMELINE_SESSION_DRAFT_KEY);
}

function clearResponseTimelineSessionDraft(incidentId) {
  const draft = getResponseTimelineSessionDraft();

  if (!incidentId || draft?.incidentId === incidentId) {
    localStorage.removeItem(RESPONSE_TIMELINE_SESSION_DRAFT_KEY);
  }

  localStorage.removeItem(responseTimelineDraftKey(incidentId));
}

function getResponseTimelineFormSnapshot(form) {
  if (!form) return null;

  return JSON.stringify(
    Array.from(form.elements).map((element) => ({
      name: element.name || element.id || "",
      type: element.type || "",
      value:
        element.type === "checkbox" || element.type === "radio"
          ? element.checked
          : element.value,
    })),
  );
}

function resetResponseTimelineFormSnapshot() {
  state.responseTimelineFormSnapshot = null;
  state.responseTimelineFormSnapshotKey = null;
}

function captureResponseTimelineFormSnapshot() {
  const modal = state.activeIncidentSectionModal;

  if (
    !["timeline", "scene-clearance"].includes(modal?.section) ||
    !modal.editMode
  ) {
    return;
  }

  const form = document.querySelector(
    `[data-incident-section-form="${modal.section}"]`,
  );

  if (!form) return;

  state.responseTimelineFormSnapshot = getResponseTimelineFormSnapshot(form);
  state.responseTimelineFormSnapshotKey = modal.incidentId;
}

function hasUnsavedResponseTimelineChanges() {
  const modal = state.activeIncidentSectionModal;

  if (
    !["timeline", "scene-clearance"].includes(modal?.section) ||
    !modal.editMode ||
    !modal.incidentId
  ) {
    return false;
  }

  const form = document.querySelector(
    `[data-incident-section-form="${modal.section}"]`,
  );
  const currentSnapshot = getResponseTimelineFormSnapshot(form);

  if (!currentSnapshot) return false;

  if (state.responseTimelineFormSnapshotKey !== modal.incidentId) {
    state.responseTimelineFormSnapshot = currentSnapshot;
    state.responseTimelineFormSnapshotKey = modal.incidentId;
    return false;
  }

  return currentSnapshot !== state.responseTimelineFormSnapshot;
}

function collectResponseTimelineDraft(form, incidentId, reason = "manual") {
  if (!form || !incidentId) return null;

  return {
    incidentId,
    section: "timeline",
    reason,
    savedAt: new Date().toISOString(),
    dmmpActivated: formValue(form, "dmmpActivated"),
    dmmpActivationTrigger: formValue(form, "dmmpActivationTrigger"),
    timelineFields: incidentTimelineFields.reduce((values, [name]) => {
      values[name] = formValue(form, name);
      return values;
    }, {}),
    customTimelineEvents: Array.from(
      form.querySelectorAll("[data-custom-timeline-row]"),
    ).map((row, index) => {
      const valueFor = (field) =>
        row.querySelector(`[data-custom-timeline-field="${field}"]`)?.value ||
        "";

      return {
        id: valueFor("id") || `custom-${index + 1}`,
        label: valueFor("label"),
        at: valueFor("at"),
      };
    }),
  };
}

function collectSceneClearanceDraft(form, incidentId, reason = "manual") {
  if (!form || !incidentId) return null;

  return {
    incidentId,
    section: "scene-clearance",
    reason,
    savedAt: new Date().toISOString(),
    sceneClearanceAmbulances: Array.from(
      form.querySelectorAll("[data-scene-clearance-row]"),
    ).map((row, index) => {
      const valueFor = (field) =>
        row.querySelector(`[data-scene-clearance-field="${field}"]`)?.value ||
        "";

      return {
        id: valueFor("id") || `ambulance-${index + 1}`,
        ambulanceProvider: valueFor("ambulanceProvider"),
        plateNumber: valueFor("plateNumber"),
        ambulanceType: valueFor("ambulanceType") || "bls",
        arrivedOnSceneAt: valueFor("arrivedOnSceneAt"),
      };
    }),
  };
}

function preserveActiveResponseTimelineDraft(reason = "manual") {
  const modal = state.activeIncidentSectionModal;

  if (
    !["timeline", "scene-clearance"].includes(modal?.section) ||
    !modal.incidentId
  ) {
    return null;
  }

  const form = document.querySelector(
    `[data-incident-section-form="${modal.section}"]`,
  );
  const draft = modal.section === "scene-clearance"
    ? collectSceneClearanceDraft(form, modal.incidentId, reason)
    : collectResponseTimelineDraft(form, modal.incidentId, reason);

  if (!draft) {
    return null;
  }

  localStorage.setItem(
    RESPONSE_TIMELINE_SESSION_DRAFT_KEY,
    JSON.stringify(draft),
  );
  localStorage.setItem(
    responseTimelineDraftKey(modal.incidentId),
    JSON.stringify(draft),
  );

  return draft;
}

function prepareResponseTimelineDraftRestoreAfterLogin() {
  const draft = getResponseTimelineSessionDraft();

  if (!draft?.incidentId) {
    return false;
  }

  if (!isViewAllowedForRole("incident-management", state.user?.role)) {
    return false;
  }

  state.activeView = "incident-management";
  localStorage.setItem("dcms.admin.activeView", "incident-management");
  state.expandedIncidentId = draft.incidentId;
  state.activeIncidentSectionModal = {
    incidentId: draft.incidentId,
    section: draft.section || "timeline",
    editMode: true,
  };
  state.restoredResponseTimelineDraftKey = null;

  return true;
}

function restoreResponseTimelineDraftIntoForm() {
  const draft = getResponseTimelineSessionDraft();
  const modal = state.activeIncidentSectionModal;

  if (
    !draft?.incidentId ||
    !["timeline", "scene-clearance"].includes(modal?.section) ||
    modal.incidentId !== draft.incidentId
  ) {
    return false;
  }

  const restoreKey = `${draft.incidentId}:${draft.savedAt || ""}`;
  if (state.restoredResponseTimelineDraftKey === restoreKey) {
    return false;
  }

  const form = document.querySelector(
    `[data-incident-section-form="${modal.section}"]`,
  );
  if (!form) {
    return false;
  }

  if (modal.section === "scene-clearance") {
    const customContainer = form.querySelector(
      "[data-scene-clearance-ambulances]",
    );
    const records = Array.isArray(draft.sceneClearanceAmbulances)
      ? draft.sceneClearanceAmbulances
      : [];

    if (customContainer && records.length > 0) {
      customContainer.innerHTML = records
        .map((record, index) => renderSceneClearanceAmbulanceRow(record, index))
        .join("");
    }
  } else if (form.elements.dmmpActivated) {
    form.elements.dmmpActivated.value = draft.dmmpActivated || "";
  }

  if (form.elements.dmmpActivationTrigger) {
    form.elements.dmmpActivationTrigger.value =
      draft.dmmpActivationTrigger || "";
  }

  Object.entries(draft.timelineFields || {}).forEach(([name, value]) => {
    if (form.elements[name]) {
      form.elements[name].value = value || "";
    }
  });

  if (modal.section === "timeline") {
    const customContainer = form.querySelector("[data-custom-timeline-events]");
    if (customContainer && Array.isArray(draft.customTimelineEvents)) {
      customContainer.innerHTML = draft.customTimelineEvents
        .map((event, index) => renderCustomTimelineEventRow(event, index))
        .join("");

      const savedContainer = form.querySelector("[data-custom-timeline-saved-events]");
      if (savedContainer) {
        savedContainer.innerHTML =
          '<div class="empty-state">Draft custom events are ready to review above.</div>';
      }
    }
  }

  state.restoredResponseTimelineDraftKey = restoreKey;
  resetResponseTimelineFormSnapshot();
  captureResponseTimelineFormSnapshot();
  setMessage(
    "incidentSectionModalMessage",
    "Unsaved incident-management values were restored after your session expired. Review them, then click Save.",
    "warning",
  );
  setMessage(
    "timelineMessage",
    "Unsaved values restored from this browser. Click Save to store them.",
    "warning",
  );

  return true;
}

function saveSession(data, preserveSessionStart = false) {
  state.user = data.user;
  state.accessToken = data.accessToken;
  state.refreshToken = data.refreshToken || state.refreshToken;
  localStorage.setItem("dcms.admin.user", JSON.stringify(data.user));
  localStorage.setItem(ACCESS_TOKEN_KEY, data.accessToken || "");
  localStorage.setItem(REFRESH_TOKEN_KEY, state.refreshToken || "");

  if (
    !preserveSessionStart ||
    !localStorage.getItem(SESSION_STARTED_AT_KEY)
  ) {
    localStorage.setItem(
      SESSION_STARTED_AT_KEY,
      String(Date.now()),
    );
  }

  scheduleWebSessionRefresh();
}

function saveCurrentUser(user) {
  state.user = user;
  localStorage.setItem("dcms.admin.user", JSON.stringify(user));
}

function clearSession() {
  void stopDashboardRealtime();
  stopAnalyticsLiveRefresh();
  if (webSessionRefreshTimer !== null) {
    window.clearTimeout(webSessionRefreshTimer);
    webSessionRefreshTimer = null;
  }
  
  state.user = null;
  state.accessToken = null;
  state.refreshToken = null;
  state.hasPassedLoginLanding = true;
  state.activeView = "home";
  localStorage.removeItem("dcms.admin.user");
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(SESSION_STARTED_AT_KEY);
  localStorage.removeItem("dcms.admin.activeView");
}

function getAccessTokenExpiry(token) {
  try {
    const payload = token.split(".")[1];

    if (!payload) return null;

    const normalized = payload
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const parsed = JSON.parse(window.atob(normalized));

    return typeof parsed.exp === "number" ? parsed.exp * 1000 : null;
  } catch {
    return null;
  }
}

async function refreshWebSession() {
  if (webSessionRefreshPromise) {
    return webSessionRefreshPromise;
  }

  const refreshToken =
    state.refreshToken || localStorage.getItem(REFRESH_TOKEN_KEY);
  const sessionStartedAt = Number(
    localStorage.getItem(SESSION_STARTED_AT_KEY),
  );

  if (
    !refreshToken ||
    (sessionStartedAt > 0 &&
      Date.now() - sessionStartedAt >= WEB_SESSION_DURATION_MS)
  ) {
    return null;
  }

  webSessionRefreshPromise = fetch(
    `${state.apiBaseUrl}/auth/refresh`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    },
  )
    .then(async (response) => {
      const body = await response.json().catch(() => ({}));

      if (!response.ok || !body?.data?.accessToken) {
        throw new Error(
          body?.message || "Unable to refresh the web session.",
        );
      }

      saveSession(body.data, true);
      return state.accessToken;
    })
    .catch((error) => {
      logUiError("Web session refresh failed", error);
      return null;
    })
    .finally(() => {
      webSessionRefreshPromise = null;
    });

  return webSessionRefreshPromise;
}

function expireWebSession() {
  const preservedDraft = preserveActiveResponseTimelineDraft(
    "session-expired",
  );
  localStorage.setItem(
    SESSION_EXPIRED_NOTICE_KEY,
    preservedDraft
      ? "Session expired. Please log in again. Your unsaved incident-management values were kept on this browser."
      : "Session expired. Please log in again.",
  );
  clearSession();
  render();

  if (preservedDraft) {
    setMessage(
      "loginMessage",
      "Your session expired. The unsaved incident-management values were kept on this browser. Sign in again to restore and save them.",
      "warning",
    );
  }
}

function scheduleWebSessionRefresh() {
  if (webSessionRefreshTimer !== null) {
    window.clearTimeout(webSessionRefreshTimer);
    webSessionRefreshTimer = null;
  }

  if (!state.accessToken || !state.refreshToken) return;

  let sessionStartedAt = Number(
    localStorage.getItem(SESSION_STARTED_AT_KEY),
  );

  if (!sessionStartedAt) {
    sessionStartedAt = Date.now();
    localStorage.setItem(
      SESSION_STARTED_AT_KEY,
      String(sessionStartedAt),
    );
  }

  const remainingSessionMs =
    WEB_SESSION_DURATION_MS - (Date.now() - sessionStartedAt);

  if (remainingSessionMs <= 0) {
    expireWebSession();
    return;
  }

  const accessTokenExpiry = getAccessTokenExpiry(state.accessToken);
  const untilTokenRefresh = accessTokenExpiry
    ? accessTokenExpiry - Date.now() - 60 * 1000
    : 15 * 60 * 1000;
  const delay = Math.max(
    1000,
    Math.min(untilTokenRefresh, remainingSessionMs),
  );

  webSessionRefreshTimer = window.setTimeout(async () => {
    if (
      Date.now() - sessionStartedAt >=
      WEB_SESSION_DURATION_MS
    ) {
      expireWebSession();
      return;
    }

    const refreshedToken = await refreshWebSession();

    if (refreshedToken) {
      scheduleWebSessionRefresh();
      return;
    }

    if (Date.now() - sessionStartedAt < WEB_SESSION_DURATION_MS) {
      webSessionRefreshTimer = window.setTimeout(
        scheduleWebSessionRefresh,
        TOKEN_REFRESH_RETRY_MS,
      );
    }
  }, delay);
}

function roleLabel(role) {
  const labels = {
    responder: "Legacy Responder",
    field_responder: "Field Responder",
    sa_responder: "AMP Responder",
    minor_incident_documenter: "Minor Incident Documenter",
    documenter: "Healthcare Facility Documenter",
    medical_personnel: "Legacy Medical Personnel",
    responsible_officer: "Responsible Officer",
  };

  if (labels[role]) {
    return labels[role];
  }

  return (role || "unknown")
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function isSuperAdmin() {
  return state.user?.role === "super_admin";
}

function isAdminRole() {
  return ["super_admin", "admin", "administrator", "encoder"].includes(
    state.user?.role,
  );
}

function isUnitScopedAdmin() {
  return ["admin", "administrator"].includes(state.user?.role);
}

function filterUnitUsersForCurrentAdmin(users) {
  if (!isUnitScopedAdmin()) return users;

  return users.filter((user) => user.created_by === state.user?.id);
}

function getCurrentAdminEncoderIds(unitUsers) {
  const ids = new Set();

  if (state.user?.id) {
    ids.add(state.user.id);
  }

  for (const user of unitUsers) {
    if (user?.id) {
      ids.add(user.id);
    }
  }

  return ids;
}

function filterIncidentsForCurrentAdmin(incidents) {
  if (!isUnitScopedAdmin()) return incidents;

  return incidents.filter((incident) => incident?.created_by === state.user?.id);
}

function filterCasualtiesForCurrentAdmin(casualties, encoderIds) {
  if (!isUnitScopedAdmin()) return casualties;

  return casualties.filter((record) => encoderIds.has(record?.encoder?.id));
}

function filterRecentActivityForCurrentAdmin(activity, encoderIds, casualtyIds) {
  if (!isUnitScopedAdmin()) return activity;

  return activity.filter(
    (item) =>
      encoderIds.has(item?.encoder?.id) ||
      casualtyIds.has(item?.id),
  );
}

function filterIncidentsBySearchAndDate(incidents) {
  const query = state.incidentSearchQuery.trim().toLowerCase();
  const date = state.incidentDateFilter.trim();
  const status = state.incidentStatusFilter || "all";

  if (!query && !date && status === "all") {
    return incidents;
  }

  return incidents.filter((incident) => {
    const searchable = [
      incident.incident_name,
      incident.incident_code,
      incident.disaster_type,
      incident.description,
      incident.barangay,
      incident.municipality,
      incident.province,
      incident.status,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const incidentDate = formatDateFilterValue(
      incident.started_at || incident.created_at,
    );

    return (
      (!query || searchable.includes(query)) &&
      (!date || incidentDate === date) &&
      (status === "all" || incident.status === status)
    );
  });
}

function recomputeAdminDashboardSummary() {
  if (!isUnitScopedAdmin()) return;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  state.dashboard = {
    ...(state.dashboard || {}),
    activeIncidents: state.incidents.filter(
      (incident) => incident.status === "active",
    ).length,
    encodedToday: state.casualties.filter((record) => {
      const createdAt = new Date(record.created_at || record.reported_at);
      return !Number.isNaN(createdAt.getTime()) && createdAt >= startOfToday;
    }).length,
    verifiedRecords: state.casualties.filter(
      (record) => record.verification_status === "verified",
    ).length,
    pendingRecords: state.casualties.filter((record) =>
      ["draft", "submitted", "under_review"].includes(
        record.verification_status,
      ),
    ).length,
  };
}

async function apiRequest(path, options = {}, hasRetried = false) {
  let response;

  try {
    response = await fetch(`${state.apiBaseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(state.accessToken ? { Authorization: `Bearer ${state.accessToken}` } : {}),
        ...(options.headers || {}),
      },
    });
  } catch (error) {
    logUiError(`Request failed before response: ${path}`, error);
    throw new Error(
      getErrorMessage(
        error,
        "Unable to reach the server. Please check your connection and try again.",
      ),
    );
  }

  const contentType = response.headers.get("content-type") || "";

  if (!response.ok) {
    let message = `Request failed with status ${response.status}.`;
    let detail = null;

    if (contentType.includes("application/json")) {
      const body = await response.json();
      message = body.message || message;
      detail = body;
    }

    logUiError(`API request failed: ${path}`, {
      status: response.status,
      detail,
      message,
    });

    if (
      response.status === 401 &&
      !hasRetried &&
      path !== "/auth/login" &&
      !path.includes("/auth/refresh")
    ) {
      const refreshedToken = await refreshWebSession();

      if (refreshedToken) {
        return apiRequest(path, options, true);
      }
    }

    // A failed login also returns 401, but it is not an expired session.
    // Only expire an existing web session after an authenticated request fails.
    if (response.status === 401 && path !== "/auth/login") expireWebSession();

    throw new Error(getUserFriendlyMessage(message));
  }

  if (contentType.includes("application/json")) {
    return response.json();
  }

  return response.blob();
}

function formatDate(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatDateFilterValue(value) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatTimelineTime(value) {
  if (!value) return "Not recorded";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not recorded";
  }

  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatTimelineDate(value) {
  if (!value) return "Not recorded";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not recorded";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function fullCasualtyName(casualty) {
  if (!casualty) return "Unknown victim";

  const name = [
    casualty.first_name,
    casualty.middle_name,
    casualty.last_name,
    casualty.suffix,
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return name || casualty.id_number || "Unknown victim";
}

function encoderUnitName(encoder) {
  const parts = [
    encoder?.assigned_municipality,
    encoder?.assigned_barangay,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "Unassigned unit";
}

function adminOrganizationLabel(admin) {
  const organization = String(admin?.office_organization || "").trim();

  if (organization) {
    return organization;
  }

  return admin?.full_name || admin?.email || "Unnamed admin";
}

function getAdminAccountUsers() {
  return state.adminAccounts
    .filter((user) =>
      ["admin", "administrator"].includes(String(user.role || "")),
    )
    .slice()
    .sort((first, second) =>
      compareText(
        adminOrganizationLabel(first),
        adminOrganizationLabel(second),
      ),
    );
}

function adminScopeLabel(adminId) {
  if (!adminId) {
    return "Unassigned admin group";
  }

  const admin = getAdminAccountUsers().find((user) => user.id === adminId);

  return admin
    ? `${admin.full_name || admin.email} (${admin.email})`
    : "Unknown admin group";
}

function getAccountListLabel(user) {
  return String(user?.full_name || user?.email || "Unnamed account").trim();
}

function isLegacyAccount(user) {
  return ["responder", "medical_personnel"].includes(String(user?.role || ""));
}

function filterLegacyAccounts(accounts) {
  return accounts.filter((user) => !isLegacyAccount(user));
}

function compareDates(firstValue, secondValue) {
  const firstTime = firstValue ? new Date(firstValue).getTime() : 0;
  const secondTime = secondValue ? new Date(secondValue).getTime() : 0;

  return (Number.isFinite(firstTime) ? firstTime : 0) -
    (Number.isFinite(secondTime) ? secondTime : 0);
}

function sortAccountsForList(accounts) {
  return accounts.slice().sort((first, second) => {
    if (state.accountSortOrder === "oldest") {
      return compareDates(first.created_at, second.created_at);
    }

    if (state.accountSortOrder === "alphabetical") {
      return compareText(getAccountListLabel(first), getAccountListLabel(second));
    }

    return compareDates(second.created_at, first.created_at);
  });
}

function filterAccountsByRole(accounts) {
  if (state.accountRoleFilter === "all") {
    return accounts;
  }

  return accounts.filter(
    (user) => String(user.role || "") === state.accountRoleFilter,
  );
}

function filterAccountsForSuperAdmin(accounts) {
  if (state.accountAdminFilter === "all") {
    return accounts;
  }

  if (state.accountAdminFilter === "unassigned") {
    return accounts.filter((user) => !user.created_by);
  }

  return accounts.filter(
    (user) => String(user.created_by || "") === state.accountAdminFilter,
  );
}

function renderAccountListControls({ includeAdminFilter = false, includeRoleFilter = false } = {}) {
  const admins = getAdminAccountUsers();
  const controlCount = 1 + Number(includeAdminFilter) + Number(includeRoleFilter);
  const gridClass = controlCount > 1 ? (controlCount === 3 ? "three" : "two") : "";

  return `
    <div class="form-grid ${gridClass} account-list-toolbar" aria-label="Account list controls">
      <label class="field">
        <span>Sort accounts</span>
        <select data-account-sort>
          <option value="newest" ${state.accountSortOrder === "newest" ? "selected" : ""}>Newest to oldest</option>
          <option value="oldest" ${state.accountSortOrder === "oldest" ? "selected" : ""}>Oldest to newest</option>
          <option value="alphabetical" ${state.accountSortOrder === "alphabetical" ? "selected" : ""}>Alphabetically</option>
        </select>
      </label>
      ${includeAdminFilter
        ? `<label class="field">
            <span>Filter by admin</span>
            <select data-account-admin-filter>
              <option value="all" ${state.accountAdminFilter === "all" ? "selected" : ""}>All admin groups</option>
              <option value="unassigned" ${state.accountAdminFilter === "unassigned" ? "selected" : ""}>Command accounts</option>
              ${admins
                .map(
                  (admin) =>
                    `<option value="${escapeHtml(admin.id)}" ${state.accountAdminFilter === admin.id ? "selected" : ""}>${escapeHtml(adminOrganizationLabel(admin))}</option>`,
                )
                .join("")}
            </select>
          </label>`
        : ""}
      ${includeRoleFilter
        ? `<label class="field">
            <span>Filter by role</span>
            <select data-account-role-filter>
              <option value="all" ${state.accountRoleFilter === "all" ? "selected" : ""}>All accounts</option>
              <option value="field_responder" ${state.accountRoleFilter === "field_responder" ? "selected" : ""}>Field Responder Only</option>
              <option value="sa_responder" ${state.accountRoleFilter === "sa_responder" ? "selected" : ""}>AMP Only</option>
              <option value="minor_incident_documenter" ${state.accountRoleFilter === "minor_incident_documenter" ? "selected" : ""}>MID Only</option>
              <option value="documenter" ${state.accountRoleFilter === "documenter" ? "selected" : ""}>HCFD Only</option>
            </select>
          </label>`
        : ""}
    </div>
  `;
}

function getIncidentAdminScopeId(incident) {
  return incident?.created_by || "";
}

function getCasualtyAdminScopeId(record) {
  const encoderId = record?.encoder?.id;
  const encoderCreatedBy = record?.encoder?.created_by;

  if (encoderCreatedBy) {
    return encoderCreatedBy;
  }

  if (
    encoderId &&
    getAdminAccountUsers().some((admin) => admin.id === encoderId)
  ) {
    return encoderId;
  }

  return record?.incident?.created_by || "";
}

function compareText(a, b) {
  return String(a || "").localeCompare(String(b || ""), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function casualtySortLabel(item) {
  const name = fullCasualtyName(item?.casualty);

  return name === "Unknown victim"
    ? item?.casualty?.id_number || name
    : name;
}

function compareVerificationRecords(first, second) {
  return (
    compareText(encoderUnitName(first?.encoder), encoderUnitName(second?.encoder)) ||
    compareText(first?.incident?.incident_name || "Unknown incident", second?.incident?.incident_name || "Unknown incident") ||
    compareText(casualtySortLabel(first), casualtySortLabel(second))
  );
}

function casualtyRecordDateValue(record) {
  return record?.reported_at || record?.created_at || record?.updated_at || null;
}

function casualtyRecordTimestamp(record) {
  const date = new Date(casualtyRecordDateValue(record) || "");
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function compareCasualtyRecordsByLatest(first, second) {
  return casualtyRecordTimestamp(second) - casualtyRecordTimestamp(first);
}

function renderNavIcon(icon) {
  const icons = {
    home: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5 10.5V20h14v-9.5" />
        <path d="M9 20v-6h6v6" />
      </svg>
    `,

    incidents: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3 2.5 20h19L12 3Z" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </svg>
    `,

    victims: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 19c.5-4 2.5-6 5.5-6s5 2 5.5 6" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M15 14c3.5-.5 5.5 1.5 6 5" />
      </svg>
    `,

    hospital: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 21V4h14v17" />
        <path d="M9 8h6" />
        <path d="M12 5v6" />
        <path d="M8 15h2" />
        <path d="M14 15h2" />
        <path d="M10 21v-3h4v3" />
      </svg>
    `,

    administration: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="8" r="3" />
        <path d="M6 20c.5-4 2.5-6 6-6s5.5 2 6 6" />
        <path d="M18.5 6.5 20 8l2-2" />
      </svg>
    `,

    logs: `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 3h12v18H6z" />
        <path d="M9 8h6" />
        <path d="M9 12h6" />
        <path d="M9 16h4" />
      </svg>
    `,
  };

  return icons[icon] || icons.home;
}

function renderSidebarNavButton([id, label]) {
  return `
    <button
      class="nav-button ${state.activeView === id ? "active" : ""}"
      data-view="${id}"
      title="${escapeHtml(label)}"
    >
      <span class="nav-submenu-label">
        ${escapeHtml(label)}
      </span>
    </button>
  `;
}

function renderSidebarNavGroup(group) {
  if (group.views.length === 1) {
    const [id, label] = group.views[0];
    const isActive = state.activeView === id;

    return `
      <button
        class="nav-group-summary nav-direct-link ${isActive ? "active" : ""}"
        data-view="${escapeHtml(id)}"
        type="button"
        title="${escapeHtml(label)}"
      >
        <span class="nav-glyph nav-icon">
          ${renderNavIcon(group.icon)}
        </span>

        <span class="nav-group-label">
          ${escapeHtml(label)}
        </span>
      </button>
    `;
  }

  const isActiveGroup = group.views.some(
    ([id]) => id === state.activeView,
  );

  const viewCountLabel =
    `${group.views.length} ${group.views.length === 1 ? "menu" : "menus"}`;

  return `
    <details
      class="nav-group ${isActiveGroup ? "active" : ""}"
      data-nav-group="${escapeHtml(group.id)}"
      ${isActiveGroup ? "open" : ""}
    >
      <summary
        class="nav-group-summary ${isActiveGroup ? "active" : ""}"
        title="${escapeHtml(group.label)}"
      >
        <span class="nav-glyph nav-icon">
          ${renderNavIcon(group.icon)}
        </span>

        <span class="nav-group-label">
          ${escapeHtml(group.label)}
        </span>

        <span class="nav-group-count">
          ${escapeHtml(viewCountLabel)}
        </span>

        <span class="nav-group-chevron">&rsaquo;</span>
      </summary>

      <div class="nav-group-items">
        ${group.views.map(renderSidebarNavButton).join("")}
      </div>
    </details>
  `;
}



function renderSidebarNavigation() {
  return getNavGroupsForRole(state.user?.role)
    .map(renderSidebarNavGroup)
    .join("");
}

function updateSidebarActiveState() {
  document.querySelectorAll(".nav-button, .nav-direct-link").forEach((item) => {
    item.classList.toggle("active", item.dataset.view === state.activeView);
  });

  document.querySelectorAll(".nav-group").forEach((group) => {
    const isActiveGroup = Array.from(group.querySelectorAll(".nav-button")).some(
      (button) => button.dataset.view === state.activeView,
    );
    group.classList.toggle("active", isActiveGroup);
    group.querySelector(".nav-group-summary")?.classList.toggle("active", isActiveGroup);

    if (isActiveGroup && !state.sidebarCollapsed) {
      group.open = true;
    }
  });
}

function compareCasualtyRecordsBySubmittedTime(first, second) {
  const firstTimestamp = casualtyRecordTimestamp(first);
  const secondTimestamp = casualtyRecordTimestamp(second);
  const timestampDifference =
    state.casualtyRecordSortOrder === "asc"
      ? firstTimestamp - secondTimestamp
      : secondTimestamp - firstTimestamp;

  return (
    timestampDifference ||
    compareText(casualtySortLabel(first), casualtySortLabel(second))
  );
}

function filterCasualtyRecordsForTable(records) {
  const incidentFocus = state.casualtyRecordIncidentFocus;
  const verificationStatus = state.casualtyRecordVerificationFilter;
  const accountType = state.casualtyRecordAccountTypeFilter;
  const date = state.casualtyRecordDateFilter.trim();

  return records.filter((record) => {
    const matchesIncident =
      !incidentFocus ||
      incidentFocus === "all" ||
      record.incident?.id === incidentFocus;
    const matchesStatus =
      verificationStatus === "all" ||
      record.verification_status === verificationStatus;
    const matchesAccountType =
      accountType === "all" || matchCasingRoleBucket(record) === accountType;
    const matchesDate =
      !date ||
      formatDateFilterValue(casualtyRecordDateValue(record)) === date;

    return matchesIncident && matchesStatus && matchesAccountType && matchesDate;
  });
}

function verificationReviewIncidentId(record) {
  return record?.incident?.id || "unknown-incident";
}

function verificationReviewIncidentName(record) {
  return record?.incident?.incident_name || "Unknown incident";
}

function getVerificationReviewIncidentOptions(records) {
  const incidents = new Map();

  for (const record of records) {
    incidents.set(
      verificationReviewIncidentId(record),
      verificationReviewIncidentName(record),
    );
  }

  return Array.from(incidents.entries()).sort((first, second) =>
    compareText(first[1], second[1]),
  );
}

function filterVerificationReviewItems(records) {
  const incidentId = state.verificationReviewIncidentFilter;

  if (!incidentId || incidentId === "all") {
    return records;
  }

  return records.filter(
    (record) => verificationReviewIncidentId(record) === incidentId,
  );
}

function formatLocation(...parts) {
  return parts.filter(Boolean).join(", ") || "Not recorded";
}

function verificationPillClass(status) {
  switch (status) {
    case "verified":
      return "green";
    case "rejected":
      return "red";
    case "under_review":
    case "submitted":
    default:
      return "orange";
  }
}

function isRecentlyOnline(user) {
  if (!user?.last_seen_at) return false;

  const lastSeen = new Date(user.last_seen_at).getTime();

  if (Number.isNaN(lastSeen)) return false;

  return Date.now() - lastSeen <= 10 * 60 * 1000;
}

function toIsoFromLocal(value) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function toNullableIsoFromLocal(value) {
  return toIsoFromLocal(value) ?? null;
}

function toLocalDateTimeInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offsetMs = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function formatManualDateTimeInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  const hour24 = date.getHours();
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  const hour = String(hour12).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");

  return `${month}/${day}/${year} ${hour}:${minute} ${period}`;
}

function toNullableIsoFromManualDateTime(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;

  const match = trimmed.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i,
  );

  if (!match) return undefined;

  const [, monthText, dayText, yearText, hourText, minuteText, periodText] = match;
  const month = Number(monthText);
  const day = Number(dayText);
  const year = Number(yearText);
  const hour12 = Number(hourText);
  const minute = Number(minuteText);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour12 < 1 ||
    hour12 > 12 ||
    minute < 0 ||
    minute > 59
  ) {
    return undefined;
  }

  const period = periodText.toUpperCase();
  const hour24 =
    period === "AM"
      ? hour12 === 12
        ? 0
        : hour12
      : hour12 === 12
        ? 12
        : hour12 + 12;
  const date = new Date(year, month - 1, day, hour24, minute, 0, 0);

  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour24 ||
    date.getMinutes() !== minute
  ) {
    return undefined;
  }

  return date.toISOString();
}

function toIsoFromStoredTimelineDate(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return null;

  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function nullableFormText(form, name) {
  const value = formValue(form, name);
  return value || null;
}

function nullableTextValue(value) {
  const trimmed = String(value ?? "").trim();
  return trimmed || null;
}

function nullableFormNumber(form, name) {
  const value = formValue(form, name);
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function nullableFormBoolean(form, name) {
  const value = formValue(form, name);
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function pickFulfilled(result, fallback = null) {
  return result.status === "fulfilled" ? result.value : fallback;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function qs(selector) {
  return document.querySelector(selector);
}

function formValue(form, name) {
  return form.elements[name]?.value?.trim() ?? "";
}

function numberOrUndefined(value) {
  if (!value) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function sanitizeFileName(value) {
  return String(value || "download")
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-|-$/g, "");
}

function formatSitrepFileDate(value) {
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) {
    return formatSitrepFileDate();
  }

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}${day}${date.getFullYear()}`;
}

function buildSitrepFileName({
  officeName,
  incidentName,
  generatedAt,
  extension,
}) {
  const officeSegment = sanitizeFileName(officeName || "SCRIBER");
  const incidentSegment = sanitizeFileName(incidentName || "Incident");

  return `SITREP-${officeSegment}-${incidentSegment}-${formatSitrepFileDate(generatedAt)}.${extension}`;
}

function getUserFriendlyMessage(
  message,
  fallback = "Something went wrong. Please try again.",
) {
  const rawMessage = String(message || "").trim();
  const normalizedMessage = rawMessage.toLowerCase();

  if (!rawMessage) return fallback;

  if (
    normalizedMessage.includes("network") ||
    normalizedMessage.includes("failed to fetch") ||
    normalizedMessage.includes("timeout")
  ) {
    return "Unable to reach the server. Please check your connection and try again.";
  }

  if (
    normalizedMessage.includes("only create responder or documenter accounts") ||
    normalizedMessage.includes("only assign responder or documenter")
  ) {
    return "The dashboard is reaching an older API version that does not support separated FR/AMP/HCFD roles yet. Restart or redeploy the API after applying the role-separation update.";
  }

  if (
    normalizedMessage.includes("jwt") ||
    normalizedMessage.includes("invalid or expired") ||
    normalizedMessage.includes("authentication token") ||
    normalizedMessage.includes("unauthorized")
  ) {
    return "Your session has expired. Please sign in again.";
  }

  if (
    normalizedMessage.includes("duplicate key") ||
    normalizedMessage.includes("already exists")
  ) {
    return "A matching record already exists. Please review the entry and try again.";
  }

  if (
    normalizedMessage.includes("supabase") ||
    normalizedMessage.includes("violates") ||
    normalizedMessage.includes("foreign key") ||
    normalizedMessage.includes("null value") ||
    normalizedMessage.includes("database") ||
    normalizedMessage.includes("syntaxerror") ||
    normalizedMessage.includes("request failed with status 500")
  ) {
    return fallback;
  }

  return rawMessage;
}

function getErrorMessage(
  error,
  fallback = "Something went wrong. Please try again.",
) {
  return getUserFriendlyMessage(
    error instanceof Error ? error.message : error,
    fallback,
  );
}

function logUiError(context, error) {
  console.error(`[DCMS UI] ${context}`, error);
}

async function downloadApiFile(path, fileName) {
  const blob = await apiRequest(path);
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = downloadUrl;
  link.download = sanitizeFileName(fileName);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(downloadUrl);
}

function renderDataExportPanel(title, subtitle, actions) {
  return `
    <section class="panel export-panel">
      <div class="panel-header">
        <div>
          <h2>${escapeHtml(title)}</h2>
          <p class="panel-subtitle">${escapeHtml(subtitle)}</p>
        </div>
      </div>
      <div class="button-row">
        ${actions
          .map(
            (action) => `
              <button
                class="${escapeHtml(action.className || "ghost-button")}"
                type="button"
                data-export-download="${escapeHtml(action.path)}"
                data-export-file="${escapeHtml(action.fileName)}"
              >
                ${escapeHtml(action.label)}
              </button>
            `,
          )
          .join("")}
      </div>
      <div id="exportMessage" class="status-message" hidden></div>
    </section>
  `;
}

function setMessage(id, message, type = "") {
  const element = document.getElementById(id);
  if (!element) return;
  const normalizedType = type || (message ? "loading" : "");
  const displayMessage =
    normalizedType === "error"
      ? getUserFriendlyMessage(message)
      : message;

  element.className = `status-message ${normalizedType}`;
  element.textContent = displayMessage;
  element.hidden = !displayMessage;
}

function showDashboardToast(message, type = "success") {
  document.querySelector(".dashboard-toast")?.remove();
  const displayMessage =
    type === "error" ? getUserFriendlyMessage(message) : message;

  document.body.insertAdjacentHTML(
    "beforeend",
    `
      <div class="dashboard-toast ${escapeHtml(type)}" role="status">
        ${escapeHtml(displayMessage)}
      </div>
    `,
  );

  window.setTimeout(() => {
    document.querySelector(".dashboard-toast")?.remove();
  }, type === "error" ? 8000 : 6000);
}

function showDashboardConfirm({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  requireText = "",
  inputLabel = "",
  inputPlaceholder = "",
}) {
  document.querySelector(".dashboard-dialog-backdrop")?.remove();

  return new Promise((resolve) => {
    const requiredText = String(requireText || "");
    const needsTypedConfirmation = Boolean(requiredText);

    document.body.insertAdjacentHTML(
      "beforeend",
      `
        <div class="dashboard-dialog-backdrop" data-dashboard-dialog>
          <section class="dashboard-dialog" role="dialog" aria-modal="true" aria-labelledby="dashboardConfirmTitle">
            <div>
              <span class="eyebrow">${danger ? "Destructive Action" : "Confirmation"}</span>
              <h2 id="dashboardConfirmTitle">${escapeHtml(title)}</h2>
              <p>${escapeHtml(message)}</p>
            </div>
            ${
              needsTypedConfirmation
                ? `
                  <label class="dashboard-dialog-field">
                    <span>${escapeHtml(inputLabel || `Type ${requiredText} to continue`)}</span>
                    <input
                      type="text"
                      data-dashboard-confirm-input
                      autocomplete="off"
                      placeholder="${escapeHtml(inputPlaceholder || requiredText)}"
                    />
                  </label>
                `
                : ""
            }
            <div class="dashboard-dialog-actions">
              <button class="ghost-button" type="button" data-dashboard-confirm="false">
                ${escapeHtml(cancelLabel)}
              </button>
              <button class="${danger ? "danger-button" : "primary-button"}" type="button" data-dashboard-confirm="true" ${needsTypedConfirmation ? "disabled" : ""}>
                ${escapeHtml(confirmLabel)}
              </button>
            </div>
          </section>
        </div>
      `,
    );

    const close = (result) => {
      document.querySelector(".dashboard-dialog-backdrop")?.remove();
      resolve(result);
    };

    const input = document.querySelector("[data-dashboard-confirm-input]");
    const confirmButton = document.querySelector('[data-dashboard-confirm="true"]');

    if (input && confirmButton) {
      input.addEventListener("input", () => {
        confirmButton.disabled = input.value.trim() !== requiredText;
      });
      input.focus();
    }

    document
      .querySelectorAll("[data-dashboard-confirm]")
      .forEach((button) => {
        button.addEventListener("click", () => {
          close(button.dataset.dashboardConfirm === "true");
        });
      });

    document
      .querySelector("[data-dashboard-dialog]")
      ?.addEventListener("click", (event) => {
        if (event.target === event.currentTarget) {
          close(false);
        }
      });
  });
}

function showResponseTimelineClosePrompt() {
  document.querySelector("[data-response-timeline-close-dialog]")?.remove();

  return new Promise((resolve) => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `
        <div class="dashboard-dialog-backdrop" data-response-timeline-close-dialog>
          <section class="dashboard-dialog" role="dialog" aria-modal="true" aria-labelledby="responseTimelineCloseTitle">
            <div>
              <span class="eyebrow">Unsaved Changes</span>
              <h2 id="responseTimelineCloseTitle">Save Response Timeline entries?</h2>
              <p>There are entries that have not been saved yet. Choose whether to save them before closing.</p>
            </div>
            <div class="dashboard-dialog-actions response-timeline-close-actions">
              <button class="ghost-button" type="button" data-response-timeline-close-choice="cancel">Cancel</button>
              <button class="ghost-button" type="button" data-response-timeline-close-choice="discard">Don't Save</button>
              <button class="primary-button" type="button" data-response-timeline-close-choice="save">Save</button>
            </div>
          </section>
        </div>
      `,
    );

    const backdrop = document.querySelector(
      "[data-response-timeline-close-dialog]",
    );

    const close = (choice) => {
      backdrop?.remove();
      resolve(choice);
    };

    backdrop?.querySelectorAll("[data-response-timeline-close-choice]").forEach(
      (button) => {
        button.addEventListener("click", () => {
          close(button.dataset.responseTimelineCloseChoice);
        });
      },
    );

    backdrop?.addEventListener("click", (event) => {
      if (event.target === event.currentTarget) {
        close("cancel");
      }
    });
  });
}

function showDashboardNotice({
  title,
  message,
  eyebrow = "Notice",
  confirmLabel = "Done",
}) {
  document.querySelector(".dashboard-dialog-backdrop")?.remove();

  return new Promise((resolve) => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `
        <div class="dashboard-dialog-backdrop" data-dashboard-dialog>
          <section class="dashboard-dialog" role="dialog" aria-modal="true" aria-labelledby="dashboardNoticeTitle">
            <div>
              <span class="eyebrow">${escapeHtml(eyebrow)}</span>
              <h2 id="dashboardNoticeTitle">${escapeHtml(title)}</h2>
              <p>${escapeHtml(message)}</p>
            </div>
            <div class="dashboard-dialog-actions">
              <button class="primary-button" type="button" data-dashboard-notice-close>
                ${escapeHtml(confirmLabel)}
              </button>
            </div>
          </section>
        </div>
      `,
    );

    const close = () => {
      document.querySelector(".dashboard-dialog-backdrop")?.remove();
      resolve();
    };

    document
      .querySelector("[data-dashboard-notice-close]")
      ?.addEventListener("click", close);

    document
      .querySelector("[data-dashboard-dialog]")
      ?.addEventListener("click", (event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      });
  });
}

function showDashboardTextPrompt({
  title,
  message,
  label,
  placeholder = "",
  initialValue = "",
  confirmLabel = "Submit",
  cancelLabel = "Cancel",
  required = false,
  requiredMessage = "This field is required.",
  multiline = true,
  inputType = "text",
}) {
  document.querySelector(".dashboard-dialog-backdrop")?.remove();

  return new Promise((resolve) => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `
        <div class="dashboard-dialog-backdrop" data-dashboard-dialog>
          <section class="dashboard-dialog" role="dialog" aria-modal="true" aria-labelledby="dashboardPromptTitle">
            <div>
              <span class="eyebrow">Required Details</span>
              <h2 id="dashboardPromptTitle">${escapeHtml(title)}</h2>
              <p>${escapeHtml(message)}</p>
            </div>
            <label class="dashboard-dialog-field">
              <span>${escapeHtml(label)}</span>
              ${
                multiline
                  ? `<textarea data-dashboard-prompt-input placeholder="${escapeHtml(placeholder)}">${escapeHtml(initialValue)}</textarea>`
                  : `<input type="${escapeHtml(inputType)}" data-dashboard-prompt-input placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(initialValue)}" />`
              }
            </label>
            <p class="dashboard-dialog-error" data-dashboard-prompt-error hidden>${escapeHtml(requiredMessage)}</p>
            <div class="dashboard-dialog-actions">
              <button class="ghost-button" type="button" data-dashboard-prompt="cancel">
                ${escapeHtml(cancelLabel)}
              </button>
              <button class="primary-button" type="button" data-dashboard-prompt="submit">
                ${escapeHtml(confirmLabel)}
              </button>
            </div>
          </section>
        </div>
      `,
    );

    const close = (result) => {
      document.querySelector(".dashboard-dialog-backdrop")?.remove();
      resolve(result);
    };

    const input = document.querySelector("[data-dashboard-prompt-input]");
    const error = document.querySelector("[data-dashboard-prompt-error]");
    input?.focus();

    document
      .querySelector('[data-dashboard-prompt="cancel"]')
      ?.addEventListener("click", () => close(null));

    document
      .querySelector('[data-dashboard-prompt="submit"]')
      ?.addEventListener("click", () => {
        const value = input?.value.trim() || "";

        if (required && !value) {
          if (error) error.hidden = false;
          input?.focus();
          return;
        }

        close(value);
      });

    document
      .querySelector("[data-dashboard-dialog]")
      ?.addEventListener("click", (event) => {
        if (event.target === event.currentTarget) {
          close(null);
        }
      });
  });
}

const resetCountLabels = [
  ["incidents", "incidents"],
  ["casualty_incidents", "victim records"],
  ["casualties", "victim identities"],
  ["attachments", "attachment records"],
  ["attachment_files", "attachment files"],
  ["sitreps", "SitReps"],
  ["responder_safety_responses", "responder safety responses"],
  ["responder_safety_reports", "responder safety reports"],
  ["medical_coordination_assessments", "medical coordination entries"],
  ["continuity_of_care_assessments", "continuity of care entries"],
  ["facility_resource_snapshots", "hospital resource snapshots"],
  ["dmmp_staff_call_downs", "DMMP staff call-downs"],
  ["incident_response_timelines", "incident timeline entries"],
  ["evacuation_centers", "evacuation centers"],
  ["casualty_triage_assessments", "triage assessments"],
  ["casualty_transport_records", "transport records"],
  ["casualty_treatments", "treatment records"],
  ["facility_encounters", "facility encounters"],
  ["casualty_outcomes", "victim outcomes"],
  ["casualty_status_history", "status history entries"],
  ["casualty_verification_history", "verification history entries"],
  ["call_down_staff", "call-down staff entries"],
  ["form_drafts", "saved mobile drafts"],
  ["healthcare_facilities", "healthcare facilities"],
  ["casualty_notifications", "victim notifications"],
  ["incident_notifications", "incident notifications"],
  ["user_notifications", "user notifications"],
];

function getResetCountLines(counts = {}) {
  return resetCountLabels
    .map(([key, label]) => [label, Number(counts[key] || 0)])
    .filter(([, value]) => value > 0)
    .map(([label, value]) => `${value} ${label}`);
}

function getResetTotalCount(counts = {}) {
  return resetCountLabels.reduce(
    (total, [key]) => total + Number(counts[key] || 0),
    0,
  );
}

function getResetPreviewMessage(previewData, isSuperAdmin) {
  const counts = previewData?.counts || {};
  const lines = getResetCountLines(counts);
  const scope = previewData?.scope === "incident"
    ? "INCIDENT RESET: this will clear only the selected incident records and their related entries."
    : isSuperAdmin
      ? "ADMIN-SCOPED RESET: this will clear operational records belonging to the selected admin and created users."
      : "INCIDENT RESET: this will clear only the selected incident records and their related entries.";
  const countSummary =
    lines.length > 0
      ? `Affected data: ${lines.slice(0, 8).join(", ")}${
          lines.length > 8 ? ", and more related entries" : ""
        }.`
      : "Affected data: no operational records were found for this scope.";

  return `${scope} ${countSummary} Accounts will be kept. Attachment database records and stored attachment files are included.`;
}

function getResetCompletionMessage(resetData) {
  const counts = resetData?.counts || {};
  const lines = getResetCountLines(counts);
  const total = getResetTotalCount(counts);
  const scope =
    resetData?.scope === "incident"
      ? "Incident reset"
      : "Admin-scoped reset";

  if (lines.length === 0) {
    return `${scope} completed. No operational records were deleted. Accounts were kept.`;
  }

  return `${scope} completed. Deleted ${total} total entries: ${lines
    .slice(0, 8)
    .join(", ")}${
    lines.length > 8 ? ", and more related entries" : ""
  }. Accounts were kept.`;
}

async function loadSharedData() {
  if (!state.accessToken) return;

  const [
    dashboard,
    incidents,
    allIncidents,
    casualties,
    caseLinks,
    healthcareFacilities,
    callDownStaff,
    unitUsers,
    adminAccounts,
    auditLogs,
    formDrafts,
    recent,
    actingIcAssignments,
  ] =
    await Promise.allSettled([
      apiRequest("/dashboard/summary"),
      apiRequest("/incidents"),
      apiRequest("/incidents?scope=all"),
      apiRequest("/casualties"),
      apiRequest("/casualties/case-links"),
      apiRequest("/healthcare-facilities"),
      apiRequest("/call-down-staff"),
      apiRequest("/auth/unit-users"),
      isSuperAdmin()
        ? apiRequest("/auth/accounts")
        : Promise.resolve({ data: state.adminAccounts }),
      apiRequest("/audit-logs?limit=100"),
      apiRequest("/drafts"),
      apiRequest("/dashboard/recent-activity?limit=12"),
      unitUserRolesForWeb.includes(state.user?.role)
        ? apiRequest("/incidents/acting-ic/current")
        : Promise.resolve({ data: state.actingIcAssignments }),
    ]);

  if (dashboard.status === "fulfilled") {
    state.dashboard = dashboard.value.data;
  }

  let loadedIncidents = state.incidents;
  let loadedAllIncidents = state.allIncidents;
  let loadedCasualties = state.casualties;
  let loadedCaseLinks = state.caseLinks;
  let loadedHealthcareFacilities = state.healthcareFacilities;
  let loadedCallDownStaff = state.callDownStaff;
  let loadedUnitUsers = state.unitUsers;
  let loadedAdminAccounts = state.adminAccounts;
  let loadedAuditLogs = state.auditLogs;
  let loadedFormDrafts = state.formDrafts;
  let loadedRecentActivity = state.recentActivity;
  let loadedActingIcAssignments = state.actingIcAssignments;

  if (incidents.status === "fulfilled") {
    loadedIncidents = incidents.value.data || [];
  }

  if (allIncidents.status === "fulfilled") {
    loadedAllIncidents = allIncidents.value.data || [];
  } else {
    loadedAllIncidents = loadedIncidents;
  }

  if (casualties.status === "fulfilled") {
    loadedCasualties = casualties.value.data || [];
  }

  if (caseLinks.status === "fulfilled") {
    loadedCaseLinks = caseLinks.value.data || [];
  }

  if (healthcareFacilities.status === "fulfilled") {
    loadedHealthcareFacilities = healthcareFacilities.value.data || [];
  }

  if (callDownStaff.status === "fulfilled") {
    loadedCallDownStaff = callDownStaff.value.data || [];
  }

  if (unitUsers.status === "fulfilled") {
    loadedUnitUsers = unitUsers.value.data || [];
  }

  if (adminAccounts.status === "fulfilled") {
    loadedAdminAccounts = adminAccounts.value.data || [];
  }

  if (auditLogs.status === "fulfilled") {
    loadedAuditLogs = auditLogs.value.data || [];
  }

  if (formDrafts.status === "fulfilled") {
    loadedFormDrafts = formDrafts.value.data || [];
  }

  if (recent.status === "fulfilled") {
    loadedRecentActivity = recent.value.data || [];
  }

  if (actingIcAssignments.status === "fulfilled") {
    loadedActingIcAssignments = actingIcAssignments.value.data || [];
  }

  loadedUnitUsers = filterUnitUsersForCurrentAdmin(loadedUnitUsers);

  const adminEncoderIds = getCurrentAdminEncoderIds(loadedUnitUsers);
  loadedIncidents = filterIncidentsForCurrentAdmin(loadedIncidents);
  loadedAllIncidents = filterIncidentsForCurrentAdmin(loadedAllIncidents);
  loadedCasualties = filterCasualtiesForCurrentAdmin(
    loadedCasualties,
    adminEncoderIds,
  );

  const visibleCasualtyIds = new Set(
    loadedCasualties.map((record) => record.id).filter(Boolean),
  );
  loadedRecentActivity = filterRecentActivityForCurrentAdmin(
    loadedRecentActivity,
    adminEncoderIds,
    visibleCasualtyIds,
  );

  state.incidents = loadedIncidents;
  state.allIncidents = loadedAllIncidents.length
    ? loadedAllIncidents
    : loadedIncidents;
  state.casualties = loadedCasualties;
  state.caseLinks = loadedCaseLinks;
  state.healthcareFacilities = loadedHealthcareFacilities;
  state.callDownStaff = loadedCallDownStaff;
  state.unitUsers = loadedUnitUsers;
  state.adminAccounts = loadedAdminAccounts;
  state.auditLogs = loadedAuditLogs;
  state.formDrafts = loadedFormDrafts;
  state.recentActivity = loadedRecentActivity;
  state.actingIcAssignments = loadedActingIcAssignments;

  if (
    unitUserRolesForWeb.includes(state.user?.role) &&
    state.actingIcAssignments.length > 0
  ) {
    state.activeView = "acting-ic";
    localStorage.setItem("dcms.admin.activeView", "acting-ic");
  }

  recomputeAdminDashboardSummary();
}

async function getRealtimeClient() {
  if (realtimeClient) {
    return realtimeClient;
  }

  const realtimeConfig = getDashboardRealtimeConfig();

  if (
    !realtimeConfig.supabaseUrl ||
    !realtimeConfig.supabasePublishableKey
  ) {
    throw new Error("Supabase Realtime config is missing.");
  }

  const { createClient } = await import(
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"
  );

  realtimeClient = createClient(
    realtimeConfig.supabaseUrl,
    realtimeConfig.supabasePublishableKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );

  return realtimeClient;
}

function getRealtimeDetailIncidentIds() {
  const selectedAnalyticsIncidentId = isIncidentAnalyticsView()
    ? getSelectedAnalyticsIncidentId()
    : null;

  return Array.from(
    new Set(
      [
        state.expandedIncidentId,
        state.analyticsIncidentId,
        selectedAnalyticsIncidentId,
        state.activeIncidentSectionModal?.incidentId,
      ].filter(Boolean),
    ),
  );
}

function isEditingIncidentSection() {
  return Boolean(state.activeIncidentSectionModal?.editMode);
}

function queueDashboardRealtimeRefresh(payload) {
  console.log(
    "[DCMS Realtime] Dashboard change:",
    payload.table,
    payload.eventType,
    payload.new?.id ||
      payload.old?.id ||
      "unknown",
  );

  window.clearTimeout(dashboardRealtimeRefreshTimer);
  dashboardRealtimeRefreshTimer = window.setTimeout(() => {
    void handleDashboardRealtimeChange();
  }, 450);
}

async function handleDashboardRealtimeChange() {
  if (dashboardRealtimeRefreshInFlight) {
    dashboardRealtimeRefreshQueued = true;
    return;
  }

  dashboardRealtimeRefreshInFlight = true;

  try {
    const detailIncidentIdsBeforeLoad = getRealtimeDetailIncidentIds();

    await loadSharedData();

    const detailIncidentIds = Array.from(
      new Set([
        ...detailIncidentIdsBeforeLoad,
        ...getRealtimeDetailIncidentIds(),
      ]),
    );

    state.incidentManagementDetails = {};

    if (!isEditingIncidentSection()) {
      await Promise.all(
        detailIncidentIds.map((incidentId) =>
          loadIncidentManagementDetails(incidentId, { renderLoading: false }),
        ),
      );

      renderCurrentView();
      bindView();
    }
  } catch (error) {
    console.error(
      "[DCMS Realtime] Unable to sync dashboard data:",
      error,
    );
  } finally {
    dashboardRealtimeRefreshInFlight = false;

    if (dashboardRealtimeRefreshQueued) {
      dashboardRealtimeRefreshQueued = false;
      queueDashboardRealtimeRefresh({
        table: "queued",
        eventType: "REFRESH",
        new: null,
        old: null,
      });
    }
  }
}

function getAuditLogsSignature(logs = state.auditLogs) {
  return (logs || [])
    .map((log) => `${log.id}:${log.created_at}`)
    .join("|");
}

async function refreshAuditLogsLive() {
  if (
    state.activeView !== "logs" ||
    !state.accessToken ||
    auditLogsLiveRefreshInFlight
  ) {
    return;
  }

  auditLogsLiveRefreshInFlight = true;

  try {
    const previousSignature = getAuditLogsSignature();
    const response = await apiRequest("/audit-logs?limit=100");
    const nextLogs = response.data || [];
    const nextSignature = getAuditLogsSignature(nextLogs);

    if (nextSignature !== previousSignature) {
      state.auditLogs = nextLogs;
      renderCurrentView();
      bindView();
    }
  } catch (error) {
    console.error(
      "[DCMS Audit Logs] Unable to refresh logs:",
      error,
    );
  } finally {
    auditLogsLiveRefreshInFlight = false;
  }
}

function syncAuditLogsLiveRefresh() {
  window.clearInterval(auditLogsLiveRefreshTimer);
  auditLogsLiveRefreshTimer = null;

  if (
    state.activeView !== "logs" ||
    !state.accessToken
  ) {
    return;
  }

  auditLogsLiveRefreshTimer = window.setInterval(() => {
    void refreshAuditLogsLive();
  }, 3500);
}

async function startDashboardRealtime() {
  if (
    !state.accessToken ||
    dashboardRealtimeChannel ||
    !hasDashboardRealtimeConfig()
  ) {
    return;
  }

  try {
    const client =
      await getRealtimeClient();

    /*
     * Use the user's existing authenticated token
     * for Realtime authorization.
     */
    await client.realtime.setAuth(
      state.accessToken,
    );

    dashboardRealtimeChannel = dashboardRealtimeTables
      .reduce((channel, table) => channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
        },
        (payload) => {
          queueDashboardRealtimeRefresh({ ...payload, table });
        },
      ), client.channel("dcms-dashboard"))
      .subscribe((status, error) => {
        console.log(
          "[DCMS Realtime]",
          status,
        );

        if (error) {
          console.error(
            "[DCMS Realtime] Subscription error:",
            error,
          );
        }
      });
  } catch (error) {
    console.error(
      "[DCMS Realtime] Unable to start:",
      error,
    );
  }
}

async function stopDashboardRealtime() {
  if (
    !realtimeClient ||
    !dashboardRealtimeChannel
  ) {
    return;
  }

  await realtimeClient.removeChannel(
    dashboardRealtimeChannel,
  );

  dashboardRealtimeChannel = null;
  window.clearTimeout(dashboardRealtimeRefreshTimer);
  dashboardRealtimeRefreshTimer = null;
  dashboardRealtimeRefreshInFlight = false;
  dashboardRealtimeRefreshQueued = false;
  window.clearInterval(auditLogsLiveRefreshTimer);
  auditLogsLiveRefreshTimer = null;
  auditLogsLiveRefreshInFlight = false;
}

function bindDashboardDataRefreshOnFocus() {
  if (!ENABLE_WEB_DATA_AUTO_REFRESH) {
    return;
  }

  window.addEventListener("focus", () => {
    if (!state.accessToken) {
      return;
    }

    void handleDashboardRealtimeChange();
  });
}

function render() {
  applyTheme();
  const app = document.getElementById("app");

  if (!state.user || !state.accessToken) {
    if (!state.hasPassedLoginLanding) {
      app.innerHTML = renderLoginLanding();
      bindLoginLanding();
      bindThemeToggles();
      mountApplicationUpdateNotice();
      return;
    }

    app.innerHTML = renderLogin();
    bindLogin();
    bindThemeToggles();
    mountApplicationUpdateNotice();
    return;
  }

  app.innerHTML = renderDashboardShell();
  bindShell();
  bindThemeToggles();
  mountApplicationUpdateNotice();

  if (ENABLE_WEB_DATA_AUTO_REFRESH) {
    void startDashboardRealtime();
  }
  void loadSharedData()
    .then(() => {
      renderCurrentView();
      bindView();
      restoreResponseTimelineDraftIntoForm();
    })
    .catch((error) => {
      renderCurrentView(error.message);
      bindView();
      restoreResponseTimelineDraftIntoForm();
    });
}

function renderAnimatedMedSortLogo() {
  return `
    <div class="medsort-logo-motion" aria-label="SCRIBER animated logo">
      <img class="login-medsort-logo" src="./assets/medsort-login-base.png" alt="" />
      <span class="medsort-logo-ball medsort-logo-ball-red"></span>
      <span class="medsort-logo-ball medsort-logo-ball-green"></span>
      <span class="medsort-logo-ball medsort-logo-ball-yellow"></span>
    </div>
  `;
}

function renderLoginLanding() {
  return `
    <main class="prelogin-landing-shell">
      ${renderThemeToggle("theme-toggle-floating")}
      <section class="prelogin-landing-card" aria-labelledby="preloginLandingTitle">
        <div class="logo-strip prelogin-logo-strip">
          <img class="seal-logo" src="./assets/upmanila.png" alt="University of the Philippines logo" />
          <img class="seal-logo" src="./assets/UPM DRRMH Logo.png" alt="UPM DRRMH logo" />
          <img class="partner-logo" src="./assets/DOST Logo.png" alt="DOST logo" />
          <img class="partner-logo" src="./assets/DOST PCHRD Logo.png" alt="DOST PCHRD logo" />
        </div>
        ${renderAnimatedMedSortLogo()}
        <span class="prelogin-kicker">Administrator Portal</span>
        <h1 id="preloginLandingTitle">SCRIBER</h1>
        <p>Standardized Casualty Reporting for Incidents and Basic Emergency Response</p>
        <button id="continueToLoginButton" class="prelogin-continue-button" type="button">
          Continue
        </button>
        ${renderLegalLinks()}
      </section>
    </main>
  `;
}

function bindLoginLanding() {
  qs("#continueToLoginButton").addEventListener("click", () => {
    state.hasPassedLoginLanding = true;
    render();
  });
}

function renderLegalLinks() {
  return `
    <nav class="legal-link-row" aria-label="Legal links">
      <a href="./privacy-policy.html">Privacy Policy</a>
      <span aria-hidden="true">|</span>
      <a href="./terms-and-conditions.html">Terms &amp; Conditions</a>
      <span aria-hidden="true">|</span>
      <a href="./about-us.html">About Us</a>
    </nav>
  `;
}

function renderSessionExpiredNotice() {
  const message = localStorage.getItem(SESSION_EXPIRED_NOTICE_KEY);

  if (!message) {
    return "";
  }

  return `
    <div class="session-expired-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="sessionExpiredTitle">
      <section class="session-expired-dialog">
        <div class="session-expired-icon">!</div>
        <h2 id="sessionExpiredTitle">Session expired</h2>
        <p>${escapeHtml(message)}</p>
        <button id="sessionExpiredNoticeButton" class="primary-button" type="button">
          Log in again
        </button>
      </section>
    </div>
  `;
}

function renderLogin() {
  return `
    <main class="login-shell">
      ${renderThemeToggle("theme-toggle-floating")}
      <section class="landing-pane">
        <div class="landing-content">
          <div class="logo-strip">
            <img class="seal-logo" src="./assets/upmanila.png" alt="University of the Philippines logo" />
            <img class="seal-logo" src="./assets/UPM DRRMH Logo.png" alt="UPM DRRMH logo" />
            <img class="partner-logo" src="./assets/DOST Logo.png" alt="DOST logo" />
            <img class="partner-logo" src="./assets/DOST PCHRD Logo.png" alt="DOST PCHRD logo" />
          </div>

          <div class="institution-row">
            <span></span>
            <div>
              <strong>University of the Philippines Manila</strong>
              <small>Disaster Risk Reduction and Management in Health</small>
            </div>
            <span></span>
          </div>

          <div class="emblem-lockup" aria-hidden="true">
            <div class="pulse-ring">
              ${renderAnimatedMedSortLogo()}
            </div>
          </div>

          <div class="landing-title">
            <h1>SCRIBER</h1>
            <p>Standardized Casualty Reporting for Incidents and Basic Emergency Response</p>
          </div>
        </div>
      </section>

      <section class="login-pane">
        <form id="loginForm" class="login-card">
          <span class="eyebrow">Administrator Portal</span>
          <h2>Sign in to SCRIBER</h2>
          <p>Use an active super admin or admin account to manage official incidents, facilities, SitReps, and system oversight.</p>

          <div class="form-grid">
            <label class="field">
              <span>Email</span>
              <input name="email" type="email" autocomplete="email" required />
            </label>
            <label class="field">
              <span>Password</span>
              <input name="password" type="password" autocomplete="current-password" required />
            </label>
            <button class="primary-button" type="submit">Login</button>
          </div>
          ${renderLegalLinks()}
          <div id="loginMessage" class="status-message" hidden></div>
        </form>
      </section>
    </main>
    ${renderSessionExpiredNotice()}
  `;
}

function bindLogin() {
  qs("#sessionExpiredNoticeButton")?.addEventListener("click", () => {
    localStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
    qs(".session-expired-backdrop")?.remove();
    qs("#loginForm input[name='email']")?.focus();
  });

  qs("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setMessage("loginMessage", "Signing in...");

    try {
      const response = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: formValue(form, "email"),
          password: form.elements.password.value,
        }),
      });

      saveSession(response.data);
      state.actingIcAssignments = [];

      if (unitUserRolesForWeb.includes(response.data.user.role)) {
        const actingIcResponse = await apiRequest("/incidents/acting-ic/current");
        state.actingIcAssignments = actingIcResponse.data || [];

        if (state.actingIcAssignments.length === 0) {
          clearSession();
          throw new Error("This account can access the web only while it has an active Acting IC assignment.");
        }
      } else if (
        !responsibleOfficerRolesForWeb.includes(response.data.user.role) &&
        !["super_admin", "admin", "administrator", "encoder"].includes(response.data.user.role)
      ) {
        clearSession();
        throw new Error("This desktop dashboard is only available to admin accounts or designated Acting ICs.");
      }

      if (isRestrictedWebRole(response.data.user.role)) {
        state.activeView = "acting-ic";
        localStorage.setItem("dcms.admin.activeView", "acting-ic");
      } else if (!prepareResponseTimelineDraftRestoreAfterLogin()) {
        setActiveView("home");
      }
      render();
    } catch (error) {
      setMessage("loginMessage", error.message, "error");
    }
  });
}

function renderDashboardShell() {
  return `
    <div class="app-shell ${state.sidebarCollapsed ? "sidebar-collapsed" : ""}">
      <aside class="sidebar">
        <div class="sidebar-title">
          <img class="sidebar-mark" src="./assets/medsort.png" alt="SCRIBER" />
          <div class="sidebar-brand-text">
            <strong>SCRIBER Portal</strong>
            <span>${isSuperAdmin() ? "Super Admin Portal" : responsibleOfficerRolesForWeb.includes(state.user?.role) ? "Responsible Officer Workspace" : unitUserRolesForWeb.includes(state.user?.role) ? "Acting IC Workspace" : "Admin Portal"}</span>
          </div>
          <button
            id="sidebarToggle"
            class="sidebar-toggle"
            type="button"
            aria-label="${state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}"
            title="${state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}"
            aria-expanded="false"
          >
            <span class="hamburger-icon" aria-hidden="true">
              <span></span>
              <span></span>
              <span></span>
            </span>
          </button>
        </div>

        <div class="nav-section-label">Workspace</div>
        <nav class="nav-list">
          ${renderSidebarNavigation()}
        </nav>

        <div class="sidebar-footer">
          <button
            id="manualRefreshButton"
            class="sidebar-refresh-button"
            type="button"
            title="Refresh dashboard data"
            aria-label="Refresh dashboard data"
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M20 11a8.1 8.1 0 0 0-14.7-4.7L4 8" />
              <path d="M4 4v4h4" />
              <path d="M4 13a8.1 8.1 0 0 0 14.7 4.7L20 16" />
              <path d="M20 20v-4h-4" />
            </svg>
            <span>Refresh data</span>
          </button>
          <div class="sidebar-account-row">
            <button class="user-chip" type="button" id="profileButton" title="Open profile">
              <div class="user-avatar">
                <span class="user-avatar-initial">${escapeHtml(state.user.full_name?.slice(0, 1) || "A")}</span>
                <span class="user-avatar-profile-icon" aria-hidden="true"></span>
              </div>
              <div class="user-chip-text">
              <strong>${escapeHtml(state.user.full_name)}</strong>
              <span>${roleLabel(state.user.role)}</span>
              </div>
            </button>
            ${renderThemeToggle("sidebar-theme-toggle")}
          </div>
          <button
            id="logoutButton"
            class="danger-button logout-icon-button"
            title="Logout"
            aria-label="Logout"
          >
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" />
              <path d="M10 17l5-5-5-5" />
              <path d="M15 12H3" />
            </svg>

            <span class="logout-label">Log out</span>
          </button>
        </div>
      </aside>

      <main class="main">
        <div id="viewRoot"></div>
      </main>
    </div>
  `;
}

function bindShell() {
  const sidebarToggle = qs("#sidebarToggle");

  if (window.matchMedia("(max-width: 760px)").matches) {
    sidebarToggle?.setAttribute("aria-label", "Open navigation");
    sidebarToggle?.setAttribute("title", "Open navigation");
  }

  sidebarToggle.addEventListener("click", () => {
    if (window.matchMedia("(max-width: 760px)").matches) {
      const sidebar = qs(".sidebar");
      const toggle = qs("#sidebarToggle");
      const isOpen = sidebar?.classList.toggle("mobile-nav-open") ?? false;

      toggle?.setAttribute("aria-expanded", String(isOpen));
      toggle?.setAttribute(
        "aria-label",
        isOpen ? "Close navigation" : "Open navigation",
      );
      toggle?.setAttribute(
        "title",
        isOpen ? "Close navigation" : "Open navigation",
      );
      return;
    }

    state.sidebarCollapsed = !state.sidebarCollapsed;
    localStorage.setItem(
      "dcms.admin.sidebarCollapsed",
      String(state.sidebarCollapsed),
    );
    applySidebarCollapsedState();
  });

  qs("#manualRefreshButton")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    if (button.disabled) return;

    button.disabled = true;
    button.classList.add("is-loading");

    try {
      await loadSharedData();
      renderCurrentView();
      bindView();
      showDashboardToast("Dashboard data refreshed.", "success");
    } catch (error) {
      const message = getErrorMessage(error, "Unable to refresh dashboard data.");
      showDashboardToast(message, "error");
    } finally {
      button.disabled = false;
      button.classList.remove("is-loading");
    }
  });

  document.querySelectorAll(".nav-group").forEach((group) => {
    group.addEventListener("toggle", () => {
      if (!group.open || state.sidebarCollapsed) return;

      document.querySelectorAll(".nav-group[open]").forEach((otherGroup) => {
        if (otherGroup !== group) otherGroup.removeAttribute("open");
      });
    });
  });

  document.querySelectorAll(".nav-button, .nav-direct-link").forEach((button) => {
    button.addEventListener("click", () => {
      setActiveView(button.dataset.view);
      updateSidebarActiveState();
      if (window.matchMedia("(max-width: 760px)").matches) {
        qs(".sidebar")?.classList.remove("mobile-nav-open");
        qs("#sidebarToggle")?.setAttribute("aria-expanded", "false");
      }
      renderCurrentView();
      bindView();
    });
  });

  qs("#profileButton")?.addEventListener("click", () => {
    openProfileModal();
  });

  qs("#logoutButton").addEventListener("click", async () => {
    const confirmed = await showDashboardConfirm({
      title: "Log out?",
      message:
        "You will return to the login screen and need to sign in again to continue.",
      confirmLabel: "Logout",
      cancelLabel: "Stay signed in",
      danger: true,
    });

    if (!confirmed) {
      return;
    }

    clearSession();
    render();
  });
}

function renderProfileModal() {
  const user = state.user || {};
  const isSystemReset = user.role === "super_admin";
  const resetCopy = isSystemReset
    ? "Admin-scoped reset clears operational records and incidents belonging to the selected admin and created users, including mobile and web entries."
    : "Incident reset clears only the selected incident and its related operational records, including mobile and web entries.";
  const resetScopeLabel = isSystemReset
    ? "Admin-scoped selection"
    : "Incident selection";
  const closedIncidents = (state.allIncidents.length
    ? state.allIncidents
    : state.incidents
  ).filter(
    (incident) =>
      String(incident.status || "").toLowerCase() === "closed",
  );
  const dataManagementCopy = isSystemReset
    ? "Select one admin account to back up or restore its incident records and related mobile and web submissions. One backup file is created per incident."
    : "Select one or more incidents to back up or restore their related mobile and web submissions. One backup file is created per incident.";
  const renderOperationalScopeSelector = (selectorId, actionLabel) =>
    isSystemReset
      ? `
          <label class="field">
            <span>Admin account to ${actionLabel}</span>
            <select id="${selectorId}" class="profile-scope-select">
              <option value="">Select an admin account</option>
              ${state.adminAccounts
                .filter((account) =>
                  ["admin", "administrator"].includes(account.role),
                )
                .map(
                  (account) => `
                    <option value="${escapeHtml(account.id)}">
                      ${escapeHtml(account.full_name || account.email)} - ${escapeHtml(roleLabel(account.role))}
                    </option>
                  `,
                )
                .join("")}
            </select>
          </label>
        `
      : `
          <label class="field">
            <span>Closed incidents to ${actionLabel}</span>
            <select id="${selectorId}" class="profile-scope-select" multiple size="5">
              ${closedIncidents
                .map(
                  (incident) => `
                    <option value="${escapeHtml(incident.id)}">
                      ${escapeHtml(incident.incident_name)} - ${escapeHtml(roleLabel(incident.status))}
                    </option>
                  `,
                )
                .join("")}
            </select>
            ${
              closedIncidents.length === 0
                ? `<small class="field-hint">No closed incidents are available in your admin scope.</small>`
                : `<small class="field-hint">Hold Ctrl or Command to select more than one incident.</small>`
            }
          </label>
        `;
  const backupScopeSelector = renderOperationalScopeSelector(
    isSystemReset ? "backupOperationalAdminSelector" : "backupOperationalIncidentSelector",
    "back up",
  );
  const resetScopeSelector = renderOperationalScopeSelector(
    isSystemReset ? "resetOperationalAdminSelector" : "resetOperationalIncidentSelector",
    "reset",
  );

  return `
    <div class="modal-backdrop" data-close-modal>
      <section class="record-modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="profileModalTitle">
        <div class="modal-header">
          <div>
            <span class="eyebrow">Account Profile</span>
            <h2 id="profileModalTitle">${escapeHtml(user.full_name || "Profile")}</h2>
            <p>${escapeHtml(user.email || "")} · ${escapeHtml(roleLabel(user.role))}</p>
          </div>
          <button class="icon-button" type="button" data-close-modal aria-label="Close profile">&times;</button>
        </div>

        <div class="modal-body">
          <form id="profileForm" class="form-grid">
            <div class="form-grid two">
              <label class="field">
                <span>Full name</span>
                <input name="fullName" required value="${escapeHtml(user.full_name || "")}" />
              </label>
              <label class="field">
                <span>Email</span>
                <input name="email" type="email" required value="${escapeHtml(user.email || "")}" />
              </label>
            </div>

            <div class="form-grid two">
              <label class="field">
                <span>Phone number</span>
                <input name="phoneNumber" value="${escapeHtml(user.phone_number || "")}" />
              </label>
              <label class="field">
                <span>New password</span>
                <input name="password" type="password" minlength="6" placeholder="Leave blank to keep current password" />
              </label>
            </div>

            <div class="form-grid two">
              <label class="field">
                <span>Assigned municipality</span>
                <input name="assignedMunicipality" value="${escapeHtml(user.assigned_municipality || "")}" />
              </label>
              <label class="field">
                <span>Assigned barangay</span>
                <input name="assignedBarangay" value="${escapeHtml(user.assigned_barangay || "")}" />
              </label>
            </div>

            <label class="field">
              <span>Confirm new password</span>
              <input name="confirmPassword" type="password" minlength="6" placeholder="Repeat new password" />
            </label>

            <div id="profileMessage" class="status-message" hidden></div>
          </form>

          <section class="record-section profile-data-panel">
            <div class="reset-panel-heading">
              <h3>Data Management</h3>
              <span class="reset-scope-badge">${escapeHtml(resetScopeLabel)}</span>
            </div>
            <p class="panel-subtitle">${escapeHtml(dataManagementCopy)}</p>
            <div class="profile-scope-selector">
              ${backupScopeSelector}
            </div>
            <ul class="reset-safety-list">
              <li>Backups include the selected incident or admin scope, related assessments, and stored photos.</li>
              <li>Accounts and login access are kept separate from operational backups.</li>
              <li>Every incident included in a backup or reset must already be closed.</li>
              <li>Restore replaces the selected scope with the backup while keeping accounts unchanged.</li>
            </ul>
            <div class="profile-data-actions">
              <button class="secondary-button" type="button" id="createOperationalBackupButton">
                Download backup
              </button>
              <button class="primary-button" type="button" id="restoreOperationalDataButton">
                Restore backup
              </button>
            </div>
            <input id="restoreOperationalDataFile" type="file" accept="application/json,.json" hidden />
          </section>

          <section class="record-section profile-reset-panel ${isSystemReset ? "system-reset" : "admin-reset"}">
            <div class="reset-panel-heading">
              <h3>Reset Records</h3>
              <span class="reset-scope-badge">${escapeHtml(resetScopeLabel)}</span>
            </div>
            <p class="panel-subtitle">${escapeHtml(resetCopy)}</p>
            <div class="profile-scope-selector">
              ${resetScopeSelector}
            </div>
            <ul class="reset-safety-list">
              <li>Accounts and login access are kept.</li>
              <li>Record counts are shown before reset.</li>
              <li>Attachment records and stored files are removed with related victim records.</li>
              <li>Typed confirmation and current password are required.</li>
              <li>This reset selection is separate from the backup selection above.</li>
            </ul>
            <button class="danger-button" type="button" id="resetOperationalDataButton">
              Reset records and incidents
            </button>
          </section>
        </div>

        <div class="modal-footer">
          <button class="ghost-button" type="button" data-close-modal>Cancel</button>
          <button class="primary-button" type="submit" form="profileForm">Save profile</button>
        </div>
      </section>
    </div>
  `;
}

function openProfileModal() {
  closeRecordModal();

  document.body.insertAdjacentHTML(
    "beforeend",
    renderProfileModal(),
  );

  document
    .querySelectorAll("[data-close-modal]")
    .forEach((element) => {
      element.addEventListener("click", (event) => {
        if (
          event.target === element ||
          element.matches("button")
        ) {
          closeRecordModal();
        }
      });
    });

  bindProfileModalActions();
}

function bindProfileModalActions() {
  const form = qs("#profileForm");
  const backupButton = qs("#createOperationalBackupButton");
  const restoreButton = qs("#restoreOperationalDataButton");
  const restoreInput = qs("#restoreOperationalDataFile");
  const resetButton = qs("#resetOperationalDataButton");
  const backupAdminSelector = qs("#backupOperationalAdminSelector");
  const backupIncidentSelector = qs("#backupOperationalIncidentSelector");
  const resetAdminSelector = qs("#resetOperationalAdminSelector");
  const resetIncidentSelector = qs("#resetOperationalIncidentSelector");

  function getOperationalSelection(scope) {
    if (state.user?.role === "super_admin") {
      return {
        adminId:
          (scope === "backup"
            ? backupAdminSelector?.value
            : resetAdminSelector?.value) || "",
        incidentIds: [],
      };
    }

    const incidentSelector =
      scope === "backup" ? backupIncidentSelector : resetIncidentSelector;
    return {
      adminId: "",
      incidentIds: Array.from(
        incidentSelector?.selectedOptions || [],
      ).map((option) => option.value),
    };
  }

  function getOperationalScopeQuery(selection) {
    const params = new URLSearchParams();
    if (selection.adminId) {
      params.set("adminId", selection.adminId);
    }
    if (selection.incidentIds.length > 0) {
      params.set("incidentIds", selection.incidentIds.join(","));
    }
    return params.toString();
  }

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      const password = form.elements.password.value;
      const confirmPassword = form.elements.confirmPassword.value;

      if (password && password !== confirmPassword) {
        setMessage(
          "profileMessage",
          "New password and confirmation do not match.",
          "error",
        );
        return;
      }

      try {
        const response = await apiRequest("/auth/me", {
          method: "PATCH",
          body: JSON.stringify({
            fullName: form.elements.fullName.value,
            email: form.elements.email.value,
            phoneNumber: form.elements.phoneNumber.value,
            assignedMunicipality:
              form.elements.assignedMunicipality.value,
            assignedBarangay: form.elements.assignedBarangay.value,
            ...(password ? { password } : {}),
          }),
        });

        saveCurrentUser(response.data);
        closeRecordModal();
        renderDashboardShellIntoExisting();
        showDashboardToast("Profile updated successfully.", "success");
      } catch (error) {
        setMessage(
          "profileMessage",
          error instanceof Error
            ? error.message
            : "Unable to update profile.",
          "error",
        );
      }
    });
  }

  if (backupButton) {
    backupButton.addEventListener("click", async () => {
      try {
        const selection = getOperationalSelection("backup");
        const query = getOperationalScopeQuery(selection);
        if (!query) {
          const message = state.user?.role === "super_admin"
            ? "Select an admin account before creating a backup."
            : "Select at least one incident before creating a backup.";
          setMessage("profileMessage", message, "error");
          showDashboardToast(message, "error");
          return;
        }

        backupButton.disabled = true;
        backupButton.textContent = "Creating backup...";

        const response = await apiRequest(
          `/auth/backup-operational-data?${query}`,
        );
        const backups = Array.isArray(response.data)
          ? response.data
          : [response.data];

        backups.forEach((backup) => {
          const blob = new Blob(
            [JSON.stringify(backup, null, 2)],
            { type: "application/json" },
          );
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download =
            backup?.fileName || "SCRIBER-operational-backup.json";
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        });

        showDashboardToast(
          `${backups.length} backup file${backups.length === 1 ? "" : "s"} downloaded successfully.`,
          "success",
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to create backup.";
        setMessage("profileMessage", message, "error");
        showDashboardToast(message, "error");
      } finally {
        backupButton.disabled = false;
        backupButton.textContent = "Download backup";
      }
    });
  }

  if (restoreButton && restoreInput) {
    restoreButton.addEventListener("click", () => {
      restoreInput.click();
    });

    restoreInput.addEventListener("change", async () => {
      const file = restoreInput.files?.[0];
      restoreInput.value = "";

      if (!file) {
        return;
      }

      let backup;
      try {
        backup = JSON.parse(await file.text());
      } catch {
        const message = "The selected file is not valid JSON.";
        setMessage("profileMessage", message, "error");
        showDashboardToast(message, "error");
        return;
      }

      const isSuperAdmin = state.user?.role === "super_admin";
      const confirmed = await showDashboardConfirm({
        title: isSuperAdmin
          ? "Restore system backup?"
          : "Restore admin backup?",
        message:
          "The selected scope will be replaced by this backup. Incidents, victim records, related entries, and stored photos will be restored. Accounts will remain unchanged.",
        confirmLabel: "Continue",
        cancelLabel: "Cancel",
        danger: true,
        requireText: "RESTORE BACKUP",
        inputLabel: "Type RESTORE BACKUP to confirm",
      });

      if (!confirmed) {
        return;
      }

      const currentPassword = await showDashboardTextPrompt({
        title: "Confirm password",
        message:
          "Enter your current account password before restoring operational data.",
        label: "Current password",
        placeholder: "Current password",
        confirmLabel: "Restore backup",
        cancelLabel: "Cancel restore",
        required: true,
        requiredMessage: "Current password is required.",
        multiline: false,
        inputType: "password",
      });

      if (!currentPassword) {
        return;
      }

      try {
        restoreButton.disabled = true;
        restoreButton.textContent = "Restoring...";

        const response = await apiRequest("/auth/restore-operational-data", {
          method: "POST",
          body: JSON.stringify({
            confirmation: "RESTORE BACKUP",
            currentPassword,
            backup,
          }),
        });

        await loadSharedData();
        closeRecordModal();
        renderDashboardShellIntoExisting();
        showDashboardToast(
          response.message || "Backup restored successfully.",
          "success",
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to restore backup.";
        setMessage("profileMessage", message, "error");
        showDashboardToast(message, "error");
      } finally {
        restoreButton.disabled = false;
        restoreButton.textContent = "Restore backup";
      }
    });
  }

  if (resetButton) {
    resetButton.addEventListener("click", async () => {
      const isSuperAdmin = state.user?.role === "super_admin";
      const selection = getOperationalSelection("reset");
      const query = getOperationalScopeQuery(selection);
      if (!query) {
        const message = isSuperAdmin
          ? "Select an admin account before resetting records."
          : "Select at least one incident before resetting records.";
        setMessage("profileMessage", message, "error");
        showDashboardToast(message, "error");
        return;
      }
      let previewData = null;

      try {
        resetButton.disabled = true;
        resetButton.textContent = "Checking records...";

        const preview = await apiRequest(
          `/auth/reset-operational-data/preview?${query}`,
        );
        previewData = preview.data || {};
      } catch (error) {
        resetButton.disabled = false;
        resetButton.textContent = "Reset records and incidents";
        const message =
          error instanceof Error
            ? error.message
            : "Unable to preview reset records.";
        setMessage("profileMessage", message, "error");
        showDashboardToast(message, "error");
        return;
      }

      resetButton.disabled = false;
      resetButton.textContent = "Reset records and incidents";

      const confirmed = await showDashboardConfirm({
        title: isSuperAdmin
          ? "Reset the selected admin records?"
          : "Reset the selected incident records?",
        message: getResetPreviewMessage(previewData, isSuperAdmin),
        confirmLabel: "Continue",
        cancelLabel: "Keep records",
        danger: true,
        requireText: "RESET RECORDS",
        inputLabel: "Type RESET RECORDS to confirm",
      });

      if (!confirmed) {
        return;
      }

      const currentPassword = await showDashboardTextPrompt({
        title: "Confirm password",
        message:
          "Enter your current account password before deleting operational records.",
        label: "Current password",
        placeholder: "Current password",
        confirmLabel: "Reset records",
        cancelLabel: "Cancel reset",
        required: true,
        requiredMessage: "Current password is required.",
        multiline: false,
        inputType: "password",
      });

      if (!currentPassword) {
        return;
      }

      try {
        resetButton.disabled = true;
        resetButton.textContent = "Resetting...";

        const response = await apiRequest("/auth/reset-operational-data", {
          method: "POST",
          body: JSON.stringify({
            confirmation: "RESET RECORDS",
            currentPassword,
            ...selection,
          }),
        });

        await loadSharedData();
        closeRecordModal();
        renderDashboardShellIntoExisting();
        const summary = getResetCompletionMessage(response.data);
        showDashboardToast(summary, "success");
        await showDashboardNotice({
          title: "Reset complete",
          message: summary,
          eyebrow: "Reset Summary",
          confirmLabel: "Done",
        });
      } catch (error) {
        resetButton.disabled = false;
        resetButton.textContent = "Reset records and incidents";
        const message =
          error instanceof Error
            ? error.message
            : "Unable to reset records.";
        setMessage(
          "profileMessage",
          message,
          "error",
        );
        showDashboardToast(message, "error");
      }
    });
  }
}

function applySidebarCollapsedState() {
  const shell = document.querySelector(".app-shell");
  const toggle = qs("#sidebarToggle");
  if (!shell || !toggle) return;

  shell.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);

  if (state.sidebarCollapsed) {
    document.querySelectorAll(".nav-group").forEach((group) => {
      group.open = false;
    });
  }

  const label = state.sidebarCollapsed
    ? "Expand sidebar"
    : "Collapse sidebar";

  toggle.setAttribute("aria-label", label);
  toggle.setAttribute("title", label);
}

function renderCurrentView(errorMessage = "") {
  const root = qs("#viewRoot");
  if (!root) return;

  const title = isSuperAdmin()
    ? {
        home: "Super Admin Homepage",
        "call-down-list": "Call Down List",
        registration: "Account Registration",
        users: "Accounts",
        records: "Victim Records",
        approvals: "Approvals",
        "match-casing": "Case Matching",
        "matched-cases": "Matched Cases",
        incidents: "Official Incidents",
        facilities: "Healthcare Facilities",
        drafts: "Drafts",
        "incident-management": "Incident Management",
        "incident-analytics": "Incident Analytics",
        "acting-ic-analytics": "Incident Analytics",
        history: "Reported Incident History",
        logs: "Action Logs",
      }[state.activeView]
    : {
        home: "Admin Homepage",
        "call-down-list": "Call Down List",
        "incident-management": "Incident Management",
        "incident-analytics": "Incident Analytics",
        "acting-ic-analytics": "Incident Analytics",
        incidents: "Official Incidents",
        facilities: "Healthcare Facilities",
        users: "Accounts",
        records: "Victim Records",
        "match-casing": "Case Matching",
        "matched-cases": "Matched Cases",
        drafts: "Drafts",
        verification: "Verification Review",
        logs: "Action Logs",
      }[state.activeView];

  root.innerHTML = `

    ${errorMessage ? `<div class="status-message error">${escapeHtml(errorMessage)}</div>` : ""}
    ${isSuperAdmin() ? renderSuperAdminView() : renderAdminView()}
  `;
}

function bindView() {
  const refreshButton = qs("#refreshButton");
  if (refreshButton) {
    refreshButton.addEventListener("click", async () => {
      await loadSharedData();
      renderCurrentView();
      bindView();
    });
  }

  bindCreateIncidentForm();
  bindCreateEvacuationForm();
  bindCreateFacilityForm();
  bindHealthcareFacilityActions();
  bindCallDownStaffActions();
  bindRegisterAdminForm();
  bindRegisterUnitUserForm();
  bindAccountActions();
  bindAccountListControls();
  bindIncidentManagementActions();
  bindIncidentAnalyticsActions();
  bindIncidentHistoryActions();
  bindCasualtyRecordIncidents();
  bindOpenCasualtyRecord();
  bindMatchCasingActions();
  bindDraftActions();
  bindVerificationReviewActions();
  bindDeleteCasualtyActions();
  bindVerificationReviewFilters();
  bindScopeLinks();
  bindIncidentSearchFilters();
  bindAuditLogsFilters();
  bindCasualtyRecordFilters();
  bindPasswordVisibilityToggles();
  bindBulkImportActions();
  bindExportDownloadActions();
  if (ENABLE_WEB_DATA_AUTO_REFRESH) {
    syncAnalyticsLiveRefresh();
    syncAuditLogsLiveRefresh();
    syncAccountsLiveRefresh();
  } else {
    stopAnalyticsLiveRefresh();
    window.clearInterval(auditLogsLiveRefreshTimer);
    auditLogsLiveRefreshTimer = null;
    window.clearInterval(accountsLiveRefreshTimer);
    accountsLiveRefreshTimer = null;
  }
}

function bindExportDownloadActions() {
  document.querySelectorAll("[data-export-download]").forEach((button) => {
    if (button.dataset.exportBound === "true") return;
    button.dataset.exportBound = "true";

    button.addEventListener("click", async () => {
      const path = button.dataset.exportDownload;
      const fileName = button.dataset.exportFile || "scriber-export.csv";

      if (!path) return;

      try {
        button.disabled = true;
        setMessage("exportMessage", "Preparing export...");
        await downloadApiFile(path, fileName);
        setMessage("exportMessage", "Export downloaded.", "success");
        showDashboardToast("Export downloaded.", "success");
      } catch (error) {
        logUiError("Unable to download export", error);
        const message = getErrorMessage(error, "Unable to download export.");
        setMessage("exportMessage", message, "error");
        showDashboardToast(message, "error");
      } finally {
        button.disabled = false;
      }
    });
  });
}

function bindScopeLinks() {
  document.querySelectorAll("[data-view-link]").forEach((button) => {
    button.addEventListener("click", () => {
      setActiveView(button.dataset.viewLink || "home");
      renderDashboardShellIntoExisting();
    });
  });
}

function renderIncidentSearchFilters(resultCount, totalCount) {
  const statusOptions = [
    ["all", "All statuses"],
    ["active", "Active"],
    ["closed", "Closed"],
    ["draft", "Draft"],
    ["archived", "Archived"],
  ];

  return `
    <div class="form-grid three" style="margin-top:16px">
      <label class="field">
        <span>Search incidents</span>
        <input
          id="incidentSearchInput"
          value="${escapeHtml(state.incidentSearchQuery)}"
          placeholder="Search incident, hazard, location, or status"
          autocomplete="off"
        />
      </label>
      <label class="field">
        <span>Filter by date</span>
        <input
          id="incidentDateFilterInput"
          type="date"
          value="${escapeHtml(state.incidentDateFilter)}"
        />
      </label>
      <label class="field">
        <span>Filter by status</span>
        <select id="incidentStatusFilterInput">
          ${statusOptions
            .map(
              ([value, label]) =>
                `<option value="${escapeHtml(value)}" ${
                  state.incidentStatusFilter === value ? "selected" : ""
                }>${escapeHtml(label)}</option>`,
            )
            .join("")}
        </select>
      </label>
    </div>
    <p class="panel-subtitle" style="margin-top:10px">
      Showing ${resultCount} of ${totalCount} incidents.
    </p>
  `;
}

function bindIncidentSearchFilters() {
  const searchInput = qs("#incidentSearchInput");
  const dateInput = qs("#incidentDateFilterInput");
  const statusInput = qs("#incidentStatusFilterInput");

  if (searchInput) {
    searchInput.addEventListener("input", () => {
      const selectionStart = searchInput.selectionStart;
      const selectionEnd = searchInput.selectionEnd;
      state.incidentSearchQuery = searchInput.value;
      renderCurrentView();
      bindView();
      const nextSearchInput = qs("#incidentSearchInput");

      if (nextSearchInput) {
        nextSearchInput.focus();
        const nextCursorPosition =
          selectionStart === null ? nextSearchInput.value.length : selectionStart;
        const nextSelectionEnd =
          selectionEnd === null ? nextCursorPosition : selectionEnd;
        nextSearchInput.setSelectionRange(
          nextCursorPosition,
          nextSelectionEnd,
        );
      }
    });
  }

  if (dateInput) {
    dateInput.addEventListener("input", () => {
      state.incidentDateFilter = dateInput.value;
      renderCurrentView();
      bindView();
    });
  }

  if (statusInput) {
    statusInput.addEventListener("change", () => {
      state.incidentStatusFilter = statusInput.value || "all";
      renderCurrentView();
      bindView();
    });
  }
}

function renderCasualtyRecordFilters(resultCount, totalCount) {
  const statusOptions = [
    ["all", "All verification statuses"],
    ["submitted", "Submitted"],
    ["verified", "Verified"],
    ["rejected", "Rejected"],
  ];
  const accountTypeOptions = [
    ["all", "All account types"],
    ["field_responder", "Field Responder"],
    ["sa_responder", "AMP Responder"],
    ["minor_incident_documenter", "Minor Incident Documenter"],
    ["documenter", "HCFD"],
    ["responder", "Legacy Responder"],
  ];
  const sortOptions = [
    ["desc", "Newest submitted first"],
    ["asc", "Oldest submitted first"],
  ];
  const sortLabel =
    state.casualtyRecordSortOrder === "asc"
      ? "oldest to newest"
      : "newest to oldest";

  return `
    <div class="form-grid two" style="margin-top:16px">
      <label class="field">
        <span>Filter by verification</span>
        <select id="casualtyRecordVerificationFilter">
          ${statusOptions
            .map(
              ([value, label]) =>
                `<option value="${escapeHtml(value)}" ${state.casualtyRecordVerificationFilter === value ? "selected" : ""}>${escapeHtml(label)}</option>`,
            )
            .join("")}
        </select>
      </label>
      <label class="field">
        <span>Filter by account type</span>
        <select id="casualtyRecordAccountTypeFilter">
          ${accountTypeOptions
            .map(
              ([value, label]) =>
                `<option value="${escapeHtml(value)}" ${state.casualtyRecordAccountTypeFilter === value ? "selected" : ""}>${escapeHtml(label)}</option>`,
            )
            .join("")}
        </select>
      </label>
      <label class="field">
        <span>Sort by time submitted</span>
        <select id="casualtyRecordSortOrder">
          ${sortOptions
            .map(
              ([value, label]) =>
                `<option value="${escapeHtml(value)}" ${state.casualtyRecordSortOrder === value ? "selected" : ""}>${escapeHtml(label)}</option>`,
            )
            .join("")}
        </select>
      </label>
      <label class="field">
        <span>Filter by reported date</span>
        <input
          id="casualtyRecordDateFilter"
          type="date"
          value="${escapeHtml(state.casualtyRecordDateFilter)}"
        />
      </label>
    </div>
    <div class="button-row" style="margin-top:12px">
      <button class="primary-button" type="button" data-apply-casualty-record-filters>
        Filter Records
      </button>
      <button class="ghost-button" type="button" data-clear-casualty-record-filters>
        Clear Filters
      </button>
    </div>
    <p class="panel-subtitle" style="margin-top:10px">
      Showing ${resultCount} of ${totalCount} victim records, sorted ${sortLabel} by submitted time.
    </p>
  `;
}

function bindCasualtyRecordFilters() {
  const statusInput = qs("#casualtyRecordVerificationFilter");
  const accountTypeInput = qs("#casualtyRecordAccountTypeFilter");
  const sortOrderInput = qs("#casualtyRecordSortOrder");
  const dateInput = qs("#casualtyRecordDateFilter");
  const applyButton = qs("[data-apply-casualty-record-filters]");
  const clearButton = qs("[data-clear-casualty-record-filters]");

  if (applyButton) {
    applyButton.addEventListener("click", () => {
      state.casualtyRecordVerificationFilter = statusInput?.value || "all";
      state.casualtyRecordAccountTypeFilter = accountTypeInput?.value || "all";
      state.casualtyRecordSortOrder = sortOrderInput?.value || "desc";
      state.casualtyRecordDateFilter = dateInput?.value || "";
      renderCurrentView();
      bindView();
    });
  }

  if (clearButton) {
    clearButton.addEventListener("click", () => {
      state.casualtyRecordVerificationFilter = "all";
      state.casualtyRecordAccountTypeFilter = "all";
      state.casualtyRecordSortOrder = "desc";
      state.casualtyRecordDateFilter = "";
      renderCurrentView();
      bindView();
    });
  }
}

function renderVerificationReviewFilters(filteredCount, totalCount, options) {
  return `
    <div class="form-grid two" style="margin-top:16px">
      <label class="field">
        <span>Filter by incident</span>
        <select id="verificationReviewIncidentFilter">
          <option value="all" ${state.verificationReviewIncidentFilter === "all" ? "selected" : ""}>All incidents</option>
          ${options
            .map(
              ([id, name]) => `
                <option value="${escapeHtml(id)}" ${state.verificationReviewIncidentFilter === id ? "selected" : ""}>
                  ${escapeHtml(name)}
                </option>
              `,
            )
            .join("")}
        </select>
      </label>
    </div>
    <p class="panel-subtitle" style="margin-top:10px">
      Showing ${filteredCount} of ${totalCount} pending verification items, sorted latest to past.
    </p>
  `;
}

function bindVerificationReviewFilters() {
  const incidentInput = qs("#verificationReviewIncidentFilter");

  if (!incidentInput) return;

  incidentInput.addEventListener("change", () => {
    state.verificationReviewIncidentFilter = incidentInput.value;
    renderCurrentView();
    bindView();
  });
}

function getAnalyticsIncidents() {
  const incidents = state.allIncidents.length ? state.allIncidents : state.incidents;

  if (isActingIcAnalyticsView() && !responsibleOfficerRolesForWeb.includes(state.user?.role)) {
    const assignedIncidentIds = new Set(
      state.actingIcAssignments.map((assignment) => assignment.incident_id),
    );
    const assignedIncidentRecords = state.actingIcAssignments
      .map((assignment) => assignment.incident)
      .filter(Boolean);

    return [...incidents, ...assignedIncidentRecords].filter(
      (incident, index, all) =>
        assignedIncidentIds.has(incident.id) &&
        all.findIndex((candidate) => candidate.id === incident.id) === index,
    );
  }

  if (!isSuperAdmin() || state.analyticsAdminScopeFilter === "all") {
    return incidents;
  }

  return incidents.filter(
    (incident) =>
      getIncidentAdminScopeId(incident) === state.analyticsAdminScopeFilter,
  );
}

function getSelectedAnalyticsIncident() {
  const incidents = getAnalyticsIncidents();

  return (
    incidents.find((incident) => incident.id === state.analyticsIncidentId) ||
    incidents.find((incident) => incident.status === "active") ||
    incidents[0] ||
    null
  );
}

function setAnalyticsIncidentId(incidentId) {
  state.analyticsIncidentId = incidentId || null;

  if (state.analyticsIncidentId) {
    localStorage.setItem(
      "dcms.admin.analyticsIncidentId",
      state.analyticsIncidentId,
    );
  } else {
    localStorage.removeItem("dcms.admin.analyticsIncidentId");
  }
}

function getSelectedAnalyticsIncidentId() {
  return getSelectedAnalyticsIncident()?.id ?? "";
}

function renderAnalyticsAdminScopeFilter(incidents) {
  if (!isSuperAdmin()) {
    return "";
  }

  const adminAccounts = getAdminAccountUsers();
  const selectedScope = adminAccounts.some(
    (admin) => admin.id === state.analyticsAdminScopeFilter,
  )
    ? state.analyticsAdminScopeFilter
    : "all";

  if (selectedScope !== state.analyticsAdminScopeFilter) {
    state.analyticsAdminScopeFilter = selectedScope;
  }

  return `
    <label class="field">
      <span>Filter by admin group</span>
      <select id="analyticsAdminScopeFilter">
        <option value="all" ${selectedScope === "all" ? "selected" : ""}>All admin groups</option>
        ${adminAccounts
          .map((admin) => {
            const count = incidents.filter(
              (incident) => getIncidentAdminScopeId(incident) === admin.id,
            ).length;

            return `
              <option value="${escapeHtml(admin.id)}" ${selectedScope === admin.id ? "selected" : ""}>
                ${escapeHtml(adminOrganizationLabel(admin))} (${count})
              </option>
            `;
          })
          .join("")}
      </select>
    </label>
  `;
}

function stopAnalyticsLiveRefresh() {
  if (!analyticsLiveRefreshTimer) return;

  window.clearInterval(analyticsLiveRefreshTimer);
  analyticsLiveRefreshTimer = null;
  analyticsLiveRefreshInFlight = false;
}

function syncAnalyticsLiveRefresh() {
  if (
    !isIncidentAnalyticsView() ||
    !state.accessToken
  ) {
    stopAnalyticsLiveRefresh();
    return;
  }

  if (analyticsLiveRefreshTimer) return;

  analyticsLiveRefreshTimer = window.setInterval(() => {
    void refreshActiveAnalytics();
  }, 5000);
}

async function refreshActiveAnalytics() {
  if (
    !isIncidentAnalyticsView() ||
    analyticsLiveRefreshInFlight ||
    isEditingIncidentSection()
  ) {
    return;
  }

  const incidentId = getSelectedAnalyticsIncidentId();
  if (!incidentId) return;

  analyticsLiveRefreshInFlight = true;

  try {
    await loadSharedData();
    delete state.incidentManagementDetails[incidentId];
    await loadIncidentManagementDetails(incidentId, { renderLoading: false });

    if (isIncidentAnalyticsView()) {
      const timelineScroll = document.getElementById(
        "incidentTimelineScroll",
      );
      const timelineScrollPosition = timelineScroll
        ? {
            left: timelineScroll.scrollLeft,
            top: timelineScroll.scrollTop,
          }
        : null;

      renderCurrentView();
      bindView();

      if (timelineScrollPosition) {
        window.requestAnimationFrame(() => {
          const refreshedTimelineScroll = document.getElementById(
            "incidentTimelineScroll",
          );

          if (!refreshedTimelineScroll) return;

          refreshedTimelineScroll.scrollLeft =
            timelineScrollPosition.left;
          refreshedTimelineScroll.scrollTop =
            timelineScrollPosition.top;
        });
      }
    }
  } catch (error) {
    console.error(
      "[DCMS Realtime] Unable to refresh incident analytics:",
      error,
    );
  } finally {
    analyticsLiveRefreshInFlight = false;
  }
}

function bindIncidentAnalyticsActions() {
  if (!isIncidentAnalyticsView()) return;

  const selectedIncident = getSelectedAnalyticsIncident();
  const selectedIncidentId = selectedIncident?.id ?? "";
  const select = qs("#analyticsIncidentSelect");
  const adminScopeSelect = qs("#analyticsAdminScopeFilter");

  if (selectedIncidentId && state.analyticsIncidentId !== selectedIncidentId) {
    setAnalyticsIncidentId(selectedIncidentId);
  }

  if (select && !isAssignmentScopedAnalyticsView()) {
    select.addEventListener("change", async () => {
      setAnalyticsIncidentId(select.value);

      if (!state.incidentManagementDetails[select.value]) {
        await loadIncidentManagementDetails(select.value);
      } else {
        renderCurrentView();
        bindView();
      }
    });
  }

  if (adminScopeSelect) {
    adminScopeSelect.addEventListener("change", async () => {
      state.analyticsAdminScopeFilter = adminScopeSelect.value || "all";
      const nextIncident = getSelectedAnalyticsIncident();
      setAnalyticsIncidentId(nextIncident?.id ?? null);

      if (nextIncident?.id && !state.incidentManagementDetails[nextIncident.id]) {
        await loadIncidentManagementDetails(nextIncident.id);
      }

      renderCurrentView();
      bindView();
    });
  }

  document.querySelectorAll("[data-load-analytics]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.loadAnalytics;
      if (!incidentId) return;

      delete state.incidentManagementDetails[incidentId];
      await loadIncidentManagementDetails(incidentId);
      renderCurrentView();
      bindView();
    });
  });

  document.querySelectorAll("[data-toggle-incident-timeline]").forEach((button) => {
    button.addEventListener("click", () => {
      state.incidentTimelineExpanded = !state.incidentTimelineExpanded;
      renderCurrentView();
      bindView();
    });
  });

  bindResponderSafetyViewActions();

  if (
    selectedIncidentId &&
    !state.incidentManagementDetails[selectedIncidentId] &&
    state.loadingIncidentManagementId !== selectedIncidentId
  ) {
    void loadIncidentManagementDetails(selectedIncidentId).then(() => {
      renderCurrentView();
      bindView();
    });
  }
}

function bindIncidentHistoryActions() {
  document.querySelectorAll("[data-view-incident-records]").forEach((button) => {
    if (button.dataset.viewRecordsBound === "true") return;
    button.dataset.viewRecordsBound = "true";

    button.addEventListener("click", () => {
      const incidentId = button.dataset.viewIncidentRecords;
      if (!incidentId) return;

      state.casualtyRecordIncidentFocus = incidentId;
      setActiveView("records");
      renderCurrentView();
      bindView();
    });
  });

  document.querySelectorAll("[data-view-incident-analytics]").forEach((button) => {
    if (button.dataset.viewAnalyticsBound === "true") return;
    button.dataset.viewAnalyticsBound = "true";

    button.addEventListener("click", () => {
      const incidentId = button.dataset.viewIncidentAnalytics;
      if (!incidentId) return;

      setAnalyticsIncidentId(incidentId);
      setActiveView(
        isRestrictedWebRole(state.user?.role)
          ? "acting-ic-analytics"
          : "incident-analytics",
      );
      renderCurrentView();
      bindView();
    });
  });
}

function renderDashboardShellIntoExisting() {
  const app = document.getElementById("app");
  app.innerHTML = renderDashboardShell();
  bindShell();
  renderCurrentView();
  bindView();
}

function renderSuperAdminView() {
  switch (state.activeView) {
    case "call-down-list":
      return renderCallDownList();
    case "registration":
      return renderRegistrationShell();
    case "users":
      return renderSuperAdminAccountRecords();
    case "records":
      return renderAdminCasualtyRecords();
    case "approvals":
      return renderSuperAdminApprovals();
    case "match-casing":
      return renderMatchCasing();
    case "matched-cases":
      return renderMatchedCaseRecords();
    case "incidents":
      return renderIncidentCreator();
    case "facilities":
      return renderFacilityCreator();
    case "drafts":
      return renderDrafts();
    case "incident-management":
      return renderIncidentManagement();
    case "incident-analytics":
      return renderIncidentAnalytics();
    case "history":
      return renderIncidentHistory();
    case "logs":
      return renderActionLogsShell();
    case "home":
    default:
      return renderSuperAdminHome();
  }
}

function renderAdminView() {
  switch (state.activeView) {
    case "acting-ic":
      return renderActingIcWorkspace();
    case "acting-ic-analytics":
      return renderIncidentAnalytics();
    case "call-down-list":
      return renderCallDownList();
    case "incident-management":
      return renderIncidentManagement();
    case "incident-analytics":
      return renderIncidentAnalytics();
    case "incidents":
      return renderIncidentCreator();
    case "facilities":
      return renderFacilityCreator();
    case "users":
      return renderAdminUnitRegistration();
    case "records":
      return renderAdminCasualtyRecords();
    case "match-casing":
      return renderMatchCasing();
    case "matched-cases":
      return renderMatchedCaseRecords();
    case "drafts":
      return renderDrafts();
    case "verification":
      return renderAdminVerificationReview();
    case "logs":
      return renderAdminActionLogs();
    case "home":
    default:
      return `
        <div class="grid three dashboard-metrics">
          ${renderMetric("Active incidents", state.dashboard?.activeIncidents ?? 0, "emphasis")}
          ${renderMetric("Pending review", state.dashboard?.pendingRecords ?? 0)}
           ${renderMetric("Approved records", state.dashboard?.verifiedRecords ?? 0)}
        </div>
        <div style="margin-top:18px">${renderOngoingIncidentSummary()}</div>
        <div class="grid two" style="margin-top:18px">
           ${renderIncidentCreator(true)}
           ${renderAdminCasualtyRecords(true)}
        </div>
        <div class="grid two" style="margin-top:18px">
           ${renderAdminScopeCard()}
           ${renderRecentActivity()}
        </div>
      `;
  }
}

function renderMetric(label, value, extraClass = "", caption) {
  return `
    <section class="panel metric ${extraClass}">
      <div>
        <span>${label}</span>
        <strong>${value}</strong>
      </div>
      <small>${caption || (extraClass ? "Current active system count" : "Updated from mobile records")}</small>
    </section>
  `;
}

function renderSuperAdminHome() {
  return `
    <div class="grid three dashboard-metrics">
      ${renderMetric("Active incidents", state.dashboard?.activeIncidents ?? 0, "emphasis")}
      ${renderMetric("Encoded today", state.dashboard?.encodedToday ?? 0)}
      ${renderMetric("Pending review", state.dashboard?.pendingRecords ?? 0)}
    </div>
    <div style="margin-top:16px">
      ${renderDataExportPanel(
        "System exports",
        "Download scoped operational datasets. System backup is available only to super admin accounts.",
        [
          {
            label: "Export responders/documenters CSV",
            path: "/exports/responders-documenters.csv",
            fileName: "scriber-responders-documenters.csv",
          },
          {
            label: "Export healthcare facilities CSV",
            path: "/exports/healthcare-facilities.csv",
            fileName: "scriber-healthcare-facilities.csv",
          },
          {
            label: "Download system backup JSON",
            path: "/exports/system-backup.json",
            fileName: "scriber-system-backup.json",
            className: "secondary-button",
          },
        ],
      )}
    </div>
    <div class="grid two" style="margin-top:16px">
      ${renderIncidentSummaryTable()}
      ${renderRecentActivity()}
    </div>
  `;
}

function countRecordsByIncident() {
  const counts = new Map();

  for (const record of state.casualties) {
    const incidentId = record.incident?.id;
    if (!incidentId) continue;

    counts.set(incidentId, (counts.get(incidentId) || 0) + 1);
  }

  return counts;
}

function countByField(rows, getValue) {
  return rows.reduce((counts, row) => {
    const value = getValue(row) || "unknown";
    counts[value] = (counts[value] || 0) + 1;
    return counts;
  }, {});
}

function renderAnalyticsBars(counts) {
  const entries = Object.entries(counts).sort(
    ([firstLabel, firstCount], [secondLabel, secondCount]) =>
      Number(secondCount) - Number(firstCount) ||
      compareText(firstLabel, secondLabel),
  );
  const max = Math.max(1, ...entries.map(([, count]) => Number(count)));

  return `
    <div class="analytics-bars">
      ${
        entries
          .map(([label, count]) => {
            const width = Math.max(6, (Number(count) / max) * 100);
            return `
              <div class="analytics-bar-row">
                <span>${escapeHtml(roleLabel(label))}</span>
                <div><i style="width:${width}%"></i></div>
                <strong>${escapeHtml(count)}</strong>
              </div>
            `;
          })
          .join("") || `<div class="empty-state">No analytics data available yet.</div>`
      }
    </div>
  `;
}

function formatMinutes(value) {
  if (value === null || value === undefined) return "Not recorded";
  const numeric = Number(value);

  if (Number.isNaN(numeric)) return "Not recorded";
  if (numeric > 0 && numeric < 1) return "<1 minute";

  const rounded = Math.round(numeric);
  const hours = Math.floor(Math.abs(rounded) / 60);
  const minutes = Math.abs(rounded) % 60;
  const sign = rounded < 0 ? "-" : "";
  const parts = [];

  if (hours) parts.push(`${hours} hr`);
  if (minutes || !parts.length) parts.push(`${minutes} min`);

  return `${sign}${parts.join(" ")}`;
}

function formatPercentageLabel(value) {
  const numeric = Number(value || 0);

  return `${numeric % 1 === 0 ? numeric.toFixed(0) : numeric.toFixed(1)}%`;
}

function analyticsIncidentOptions(incidents, selectedId) {
  return incidents
    .map(
      (incident) =>
        `<option value="${escapeHtml(incident.id)}" ${incident.id === selectedId ? "selected" : ""}>${escapeHtml(incident.incident_name)}</option>`,
    )
    .join("");
}

function renderTimelineVisual(analytics) {
  const rawItems = analytics?.timelineVisuals || [];

  const items = rawItems
    .slice()
    .sort((first, second) => {
      const firstTime = first.at
        ? new Date(first.at).getTime()
        : null;

      const secondTime = second.at
        ? new Date(second.at).getTime()
        : null;

      // Both have no recorded time
      if (firstTime === null && secondTime === null) {
        return 0;
      }

      // No recorded time goes to the bottom
      if (firstTime === null) {
        return 1;
      }

      if (secondTime === null) {
        return -1;
      }

      // Earliest -> latest
      return firstTime - secondTime;
    });

  return `
    <section class="panel analytics-wide incident-timeline-panel${state.incidentTimelineExpanded ? " incident-timeline-panel-expanded" : ""}">
      <div class="panel-header">
        <div>
          <h2>Incident Timeline</h2>
          <p class="panel-subtitle">
            Key milestones extracted from incident, triage, transport,
            HCFD, and responder safety records.
          </p>
        </div>
        <button
          class="ghost-button mini incident-timeline-toggle"
          type="button"
          data-toggle-incident-timeline
          aria-expanded="${state.incidentTimelineExpanded ? "true" : "false"}"
          aria-controls="incidentTimelineScroll"
        >
          ${state.incidentTimelineExpanded ? "Minimize" : "Expand"}
        </button>
      </div>

      <div id="incidentTimelineScroll" class="table-wrap incident-timeline-scroll">
        <table class="incident-timeline-table">

          <thead>
            <tr>
              <th>Time</th>
              <th>Timeline Event</th>
              <th>Date</th>
              
              <th>From DMMP</th>
            </tr>
          </thead>

          <tbody>
            ${
              items.length
                ? items
                    .map(
                      (item) => `
                        <tr class="${
                          item.at
                            ? "timeline-recorded"
                            : "timeline-not-recorded"
                        }">

                          <!-- TIME -->
                          <td class="timeline-time-cell">
                            ${formatTimelineTime(item.at)}
                          </td>

                          <!-- TITLE -->
                          <td class="timeline-event-cell">
                            <div class="timeline-title-cell">

                              <span
                                class="timeline-status-dot ${
                                  item.at ? "complete" : ""
                                }"
                              ></span>

                              <strong>
                                ${escapeHtml(item.label)}
                              </strong>

                            </div>
                          </td>

                          <!-- DATE -->
                          <td class="timeline-date-cell">
                            ${formatTimelineDate(item.at)}
                          </td>



                          <!-- FROM DMMP -->
                          <td>
                            ${escapeHtml(
                              formatMinutes(
                                item.elapsedSinceActivationMinutes
                              )
                            )}
                          </td>

                        </tr>
                      `,
                    )
                    .join("")
                : `
                  <tr>
                    <td colspan="5">
                      <div class="empty-state">
                        No timeline values available yet.
                      </div>
                    </td>
                  </tr>
                `
            }
          </tbody>

        </table>
      </div>
    </section>
  `;
}

function renderPlainTextAnalytics(analytics) {
  const arrival =
    analytics?.durationMetrics?.medianOnsetToFacilityArrivalByCategory || {};
  const stays =
    analytics?.durationMetrics?.healthcareFacilityLengthOfStayMinutes || {};

  return `
    <section class="panel analytics-wide">
      <div class="panel-header">
        <div>
          <h2>Key Performance Indicators</h2>
          <p class="panel-subtitle">Duration metrics derived from facility arrival and HCFD encounter timestamps.</p>
        </div>
      </div>
      ${renderKeyValueSection([
        ["Median incident onset to healthcare facility arrival - Immediate", formatMinutes(arrival.immediate)],
        ["Median incident onset to healthcare facility arrival - Delayed", formatMinutes(arrival.delayed)],
        ["Median incident onset to healthcare facility arrival - Minor", formatMinutes(arrival.minimal)],
        ["Median incident onset to healthcare facility arrival - Expectant", formatMinutes(arrival.expectant)],
        ["Average LOS of immediate victims at healthcare facility", formatMinutes(stays.immediate?.averageMinutes)],
        ["Median LOS of immediate victims at healthcare facility", formatMinutes(stays.immediate?.medianMinutes)],
        ["Average LOS of delayed victims at healthcare facility", formatMinutes(stays.delayed?.averageMinutes)],
        ["Median LOS of delayed victims at healthcare facility", formatMinutes(stays.delayed?.medianMinutes)],
      ])}
    </section>
  `;
}

function normalizeIntervalLabel(row) {
  return row.label || (row.minutes === 60 ? "1 hour" : `${row.minutes} minutes`);
}

function analyticsBarClass(label, colorKey) {
  const key = analyticsTriageColorKey(label, colorKey);

  if (["immediate", "red", "critical", "t1"].includes(key)) {
    return "triage-immediate";
  }

  if (["delayed", "yellow", "urgent", "t2"].includes(key)) {
    return "triage-delayed";
  }

  if (["minor", "minimal", "green", "non-urgent", "t3"].includes(key)) {
    return "triage-minor";
  }

  if (["expectant", "black", "dead", "deceased", "t4"].includes(key)) {
    return "triage-expectant";
  }

  if (key === "safe") {
    return "status-safe";
  }

  if (key === "unsafe") {
    return "status-unsafe";
  }

  return "default";
}

function analyticsTriageColorKey(label, colorKey) {
  const sources = [colorKey, label]
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);
  const categoryPatterns = [
    ["immediate", ["immediate", "red", "critical", "t1"]],
    ["delayed", ["delayed", "yellow", "urgent", "t2"]],
    ["minor", ["minor", "minimal", "green", "non-urgent", "t3"]],
    ["expectant", ["expectant", "black", "dead", "deceased", "t4"]],
  ];

  // Transition labels are formatted as `correct category -> recorded category`.
  // Read the first side so under/over-triage charts use the correct category color.
  for (const source of sources) {
    const correctCategory = source.split(/\s*(?:->|=>)\s*/)[0];

    for (const [category, terms] of categoryPatterns) {
      if (
        terms.some(
          (term) =>
            correctCategory === term ||
            correctCategory.includes(` ${term} `) ||
            correctCategory.startsWith(`${term} `) ||
            correctCategory.endsWith(` ${term}`),
        )
      ) {
        return category;
      }
    }
  }

  return String(colorKey || label || "").trim().toLowerCase();
}

function analyticsTransitionShade(label, baseColor) {
  const transitionParts = String(label || "")
    .split(/\s*(?:->|=>)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (transitionParts.length < 2) {
    return baseColor;
  }

  const correctCategory = analyticsTriageColorKey(transitionParts[0]);
  const assignedCategory = analyticsTriageColorKey(transitionParts[1]);
  const priority = {
    expectant: 0,
    // `analyticsTriageColorKey` normalizes both Minor and Minimal to `minor`.
    minor: 1,
    delayed: 2,
    immediate: 3,
  };
  const correctPriority = priority[correctCategory];
  const assignedPriority = priority[assignedCategory];

  if (
    typeof correctPriority !== "number" ||
    typeof assignedPriority !== "number" ||
    correctPriority === assignedPriority
  ) {
    return baseColor;
  }

  const distance = Math.abs(assignedPriority - correctPriority);
  const amount = Math.min(0.36, 0.15 * distance);
  const target = assignedPriority > correctPriority ? "#000000" : "#FFFFFF";
  const source = baseColor.replace("#", "");
  const channels = [0, 2, 4].map((offset) =>
    Number.parseInt(source.slice(offset, offset + 2), 16),
  );
  const targetChannels = target
    .replace("#", "")
    .match(/.{2}/g)
    .map((value) => Number.parseInt(value, 16));

  return `#${channels
    .map((channel, index) =>
      Math.round(channel + (targetChannels[index] - channel) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function analyticsColorValue(label, colorKey, index = 0) {
  const key = analyticsTriageColorKey(label, colorKey);
  const strategyColors = {
    "scoop and run": "#d32f2f",
    "scoop and run/load and go": "#d32f2f",
    scooter: "#267abd",
    "stay and play": "#2e7d4f",
    "1+3": "#f0b429",
    "play and run": "#267abd",
    unknown: "#69758c",
  };
  const fallbackColors = [
    "#d32f2f",
    "#267abd",
    "#2e7d4f",
    "#f0b429",
    "#d96d12",
    "#8b5cf6",
    "#64748b",
  ];

  let categoryColor = null;

  if (["immediate", "red", "critical", "t1"].includes(key)) {
    categoryColor = "#c92d32";
  }

  if (!categoryColor && ["delayed", "yellow", "urgent", "t2"].includes(key)) {
    categoryColor = "#f0b429";
  }

  if (!categoryColor && ["minor", "minimal", "green", "non-urgent", "t3"].includes(key)) {
    categoryColor = "#2e7d4f";
  }

  if (!categoryColor && ["expectant", "black", "dead", "deceased", "t4"].includes(key)) {
    categoryColor = "#1f2937";
  }

  if (categoryColor) {
    return analyticsTransitionShade(label, categoryColor);
  }

  if (key === "safe") {
    return "#267abd";
  }

  if (key === "unsafe") {
    return "#d96d12";
  }

  if (key === "all" || key === "all victims") {
    return "#267abd";
  }

  return strategyColors[key] || fallbackColors[index % fallbackColors.length];
}

function renderAnalyticsLegend() {
  const items = [
    ["Immediate / Critical", "triage-immediate"],
    ["Delayed / Urgent", "triage-delayed"],
    ["Minor / Non-urgent", "triage-minor"],
    ["Expectant / Dead", "triage-expectant"],
    ["Safe responders", "status-safe"],
    ["Unsafe responders", "status-unsafe"],
    ["Other values", "default"],
  ];

  return `
    <section class="panel analytics-legend">
      <div>
        <h2>Graph legend</h2>
        <p class="panel-subtitle">Colors follow triage category and responder safety meaning where applicable.</p>
      </div>
      <div class="analytics-legend-items">
        ${items
          .map(
            ([label, className]) => `
              <span><i class="${className}"></i>${escapeHtml(label)}</span>
            `,
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderAnalyticsPieChart(rows, options = {}) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);

  if (total <= 0) {
    return `<div class="empty-state">No pie chart data available yet.</div>`;
  }

  let cursor = 0;
  const segments = [];
  const labels = [];

  rows.forEach((row, index) => {
    const value = Math.max(0, row.value);
    const start = cursor;
    const size = (value / total) * 100;
    cursor += size;
    const middle = start + size / 2;
    const radians = (middle / 100) * Math.PI * 2 - Math.PI / 2;
    const distance = 33;
    const x = 50 + Math.cos(radians) * distance;
    const y = 50 + Math.sin(radians) * distance;
    const percentage =
      total > 0 ? Math.round((value / total) * 1000) / 10 : 0;

    segments.push(
      `${analyticsColorValue(row.label, options.colorKey, index)} ${start}% ${cursor}%`,
    );

    if (percentage >= 5) {
      labels.push(`
        <span
          class="analytics-pie-label"
          style="left:${x}%; top:${y}%"
        >
          ${percentage % 1 === 0 ? percentage.toFixed(0) : percentage}%
        </span>
      `);
    }
  });

  return `
    <div class="analytics-pie-wrap">
      <div
        class="analytics-pie"
        style="background: conic-gradient(${segments.join(", ")})"
        role="img"
        aria-label="Pie chart showing ${escapeHtml(String(total))} total records"
      >
        ${labels.join("")}
      </div>
      <div class="analytics-pie-legend">
        ${rows
          .map((row, index) => {
            const percentage = total > 0 ? Math.round((row.value / total) * 1000) / 10 : 0;
            const fallbackDetail = `${row.value} (${formatPercentageLabel(percentage)})`;
            const detail =
              row.detail && row.detail !== String(row.value)
                ? row.detail
                : fallbackDetail;

            return `
              <div class="analytics-pie-legend-row">
                <i style="background:${analyticsColorValue(row.label, options.colorKey, index)}"></i>
                <span>${escapeHtml(roleLabel(row.label))}</span>
                <strong>${escapeHtml(detail)}</strong>
              </div>
            `;
          })
          .join("")}
      </div>
    </div>
  `;
}

function compactAxisLabel(label) {
  const normalized = String(label || "");

  if (normalized.endsWith(" minutes")) {
    return `${normalized.replace(" minutes", "")}m`;
  }

  if (normalized === "1 hour") {
    return "1h";
  }

  if (normalized.endsWith(" hours")) {
    return `${normalized.replace(" hours", "")}h`;
  }

  return roleLabel(normalized);
}

function renderAnalyticsAxisBarChart(rows, options = {}) {
  if (!rows.length) {
    return `<div class="empty-state">No bar chart data available yet.</div>`;
  }

  const ticks = [100, 75, 50, 25, 0];

  return `
    <div class="analytics-axis-chart">
      <div class="analytics-axis-y-title">Percentage</div>
      <div class="analytics-axis-body">
        <div class="analytics-axis-ticks">
          ${ticks.map((tick) => `<span>${tick}%</span>`).join("")}
        </div>
        <div class="analytics-axis-plot">
          <div class="analytics-axis-bars-row">
            ${rows
              .map((row) => {
                const value = Math.max(0, Math.min(100, row.value));
                const colorClass = analyticsBarClass(
                  row.label,
                  options.colorKey,
                );

                return `
                  <div class="analytics-axis-bar-item">
                    <div
                      class="analytics-axis-bar ${colorClass}"
                      style="height:${value}%"
                    >
                      <span>${escapeHtml(row.detail)}</span>
                    </div>
                    <small>${escapeHtml(compactAxisLabel(row.label))}</small>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      </div>
      <div class="analytics-axis-x-title">${escapeHtml(options.xAxisLabel || "Minutes")}</div>
    </div>
  `;
}

function renderAnalyticsSection(title, subtitle, content) {
  return `
    <section class="analytics-section">
      <div class="analytics-section-header">
        <div>
          <h2>${escapeHtml(title)}</h2>
          ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}
        </div>
      </div>
      ${content}
    </section>
  `;
}

function renderAnalyticsLineChart(title, series, options = {}) {
  const allowedIntervalMinutes = new Set([15, 30, 60, 120, 180]);
  const normalizedSeries = (series || [])
    .map((item, index) => ({
      key: item.key || item.label || `series-${index}`,
      label: item.label || item.key || `Series ${index + 1}`,
      data: Array.isArray(item.data)
        ? item.data.filter((row) =>
            allowedIntervalMinutes.has(Number(row.minutes)),
          )
        : [],
    }))
    .filter((item) =>
      item.data.some(
        (row) =>
          Number(row.count || 0) > 0 &&
          Number(row.total || 0) > 0 &&
          Boolean(row.cutoffAt),
      ),
    );
  const hasKnownDenominator = normalizedSeries.some((item) =>
    item.data.some((row) => Number(row.total || 0) > 0),
  );
  const hasActivationReference = normalizedSeries.some((item) =>
    item.data.some((row) => row.cutoffAt),
  );
  const valueKey = options.valueKey || "percentage";
  const isCountChart = valueKey === "count";
  const maxValue = isCountChart
    ? Math.max(
        1,
        ...normalizedSeries.flatMap((item) =>
          item.data.map((row) => Number(row.count || 0)),
        ),
      )
    : 100;

  if (!normalizedSeries.length || !hasKnownDenominator || !hasActivationReference) {
    return "";
  }

  const width = 640;
  const height = 300;
  const padding = { top: 24, right: 30, bottom: 48, left: 58 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const yTicks = isCountChart
    ? [
        maxValue,
        Math.round(maxValue * 0.75),
        Math.round(maxValue * 0.5),
        Math.round(maxValue * 0.25),
        0,
      ]
    : [100, 75, 50, 25, 0];
  const labels = normalizedSeries[0].data.map((row) =>
    compactAxisLabel(normalizeIntervalLabel(row)),
  );
  const pointX = (index) =>
    padding.left +
    (labels.length <= 1 ? plotWidth / 2 : (index / (labels.length - 1)) * plotWidth);
  const pointY = (value) =>
    padding.top +
    ((maxValue - Math.max(0, Math.min(maxValue, value))) / maxValue) *
      plotHeight;
  const lineMarkup = normalizedSeries
    .map((item, seriesIndex) => {
      const color = analyticsColorValue(item.label, item.key, seriesIndex);
      const points = item.data.map((row, pointIndex) => {
        const value = Number(row[valueKey] || 0);
        const percentage = Number(row.percentage || 0);

        return {
          x: pointX(pointIndex),
          y: pointY(value),
          value,
          percentage,
          count: Number(row.count || 0),
          total: Number(row.total || 0),
          label: normalizeIntervalLabel(row),
        };
      });
      const pointString = points
        .map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`)
        .join(" ");
      const pointLabelOffset = [-12, 18, -24, 30][seriesIndex % 4];

      return `
        <polyline points="${pointString}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"></polyline>
        ${points
          .map(
            (point) => `
              <circle cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="5.5" fill="#fff" stroke="${color}" stroke-width="3">
                <title>${escapeHtml(isCountChart
                  ? `${item.label} at ${point.label}: ${point.value} arrivals`
                  : `${item.label} at ${point.label}: ${formatPercentageLabel(point.percentage)} (${point.count}/${point.total})`)}</title>
              </circle>
              <text
                x="${point.x.toFixed(2)}"
                y="${Math.max(
                  padding.top + 12,
                  Math.min(height - padding.bottom - 6, point.y + pointLabelOffset),
                ).toFixed(2)}"
                text-anchor="middle"
                class="analytics-line-point-label"
              >${Math.round(isCountChart ? point.value : point.count)}</text>
            `,
          )
          .join("")}
      `;
    })
    .join("");

  return `
    <section class="panel analytics-graph-card analytics-line-card">
      <div class="panel-header">
        <div>
          <h2>${escapeHtml(title)}</h2>
          ${options.note ? `<p class="panel-subtitle">${escapeHtml(options.note)}</p>` : ""}
        </div>
      </div>
      <div class="analytics-line-chart">
        <div class="analytics-line-frame">
          <svg class="analytics-line-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(title)} line graph">
            <line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${height - padding.bottom}" class="analytics-line-axis"></line>
            <line x1="${padding.left}" y1="${height - padding.bottom}" x2="${width - padding.right}" y2="${height - padding.bottom}" class="analytics-line-axis"></line>
            ${yTicks
              .map((tick) => {
                const y = pointY(tick);

                return `
                  <line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" class="analytics-line-grid"></line>
                  <text x="${padding.left - 12}" y="${y + 4}" text-anchor="end" class="analytics-line-tick">${tick}${isCountChart ? "" : "%"}</text>
                `;
              })
              .join("")}
            ${labels
              .map((label, index) => {
                const x = pointX(index);

                return `
                  <line x1="${x}" y1="${height - padding.bottom}" x2="${x}" y2="${height - padding.bottom + 7}" class="analytics-line-axis"></line>
                  <text x="${x}" y="${height - padding.bottom + 27}" text-anchor="middle" class="analytics-line-tick">${escapeHtml(label)}</text>
                `;
              })
              .join("")}
            <text x="18" y="${padding.top + plotHeight / 2}" text-anchor="middle" class="analytics-line-axis-label" transform="rotate(-90 18 ${padding.top + plotHeight / 2})">${isCountChart ? "Arrivals" : "Cumulative percentage"}</text>
            <text x="${padding.left + plotWidth / 2}" y="${height - 8}" text-anchor="middle" class="analytics-line-axis-label">${escapeHtml(options.xAxisLabel || "Minutes after DMMP activation")}</text>
            ${lineMarkup}
          </svg>
        </div>
        <div class="analytics-line-legend">
          ${normalizedSeries
            .map((item, index) => `
              <span><i style="background:${analyticsColorValue(item.label, item.key, index)}"></i>${escapeHtml(roleLabel(item.label))}</span>
            `)
            .join("")}
        </div>
      </div>
    </section>
  `;
}

function getAnalyticsLineGraphs(analytics) {
  const lineGraphs = analytics?.lineGraphs;
  const graphs = analytics?.barGraphs || {};

  return lineGraphs || {
    primaryTriageByActivation: [
      { key: "immediate", label: "Immediate", data: graphs.immediatePrimaryTriageByActivation || [] },
      { key: "delayed", label: "Delayed", data: graphs.delayedPrimaryTriageByActivation || [] },
    ],
    stabilizationByActivation: [
      { key: "immediate", label: "Immediate", data: graphs.immediateStabilizedByActivation || [] },
      { key: "delayed", label: "Delayed", data: graphs.delayedStabilizedByActivation || [] },
    ],
    departedAndArrivedByActivation: [
      { key: "immediate", label: "Immediate", data: graphs.immediateDepartedAndArrivedByActivation || [] },
      { key: "delayed", label: "Delayed", data: graphs.delayedDepartedAndArrivedByActivation || [] },
    ],
    facilityArrivalByActivation: [
      { key: "all", label: "All victims", data: graphs.facilityArrivalByActivation || [] },
    ],
  };
}

function renderAnalyticsGraphSection(title, data, options = {}) {
  const rows = (Array.isArray(data)
    ? data.map((row) => ({
        label: normalizeIntervalLabel(row),
        value: Number(options.chart === "pie" ? row.count ?? row.percentage ?? 0 : row.percentage ?? row.count ?? 0),
        detail:
          row.percentage !== undefined
            ? `${row.percentage}% (${row.count}/${row.total})`
            : String(row.count ?? 0),
      }))
    : Object.entries(data || {}).map(([label, value]) => {
      if (value && typeof value === "object") {
          return {
            label,
            value: Number(options.chart === "pie" ? value.count ?? value.percentage ?? 0 : value.percentage ?? value.count ?? 0),
            detail:
              value.percentage !== undefined
                ? `${value.percentage}% (${value.count}/${value.total})`
                : String(value.count ?? 0),
          };
        }

        return {
          label,
          value: Number(value || 0),
          detail: String(value || 0),
        };
      }))
    .filter((row) => Number.isFinite(row.value) && row.value > 0);

  if (!rows.length) {
    return "";
  }

  const max = Math.max(
    options.percent ? 100 : 1,
    ...rows.map((row) => row.value),
  );
  const graphBody =
    options.chart === "pie"
      ? renderAnalyticsPieChart(rows, options)
      : options.percent
        ? renderAnalyticsAxisBarChart(rows, options)
      : `
        <div class="analytics-bars">
          ${
            rows
              .map((row) => {
                const width = Math.max(4, (row.value / max) * 100);
                const colorClass = analyticsBarClass(row.label, options.colorKey);
                return `
                  <div class="analytics-bar-row">
                    <span>${escapeHtml(roleLabel(row.label))}</span>
                    <div><i class="${colorClass}" style="width:${width}%"></i></div>
                    <strong>${escapeHtml(row.detail)}</strong>
                  </div>
                `;
              })
              .join("") || `<div class="empty-state">No graph data available yet.</div>`
          }
        </div>
      `;

  return `
    <section class="panel analytics-graph-card">
      <div class="panel-header">
        <div>
          <h2>${escapeHtml(title)}</h2>
          ${options.note ? `<p class="panel-subtitle">${escapeHtml(options.note)}</p>` : ""}
        </div>
      </div>
      ${graphBody}
    </section>
  `;
}

function renderTertiaryTriageSystemCharts(graphs) {
  const systems = [
    ["esi", "Victims Using ESI Tertiary Triage"],
    ["metts", "Victims Using METTS Tertiary Triage"],
    ["ed_triage", "Victims Using ED Triage"],
  ];
  const charts = graphs.tertiaryTriageBySystem || {};

  return systems
    .map(([key, title]) => {
      const chart = charts[key] || {};
      const data = Number(chart.total || 0) > 0 ? chart.counts : {};

      return renderAnalyticsGraphSection(title, data, { chart: "pie" });
    })
    .join("");
}

function renderAnalyticsTriageStage(title, subtitle, content) {
  if (!String(content).includes("analytics-graph-card")) {
    return "";
  }

  return `
    <section class="analytics-triage-stage">
      <div class="analytics-triage-stage-header">
        <div>
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml(subtitle)}</p>
        </div>
      </div>
      <div class="analytics-stage-chart-grid">
        ${content}
      </div>
    </section>
  `;
}

function renderAnalyticsSectionIfVisible(title, subtitle, content) {
  return String(content).includes("analytics-graph-card")
    ? renderAnalyticsSection(title, subtitle, content)
    : "";
}

function renderAnalyticsGraphGrid(analytics, incidentId) {
  const graphs = analytics?.barGraphs || {};
  const lineGraphs = getAnalyticsLineGraphs(analytics);
  const cumulativeNote = "Cumulative after disaster plan activation: 15 minutes, 30 minutes, 1 hour, 2 hours, and 3 hours.";

  return `
    ${renderAnalyticsSectionIfVisible(
      "Triage & Patient Distribution",
      "Primary triage, secondary triage, and ED-care distribution with count and percentage labels.",
      `<div class="analytics-triage-stage-grid">
        ${renderAnalyticsTriageStage(
          "Primary Triage",
          "All primary-triage distribution and triage-transition charts.",
          [
            renderAnalyticsGraphSection("Immediate, Delayed, Minor, and Expectant Victims Using Primary Triage", graphs.primaryTriageByCategory, { chart: "pie" }),
            renderAnalyticsGraphSection("Over- and Under-Triage in Primary Triage", graphs.primaryOverUnderTriageDistribution, { chart: "pie", note: "Primary triage from Field Responder records." }),
            renderAnalyticsGraphSection("Overtriage Distribution in Primary Triage", graphs.primaryOverTriageTransitions, { chart: "pie", note: "Primary triage from Field Responder records." }),
            renderAnalyticsGraphSection("Undertriage Distribution in Primary Triage", graphs.primaryUnderTriageTransitions, { chart: "pie", note: "Primary triage from Field Responder records." }),
          ].join(""),
        )}
        ${renderAnalyticsTriageStage(
          "Secondary Triage",
          "All secondary-triage distribution and triage-transition charts.",
          [
            renderAnalyticsGraphSection("Immediate, Delayed, Minor, and Expectant Victims Using Secondary Triage", graphs.secondaryTriageByCategory, { chart: "pie" }),
            renderAnalyticsGraphSection("Over- and Under-Triage in Secondary Triage", graphs.secondaryOverUnderTriageDistribution, { chart: "pie", note: "Secondary triage from AMP Responder records." }),
            renderAnalyticsGraphSection("Overtriage Distribution in Secondary Triage", graphs.secondaryOverTriageTransitions, { chart: "pie", note: "Secondary triage from AMP Responder records." }),
            renderAnalyticsGraphSection("Undertriage Distribution in Secondary Triage", graphs.secondaryUnderTriageTransitions, { chart: "pie", note: "Secondary triage from AMP Responder records." }),
          ].join(""),
        )}
        ${renderAnalyticsTriageStage(
          "Tertiary Triage",
          "All tertiary-triage system and emergency-department care charts.",
          [
            renderAnalyticsGraphSection("Victims Seeking ED Care According to Triage Category", graphs.edCareByTriageCategory, { chart: "pie" }),
            renderTertiaryTriageSystemCharts(graphs),
          ].join(""),
        )}
      </div>`,
    )}
    ${renderAnalyticsSectionIfVisible(
      "Onsite Action and Responder Safety",
      "Onsite Actions.",
      `<div class="analytics-graph-grid">
        ${renderAnalyticsGraphSection("On-site Action", graphs.stabilizationStrategies, { chart: "pie" })}
        ${renderAnalyticsGraphSection("Safe and Unsafe Responders", graphs.responderSafety, { chart: "pie", viewResponders: true, incidentId })}
      </div>`,
    )}
    ${renderAnalyticsSectionIfVisible(
      "Time-to-Action / Cumulative Progress",
      cumulativeNote,
      `<div class="analytics-graph-grid">
        ${renderAnalyticsLineChart("Immediate and Delayed Victims Primary Triaged", lineGraphs.primaryTriageByActivation, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Immediate and Delayed Victims Stabilized in the Stabilization Area", lineGraphs.stabilizationByActivation, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Immediate and Delayed Victims Departed Scene and Arrived at a Healthcare Facility", lineGraphs.departedAndArrivedByActivation, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Victims Arriving at a Healthcare Facility", lineGraphs.facilityArrivalByActivation, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Ambulances Arrived on Scene by Type", lineGraphs.sceneAmbulanceArrivals, { note: cumulativeNote, valueKey: "count", xAxisLabel: "Minutes after DMMP activation" })}
      </div>`,
    )}
    ${renderAnalyticsSectionIfVisible(
      "HCFD Time-Interval Graphs",
      "Cumulative HCFD-derived ED resources, hospital resources, morbidity, and mortality events.",
      `<div class="analytics-graph-grid">
        ${renderAnalyticsLineChart("ED Resources Utilization", lineGraphs.edResourcesUtilization, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Hospital Resources Utilization", lineGraphs.hospitalResourcesUtilization, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Morbidity Events", lineGraphs.morbidityByActivation, { note: cumulativeNote })}
        ${renderAnalyticsLineChart("Mortality Events", lineGraphs.mortalityByActivation, { note: cumulativeNote })}
      </div>`,
    )}
  `;
}

function responderSafetyStatusLabel(status) {
  switch (status) {
    case "yes":
      return "Safe";
    case "no":
      return "Unsafe";
    case "seeking_medical_care":
      return "Seeking medical care";
    case "deceased":
      return "Deceased";
    default:
      return "Not recorded";
  }
}

function responderSafetyStatusPillClass(status) {
  switch (status) {
    case "yes":
      return "green";
    case "no":
      return "red";
    case "seeking_medical_care":
      return "orange";
    default:
      return "blue";
  }
}

function renderResponderSafetyRow(item) {
  const responder = item.responder || {};
  const name = responder.full_name || "Unknown responder";
  const roleAndFunction = [roleLabel(item.responder_role), roleLabel(item.responder_function)]
    .filter(Boolean)
    .join(" - ");
  const status = item.safety_status || "unknown";
  const statusLabel = responderSafetyStatusLabel(status);

  return `
    <tr>
      <td>
        <strong>${escapeHtml(name)}</strong>
        <div class="table-subtext">${escapeHtml(responder.email || "")}</div>
      </td>
      <td>${escapeHtml(roleAndFunction || "Not recorded")}</td>
      <td>
        <span class="pill ${responderSafetyStatusPillClass(status)}">${escapeHtml(statusLabel)}</span>
      </td>
      <td>${escapeHtml(formatDate(item.recorded_at))}</td>
      <td>
        <select data-responder-safety-select="${escapeHtml(item.id)}">
          <option value="unknown" ${status === "unknown" ? "selected" : ""}>Not recorded</option>
          <option value="yes" ${status === "yes" ? "selected" : ""}>Safe</option>
          <option value="no" ${status === "no" ? "selected" : ""}>Unsafe</option>
          <option value="seeking_medical_care" ${status === "seeking_medical_care" ? "selected" : ""}>Seeking medical care</option>
          <option value="deceased" ${status === "deceased" ? "selected" : ""}>Deceased</option>
        </select>
      </td>
    </tr>
  `;
}

function renderResponderSafetyModal(incidentId, responders) {
  const rows = responders.length
    ? responders.map(renderResponderSafetyRow).join("")
    : `<tr><td colspan="5"><div class="empty-state">No responder safety responses recorded for this incident yet.</div></td></tr>`;

  return `
    <div class="modal-backdrop" data-close-modal>
      <section class="record-modal" role="dialog" aria-modal="true" aria-labelledby="responderSafetyModalTitle">
        <div class="modal-header">
          <div>
            <span class="eyebrow">Incident Analytics</span>
            <h2 id="responderSafetyModalTitle">Responders</h2>
            <p>Review and update each responder's safety status for this incident.</p>
          </div>
          <button class="icon-button" type="button" data-close-modal aria-label="Close responders list">&times;</button>
        </div>
        <div class="modal-body">
          <div id="responderSafetyModalMessage" class="status-message" hidden></div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Responder</th>
                <th>Role / Function</th>
                <th>Current status</th>
                <th>Recorded</th>
                <th>Update status</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="modal-footer">
          <div class="modal-footer-spacer"></div>
          <button class="ghost-button" type="button" data-close-modal>Close</button>
        </div>
      </section>
    </div>
  `;
}

async function openResponderSafetyModal(incidentId) {
  if (!incidentId) return;

  closeRecordModal();
  document.body.insertAdjacentHTML(
    "beforeend",
    renderResponderSafetyModal(incidentId, []),
  );
  bindResponderSafetyModalCloseActions();
  setMessage("responderSafetyModalMessage", "Loading responders...");

  try {
    const result = await apiRequest(
      `/incidents/${encodeURIComponent(incidentId)}/responder-safety-responses`,
    );
    const responders = result?.data ?? [];

    if (!qs(".modal-backdrop")) return;

    document.querySelector(".modal-backdrop")?.replaceWith(
      document
        .createRange()
        .createContextualFragment(
          renderResponderSafetyModal(incidentId, responders),
        ),
    );
    bindResponderSafetyModalCloseActions();
    bindResponderSafetySelects(incidentId);
  } catch (error) {
    setMessage(
      "responderSafetyModalMessage",
      error.message || "Unable to load responders.",
      "error",
    );
  }
}

function bindResponderSafetyModalCloseActions() {
  document.querySelectorAll("[data-close-modal]").forEach((element) => {
    if (element.dataset.closeBound === "true") return;
    element.dataset.closeBound = "true";

    element.addEventListener("click", (event) => {
      if (event.target === element || element.matches("button")) {
        closeRecordModal();
      }
    });
  });
}

function bindResponderSafetySelects(incidentId) {
  document.querySelectorAll("[data-responder-safety-select]").forEach((select) => {
    select.addEventListener("change", async () => {
      const responseId = select.dataset.responderSafetySelect;
      const safetyStatus = select.value;
      const row = select.closest("tr");
      select.disabled = true;

      try {
        await apiRequest(
          `/incidents/${encodeURIComponent(incidentId)}/responder-safety-responses/${encodeURIComponent(responseId)}`,
          {
            method: "PATCH",
            body: JSON.stringify({ safetyStatus }),
          },
        );

        if (row) {
          const statusPill = row.querySelector(".pill");
          if (statusPill) {
            statusPill.textContent = responderSafetyStatusLabel(safetyStatus);
            ["green", "red", "orange", "blue"].forEach((className) =>
              statusPill.classList.remove(className),
            );
            statusPill.classList.add(
              responderSafetyStatusPillClass(safetyStatus),
            );
          }
        }

        setMessage("responderSafetyModalMessage", "Status updated.", "success");

        delete state.incidentManagementDetails[incidentId];
      } catch (error) {
        setMessage(
          "responderSafetyModalMessage",
          error.message || "Unable to update responder status.",
          "error",
        );
      } finally {
        select.disabled = false;
      }
    });
  });
}

function bindResponderSafetyViewActions() {
  document.querySelectorAll("[data-view-responders]").forEach((button) => {
    if (button.dataset.viewResponsersBound === "true") return;
    button.dataset.viewResponsersBound = "true";

    button.addEventListener("click", () => {
      openResponderSafetyModal(button.dataset.viewResponders);
    });
  });
}

function renderIncidentAnalytics() {
  const actingIcAnalytics = isActingIcAnalyticsView();
  const responsibleOfficerAnalytics = responsibleOfficerRolesForWeb.includes(state.user?.role);
  const analyticsSourceIncidents =
    state.allIncidents.length ? state.allIncidents : state.incidents;
  const incidents = getAnalyticsIncidents();
  const selectedIncident = getSelectedAnalyticsIncident();
  const selectedIncidentId = selectedIncident?.id ?? "";
  const details = selectedIncidentId
    ? state.incidentManagementDetails[selectedIncidentId]
    : null;
  const isLoading = state.loadingIncidentManagementId === selectedIncidentId;
  const analytics = details?.analytics?.data;
  const casualtyCounts = countRecordsByIncident();
  const selectedIncidentRecords = state.casualties.filter(
    (record) => record.incident?.id === selectedIncidentId,
  );
  const totalCasualties =
    analytics?.casualtyRecords ??
    analytics?.totalVictims ??
    selectedIncidentRecords.length;
  const verifiedRecords =
    analytics?.verifiedRecords ??
    selectedIncidentRecords.filter(
    (record) => record.verification_status === "verified",
  ).length;
  const pendingRecords =
    analytics?.pendingReview ??
    selectedIncidentRecords.filter((record) =>
      ["submitted", "under_review"].includes(record.verification_status),
    ).length;
  const incidentDateSource =
  details?.timeline?.data?.disaster_occurred_at ||
  selectedIncident?.started_at ||
  selectedIncident?.created_at ||
  null;

const incidentDateObject = incidentDateSource
  ? new Date(incidentDateSource)
  : null;

const incidentDateLabel =
  incidentDateObject &&
  !Number.isNaN(incidentDateObject.getTime())
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(incidentDateObject)
    : "Not recorded";

const incidentLocation = selectedIncident
  ? formatLocation(
      selectedIncident.description,
      selectedIncident.barangay,
      selectedIncident.municipality,
      selectedIncident.province,
    )
  : "Not recorded";

  const analyticsSubtitle = responsibleOfficerAnalytics
    ? "Read-only analytics for incidents in your admin unit."
    : actingIcAnalytics
    ? "Read-only analytics for the incident currently delegated to you as Acting IC."
    : "Read-only timeline, duration, and graph summaries for one incident.";
  const analyticsScopeMarkup = actingIcAnalytics && !responsibleOfficerAnalytics
    ? `<div class="field analytics-scope-note"><span>Incident scope</span><strong>Current Acting IC assignment only</strong></div>`
    : `${renderAnalyticsAdminScopeFilter(analyticsSourceIncidents)}
        <label class="field">
          <span>Select incident</span>
          <select id="analyticsIncidentSelect">
            ${analyticsIncidentOptions(incidents, selectedIncidentId)}
          </select>
        </label>`;

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Incident Analytics</h2>
          <p class="panel-subtitle">${analyticsSubtitle}</p>
        </div>
        <button class="ghost-button" type="button" data-load-analytics="${escapeHtml(selectedIncidentId)}" ${!selectedIncidentId || isLoading ? "disabled" : ""}>
          ${isLoading ? "Loading..." : "Refresh Analytics"}
        </button>
      </div>
      <div class="form-grid two">
        ${analyticsScopeMarkup}
      </div>
    </section>
    <section class="panel analytics-incident-summary">
      <div class="analytics-incident-overview-header">
        <div>
          <span class="eyebrow">Incident Overview</span>
          <h3>${escapeHtml(selectedIncident?.incident_name || "No incident selected")}</h3>
        </div>
        <span class="analytics-incident-status">
          ${
            selectedIncident
              ? `Status: ${escapeHtml(roleLabel(selectedIncident.status))}`
              : "No incident selected"
          }
        </span>
      </div>

      <div class="analytics-incident-overview">
        <div class="analytics-incident-info-list">
          <div>
            <span>Incident Name</span>
            <strong>${escapeHtml(selectedIncident?.incident_name || "Not recorded")}</strong>
          </div>
          <div>
            <span>Date of Incident</span>
            <strong>${escapeHtml(incidentDateLabel)}</strong>
          </div>
          <div>
            <span>Location</span>
            <strong>${escapeHtml(incidentLocation)}</strong>
          </div>
        </div>

        <div class="analytics-incident-metrics">
          <div>
            <span>Selected Incident</span>
            <strong>${selectedIncident ? 1 : 0}</strong>
          </div>
          <div>
            <span>Victim Records</span>
            <strong>${totalCasualties}</strong>
            <small>For selected incident</small>
          </div>
          <div>
            <span>Verified Records</span>
            <strong>${verifiedRecords}</strong>
            <small>For selected incident</small>
          </div>
          <div>
            <span>Pending Review</span>
            <strong>${pendingRecords}</strong>
            <small>For selected incident</small>
          </div>
        </div>
      </div>
    </section>
    ${
      !selectedIncident
        ? `<section class="panel" style="margin-top:18px"><div class="empty-state">No incidents available for analytics.</div></section>`
        : isLoading || !analytics
          ? `<section class="panel" style="margin-top:18px"><div class="empty-state">${isLoading ? "Loading analytics..." : "Analytics data is not loaded yet."}</div></section>`
          : `
            <div style="margin-top:18px">${renderTimelineVisual(analytics)}</div>
            <div style="margin-top:18px">${renderPlainTextAnalytics(analytics)}</div>
            <div style="margin-top:18px">${renderAnalyticsGraphGrid(analytics, selectedIncidentId)}</div>
          `
    }
  `;
}

function getOngoingIncidents() {
  return state.incidents
    .filter((incident) => incident.status === "active")
    .slice(0, 6);
}

function renderOngoingIncidentSummary() {
  const ongoingIncidents = getOngoingIncidents();

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Ongoing incident summary</h2>
          <p class="panel-subtitle">Quick information cards for active incidents available to mobile responders.</p>
        </div>
      </div>
      <div class="incident-card-grid">
        ${
          ongoingIncidents
            .map((incident) => {
              const casualtiesReported = state.recentActivity.filter(
                (item) => item.incident?.id === incident.id,
              ).length;
              const location = [
                incident.barangay,
                incident.municipality,
                incident.province,
              ]
                .filter(Boolean)
                .join(", ");

              return `
                <article class="incident-info-card">
                  <div class="incident-info-top">
                    <span class="pill green">Ongoing</span>
                    <strong>${escapeHtml(incident.incident_code)}</strong>
                  </div>
                  <h3>${escapeHtml(incident.incident_name)}</h3>
                  <dl>
                    <div><dt>Location</dt><dd>${escapeHtml(location || "Not specified")}</dd></div>
                    <div><dt>Time started</dt><dd>${formatDate(incident.started_at)}</dd></div>
                    <div><dt>Victims reported</dt><dd>${casualtiesReported}</dd></div>
                    <div><dt>Status</dt><dd>Ongoing</dd></div>
                  </dl>
                </article>
              `;
            })
            .join("") || `<div class="empty-state">No ongoing incidents.</div>`
        }
      </div>
    </section>
  `;
}

function renderAdminScopeCard() {
  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Admin unit scope</h2>
          <p class="panel-subtitle">Requested admin tools for managing users, records, reviews, and audit trails.</p>
        </div>
      </div>
      <div class="scope-list">
        <button class="scope-item" data-view-link="users"><strong>Accounts</strong><span>Register and manage FR, AMP, and HCFD accounts in this unit.</span></button>
        <button class="scope-item" data-view-link="incident-analytics"><strong>Reported incident history</strong><span>Review incident analytics for records created within this unit.</span></button>
        <button class="scope-item" data-view-link="records"><strong>Victim records</strong><span>See a summary of all victim entries.</span></button>
        <button class="scope-item" data-view-link="match-casing"><strong>Case Matching</strong><span>Build FR and AMP matched cases, with HCFD optional.</span></button>
        <button class="scope-item" data-view-link="matched-cases"><strong>Matched Cases</strong><span>Review matched victim case records.</span></button>
        <button class="scope-item" data-view-link="logs"><strong>Action logs</strong><span>Audit actions by users this admin created.</span></button>
        <button class="scope-item" data-view-link="verification"><strong>Verification review</strong><span>Review victim entries from assigned responders.</span></button>
      </div>
    </section>
  `;
}

function renderIncidentSummaryTable() {
  const rows = state.incidents.map((incident) => {
    const activityCount = state.recentActivity.filter(
      (item) => item.incident?.id === incident.id,
    ).length;
    return `
      <tr>
        <td><strong>${escapeHtml(incident.incident_name)}</strong><br><span class="panel-subtitle">${escapeHtml(incident.incident_code)}</span></td>
        <td>${escapeHtml(incident.disaster_type)}</td>
        <td><span class="pill green">${escapeHtml(incident.status)}</span></td>
        <td>${activityCount}</td>
        <td>${formatDate(incident.started_at)}</td>
      </tr>
    `;
  });

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Entries per incident</h2>
          <p class="panel-subtitle">Uses current incident list and recent victim activity.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Incident</th><th>Hazard</th><th>Status</th><th>Recent entries</th><th>Started</th></tr></thead>
          <tbody>${rows.join("") || `<tr><td colspan="5"><div class="empty-state">No incidents found.</div></td></tr>`}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderPasswordField({
  name = "password",
  label = "Password",
  placeholder = "",
  autocomplete = "new-password",
  required = false,
  minlength = 6,
} = {}) {
  return `
    <label class="field">
      <span>${escapeHtml(label)}</span>
      <div class="password-input-wrap">
        <input
          name="${escapeHtml(name)}"
          type="password"
          ${required ? "required" : ""}
          ${minlength ? `minlength="${escapeHtml(minlength)}"` : ""}
          autocomplete="${escapeHtml(autocomplete)}"
          ${placeholder ? `placeholder="${escapeHtml(placeholder)}"` : ""}
        />
        <button
          class="password-toggle"
          type="button"
          data-toggle-password
          aria-label="Show password"
        >
          Show
        </button>
      </div>
    </label>
  `;
}

function bindPasswordVisibilityToggles() {
  document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    if (button.dataset.passwordToggleBound === "true") return;
    button.dataset.passwordToggleBound = "true";

    button.addEventListener("click", () => {
      const wrapper = button.closest(".password-input-wrap");
      const input = wrapper?.querySelector("input");

      if (!input) {
        return;
      }

      const shouldShow = input.type === "password";
      input.type = shouldShow ? "text" : "password";
      button.textContent = shouldShow ? "Hide" : "Show";
      button.setAttribute(
        "aria-label",
        shouldShow ? "Hide password" : "Show password",
      );
    });
  });
}

const bulkImportConfigs = {
  adminAccounts: {
    endpoint: "/auth/bulk-register-admins",
    fileName: "admin-accounts-template.csv",
    messageId: "adminBulkImportMessage",
    headers: [
      "fullName",
      "email",
      "password",
      "role",
      "phoneNumber",
      "officeOrganization",
      "assignedMunicipality",
      "assignedBarangay",
    ],
    sampleRows: [
      [
        "Juan Dela Cruz",
        "admin@example.com",
        "Temporary123",
        "administrator",
        "09171234567",
        "CDRRMO - City of Manila",
        "Manila",
        "Ermita",
      ],
    ],
  },
  unitAccounts: {
    endpoint: "/auth/bulk-register-unit-users",
    fileName: "unit-accounts-template.csv",
    messageId: "unitBulkImportMessage",
    headers: [
      "fullName",
      "userCode",
      "email",
      "password",
      "role",
      "phoneNumber",
      "assignedMunicipality",
      "assignedBarangay",
    ],
    sampleRows: [
      [
        "Field Responder One",
        "FR",
        "fr@example.com",
        "Temporary123",
        "field_responder",
        "09171234567",
        state.user?.assigned_municipality || "Manila",
        state.user?.assigned_barangay || "Ermita",
      ],
      [
        "Advanced Medical Responder One",
        "AMP",
        "amp@example.com",
        "Temporary123",
        "amp_responder",
        "09171234568",
        state.user?.assigned_municipality || "Manila",
        state.user?.assigned_barangay || "Ermita",
      ],
      [
        "Minor Incident Documenter One",
        "MID",
        "minor.documenter@example.com",
        "Temporary123",
        "minor_incident_documenter",
        "09171234570",
        state.user?.assigned_municipality || "Manila",
        state.user?.assigned_barangay || "Ermita",
      ],
      [
        "HCFD One",
        "HCFD",
        "hcfd@example.com",
        "Temporary123",
        "documenter",
        "09171234569",
        state.user?.assigned_municipality || "Manila",
        state.user?.assigned_barangay || "Ermita",
      ],
    ],
  },
  healthcareFacilities: {
    endpoint: "/healthcare-facilities/bulk",
    fileName: "healthcare-facilities-template.csv",
    messageId: "facilityBulkImportMessage",
    headers: [
      "facilityName",
      "facilityLevel",
      "address",
      "barangay",
      "municipality",
      "province",
      "contactPerson",
      "contactNumber",
      "latitude",
      "longitude",
    ],
    sampleRows: [
      [
        "Sample General Hospital",
        "tertiary",
        "123 Hospital Road",
        "Ermita",
        "Manila",
        "Metro Manila",
        "Maria Santos",
        "09171234567",
        "",
        "",
      ],
    ],
  },
  evacuationCenters: {
    endpoint: "/evacuation-centers/bulk",
    fileName: "evacuation-centers-template.csv",
    messageId: "evacuationBulkImportMessage",
    headers: [
      "incidentId",
      "incidentCode",
      "incidentName",
      "centerName",
      "capacity",
      "address",
      "barangay",
      "municipality",
      "province",
      "contactPerson",
      "contactNumber",
      "latitude",
      "longitude",
    ],
    sampleRows: [
      [
        state.incidents[0]?.id || "",
        state.incidents[0]?.incident_code || "",
        state.incidents[0]?.incident_name || "Incident Name",
        "Sample Evacuation Center",
        "150",
        "Covered Court",
        "Ermita",
        "Manila",
        "Metro Manila",
        "Juan Santos",
        "09171234567",
        "",
        "",
      ],
    ],
  },
};

function renderBulkImportPanel(type, title, subtitle) {
  const config = bulkImportConfigs[type];

  return `
    <section class="bulk-import-panel">
      <div>
        <h3>${escapeHtml(title)}</h3>
        <p class="panel-subtitle">${escapeHtml(subtitle)}</p>
      </div>
      <div class="bulk-import-actions">
        <button class="ghost-button mini" type="button" data-download-template="${escapeHtml(type)}">
          Download CSV template
        </button>
        <label class="secondary-button mini bulk-file-button">
          Upload Excel/CSV
          <input type="file" accept=".csv,.xlsx,.xls" data-bulk-import="${escapeHtml(type)}" hidden />
        </label>
      </div>
      <div id="${escapeHtml(config.messageId)}" class="status-message" hidden></div>
      <div id="${escapeHtml(type)}BulkPreview" class="bulk-preview-slot">
        ${renderBulkImportPreview(type)}
      </div>
    </section>
  `;
}

function csvEscape(value) {
  const text = String(value ?? "");

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function normalizeImportKey(value) {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeCompositeImportKey(values) {
  return values.map(normalizeImportKey).join("|");
}

function isImportEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function isValidLatitude(value) {
  return (
    value === undefined ||
    (Number.isFinite(value) && value >= -90 && value <= 90)
  );
}

function isValidLongitude(value) {
  return (
    value === undefined ||
    (Number.isFinite(value) && value >= -180 && value <= 180)
  );
}

function isValidWholeNumber(value) {
  return (
    value === undefined ||
    (Number.isInteger(value) && value >= 0)
  );
}

function getImportIncident(row) {
  const incidentId = normalizeImportKey(row.incidentId);
  const incidentCode = normalizeImportKey(row.incidentCode);
  const incidentName = normalizeImportKey(row.incidentName);

  return state.allIncidents.find((incident) => {
    return (
      (incidentId && normalizeImportKey(incident.id) === incidentId) ||
      (incidentCode && normalizeImportKey(incident.incident_code) === incidentCode) ||
      (incidentName && normalizeImportKey(incident.incident_name) === incidentName)
    );
  });
}

async function getExistingBulkImportKeys(type) {
  if (type === "adminAccounts") {
    try {
      const response = await apiRequest("/auth/accounts");
      return new Set(
        (response.data || [])
          .map((account) => normalizeImportKey(account.email))
          .filter(Boolean),
      );
    } catch {
      return new Set();
    }
  }

  if (type === "unitAccounts") {
    return new Set(
      state.unitUsers
        .map((account) => normalizeImportKey(account.email))
        .filter(Boolean),
    );
  }

  if (type === "healthcareFacilities") {
    return new Set(
      state.healthcareFacilities
        .map((facility) =>
          normalizeCompositeImportKey([
            facility.facility_name,
            facility.municipality,
            facility.province,
          ]),
        )
        .filter((key) => key !== "||"),
    );
  }

  if (type === "evacuationCenters") {
    try {
      const response = await apiRequest("/evacuation-centers");
      return new Set(
        (response.data || [])
          .map((center) =>
            normalizeCompositeImportKey([
              center.incident_id,
              center.center_name,
            ]),
          )
          .filter((key) => key !== "|"),
      );
    } catch {
      return new Set();
    }
  }

  return new Set();
}

function getBulkImportRowKey(type, row) {
  if (type === "adminAccounts" || type === "unitAccounts") {
    return normalizeImportKey(row.email);
  }

  if (type === "healthcareFacilities") {
    return normalizeCompositeImportKey([
      row.facilityName,
      row.municipality,
      row.province,
    ]);
  }

  if (type === "evacuationCenters") {
    const incident = getImportIncident(row);
    const incidentKey =
      incident?.id ||
      row.incidentId ||
      row.incidentCode ||
      row.incidentName;

    return normalizeCompositeImportKey([incidentKey, row.centerName]);
  }

  return "";
}

function validateBulkImportRow(type, row) {
  const reasons = [];

  if (type === "adminAccounts") {
    if (!row.fullName) reasons.push("fullName is required.");
    if (!row.email) reasons.push("email is required.");
    if (row.email && !isImportEmail(row.email)) reasons.push("email is invalid.");
    if (!row.password) reasons.push("password is required.");
    if (row.password && row.password.length < 6) {
      reasons.push("password must be at least 6 characters.");
    }
    if (!["administrator", "super_admin"].includes(row.role)) {
      reasons.push("role must be administrator or super_admin.");
    }
  } else if (type === "unitAccounts") {
    if (!row.fullName) reasons.push("fullName is required.");
    if (!row.userCode) reasons.push("userCode is required.");
    if (row.userCode && !/^[A-Za-z]+$/.test(row.userCode)) {
      reasons.push("userCode must contain letters only.");
    }
    if (!row.email) reasons.push("email is required.");
    if (row.email && !isImportEmail(row.email)) reasons.push("email is invalid.");
    if (!row.password) reasons.push("password is required.");
    if (row.password && row.password.length < 6) {
      reasons.push("password must be at least 6 characters.");
    }
    if (!unitAccountRoles.includes(row.role)) {
      reasons.push("role must be field_responder, sa_responder, minor_incident_documenter, or documenter.");
    }
    if (!row.phoneNumber) reasons.push("phoneNumber is required.");
    if (!row.assignedMunicipality) {
      reasons.push("assignedMunicipality is required.");
    }
    if (!row.assignedBarangay) reasons.push("assignedBarangay is required.");
  } else if (type === "healthcareFacilities") {
    if (!row.facilityName) reasons.push("facilityName is required.");
    if (
      row.facilityLevel &&
      !["primary", "secondary", "tertiary", "specialized", "unknown"].includes(
        row.facilityLevel,
      )
    ) {
      reasons.push("facilityLevel is invalid.");
    }
    if (!isValidLatitude(row.latitude)) reasons.push("latitude must be from -90 to 90.");
    if (!isValidLongitude(row.longitude)) reasons.push("longitude must be from -180 to 180.");
  } else if (type === "evacuationCenters") {
    if (!row.incidentId && !row.incidentCode && !row.incidentName) {
      reasons.push("incidentId, incidentCode, or incidentName is required.");
    }
    if ((row.incidentId || row.incidentCode || row.incidentName) && !getImportIncident(row)) {
      reasons.push("incident could not be found in visible incidents.");
    }
    if (!row.centerName) reasons.push("centerName is required.");
    if (!isValidWholeNumber(row.capacity)) {
      reasons.push("capacity must be a whole number greater than or equal to 0.");
    }
    if (!isValidLatitude(row.latitude)) reasons.push("latitude must be from -90 to 90.");
    if (!isValidLongitude(row.longitude)) reasons.push("longitude must be from -180 to 180.");
  }

  return reasons;
}

async function buildBulkImportPreview(type, rows, fileName) {
  const existingKeys = await getExistingBulkImportKeys(type);
  const seenKeys = new Map();
  const items = rows.map((row, index) => {
    const rowNumber = index + 2;
    const reasons = validateBulkImportRow(type, row);
    const key = getBulkImportRowKey(type, row);

    if (key && key.replace(/\|/g, "")) {
      if (seenKeys.has(key)) {
        reasons.push(`duplicate of row ${seenKeys.get(key)} in this file.`);
      } else {
        seenKeys.set(key, rowNumber);
      }

      if (existingKeys.has(key)) {
        reasons.push("duplicate of an existing record.");
      }
    }

    const status = reasons.length > 0
      ? reasons.some((reason) => reason.includes("duplicate"))
        ? "duplicate"
        : "invalid"
      : "valid";

    return {
      rowNumber,
      row,
      status,
      reasons,
    };
  });
  const validRows = items.filter((item) => item.status === "valid");
  const duplicateRows = items.filter((item) => item.status === "duplicate");
  const invalidRows = items.filter((item) => item.status === "invalid");

  return {
    type,
    fileName,
    rows,
    items,
    validRows,
    duplicateRows,
    invalidRows,
    failedRows: [...duplicateRows, ...invalidRows],
    imported: false,
    importSummary: null,
  };
}

function getBulkPreviewStatusClass(status) {
  if (status === "valid") return "green";
  if (status === "duplicate") return "orange";
  return "red";
}

function getBulkPreviewStatusLabel(status) {
  if (status === "valid") return "Valid";
  if (status === "duplicate") return "Duplicate";
  return "Invalid";
}

function getBulkPreviewPrimaryValue(type, row) {
  if (type === "adminAccounts" || type === "unitAccounts") {
    return row.email || row.fullName || "Blank row";
  }

  if (type === "healthcareFacilities") {
    return row.facilityName || "Unnamed facility";
  }

  if (type === "evacuationCenters") {
    return row.centerName || "Unnamed evacuation center";
  }

  return "Import row";
}

function renderBulkImportPreview(type) {
  const preview = state.bulkImportPreviews[type];

  if (!preview) {
    return "";
  }

  const rows = preview.items.slice(0, 12).map((item) => `
    <tr>
      <td>${escapeHtml(item.rowNumber)}</td>
      <td><span class="pill ${getBulkPreviewStatusClass(item.status)}">${escapeHtml(getBulkPreviewStatusLabel(item.status))}</span></td>
      <td><strong>${escapeHtml(getBulkPreviewPrimaryValue(type, item.row))}</strong></td>
      <td>${escapeHtml(item.reasons.join(" ") || "Ready to import.")}</td>
    </tr>
  `).join("");
  const hiddenCount = Math.max(preview.items.length - 12, 0);
  const failedCount = preview.failedRows.length;

  return `
    <div class="bulk-preview-card">
      <div class="bulk-preview-header">
        <div>
          <h4>${escapeHtml(preview.fileName || "Import preview")}</h4>
          <p>
            ${preview.validRows.length} valid, ${preview.duplicateRows.length} duplicate, ${preview.invalidRows.length} invalid.
            ${preview.imported && preview.importSummary ? escapeHtml(renderBulkImportSummary(preview.importSummary)) : ""}
          </p>
        </div>
        <div class="bulk-preview-actions">
          ${
            failedCount
              ? `<button class="ghost-button mini" type="button" data-download-bulk-failed="${escapeHtml(type)}">Download correction CSV</button>`
              : ""
          }
          <button class="ghost-button mini" type="button" data-cancel-bulk-preview="${escapeHtml(type)}">Cancel</button>
          ${
            preview.imported
              ? ""
              : `<button class="primary-button mini" type="button" data-confirm-bulk-import="${escapeHtml(type)}" ${preview.validRows.length ? "" : "disabled"}>
                  Import ${escapeHtml(String(preview.validRows.length))} valid row${preview.validRows.length === 1 ? "" : "s"}
                </button>`
          }
        </div>
      </div>
      <div class="table-wrap">
        <table class="bulk-preview-table">
          <thead>
            <tr>
              <th>Row</th>
              <th>Status</th>
              <th>Record</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            ${rows}
            ${
              hiddenCount
                ? `<tr><td colspan="4"><div class="empty-state">${escapeHtml(String(hiddenCount))} more rows hidden from preview. Download the correction file for all blocked rows.</div></td></tr>`
                : ""
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function downloadBulkImportCorrectionFile(type) {
  const config = bulkImportConfigs[type];
  const preview = state.bulkImportPreviews[type];

  if (!config || !preview || preview.failedRows.length === 0) {
    return;
  }

  const csv = [
    [...config.headers, "rowNumber", "status", "reason"].map(csvEscape).join(","),
    ...preview.failedRows.map((item) =>
      [
        ...config.headers.map((header) => item.row[header] ?? ""),
        item.rowNumber,
        getBulkPreviewStatusLabel(item.status),
        item.reasons.join(" "),
      ].map(csvEscape).join(","),
    ),
  ].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = downloadUrl;
  link.download = sanitizeFileName(`${type}-corrections.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(downloadUrl);
}

function downloadCsvTemplate(type) {
  const config = bulkImportConfigs[type];
  if (!config) return;

  const csv = [
    config.headers.map(csvEscape).join(","),
    ...config.sampleRows.map((row) => row.map(csvEscape).join(",")),
  ].join("\r\n");
  const blob = new Blob([csv], {
    type: "text/csv;charset=utf-8",
  });
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = downloadUrl;
  link.download = config.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(downloadUrl);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (quoted) {
      if (char === '"' && next === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(value);
      value = "";
    } else if (char === "\n") {
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else if (char !== "\r") {
      value += char;
    }
  }

  row.push(value);
  rows.push(row);

  const headers = (rows.shift() || []).map((header) =>
    String(header).trim(),
  );

  return rows
    .filter((item) =>
      item.some((cell) => String(cell ?? "").trim().length > 0),
    )
    .map((item) =>
      Object.fromEntries(
        headers.map((header, index) => [
          header,
          item[index] ?? "",
        ]),
      ),
    );
}

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const bulkHeaderAliases = {
  fullname: "fullName",
  name: "fullName",
  usercode: "userCode",
  accountcode: "userCode",
  email: "email",
  password: "password",
  temporarypassword: "password",
  role: "role",
  phonenumber: "phoneNumber",
  contactnumber: "contactNumber",
  assignedmunicipality: "assignedMunicipality",
  assignedbarangay: "assignedBarangay",
  officeorganization: "officeOrganization",
  office: "officeOrganization",
  organization: "officeOrganization",
  facilityname: "facilityName",
  facilitylevel: "facilityLevel",
  level: "facilityLevel",
  address: "address",
  barangay: "barangay",
  municipality: "municipality",
  province: "province",
  contactperson: "contactPerson",
  latitude: "latitude",
  longitude: "longitude",
  incidentid: "incidentId",
  incidentcode: "incidentCode",
  incidentname: "incidentName",
  centername: "centerName",
  evacuationcenter: "centerName",
  evacuationcentername: "centerName",
  capacity: "capacity",
};

function normalizeBulkRows(rows) {
  return rows.map((row) => {
    const normalized = {};

    for (const [key, rawValue] of Object.entries(row)) {
      const mappedKey = bulkHeaderAliases[normalizeHeader(key)];

      if (!mappedKey) {
        continue;
      }

      const value =
        rawValue === null || rawValue === undefined
          ? ""
          : String(rawValue).trim();

      if (mappedKey === "role") {
        const normalizedRole = value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_|_$/g, "");

        if (
          normalizedRole.includes("healthcare") ||
          normalizedRole.includes("hcfd") ||
          normalizedRole.includes("documenter")
        ) {
          normalized[mappedKey] = "documenter";
        } else if (
          normalizedRole.includes("advanced_medical") ||
          normalizedRole.includes("stabilization") ||
          normalizedRole === "sa_responder" ||
          normalizedRole === "amp_responder"
        ) {
          normalized[mappedKey] = "sa_responder";
        } else if (
          normalizedRole.includes("field") ||
          normalizedRole === "fr" ||
          normalizedRole === "field_responder"
        ) {
          normalized[mappedKey] = "field_responder";
        } else if (normalizedRole.includes("responder")) {
          normalized[mappedKey] = "field_responder";
        } else if (normalizedRole === "super_admin") {
          normalized[mappedKey] = "super_admin";
        } else if (
          normalizedRole === "admin" ||
          normalizedRole === "administrator"
        ) {
          normalized[mappedKey] = "administrator";
        } else {
          normalized[mappedKey] = value;
        }
      } else if (mappedKey === "facilityLevel") {
        normalized[mappedKey] = value
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_|_$/g, "");
      } else if (["capacity"].includes(mappedKey)) {
        normalized[mappedKey] = value ? Number(value) : undefined;
      } else if (["latitude", "longitude"].includes(mappedKey)) {
        normalized[mappedKey] = value ? Number(value) : undefined;
      } else {
        normalized[mappedKey] = value;
      }
    }

    return normalized;
  });
}

async function loadSheetJs() {
  if (window.XLSX) {
    return window.XLSX;
  }

  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
    script.onload = resolve;
    script.onerror = () =>
      reject(new Error("Unable to load Excel parser."));
    document.head.appendChild(script);
  });

  return window.XLSX;
}

async function parseBulkImportFile(file) {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (extension === "csv") {
    return normalizeBulkRows(parseCsv(await file.text()));
  }

  const XLSX = await loadSheetJs();
  const workbook = XLSX.read(await file.arrayBuffer(), {
    type: "array",
  });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(firstSheet, {
    defval: "",
  });

  return normalizeBulkRows(rows);
}

function renderBulkImportSummary(data) {
  const results = data?.results || [];
  const failed = results
    .filter((result) => !result.success && !result.skipped)
    .slice(0, 5)
    .map((result) => `Row ${result.rowNumber}: ${result.message}`)
    .join(" | ");

  return [
    `Created: ${data?.created ?? 0}`,
    `Skipped: ${data?.skipped ?? 0}`,
    `Failed: ${data?.failed ?? 0}`,
    failed,
  ]
    .filter(Boolean)
    .join(". ");
}

function bulkImportTypeLabel(type) {
  const labels = {
    adminAccounts: "admin accounts",
    unitAccounts: "FR, AMP, and HCFD accounts",
    healthcareFacilities: "healthcare facilities",
    evacuationCenters: "evacuation centers",
  };

  return labels[type] || "records";
}

function bulkImportSuccessMessage(type, data) {
  const created = Number(data?.created ?? 0);
  const skipped = Number(data?.skipped ?? 0);
  const failed = Number(data?.failed ?? 0);
  const total = data?.results?.length ?? created + skipped + failed;

  return [
    `The ${bulkImportTypeLabel(type)} upload has finished.`,
    `Rows processed: ${total}.`,
    `Created: ${created}.`,
    `Skipped: ${skipped}.`,
    `Failed: ${failed}.`,
  ].join(" ");
}

function getBulkImportCompletionMessageType(data, preview) {
  const created = Number(data?.created ?? 0);
  const skipped = Number(data?.skipped ?? 0);
  const failed = Number(data?.failed ?? 0);
  const previewIssues = Number(preview?.failedRows?.length ?? 0);

  if (created > 0 && (skipped > 0 || failed > 0 || previewIssues > 0)) {
    return "warning";
  }

  if (created === 0 && (skipped > 0 || failed > 0 || previewIssues > 0)) {
    return "warning";
  }

  return "success";
}

function bindBulkImportActions() {
  document.querySelectorAll("[data-download-template]").forEach((button) => {
    if (button.dataset.templateBound === "true") return;
    button.dataset.templateBound = "true";

    button.addEventListener("click", () => {
      downloadCsvTemplate(button.dataset.downloadTemplate);
    });
  });

  document.querySelectorAll("[data-cancel-bulk-preview]").forEach((button) => {
    if (button.dataset.cancelBound === "true") return;
    button.dataset.cancelBound = "true";

    button.addEventListener("click", () => {
      const type = button.dataset.cancelBulkPreview;
      const config = bulkImportConfigs[type];

      if (!config) return;

      delete state.bulkImportPreviews[type];
      renderCurrentView();
      bindView();
      setMessage(config.messageId, "Bulk import cancelled.", "success");
    });
  });

  document.querySelectorAll("[data-download-bulk-failed]").forEach((button) => {
    if (button.dataset.failedBound === "true") return;
    button.dataset.failedBound = "true";

    button.addEventListener("click", () => {
      downloadBulkImportCorrectionFile(button.dataset.downloadBulkFailed);
    });
  });

  document.querySelectorAll("[data-confirm-bulk-import]").forEach((button) => {
    if (button.dataset.confirmBound === "true") return;
    button.dataset.confirmBound = "true";

    button.addEventListener("click", async () => {
      const type = button.dataset.confirmBulkImport;
      const config = bulkImportConfigs[type];
      const preview = state.bulkImportPreviews[type];

      if (!config || !preview || preview.validRows.length === 0) {
        return;
      }

      const confirmed = await showDashboardConfirm({
        title: "Import valid rows?",
        message: `This will save ${preview.validRows.length} valid row${preview.validRows.length === 1 ? "" : "s"}. Duplicate and invalid rows will not be saved.`,
        confirmLabel: "Import rows",
        cancelLabel: "Review again",
      });

      if (!confirmed) {
        return;
      }

      try {
        button.disabled = true;
        button.textContent = "Importing...";
        setMessage(config.messageId, `Importing ${preview.validRows.length} valid rows...`);

        const response = await apiRequest(config.endpoint, {
          method: "POST",
          body: JSON.stringify({
            rows: preview.validRows.map((item) => item.row),
          }),
        });
        const apiResults = response.data?.results || [];
        const apiFailedRows = apiResults
          .filter((result) => !result.success)
          .map((result, index) => {
            const validIndex = Math.max(Number(result.rowNumber || index + 2) - 2, 0);
            const validItem = preview.validRows[validIndex] || preview.validRows[index];

            return {
              ...(validItem || {
                rowNumber: result.rowNumber || index + 2,
                row: {},
              }),
              status: result.skipped ? "duplicate" : "invalid",
              reasons: [result.message || "Import failed."],
            };
          });

        state.bulkImportPreviews[type] = {
          ...preview,
          imported: true,
          importSummary: response.data,
          failedRows: [
            ...preview.failedRows,
            ...apiFailedRows,
          ],
        };

        await loadSharedData();
        renderCurrentView();
        bindView();
        setMessage(
          config.messageId,
          renderBulkImportSummary(response.data),
          getBulkImportCompletionMessageType(
            response.data,
            state.bulkImportPreviews[type],
          ),
        );
        showDashboardToast(
          getBulkImportCompletionMessageType(
            response.data,
            state.bulkImportPreviews[type],
          ) === "warning"
            ? "Bulk upload completed with warnings."
            : "Bulk upload completed.",
          "success",
        );
        await showDashboardNotice({
          eyebrow: "Bulk Upload",
          title: "Successful upload",
          message: bulkImportSuccessMessage(type, response.data),
          confirmLabel: "Done",
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to import file.";

        setMessage(config.messageId, message, "error");
        button.disabled = false;
        button.textContent = `Import ${preview.validRows.length} valid row${preview.validRows.length === 1 ? "" : "s"}`;
      }
    });
  });

  document.querySelectorAll("[data-bulk-import]").forEach((input) => {
    if (input.dataset.importBound === "true") return;
    input.dataset.importBound = "true";

    input.addEventListener("change", async () => {
      const type = input.dataset.bulkImport;
      const config = bulkImportConfigs[type];
      const file = input.files?.[0];

      if (!config || !file) {
        return;
      }

      setMessage(config.messageId, "Reading import file...");

      try {
        const rows = await parseBulkImportFile(file);

        if (rows.length === 0) {
          throw new Error("The selected file has no import rows.");
        }

        state.bulkImportPreviews[type] = await buildBulkImportPreview(
          type,
          rows,
          file.name,
        );
        renderCurrentView();
        bindView();
        setMessage(
          config.messageId,
          `Preview ready. ${state.bulkImportPreviews[type].validRows.length} row${state.bulkImportPreviews[type].validRows.length === 1 ? "" : "s"} can be imported.`,
          state.bulkImportPreviews[type].failedRows.length
            ? "error"
            : "success",
        );
      } catch (error) {
        setMessage(
          config.messageId,
          error instanceof Error
            ? error.message
            : "Unable to import file.",
          "error",
        );
      } finally {
        input.value = "";
      }
    });
  });
}

function renderRegistrationShell() {
  return `
    <section class="panel">
      <h2>Account registration</h2>
      <p class="panel-subtitle">Create command accounts with Supabase Auth login and a matching SCRIBER user profile.</p>
      <form id="registerAdminForm" class="form-grid" style="margin-top:14px">
        <div class="form-grid two">
          <label class="field"><span>Full name</span><input name="fullName" required placeholder="Account holder full name" /></label>
          <label class="field"><span>Email</span><input name="email" type="email" required placeholder="user@example.com" /></label>
          ${renderPasswordField({
            label: "Temporary password",
            required: true,
          })}
          <label class="field"><span>Role</span><select name="role"><option value="administrator">Administrator</option><option value="super_admin">Super Admin</option></select></label>
          <label class="field"><span>Phone number</span><input name="phoneNumber" /></label>
          <label class="field">
            <span>Office / organization</span>
            <input
              name="officeOrganization"
              list="adminOfficeExamples"
              placeholder="CDRRMO - City of Manila; BDRRMO - Brgy. San Isidro"
            />
          </label>
          <label class="field"><span>Assigned municipality</span><input name="assignedMunicipality" placeholder="Municipality or city address of the office" /></label>
        </div>
        <datalist id="adminOfficeExamples">
          <option value="CDRRMO - City of Manila"></option>
          <option value="BDRRMO - Brgy. San Isidro"></option>
          <option value="MDRRMO - Municipality of"></option>
          <option value="Other - Please specify"></option>
        </datalist>
        <label class="field"><span>Assigned barangay / area</span><input name="assignedBarangay" placeholder="Optional barangay or coverage area" /></label>
        <div class="button-row">
          <button class="primary-button" type="submit">Create account</button>
          <button class="ghost-button" type="button" data-save-draft="account">Save draft</button>
          <button class="ghost-button" type="button" data-view-link="drafts">Open drafts</button>
        </div>
        <div id="registrationMessage" class="status-message" hidden></div>
      </form>
      ${renderBulkImportPanel(
        "adminAccounts",
        "Upload Super Admin / Admin Accounts",
        "Upload a CSV or Excel file to create administrator or super admin accounts in one batch.",
      )}
    </section>
  `;
}

function bindRegisterAdminForm() {
  const form = qs("#registerAdminForm");
  if (!form) return;

  applyPendingDraftToForm(form, "account", "registrationMessage");

  qs('[data-save-draft="account"]')?.addEventListener("click", async () => {
    try {
      await saveFormDraft({
        form,
        formType: "account",
        payload: getAccountDraftPayload(form),
        messageId: "registrationMessage",
      });
      clearFormAfterDraftSave(form);
      setMessage(
        "registrationMessage",
        "Draft saved. Temporary passwords are not stored in drafts.",
        "success",
      );
      await showDashboardNotice({
        eyebrow: "Draft saved",
        title: "Saved as draft",
        message:
          "This account form was saved in Drafts. The form has been cleared so you can start a new entry.",
        confirmLabel: "Done",
      });
    } catch (error) {
      setMessage("registrationMessage", getErrorMessage(error), "error");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("registrationMessage", "Creating account...");

    try {
      await apiRequest("/auth/register-admin", {
        method: "POST",
        body: JSON.stringify({
          fullName: formValue(form, "fullName"),
          email: formValue(form, "email"),
          password: form.elements.password.value,
          role: formValue(form, "role"),
          phoneNumber: formValue(form, "phoneNumber"),
          officeOrganization: formValue(form, "officeOrganization"),
          assignedMunicipality: formValue(form, "assignedMunicipality"),
          assignedBarangay: formValue(form, "assignedBarangay"),
        }),
      });

      await deleteSubmittedFormDraft(form);
      form.reset();
      setMessage("registrationMessage", "Account created. The user can now log in with the temporary password.", "success");
    } catch (error) {
      setMessage("registrationMessage", error.message, "error");
    }
  });
}

function renderAdminUnitRegistration() {
  return `
    <section class="panel">
      <h2>Create account within admin unit scope</h2>
      <p class="panel-subtitle">Create Field Responder, Advanced Medical Responder, and HCFD accounts tied to this admin unit.</p>
    </section>
    <section class="panel" style="margin-top:16px">
      <form id="unitUserForm" class="form-grid">
        <div class="form-grid two">
          <label class="field"><span>Full name</span><input name="fullName" required placeholder="Responder full name" /></label>
          <label class="field"><span>User code</span><input name="userCode" required pattern="[A-Za-z]+" maxlength="32" title="Letters only" placeholder="Example: FR" /></label>
          <label class="field"><span>Email</span><input name="email" type="email" required placeholder="responder@example.com" /></label>
          ${renderPasswordField({
            label: "Temporary password",
            required: true,
          })}
          <label class="field">
            <span>Account role</span>
            <select name="role">
              ${unitAccountRoles
                .map(
                  (role) =>
                    `<option value="${escapeHtml(role)}">${escapeHtml(roleLabel(role))}</option>`,
                )
                .join("")}
            </select>
          </label>
          <label class="field"><span>Assigned municipality</span><input name="assignedMunicipality" value="${escapeHtml(state.user.assigned_municipality || "")}" placeholder="Current admin unit" /></label>
          <label class="field"><span>Assigned barangay</span><input name="assignedBarangay" value="${escapeHtml(state.user.assigned_barangay || "")}" /></label>
          <label class="field"><span>Phone number</span><input name="phoneNumber" /></label>
        </div>
        <div class="button-row">
          <button class="primary-button" type="submit">Create unit user</button>
          <button class="ghost-button" type="button" data-save-draft="account">Save draft</button>
          <button class="ghost-button" type="button" data-view-link="drafts">Open drafts</button>
        </div>
        <div id="unitUserMessage" class="status-message" hidden></div>
      </form>
      ${renderBulkImportPanel(
        "unitAccounts",
        "Upload Responder/Documenter Accounts",
        "Upload a CSV or Excel file to create multiple FR, AMP, and HCFD accounts.",
      )}
      <div style="margin-top:12px">
        <button
          class="ghost-button mini"
          type="button"
          data-export-download="/exports/responders-documenters.csv"
          data-export-file="scriber-responders-documenters.csv"
        >
          Export FR/AMP/HCFD CSV
        </button>
      </div>
    </section>
    <div style="margin-top:16px">${renderAdminAccountList()}</div>
  `;
}

function renderAdminAccountList() {
  const accounts = sortAccountsForList(
    filterAccountsByRole(filterLegacyAccounts(state.unitUsers)),
  );

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Accounts created by this admin</h2>
          <p class="panel-subtitle">FR, AMP, MID, HCFD, and Responsible Officer accounts created by this admin.</p>
        </div>
      </div>
      ${renderAccountListControls({ includeRoleFilter: true })}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Account status</th>
              <th>Online</th>
              <th>Date created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              accounts
                .map((user) => {
                  const online = isRecentlyOnline(user);

                  return `
                    <tr>
                      <td><strong>${escapeHtml(user.full_name)}</strong><br><span class="panel-subtitle">${escapeHtml(user.email)}</span></td>
                      <td>${escapeHtml(roleLabel(user.role))}</td>
                      <td><span class="pill ${user.is_active ? "green" : "red"}">${user.is_active ? "Active" : "Inactive"}</span></td>
                      <td><span class="pill ${online ? "green" : ""}">${online ? "Online" : "Offline"}</span><br><span class="panel-subtitle">${user.last_seen_at ? `Last seen ${formatDate(user.last_seen_at)}` : "No login recorded"}</span></td>
                      <td>${formatDate(user.created_at)}</td>
                      <td><button class="ghost-button mini" type="button" data-edit-account="${escapeHtml(user.id)}">Edit account</button></td>
                    </tr>
                  `;
                })
                .join("") || `<tr><td colspan="6"><div class="empty-state">No current unit accounts created yet.</div></td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div id="accountMessage" class="status-message" hidden></div>
    </section>
  `;
}

function renderSuperAdminAccountRecords() {
  const accounts = sortAccountsForList(
    filterLegacyAccounts(filterAccountsForSuperAdmin(state.adminAccounts)),
  );

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>All accounts</h2>
          <p class="panel-subtitle">System account records across all admin groups. Create new command accounts from Account Registration.</p>
        </div>
        <button
          class="ghost-button mini"
          type="button"
          data-export-download="/exports/responders-documenters.csv"
          data-export-file="scriber-responders-documenters.csv"
        >
          Export FR/AMP/HCFD CSV
        </button>
      </div>
      ${renderAccountListControls({ includeAdminFilter: true })}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Admin group</th>
              <th>Account status</th>
              <th>Online</th>
              <th>Date created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              accounts
                .map((user) => {
                  const online = isRecentlyOnline(user);
                  const canEditHere = editableUnitAccountRoles.includes(user.role);
                  const canEditAdmin = editableAdminAccountRoles.includes(user.role);
                  const adminGroup = canEditHere
                    ? adminScopeLabel(user.created_by)
                    : "Command account";

                  return `
                    <tr>
                      <td><strong>${escapeHtml(user.full_name || "Unnamed account")}</strong><br><span class="panel-subtitle">${escapeHtml(user.email || "No email")}</span></td>
                      <td>${escapeHtml(roleLabel(user.role))}</td>
                      <td>${escapeHtml(adminGroup)}</td>
                      <td><span class="pill ${user.is_active ? "green" : "red"}">${user.is_active ? "Active" : "Inactive"}</span></td>
                      <td><span class="pill ${online ? "green" : ""}">${online ? "Online" : "Offline"}</span><br><span class="panel-subtitle">${user.last_seen_at ? `Last seen ${formatDate(user.last_seen_at)}` : "No login recorded"}</span></td>
                      <td>${formatDate(user.created_at)}</td>
                      <td>${canEditHere || canEditAdmin ? `<button class="ghost-button mini" type="button" data-edit-account="${escapeHtml(user.id)}">Edit account</button>` : `<span class="panel-subtitle">Managed in registration</span>`}</td>
                    </tr>
                  `;
                })
                .join("") || `<tr><td colspan="7"><div class="empty-state">No accounts found.</div></td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div id="accountMessage" class="status-message" hidden></div>
    </section>
  `;
}

function bindRegisterUnitUserForm() {
  const form = qs("#unitUserForm");
  if (!form) return;

  applyPendingDraftToForm(form, "account", "unitUserMessage");

  qs('[data-save-draft="account"]')?.addEventListener("click", async () => {
    try {
      await saveFormDraft({
        form,
        formType: "account",
        payload: getAccountDraftPayload(form),
        messageId: "unitUserMessage",
      });
      clearFormAfterDraftSave(form);
      setMessage(
        "unitUserMessage",
        "Draft saved. Temporary passwords are not stored in drafts.",
        "success",
      );
      await showDashboardNotice({
        eyebrow: "Draft saved",
        title: "Saved as draft",
        message:
          "This account form was saved in Drafts. The form has been cleared so you can start a new entry.",
        confirmLabel: "Done",
      });
    } catch (error) {
      setMessage("unitUserMessage", getErrorMessage(error), "error");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("unitUserMessage", "Creating unit user...");

    try {
      await apiRequest("/auth/register-unit-user", {
        method: "POST",
        body: JSON.stringify({
          fullName: formValue(form, "fullName"),
          userCode: formValue(form, "userCode"),
          email: formValue(form, "email"),
          password: form.elements.password.value,
          role: formValue(form, "role"),
          phoneNumber: formValue(form, "phoneNumber"),
          assignedMunicipality: formValue(form, "assignedMunicipality"),
          assignedBarangay: formValue(form, "assignedBarangay"),
        }),
      });

      const municipality = formValue(form, "assignedMunicipality");
      const barangay = formValue(form, "assignedBarangay");

      await deleteSubmittedFormDraft(form);
      form.reset();
      form.elements.assignedMunicipality.value = municipality;
      form.elements.assignedBarangay.value = barangay;
      await loadSharedData();
      renderCurrentView();
      bindView();
      setMessage(
        "unitUserMessage",
        "Unit user created. They can now log in using the temporary password.",
        "success",
      );
    } catch (error) {
      setMessage("unitUserMessage", getErrorMessage(error), "error");
    }
  });
}

function renderAccountEditModal(user) {
  const isCommandAdmin = editableAdminAccountRoles.includes(user.role);
  const isResponsibleOfficer = user.role === "responsible_officer";
  const roleOptions = isCommandAdmin
    ? [["administrator", "Administrator"]]
    : isResponsibleOfficer
      ? [["responsible_officer", "Responsible Officer"]]
    : editableUnitAccountRoles.map((role) => [role, roleLabel(role)]);
  const endpointType = isCommandAdmin ? "admin" : "unit";

  return `
    <div class="modal-backdrop" data-close-modal>
      <section class="record-modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="accountModalTitle">
        <form id="accountEditForm" data-account-edit-type="${endpointType}">
          <div class="modal-header">
            <div>
              <span class="eyebrow">Account Management</span>
              <h2 id="accountModalTitle">Edit account</h2>
              <p>${escapeHtml(user.full_name)} - ${escapeHtml(user.email)}</p>
            </div>
            <button class="icon-button" type="button" data-close-modal aria-label="Close account editor">&times;</button>
          </div>

          <div class="modal-body">
            <div class="form-grid two">
              <label class="field"><span>Full name</span><input name="fullName" required value="${escapeHtml(user.full_name || "")}" /></label>
              <label class="field"><span>Email</span><input name="email" type="email" required value="${escapeHtml(user.email || "")}" /></label>
              <label class="field">
                <span>Role</span>
                <select name="role">
                  ${roleOptions
                    .map(
                      ([role, label]) =>
                        `<option value="${escapeHtml(role)}" ${user.role === role || (user.role === "admin" && role === "administrator") ? "selected" : ""}>${escapeHtml(label)}</option>`,
                    )
                    .join("")}
                </select>
              </label>
              <label class="field">
                <span>Account status</span>
                <select name="isActive">
                  <option value="true" ${user.is_active ? "selected" : ""}>Active</option>
                  <option value="false" ${!user.is_active ? "selected" : ""}>Inactive</option>
                </select>
              </label>
              ${isResponsibleOfficer ? "" : `<label class="field"><span>Phone number</span><input name="phoneNumber" value="${escapeHtml(user.phone_number || "")}" /></label>`}
              <label class="field"><span>New password</span><input name="password" type="password" minlength="6" placeholder="Leave blank to keep current password" /></label>
              ${
                isCommandAdmin
                  ? `<label class="field"><span>Office / organization</span><input name="officeOrganization" value="${escapeHtml(user.office_organization || "")}" placeholder="CDRRMO - City of Manila; BDRRMO - Brgy. San Isidro" /></label>`
                  : ""
              }
              ${isResponsibleOfficer ? "" : `<label class="field"><span>Assigned municipality</span><input name="assignedMunicipality" value="${escapeHtml(user.assigned_municipality || "")}" /></label>
              <label class="field"><span>${isCommandAdmin ? "Assigned barangay / area" : "Assigned barangay"}</span><input name="assignedBarangay" value="${escapeHtml(user.assigned_barangay || "")}" /></label>`}
            </div>
            <div class="account-status-strip">
              <span class="pill ${user.is_active ? "green" : "red"}">${user.is_active ? "Active" : "Inactive"}</span>
              <span class="pill ${isRecentlyOnline(user) ? "green" : ""}">${isRecentlyOnline(user) ? "Online" : "Offline"}</span>
              <span>Created ${formatDate(user.created_at)}</span>
              <span>${user.last_seen_at ? `Last seen ${formatDate(user.last_seen_at)}` : "No login recorded"}</span>
            </div>
            <div id="accountEditMessage" class="status-message" hidden></div>
          </div>

          <div class="modal-footer">
            <button class="danger-button" type="button" data-delete-account="${escapeHtml(user.id)}">Delete account</button>
            <div class="modal-footer-spacer"></div>
            <button class="ghost-button" type="button" data-close-modal>Cancel</button>
            <button class="primary-button" type="submit">Save account</button>
          </div>
        </form>
      </section>
    </div>
  `;
}

function openAccountEditModal(userId) {
  const user =
    state.unitUsers.find((item) => item.id === userId) ||
    state.adminAccounts.find((item) => item.id === userId);

  if (!user) {
    setMessage("accountMessage", "Account could not be found.", "error");
    return;
  }

  closeRecordModal();
  document.body.insertAdjacentHTML("beforeend", renderAccountEditModal(user));

  document.querySelectorAll("[data-close-modal]").forEach((element) => {
    element.addEventListener("click", (event) => {
      if (event.target === element || element.matches("button")) {
        closeRecordModal();
      }
    });
  });

  bindAccountEditForm(user.id);
  bindAccountDeleteAction(user.id);
}

function bindAccountActions() {
  document.querySelectorAll("[data-edit-account]").forEach((button) => {
    if (button.dataset.editBound === "true") return;
    button.dataset.editBound = "true";

    button.addEventListener("click", () => {
      openAccountEditModal(button.dataset.editAccount);
    });
  });
}

function bindAccountListControls() {
  const sortControl = qs("[data-account-sort]");
  const adminFilterControl = qs("[data-account-admin-filter]");
  const roleFilterControl = qs("[data-account-role-filter]");

  sortControl?.addEventListener("change", () => {
    state.accountSortOrder = sortControl.value;
    renderCurrentView();
    bindView();
  });

  adminFilterControl?.addEventListener("change", () => {
    state.accountAdminFilter = adminFilterControl.value;
    renderCurrentView();
    bindView();
  });

  roleFilterControl?.addEventListener("change", () => {
    state.accountRoleFilter = roleFilterControl.value;
    renderCurrentView();
    bindView();
  });
}

function getAccountsSignature(accounts) {
  return (accounts || [])
    .map(
      (account) =>
        [
          account.id,
          account.full_name,
          account.email,
          account.role,
          account.created_by,
          account.is_active,
          account.last_seen_at,
          account.created_at,
        ].join(":"),
    )
    .join("|");
}

async function refreshAccountsLive() {
  if (
    state.activeView !== "users" ||
    !state.accessToken ||
    accountsLiveRefreshInFlight ||
    qs("#accountEditForm")
  ) {
    return;
  }

  accountsLiveRefreshInFlight = true;

  try {
    const previousAccounts = isSuperAdmin()
      ? state.adminAccounts
      : state.unitUsers;
    const previousSignature = getAccountsSignature(previousAccounts);

    await loadSharedData();

    const nextAccounts = isSuperAdmin()
      ? state.adminAccounts
      : state.unitUsers;

    if (getAccountsSignature(nextAccounts) !== previousSignature) {
      renderCurrentView();
      bindView();
    }
  } catch (error) {
    console.error("[DCMS Accounts] Unable to refresh accounts:", error);
  } finally {
    accountsLiveRefreshInFlight = false;
  }
}

function syncAccountsLiveRefresh() {
  window.clearInterval(accountsLiveRefreshTimer);
  accountsLiveRefreshTimer = null;

  if (state.activeView !== "users" || !state.accessToken) {
    return;
  }

  accountsLiveRefreshTimer = window.setInterval(() => {
    void refreshAccountsLive();
  }, 5000);
}

function bindAccountEditForm(userId) {
  const form = qs("#accountEditForm");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("accountEditMessage", "Saving account...");

    const password = form.elements.password.value;
    const endpoint =
      form.dataset.accountEditType === "admin"
        ? `/auth/admin-accounts/${encodeURIComponent(userId)}`
        : `/auth/unit-users/${encodeURIComponent(userId)}`;

    try {
      await apiRequest(endpoint, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: formValue(form, "fullName"),
          email: formValue(form, "email"),
          role: formValue(form, "role"),
          isActive: formValue(form, "isActive") === "true",
          phoneNumber: formValue(form, "phoneNumber"),
          officeOrganization: formValue(form, "officeOrganization"),
          assignedMunicipality: formValue(form, "assignedMunicipality"),
          assignedBarangay: formValue(form, "assignedBarangay"),
          ...(password ? { password } : {}),
        }),
      });

      await loadSharedData();
      closeRecordModal();
      renderCurrentView();
      bindView();
      setMessage("accountMessage", "Account updated successfully.", "success");
    } catch (error) {
      setMessage("accountEditMessage", error.message, "error");
    }
  });
}

function bindAccountDeleteAction(userId) {
  const button = document.querySelector("[data-delete-account]");
  if (!button) return;

  button.addEventListener("click", async () => {
    const user = state.unitUsers.find((item) => item.id === userId);
    const label = user ? `${user.full_name} (${user.email})` : "this account";
    const confirmed = await showDashboardConfirm({
      title: "Delete account?",
      message: `Delete ${label}? This removes their login access. If records already reference this profile, it will be kept as inactive for history.`,
      confirmLabel: "Delete account",
      cancelLabel: "Keep account",
      danger: true,
    });

    if (!confirmed) return;

    setMessage("accountEditMessage", "Deleting account...");
    button.disabled = true;

    try {
      const response = await apiRequest(`/auth/unit-users/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      });

      await loadSharedData();
      closeRecordModal();
      renderCurrentView();
      bindView();
      setMessage(
        "accountMessage",
        response.message || "Account deleted successfully.",
        "success",
      );
      showDashboardToast(
        response.message || "Account deleted successfully.",
        "success",
      );
    } catch (error) {
      button.disabled = false;
      const message =
        error instanceof Error
          ? error.message
          : "Unable to delete account.";
      setMessage("accountEditMessage", message, "error");
      showDashboardToast(message, "error");
    }
  });
}

function renderAdminCasualtyRecords(compact = false) {
  const byIncident = new Map();
  const filteredCasualties = filterCasualtyRecordsForTable(state.casualties);
  const focusedIncident =
    state.casualtyRecordIncidentFocus &&
    state.casualtyRecordIncidentFocus !== "all"
      ? getIncidentById(state.casualtyRecordIncidentFocus)
      : null;

  for (const item of filteredCasualties) {
    const incidentId =
      item.incident?.id || "unknown-incident";

    const incidentName =
      item.incident?.incident_name || "Unknown incident";

    const current = byIncident.get(incidentId) || {
      incidentId,
      incidentName,
      total: 0,
      pending: 0,
      verified: 0,
      latestReportedAt: 0,
      records: [],
    };

    current.total += 1;
    current.records.push(item);
    current.latestReportedAt = Math.max(
      current.latestReportedAt,
      casualtyRecordTimestamp(item),
    );

    if (item.verification_status === "verified") {
      current.verified += 1;
    } else {
      current.pending += 1;
    }

    byIncident.set(incidentId, current);
  }

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Victim Records</h2>
          <p class="panel-subtitle">
            ${
              focusedIncident
                ? `Showing victim records for ${escapeHtml(focusedIncident.incident_name)}.`
                : "Select an incident to view victim records submitted for that incident."
            }
          </p>
        </div>
        ${
          focusedIncident
            ? `<button class="ghost-button mini" type="button" data-clear-records-incident-focus>Show all incidents</button>`
            : ""
        }
      </div>

      ${compact ? "" : renderCasualtyRecordFilters(filteredCasualties.length, state.casualties.length)}

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Incident</th>
              <th>Total</th>
              <th>Pending</th>
              <th>Verified</th>
            </tr>
          </thead>

          <tbody>
            ${
              Array.from(byIncident.values())
                .sort(
                  (first, second) => {
                    const timestampDifference =
                      state.casualtyRecordSortOrder === "asc"
                        ? first.latestReportedAt - second.latestReportedAt
                        : second.latestReportedAt - first.latestReportedAt;

                    return (
                      timestampDifference ||
                      compareText(first.incidentName, second.incidentName)
                    );
                  },
                )
                .map((group) => {
                  const incidentKey = escapeHtml(
                    group.incidentId,
                  );

                  return `
                    <tr>
                      <td>
                        <button
                          class="record-link records-incident-button"
                          type="button"
                          data-records-incident="${incidentKey}"
                          aria-expanded="false"
                        >
                          <span
                            data-records-incident-arrow="${incidentKey}"
                          >
                            ▶
                          </span>

                          ${escapeHtml(group.incidentName)}
                        </button>
                      </td>

                      <td>${group.total}</td>

                      <td>
                        <span class="pill orange">
                          ${group.pending}
                        </span>
                      </td>

                      <td>
                        <span class="pill green">
                          ${group.verified}
                        </span>
                      </td>
                    </tr>

                    ${
                      compact
                        ? ""
                        : `
                          <tr
                            data-records-incident-details="${incidentKey}"
                            hidden
                          >
                            <td colspan="4">
                              <div class="incident-casualty-list">
                                <div class="incident-casualty-list-header">
                                  <div>
                                    <strong>
                                      ${escapeHtml(group.incidentName)}
                                    </strong>

                                    <span class="panel-subtitle">
                                      ${group.total} victim record${
                                            group.total === 1 ? "" : "s"
                                          }
                                    </span>
                                  </div>
                                </div>

                                <div class="table-wrap">
                                  <table>
                                    <thead>
                                      <tr>
                                        <th>Victim</th>
                                        <th>Victim Code / ID Number</th>
                                        <th>Status</th>
                                        <th>Verification</th>
                                        <th>Encoded By</th>
                                        <th>Reported</th>
                                        <th></th>
                                      </tr>
                                    </thead>

                                    <tbody>
                                      ${group.records
                                        .slice()
                                        .sort(compareCasualtyRecordsBySubmittedTime)
                                        .map(
                                          (item) => `
                                            <tr
                                              class="clickable-row victim-record-row"
                                              data-open-casualty="${escapeHtml(
                                                item.id,
                                              )}"
                                            >
                                              <td>
                                                <strong>
                                                  ${escapeHtml(
                                                    fullCasualtyName(
                                                      item.casualty,
                                                    ),
                                                  )}
                                                </strong>
                                              </td>

                                              <td>
                                                ${escapeHtml(
                                                  getCasualtyRecordIdentifier(
                                                    item,
                                                  ),
                                                )}
                                              </td>

                                              <td>
                                                ${escapeHtml(
                                                  roleLabel(
                                                    item.current_status,
                                                  ),
                                                )}
                                              </td>

                                              <td>
                                                <span
                                                  class="pill ${verificationPillClass(
                                                    item.verification_status,
                                                  )}"
                                                >
                                                  ${escapeHtml(
                                                    roleLabel(
                                                      item.verification_status,
                                                    ),
                                                  )}
                                                </span>
                                              </td>

                                              <td>
                                                ${escapeHtml(
                                                  item.encoder
                                                    ?.full_name ||
                                                    "Not recorded",
                                                )}
                                              </td>

                                              <td>
                                                ${formatDate(
                                                  casualtyRecordDateValue(item),
                                                )}
                                              </td>

                                              <td>
                                                <button
                                                  class="ghost-button mini"
                                                  type="button"
                                                  data-open-casualty="${escapeHtml(
                                                    item.id,
                                                  )}"
                                                >
                                                  Open Record
                                                </button>
                                              </td>
                                            </tr>
                                          `,
                                        )
                                        .join("")}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        `
                    }
                  `;
                })
                .join("") ||
              `
                <tr>
                  <td colspan="4">
                    <div class="empty-state">
                      ${state.casualties.length === 0 ? "No victim records available yet." : "No victim records match the current filters."}
                    </div>
                  </td>
                </tr>
              `
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function bindCasualtyRecordIncidents() {
  const clearFocusButton = qs("[data-clear-records-incident-focus]");
  if (clearFocusButton) {
    clearFocusButton.addEventListener("click", () => {
      state.casualtyRecordIncidentFocus = "all";
      renderCurrentView();
      bindView();
    });
  }

  document
    .querySelectorAll("[data-records-incident]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const incidentId =
          button.dataset.recordsIncident;

        if (!incidentId) {
          return;
        }

        const detailRow = document.querySelector(
          `[data-records-incident-details="${CSS.escape(
            incidentId,
          )}"]`,
        );

        if (!detailRow) {
          return;
        }

        const willOpen = detailRow.hidden;

        detailRow.hidden = !willOpen;

        button.setAttribute(
          "aria-expanded",
          String(willOpen),
        );

        const arrow = document.querySelector(
          `[data-records-incident-arrow="${CSS.escape(
            incidentId,
          )}"]`,
        );

        if (arrow) {
          arrow.textContent = willOpen ? "▼" : "▶";
        }
      });
    });
}

function matchCasingRoleBucket(record) {
  const role = record?.encoder?.role;

  if (role === "field_responder") return "field_responder";
  if (role === "sa_responder" || role === "minor_incident_documenter") return "sa_responder";
  if (role === "documenter" || role === "medical_personnel") {
    return "documenter";
  }

  if (role === "responder") return "field_responder";

  return null;
}

function matchCasingRoleLabel(role) {
  switch (role) {
    case "field_responder":
      return "Field Responder";
    case "sa_responder":
      return "AMP";
    case "documenter":
      return "HCFD";
    case "responder":
      return "Legacy Responder";
    default:
      return roleLabel(role);
  }
}

function isMatchCasingRoleEligible(role) {
  return ["field_responder", "sa_responder", "documenter"].includes(role);
}

function getMatchCasingRecordById(recordId) {
  return state.casualties.find((record) => record.id === recordId) || null;
}

function getSelectedMatchCasingRecords() {
  return state.selectedMatchCasingRecordIds
    .map((recordId) => getMatchCasingRecordById(recordId))
    .filter(Boolean);
}

function getSelectedMatchCasingRecordsByRole() {
  return getSelectedMatchCasingRecords().reduce((recordsByRole, record) => {
    const role = matchCasingRoleBucket(record);
    if (isMatchCasingRoleEligible(role)) {
      recordsByRole[role] = record;
    }

    return recordsByRole;
  }, {});
}

function getMatchCasingSelectedIncidentId() {
  return (
    getSelectedMatchCasingRecords()
      .map((record) => record?.incident?.id)
      .find(Boolean) || null
  );
}

function setMatchCasingRoleSelection(role, recordId) {
  const record = getMatchCasingRecordById(recordId);
  if (!record) return;

  const recordRole = matchCasingRoleBucket(record);
  if (recordRole !== role) {
    showMatchCasingWarning(
      `Select a ${matchCasingRoleLabel(role)} record for this slot.`,
    );
    return;
  }

  const selectedIncidentId = getMatchCasingSelectedIncidentId();
  if (selectedIncidentId && record?.incident?.id !== selectedIncidentId) {
    showMatchCasingWarning(
      "Selected records must belong to the same incident.",
    );
    return;
  }

  const selectedRecords = getSelectedMatchCasingRecords();
  state.selectedMatchCasingRecordIds = [
    ...selectedRecords
      .filter((selectedRecord) => matchCasingRoleBucket(selectedRecord) !== role)
      .map((selectedRecord) => selectedRecord.id),
    recordId,
  ];
  state.matchCasingPickerRole = null;
  renderCurrentView();
  bindView();
}

function removeMatchCasingRoleSelection(role) {
  state.selectedMatchCasingRecordIds = getSelectedMatchCasingRecords()
    .filter((record) => matchCasingRoleBucket(record) !== role)
    .map((record) => record.id);
  renderCurrentView();
  bindView();
}

function getMatchCasingCandidateRecords(role) {
  const linkByRecordId = getCaseLinksByRecordId();
  const selectedRecordIds = new Set(state.selectedMatchCasingRecordIds);
  const selectedIncidentId = getMatchCasingSelectedIncidentId();

  return getMatchCasingFilteredRecords().filter((record) => {
    if (matchCasingRoleBucket(record) !== role) return false;
    if (linkByRecordId.has(record.id)) return false;
    if (selectedRecordIds.has(record.id)) return false;
    if (selectedIncidentId && record?.incident?.id !== selectedIncidentId) {
      return false;
    }

    return true;
  });
}

function showMatchCasingWarning(message) {
  setMessage("matchCasingMessage", message, "error");
  showDashboardToast(message, "error");
}

function toggleMatchCasingRecordSelection(recordId) {
  const record = getMatchCasingRecordById(recordId);
  if (!record) return;

  const selectedIds = new Set(state.selectedMatchCasingRecordIds);

  if (selectedIds.has(recordId)) {
    selectedIds.delete(recordId);
    state.selectedMatchCasingRecordIds = [...selectedIds];
    renderCurrentView();
    bindView();
    return;
  }

  const role = matchCasingRoleBucket(record);
  if (!isMatchCasingRoleEligible(role)) {
    showMatchCasingWarning(
      "Only Field Responder, Advanced Medical Responder, and optional HCFD records can be matched.",
    );
    return;
  }

  const selectedRecords = getSelectedMatchCasingRecords();
  if (selectedRecords.length >= matchCasingRoleSlots.length) {
    showMatchCasingWarning(
      "You can only select up to 3 records for one matched case.",
    );
    return;
  }

  const matchingRole = selectedRecords.find(
    (selectedRecord) => matchCasingRoleBucket(selectedRecord) === role,
  );
  if (matchingRole) {
    showMatchCasingWarning(
      `You have already selected a ${matchCasingRoleLabel(role)} record for this matched case.`,
    );
    return;
  }

  const selectedIncidentId = selectedRecords[0]?.incident?.id;
  if (selectedIncidentId && record?.incident?.id !== selectedIncidentId) {
    showMatchCasingWarning(
      "Selected records must belong to the same incident.",
    );
    return;
  }

  selectedIds.add(recordId);
  state.selectedMatchCasingRecordIds = [...selectedIds];
  renderCurrentView();
  bindView();
}

function getCaseLinksByRecordId() {
  return new Map(
    (state.caseLinks || []).map((link) => [
      link.casualty_incident_id,
      link,
    ]),
  );
}

function getCaseLinksByCaseId() {
  return (state.caseLinks || []).reduce((groups, link) => {
    if (!groups.has(link.case_id)) {
      groups.set(link.case_id, []);
    }

    groups.get(link.case_id).push(link);
    return groups;
  }, new Map());
}

function getMatchCasingIncidentOptions() {
  const options = new Map();

  state.casualties.forEach((record) => {
    const incidentId = record?.incident?.id;
    if (!incidentId) return;

    options.set(
      incidentId,
      record?.incident?.incident_name || "Unknown incident",
    );
  });

  return [...options.entries()].sort((first, second) =>
    compareText(first[1], second[1]),
  );
}

function getMatchCasingFilteredRecords() {
  const incidentFilter = state.matchCasingIncidentFilter;

  return [...state.casualties]
    .filter((record) => {
      if (incidentFilter === "all") return true;
      return record?.incident?.id === incidentFilter;
    })
    .sort(
      (first, second) =>
        compareText(
          first?.incident?.incident_name,
          second?.incident?.incident_name,
        ) ||
        compareText(
          matchCasingRoleLabel(matchCasingRoleBucket(first)),
          matchCasingRoleLabel(matchCasingRoleBucket(second)),
        ) ||
        new Date(second?.reported_at || second?.created_at || 0).getTime() -
          new Date(first?.reported_at || first?.created_at || 0).getTime(),
    );
}

function renderMatchCasingPhotoPreview(record) {
  const attachments = state.matchCasingAttachments[record.id];
  const imageAttachment = (attachments || []).find(isImageAttachment);

  if (imageAttachment?.signed_url) {
    const fileName =
      imageAttachment.file_name || "Victim photo attachment";

    return `
      <button
        class="attachment-card"
        type="button"
        data-open-attachment-preview
        data-attachment-url="${escapeHtml(imageAttachment.signed_url)}"
        data-attachment-name="${escapeHtml(fileName)}"
        data-attachment-mime="${escapeHtml(imageAttachment.mime_type || "image/jpeg")}"
      >
        <span class="attachment-preview">
          <img src="${escapeHtml(imageAttachment.signed_url)}" alt="${escapeHtml(fileName)}" loading="lazy" />
        </span>
        <span class="attachment-meta">
          <strong>${escapeHtml(fileName)}</strong>
          <small>Photo clue for matching</small>
        </span>
      </button>
    `;
  }

  return `
    <div class="empty-state" style="padding:14px">
      ${attachments ? "No victim photo attached." : "Loading photo clues..."}
    </div>
  `;
}

function renderMatchCasingRecordCard(record, options = {}) {
  const link = getCaseLinksByRecordId().get(record.id);
  const role = matchCasingRoleBucket(record);
  const selected = state.selectedMatchCasingRecordIds.includes(record.id);
  const eligible = isMatchCasingRoleEligible(role);
  const incidentName = record?.incident?.incident_name || "Unknown incident";
  const triage = getTriageDisplayLabel(
    record?.latest_triage_assessment,
    {
      preferFinalResult: ["documenter", "medical_personnel"].includes(
        record?.encoder?.role,
      ),
    },
  );
  const facility =
    record?.healthcare_facility?.facility_name ||
    record?.hospital_name ||
    record?.current_location ||
    "No facility or location recorded";

  return `
    <article
      class="incident-section-card match-casing-card ${options.selectable ? "selectable" : ""} ${selected ? "selected" : ""} ${options.selectable && !eligible ? "disabled" : ""}"
      style="gap:12px"
      ${
        options.selectable
          ? `data-match-casing-card="${escapeHtml(record.id)}" role="button" tabindex="0" aria-pressed="${selected ? "true" : "false"}"`
          : ""
      }
    >
      <div class="section-card-header">
        <div>
          <h3>${escapeHtml(matchCasingRoleLabel(role))}</h3>
          <p class="panel-subtitle">${escapeHtml(incidentName)}</p>
        </div>
        ${
          options.selectable
            ? `<span class="pill ${selected ? "green" : eligible ? "blue" : "orange"}">${selected ? "Selected" : eligible ? "Click card to select" : "Not eligible"}</span>`
            : link
              ? `<span class="pill green">Matched</span>`
              : `<span class="pill orange">Unmatched</span>`
        }
      </div>

      ${renderMatchCasingPhotoPreview(record)}

      <div class="summary-facts">
        <div><span>Victim Code</span><strong>${escapeHtml(record?.casualty?.id_number || "Not recorded")}</strong></div>
        <div><span>Name</span><strong>${escapeHtml(fullCasualtyName(record?.casualty))}</strong></div>
        <div><span>Triage</span><strong>${escapeHtml(roleLabel(triage))}</strong></div>
        <div><span>Facility / Location</span><strong>${escapeHtml(facility)}</strong></div>
        <div><span>Encoded By</span><strong>${escapeHtml(record?.encoder?.full_name || "Unknown")}</strong></div>
        <div><span>Recorded</span><strong>${escapeHtml(formatDate(record?.reported_at || record?.created_at))}</strong></div>
      </div>

      <div class="button-row">
        <button class="ghost-button mini" type="button" data-open-casualty="${escapeHtml(record.id)}">View record</button>
        ${
          link && !options.hideUnmatch
            ? `<button class="danger-button mini" type="button" data-unmatch-case-record="${escapeHtml(record.id)}">Unmatch</button>`
            : ""
        }
      </div>
    </article>
  `;
}

function renderMatchCasingSelectedRecordSummary(record) {
  const triage = getTriageDisplayLabel(
    record?.latest_triage_assessment,
    {
      preferFinalResult: ["documenter", "medical_personnel"].includes(
        record?.encoder?.role,
      ),
    },
  );

  return `
    <div class="match-casing-selected-record">
      <div>
        <span>Victim Code</span>
        <strong>${escapeHtml(record?.casualty?.id_number || "Not recorded")}</strong>
      </div>
      <div>
        <span>Name</span>
        <strong>${escapeHtml(fullCasualtyName(record?.casualty))}</strong>
      </div>
      <div>
        <span>Incident</span>
        <strong>${escapeHtml(record?.incident?.incident_name || "Unknown incident")}</strong>
      </div>
      <div>
        <span>Triage</span>
        <strong>${escapeHtml(roleLabel(triage))}</strong>
      </div>
      <div>
        <span>Encoded By</span>
        <strong>${escapeHtml(record?.encoder?.full_name || "Unknown")}</strong>
      </div>
    </div>
  `;
}

function renderMatchCasingSlot(role) {
  const selectedByRole = getSelectedMatchCasingRecordsByRole();
  const selectedRecord = selectedByRole[role];
  const candidateCount = getMatchCasingCandidateRecords(role).length;
  const slotLabel = matchCasingRoleLabel(role);
  const required = matchCasingRequiredRoleSlots.includes(role);

  return `
    <article class="match-casing-slot ${selectedRecord ? "filled" : ""}">
      <div class="match-casing-slot-header">
        <div>
          <h3>${escapeHtml(slotLabel)}</h3>
          <p>${candidateCount} available record${candidateCount === 1 ? "" : "s"}</p>
        </div>
        ${selectedRecord ? `<span class="pill green">Selected</span>` : `<span class="pill ${required ? "blue" : "orange"}">${required ? "Required" : "Optional"}</span>`}
      </div>

      ${
        selectedRecord
          ? `
            ${renderMatchCasingSelectedRecordSummary(selectedRecord)}
            <div class="button-row">
              <button class="ghost-button mini" type="button" data-open-match-picker="${escapeHtml(role)}">Replace</button>
              <button class="danger-button mini" type="button" data-remove-match-slot="${escapeHtml(role)}">Remove</button>
              <button class="ghost-button mini" type="button" data-open-casualty="${escapeHtml(selectedRecord.id)}">View record</button>
            </div>
          `
          : `
            <button
              class="match-casing-slot-add"
              type="button"
              data-open-match-picker="${escapeHtml(role)}"
              ${candidateCount === 0 ? "disabled" : ""}
            >
              <span>+</span>
              <strong>Add ${escapeHtml(slotLabel)} Record</strong>
            </button>
          `
      }
    </article>
  `;
}

function renderMatchCasingPickerModal() {
  const role = state.matchCasingPickerRole;
  if (!role) return "";

  const records = getMatchCasingCandidateRecords(role);
  const slotLabel = matchCasingRoleLabel(role);

  return `
    <div class="modal-backdrop">
      <section class="record-modal incident-section-modal">
        <div class="modal-header">
          <div>
            <span class="eyebrow">Select ${escapeHtml(slotLabel)}</span>
            <h2>${escapeHtml(slotLabel)} Records</h2>
            <p>Choose one record for this role slot. Already selected and already matched records are hidden.</p>
          </div>
          <button class="icon-button" type="button" data-close-match-picker aria-label="Close">×</button>
        </div>
        <div class="modal-body">
          <div class="grid two">
            ${
              records
                .map(
                  (record) => `
                    <article class="incident-section-card match-casing-card selectable" data-pick-match-card="${escapeHtml(record.id)}" data-pick-match-role="${escapeHtml(role)}" role="button" tabindex="0">
                      <div class="section-card-header">
                        <div>
                          <h3>${escapeHtml(slotLabel)}</h3>
                          <p class="panel-subtitle">${escapeHtml(record?.incident?.incident_name || "Unknown incident")}</p>
                        </div>
                        <span class="pill blue">Available</span>
                      </div>

                      ${renderMatchCasingPhotoPreview(record)}
                      ${renderMatchCasingSelectedRecordSummary(record)}

                      <div class="button-row">
                        <button class="primary-button mini" type="button" data-pick-match-record="${escapeHtml(record.id)}" data-pick-match-role="${escapeHtml(role)}">Use this record</button>
                        <button class="ghost-button mini" type="button" data-open-casualty="${escapeHtml(record.id)}">View record</button>
                      </div>
                    </article>
                  `,
                )
                .join("") ||
              `<div class="empty-state">No available ${escapeHtml(slotLabel)} records for this incident filter.</div>`
            }
          </div>
        </div>
      </section>
    </div>
  `;
}

function getFilteredCaseGroups() {
  return [...getCaseLinksByCaseId().entries()]
    .map(([caseId, links]) => ({
      caseId,
      links: links.filter((link) => {
        if (state.matchCasingIncidentFilter === "all") return true;
        return link.incident_id === state.matchCasingIncidentFilter;
      }),
    }))
    .filter((group) => group.links.length > 0);
}

function renderMatchedCaseGroup({ caseId, links }) {
  const linkedRecords = links
    .map((link) => ({
      link,
      record: state.casualties.find(
        (item) => item.id === link.casualty_incident_id,
      ),
    }))
    .filter((item) => item.record);
  const caseName = links[0]?.case_name?.trim() || caseId.slice(0, 8).toUpperCase();

  return `
    <section class="incident-management-item">
      <div class="incident-management-toggle">
        <div>
          <span class="eyebrow">Matched Case</span>
          <h3>${escapeHtml(caseName)}</h3>
          <p>${linkedRecords.length} linked role record${linkedRecords.length === 1 ? "" : "s"} · Case ${escapeHtml(caseId.slice(0, 8).toUpperCase())}</p>
        </div>
        <div class="incident-management-meta">
          <div>
            ${linkedRecords
              .map(({ link }) => `<strong>${escapeHtml(matchCasingRoleLabel(link.role))}</strong>`)
              .join("")}
          </div>
          <button class="ghost-button mini" type="button" data-edit-matched-case="${escapeHtml(caseId)}" data-matched-case-name="${escapeHtml(caseName)}">Edit name</button>
        </div>
      </div>
      <div class="incident-management-body">
        <div class="grid three">
          ${linkedRecords
            .map(({ record }) =>
              renderMatchCasingRecordCard(record, {
                selectable: false,
                hideUnmatch: true,
              }),
            )
            .join("")}
        </div>
      </div>
    </section>
  `;
}

function renderMatchCasing() {
  const incidentOptions = getMatchCasingIncidentOptions();
  const records = getMatchCasingFilteredRecords();
  const linkByRecordId = getCaseLinksByRecordId();
  const selectedRecordIds = new Set(state.selectedMatchCasingRecordIds);
  const selectedRecords = getSelectedMatchCasingRecords();
  const selectedRoles = selectedRecords.map(matchCasingRoleBucket);
  const availableRecords = records.filter((record) => {
    const role = matchCasingRoleBucket(record);
    return (
      isMatchCasingRoleEligible(role) &&
      !linkByRecordId.has(record.id) &&
      !selectedRecordIds.has(record.id)
    );
  });
  const requiredFilledCount = matchCasingRequiredRoleSlots.filter((role) =>
    selectedRoles.includes(role),
  ).length;
  const optionalFilledCount = matchCasingOptionalRoleSlots.filter((role) =>
    selectedRoles.includes(role),
  ).length;
  const canMatch =
    requiredFilledCount === matchCasingRequiredRoleSlots.length;

  return `
    <div class="topbar">
      <div>
        <span class="eyebrow">Admin Review</span>
        <h1>Case Matching</h1>
        <p>Complete the Field Responder and Advanced Medical Responder slots before matching one victim case. HCFD can be added when available.</p>
      </div>
    </div>

    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Candidate filters</h2>
          <p class="panel-subtitle">Only unmatched FR, AMP, and optional HCFD records are available for new case matching.</p>
        </div>
        <span class="pill blue">${availableRecords.length} available</span>
      </div>

      <div class="form-grid two">
        <label class="field">
          <span>Incident</span>
          <select id="matchCasingIncidentFilter">
            <option value="all" ${state.matchCasingIncidentFilter === "all" ? "selected" : ""}>All incidents</option>
            ${incidentOptions
              .map(
                ([id, name]) =>
                  `<option value="${escapeHtml(id)}" ${state.matchCasingIncidentFilter === id ? "selected" : ""}>${escapeHtml(name)}</option>`,
              )
            .join("")}
          </select>
        </label>
        <div class="button-row" style="align-self:end; justify-content:flex-end">
          <button class="ghost-button" type="button" data-view-link="matched-cases">View matched cases</button>
        </div>
      </div>

      <div id="matchCasingMessage" class="status-message" hidden></div>
    </section>

    <section class="panel" style="margin-top:16px">
      <div class="panel-header">
        <div>
          <h2>Build matched case</h2>
          <p class="panel-subtitle">Fill the required FR and AMP boxes. Add HCFD if the healthcare facility record is already available.</p>
        </div>
        <span class="pill ${canMatch ? "green" : "orange"}">${requiredFilledCount} / ${matchCasingRequiredRoleSlots.length} required${optionalFilledCount ? ` + ${optionalFilledCount} optional` : ""}</span>
      </div>

      <div class="match-casing-slots">
        ${matchCasingRoleSlots.map(renderMatchCasingSlot).join("")}
      </div>

      <div class="match-casing-submit-row">
        <button
          class="primary-button"
          type="button"
          data-create-match-case
          ${canMatch ? "" : "disabled"}
        >
          Match selected records
        </button>
        <button class="ghost-button" type="button" data-clear-match-selection>Clear selection</button>
      </div>
    </section>

    ${renderMatchCasingPickerModal()}
  `;
}

function renderMatchedCaseRecords() {
  const incidentOptions = getMatchCasingIncidentOptions();
  const caseGroups = getFilteredCaseGroups();

  return `
    <div class="topbar">
      <div>
        <span class="eyebrow">Admin Review</span>
        <h1>Matched Case Records</h1>
        <p>Review matched FR and AMP case records. HCFD links appear when included.</p>
      </div>
    </div>

    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Matched case filters</h2>
          <p class="panel-subtitle">Filter completed matched cases by incident.</p>
        </div>
        <span class="pill green">${caseGroups.length} matched case${caseGroups.length === 1 ? "" : "s"}</span>
      </div>

      <div class="form-grid two">
        <label class="field">
          <span>Incident</span>
          <select id="matchCasingIncidentFilter">
            <option value="all" ${state.matchCasingIncidentFilter === "all" ? "selected" : ""}>All incidents</option>
            ${incidentOptions
              .map(
                ([id, name]) =>
                  `<option value="${escapeHtml(id)}" ${state.matchCasingIncidentFilter === id ? "selected" : ""}>${escapeHtml(name)}</option>`,
              )
              .join("")}
          </select>
        </label>
        <div class="button-row" style="align-self:end; justify-content:flex-end">
          <button class="ghost-button" type="button" data-view-link="match-casing">Create match</button>
        </div>
      </div>
    </section>

    <section class="panel" style="margin-top:16px">
      <div class="panel-header">
        <div>
          <h2>Completed matched cases</h2>
          <p class="panel-subtitle">These links are permanent. Records remain separate in the database but are grouped for review.</p>
        </div>
      </div>

      <div class="grid">
        ${caseGroups.map(renderMatchedCaseGroup).join("") || `<div class="empty-state">No matched victim cases yet.</div>`}
      </div>
    </section>
  `;
}

async function ensureMatchCasingAttachmentPreviews(records) {
  if (state.matchCasingAttachmentsLoading) return;

  const missingRecords = records.filter(
    (record) => !state.matchCasingAttachments[record.id],
  );

  if (missingRecords.length === 0) return;

  state.matchCasingAttachmentsLoading = true;

  try {
    const results = await Promise.allSettled(
      missingRecords.map((record) =>
        apiRequest(
          `/attachments?casualtyIncidentId=${encodeURIComponent(record.id)}`,
        ),
      ),
    );

    missingRecords.forEach((record, index) => {
      const result = results[index];
      state.matchCasingAttachments[record.id] =
        result.status === "fulfilled" ? result.value.data || [] : [];
    });

    if (["match-casing", "matched-cases"].includes(state.activeView)) {
      renderCurrentView();
      bindView();
    }
  } finally {
    state.matchCasingAttachmentsLoading = false;
  }
}

function bindMatchCasingActions() {
  if (!["match-casing", "matched-cases"].includes(state.activeView)) return;

  const records = getMatchCasingFilteredRecords();
  void ensureMatchCasingAttachmentPreviews(records);

  const incidentFilter = qs("#matchCasingIncidentFilter");
  if (incidentFilter) {
    incidentFilter.addEventListener("change", () => {
      state.matchCasingIncidentFilter = incidentFilter.value;
      if (state.activeView === "match-casing") {
        state.selectedMatchCasingRecordIds = [];
        state.matchCasingPickerRole = null;
      }
      renderCurrentView();
      bindView();
    });
  }

  document.querySelectorAll("[data-open-match-picker]").forEach((button) => {
    button.addEventListener("click", () => {
      const role = button.dataset.openMatchPicker;
      if (!role || !isMatchCasingRoleEligible(role)) return;

      state.matchCasingPickerRole = role;
      renderCurrentView();
      bindView();
    });
  });

  qs("[data-close-match-picker]")?.addEventListener("click", () => {
    state.matchCasingPickerRole = null;
    renderCurrentView();
    bindView();
  });

  document.querySelectorAll("[data-remove-match-slot]").forEach((button) => {
    button.addEventListener("click", () => {
      const role = button.dataset.removeMatchSlot;
      if (!role || !isMatchCasingRoleEligible(role)) return;

      removeMatchCasingRoleSelection(role);
    });
  });

  document.querySelectorAll("[data-pick-match-record]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const role = button.dataset.pickMatchRole;
      const recordId = button.dataset.pickMatchRecord;
      if (!role || !recordId) return;

      setMatchCasingRoleSelection(role, recordId);
    });
  });

  document.querySelectorAll("[data-pick-match-card]").forEach((card) => {
    const pickRecord = (event) => {
      const target = event.target;
      if (
        target?.closest &&
        target.closest("button, a, input, label, select")
      ) {
        return;
      }

      const role = card.dataset.pickMatchRole;
      const recordId = card.dataset.pickMatchCard;
      if (!role || !recordId) return;

      setMatchCasingRoleSelection(role, recordId);
    };

    card.addEventListener("click", pickRecord);
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;

      event.preventDefault();
      pickRecord(event);
    });
  });

  document
    .querySelectorAll("[data-match-casing-card]")
    .forEach((card) => {
      const toggleCard = (event) => {
        const target = event.target;
        if (
          target?.closest &&
          target.closest("button, a, input, label, select")
        ) {
          return;
        }

        const recordId = card.dataset.matchCasingCard;
        if (!recordId) return;

        toggleMatchCasingRecordSelection(recordId);
      };

      card.addEventListener("click", toggleCard);
      card.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;

        event.preventDefault();
        toggleCard(event);
      });
    });

  qs("[data-clear-match-selection]")?.addEventListener("click", () => {
    state.selectedMatchCasingRecordIds = [];
    state.matchCasingPickerRole = null;
    renderCurrentView();
    bindView();
  });

  qs("[data-create-match-case]")?.addEventListener("click", async () => {
    const selectedRecords = getSelectedMatchCasingRecords();
    const selectedRoles = selectedRecords.map(matchCasingRoleBucket);

    if (selectedRecords.length < matchCasingRequiredRoleSlots.length) {
      showMatchCasingWarning(
        "Complete Field Responder and Advanced Medical Responder before matching.",
      );
      return;
    }

    if (selectedRecords.length > matchCasingRoleSlots.length) {
      showMatchCasingWarning(
        "You can only select up to 3 records for one matched case.",
      );
      return;
    }

    if (selectedRoles.some((role) => !isMatchCasingRoleEligible(role))) {
      showMatchCasingWarning(
        "Only Field Responder, Advanced Medical Responder, and optional HCFD records can be matched.",
      );
      return;
    }

    if (new Set(selectedRoles).size !== selectedRoles.length) {
      showMatchCasingWarning(
        "Each matched case can only include one record per role.",
      );
      return;
    }

    const missingRole = matchCasingRequiredRoleSlots.find(
      (role) => !selectedRoles.includes(role),
    );
    if (missingRole) {
      showMatchCasingWarning(
        `Add a ${matchCasingRoleLabel(missingRole)} record before matching.`,
      );
      return;
    }

    const selectedIncidentIds = new Set(
      selectedRecords.map((record) => record?.incident?.id).filter(Boolean),
    );
    if (selectedIncidentIds.size > 1) {
      showMatchCasingWarning(
        "Selected records must belong to the same incident.",
      );
      return;
    }

    setMessage("matchCasingMessage", "Matching selected records...");

    try {
      await apiRequest("/casualties/case-links", {
        method: "POST",
        body: JSON.stringify({
          casualtyIncidentIds: state.selectedMatchCasingRecordIds,
        }),
      });

      state.selectedMatchCasingRecordIds = [];
      state.matchCasingPickerRole = null;
      await loadSharedData();
      state.activeView = "matched-cases";
      localStorage.setItem("dcms.admin.activeView", state.activeView);
      renderCurrentView();
      bindView();
      showDashboardToast(
        "Matched case was created and locked.",
        "success",
      );
    } catch (error) {
      setMessage("matchCasingMessage", getErrorMessage(error), "error");
    }
  });

  document.querySelectorAll("[data-unmatch-case-record]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const recordId = button.dataset.unmatchCaseRecord;
      if (!recordId) return;

      const confirmed = await showDashboardConfirm({
        title: "Unmatch victim record?",
        message:
          "This removes the selected role record from its matched case. The victim record itself will not be deleted.",
        confirmLabel: "Unmatch record",
        cancelLabel: "Keep matched",
        tone: "danger",
      });

      if (!confirmed) return;

      try {
        await apiRequest(
          `/casualties/${encodeURIComponent(recordId)}/case-link`,
          { method: "DELETE" },
        );
        await loadSharedData();
        renderCurrentView();
        bindView();
        showDashboardToast("Record removed from matched case.", "success");
      } catch (error) {
        showDashboardToast(getErrorMessage(error), "error");
      }
    });
  });

  document.querySelectorAll("[data-edit-matched-case]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const caseId = button.dataset.editMatchedCase;
      if (!caseId) return;

      const caseName = await showDashboardTextPrompt({
        title: "Edit matched case name",
        message:
          "Use the identified victim name or another clear label. This changes only the display name; linked victim records remain unchanged.",
        label: "Matched case name",
        placeholder: "Enter the identified victim name",
        initialValue: button.dataset.matchedCaseName || "",
        confirmLabel: "Save name",
        required: true,
        multiline: false,
        requiredMessage: "Enter a name for this matched case.",
      });

      if (!caseName) return;

      try {
        await apiRequest(
          `/casualties/case-links/${encodeURIComponent(caseId)}`,
          {
            method: "PATCH",
            body: JSON.stringify({ caseName }),
          },
        );
        await loadSharedData();
        renderCurrentView();
        bindView();
        showDashboardToast("Matched case name updated.", "success");
      } catch (error) {
        showDashboardToast(getErrorMessage(error), "error");
      }
    });
  });

  bindAttachmentPreviewActions();
}

function renderAdminVerificationReview() {
  const allReviewItems = state.casualties
    .filter((item) =>
      ["submitted", "under_review"].includes(item.verification_status),
    )
    .sort(compareCasualtyRecordsByLatest);
  const incidentOptions = getVerificationReviewIncidentOptions(allReviewItems);
  const reviewItems = filterVerificationReviewItems(allReviewItems);

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Verification review</h2>
          <p class="panel-subtitle">${isSuperAdmin() ? "Victim entries awaiting review across all admin groups." : "Victim entries awaiting review from responder accounts in this admin unit."}</p>
        </div>
      </div>
      ${renderVerificationReviewFilters(
        reviewItems.length,
        allReviewItems.length,
        incidentOptions,
      )}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Unit</th><th>Incident</th><th>Victim</th><th>Status</th><th>Verification</th><th>Reported</th><th>Actions</th></tr></thead>
          <tbody>
            ${
              reviewItems
                .map(
                  (item) => `
                    <tr class="clickable-row" data-open-casualty="${escapeHtml(item.id)}">
                      <td>
                        ${escapeHtml(isSuperAdmin() ? adminScopeLabel(getCasualtyAdminScopeId(item)) : encoderUnitName(item.encoder))}
                        ${isSuperAdmin() ? `<br><span class="panel-subtitle">${escapeHtml(encoderUnitName(item.encoder))}</span>` : ""}
                      </td>
                      <td>${escapeHtml(item.incident?.incident_name || "Unknown incident")}</td>
                      <td>
                        <button class="record-link" type="button" data-open-casualty="${escapeHtml(item.id)}">
                          ${escapeHtml(fullCasualtyName(item.casualty))}
                        </button>
                        <br><span class="panel-subtitle">${escapeHtml(item.casualty?.id_number || "No ID number")}</span>
                      </td>
                      <td>${escapeHtml(item.current_status)}</td>
                      <td><span class="pill ${verificationPillClass(item.verification_status)}">${escapeHtml(roleLabel(item.verification_status))}</span></td>
                      <td>${formatDate(casualtyRecordDateValue(item))}</td>
                      <td>
                        <div class="table-actions">
                          <button class="ghost-button mini" data-open-casualty="${escapeHtml(item.id)}">Open record</button>
                          <button class="secondary-button verification-approve-button mini" data-review-action="verified" data-casualty-id="${escapeHtml(item.id)}">Approve</button>
                          <button class="danger-button mini" data-review-action="rejected" data-casualty-id="${escapeHtml(item.id)}">Reject</button>
                          <button class="danger-button mini" data-delete-casualty="${escapeHtml(item.id)}">Delete</button>
                        </div>
                      </td>
                    </tr>
                  `,
                )
                .join("") || `<tr><td colspan="7"><div class="empty-state">${allReviewItems.length === 0 ? "No pending verification items." : "No pending verification items match the selected incident."}</div></td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div id="verificationMessage" class="status-message" hidden></div>
    </section>
  `;
}

function renderSuperAdminApprovals() {
  const pendingReopenIncidents = (state.allIncidents.length
    ? state.allIncidents
    : state.incidents
  )
    .filter((incident) => incident.reopen_request_status === "pending")
    .slice()
    .sort(
      (first, second) =>
        new Date(second.reopen_requested_at || 0).getTime() -
        new Date(first.reopen_requested_at || 0).getTime(),
    );

  return `
    <div class="grid two approvals-metrics">
      ${renderMetric("Incident reopen requests", pendingReopenIncidents.length, pendingReopenIncidents.length ? "emphasis" : "")}
      ${renderMetric("Superadmin approvals", pendingReopenIncidents.length)}
    </div>
    <section class="panel" style="margin-top:18px">
      <div class="panel-header">
        <div>
          <h2>Superadmin approvals</h2>
          <p class="panel-subtitle">Requests that require Superadmin approval, including closed incident reopening.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Incident</th>
              <th>Admin group</th>
              <th>Reason</th>
              <th>Requested</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              pendingReopenIncidents
                .map(
                  (incident) => `
                    <tr>
                      <td>
                        <strong>${escapeHtml(incident.incident_name || "Unnamed incident")}</strong>
                        <br><span class="panel-subtitle">${escapeHtml(incident.incident_code || incident.id)}</span>
                      </td>
                      <td>${escapeHtml(adminScopeLabel(incident.created_by))}</td>
                      <td>${escapeHtml(incident.reopen_request_reason || "No reason recorded")}</td>
                      <td>${formatDate(incident.reopen_requested_at)}</td>
                      <td>
                        <div class="table-actions">
                          <button class="ghost-button mini" type="button" data-focus-incident-management="${escapeHtml(incident.id)}">Open incident</button>
                          <button class="primary-button mini" type="button" data-approve-reopen-incident="${escapeHtml(incident.id)}">Approve Reopen</button>
                        </div>
                      </td>
                    </tr>
                  `,
                )
                .join("") || `<tr><td colspan="5"><div class="empty-state">No incident reopen requests are pending.</div></td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div id="incidentActionMessage" class="status-message" hidden></div>
    </section>
  `;
}

function detailItem(label, value) {
  const displayValue =
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
      ? "Not recorded"
      : value;

  return `
    <div>
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(displayValue)}</strong>
    </div>
  `;
}

function isImageAttachment(attachment) {
  return String(attachment?.mime_type || "")
    .toLowerCase()
    .startsWith("image/");
}

function renderAttachmentCard(attachment, index) {
  const fileName =
    attachment?.file_name || `Attachment ${index + 1}`;
  const signedUrl = attachment?.signed_url || "";
  const mimeType = attachment?.mime_type || "";
  const uploadedAt = formatDate(attachment?.created_at);
  const uploader =
    attachment?.uploader?.full_name ||
    attachment?.uploader?.email ||
    "Unknown uploader";
  const isImage = isImageAttachment(attachment);

  return `
    <button
      class="attachment-card"
      type="button"
      data-open-attachment-preview
      data-attachment-url="${escapeHtml(signedUrl)}"
      data-attachment-name="${escapeHtml(fileName)}"
      data-attachment-mime="${escapeHtml(mimeType)}"
      ${signedUrl ? "" : "disabled"}
    >
      <span class="attachment-preview">
        ${
          isImage && signedUrl
            ? `<img src="${escapeHtml(signedUrl)}" alt="${escapeHtml(fileName)}" loading="lazy" />`
            : `<span class="attachment-file-icon">${escapeHtml((attachment?.file_type || "file").toUpperCase())}</span>`
        }
      </span>
      <span class="attachment-meta">
        <strong>${escapeHtml(fileName)}</strong>
        <small>${escapeHtml(uploadedAt)} · ${escapeHtml(uploader)}</small>
      </span>
    </button>
  `;
}

function renderAttachmentSection(recordDetails) {
  const attachments = recordDetails?.attachments || [];

  return `
    <section class="record-section">
      <h3>Attachments</h3>
      ${
        attachments.length > 0
          ? `
            <div class="attachment-grid">
              ${attachments
                .map((attachment, index) =>
                  renderAttachmentCard(attachment, index),
                )
                .join("")}
            </div>
          `
          : `
            <div class="empty-state">
              No attachments uploaded for this victim record.
            </div>
          `
      }
    </section>
  `;
}

function openAttachmentPreview(url, fileName, mimeType) {
  if (!url) {
    return;
  }

  document
    .querySelector(".attachment-preview-backdrop")
    ?.remove();

  const isImage = String(mimeType || "")
    .toLowerCase()
    .startsWith("image/");

  document.body.insertAdjacentHTML(
    "beforeend",
    `
      <div class="attachment-preview-backdrop" data-close-attachment-preview>
        <section class="attachment-preview-modal" role="dialog" aria-modal="true" aria-labelledby="attachmentPreviewTitle">
          <div class="modal-header">
            <div>
              <span class="eyebrow">Attachment Preview</span>
              <h2 id="attachmentPreviewTitle">${escapeHtml(fileName || "Attachment")}</h2>
            </div>
            <button class="icon-button" type="button" data-close-attachment-preview aria-label="Close attachment preview">&times;</button>
          </div>

          <div class="attachment-preview-body">
            ${
              isImage
                ? `<img class="attachment-preview-image" src="${escapeHtml(url)}" alt="${escapeHtml(fileName || "Attachment")}" />`
                : `<iframe class="attachment-preview-frame" src="${escapeHtml(url)}" title="${escapeHtml(fileName || "Attachment")}"></iframe>`
            }
          </div>

          <div class="modal-footer">
            <a class="secondary-button" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
              Open full size
            </a>
            <button class="ghost-button" type="button" data-close-attachment-preview>Close</button>
          </div>
        </section>
      </div>
    `,
  );

  document
    .querySelectorAll("[data-close-attachment-preview]")
    .forEach((element) => {
      element.addEventListener("click", (event) => {
        if (
          event.target === element ||
          element.matches("button")
        ) {
          document
            .querySelector(".attachment-preview-backdrop")
            ?.remove();
        }
      });
    });
}

function bindAttachmentPreviewActions() {
  document
    .querySelectorAll("[data-open-attachment-preview]")
    .forEach((button) => {
      if (button.dataset.previewBound === "true") return;
      button.dataset.previewBound = "true";

      button.addEventListener("click", (event) => {
        event.stopPropagation();
        openAttachmentPreview(
          button.dataset.attachmentUrl,
          button.dataset.attachmentName,
          button.dataset.attachmentMime,
        );
      });
    });
}

function extractRecordSectionValue(
  text,
  sectionTitle,
  label,
) {
  if (!text) {
    return null;
  }

  const lines = String(text).split(/\r?\n/);

  const normalizeSectionTitle = (value) =>
    String(value || "")
      .toLowerCase()
      .replace(/\bpost\b/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const targetSection = normalizeSectionTitle(sectionTitle);

  const targetLabel =
    `${label}:`.toLowerCase();

  let insideSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (
      line.startsWith("[") &&
      line.endsWith("]")
    ) {
      insideSection =
        normalizeSectionTitle(line.slice(1, -1)) === targetSection;

      continue;
    }

    if (
      insideSection &&
      line.toLowerCase().startsWith(targetLabel)
    ) {
      const value = line
        .slice(label.length + 1)
        .trim();

      return value || null;
    }
  }

  return null;
}

function extractResponderDetailsValue(text, label) {
  return (
    extractRecordSectionValue(
      text,
      "Advanced Medical Responder Details",
      label,
    ) ||
    extractRecordSectionValue(text, "SA Responder Details", label) ||
    extractRecordSectionValue(
      text,
      "Minor Incident Documenter Details",
      label,
    )
  );
}

function extractLatestTransportSectionValue(text, label) {
  if (!text) {
    return null;
  }

  const targetLabel = `${label}:`.toLowerCase();
  let insideTransportSection = false;
  let value = null;

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (line.startsWith("[") && line.endsWith("]")) {
      const sectionTitle = line.slice(1, -1).trim().toLowerCase();
      insideTransportSection = sectionTitle.endsWith("transport / release");
      continue;
    }

    if (
      insideTransportSection &&
      line.toLowerCase().startsWith(targetLabel)
    ) {
      value = line.slice(label.length + 1).trim() || null;
    }
  }

  return value;
}

function extractRecordBaseText(text) {
  if (!text) {
    return null;
  }

  const lines = String(text).split(/\r?\n/);
  const baseLines = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (
      line.startsWith("[") &&
      line.endsWith("]")
    ) {
      break;
    }

    if (line) {
      baseLines.push(line);
    }
  }

  return baseLines.join("\n").trim() || null;
}

function getCasualtyVictimCode(
  item,
  recordDetails,
) {
  const possibleNotes = [
    item?.remarks,
    item?.latest_triage_assessment?.notes,
    ...(recordDetails?.triageHistory || [])
      .map((record) => record.notes),
  ].filter(Boolean);

  for (const text of possibleNotes) {
    const saVictimCode =
      extractResponderDetailsValue(text, "Victim code");

    if (saVictimCode) {
      return saVictimCode;
    }

    const fieldResponderVictimCode =
      extractRecordSectionValue(
        text,
        "Field Responder Codes",
        "Victim code",
      );

    if (fieldResponderVictimCode) {
      return fieldResponderVictimCode;
    }
  }

  return null;
}

function getCasualtyRecordIdentifier(item) {
  return (
    getCasualtyVictimCode(item) ||
    item?.casualty?.id_number ||
    "No ID number"
  );
}

function formatPatientIdentified(casualty) {
  switch (casualty?.identification_status) {
    case "identified":
      return "Yes";

    case "unidentified":
      return "No";

    case "partially_identified":
      return "Partially identified";

    default:
      return "Not recorded";
  }
}

function formatTriageRecordValue(value) {
  if (value === true) return "Yes";
  if (value === false) return "No";

  if (value === null || value === undefined || value === "") {
    return "Not recorded";
  }

  const text = String(value);

  if (/^esi_\d+$/i.test(text)) {
    return text.replace(/esi_/i, "ESI ");
  }

  return roleLabel(text);
}

function normalizeTriageDisplayValue(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function isMissingTriageDisplayValue(value) {
  const normalized = normalizeTriageDisplayValue(value);

  return !normalized || [
    "unknown",
    "unavailable",
    "not_recorded",
  ].includes(normalized);
}

function getTriageDisplayLabel(assessment, options = {}) {
  const fallback = options.fallback || "Unknown";

  if (!assessment) {
    return fallback;
  }

  const triageSystem = normalizeTriageDisplayValue(
    assessment.triage_system,
  );
  const answers = assessment.assessment_answers || {};

  if (options.preferFinalResult) {
    const finalResult = [
      answers.finalTriage,
      answers.final_triage,
      answers.triageResult,
      answers.triage_result,
      answers.result,
    ].find((value) => !isMissingTriageDisplayValue(value));

    if (finalResult !== undefined) {
      const normalized = normalizeTriageDisplayValue(finalResult);

      if (/^esi_[1-5]$/.test(normalized)) {
        return `ESI ${normalized.slice(-1)}`;
      }

      if (
        ["esi", "ed_triage", "emergency_severity_index"].includes(
          triageSystem,
        ) &&
        /^(?:1|2|3|4|5|level_[1-5])$/.test(normalized)
      ) {
        return `ESI ${normalized.slice(-1)}`;
      }

      return formatTriageRecordValue(finalResult);
    }
  }

  const category = [
    assessment.triage_category,
    assessment.responder_category,
    assessment.calculated_category,
  ].find((value) => !isMissingTriageDisplayValue(value));

  if (category !== undefined) {
    const normalized = normalizeTriageDisplayValue(category);

    if (["minimal", "minor"].includes(normalized)) return "Minor";
    if (normalized === "immediate") return "Immediate";
    if (normalized === "delayed") return "Delayed";
    if (normalized === "expectant") return "Expectant";

    return formatTriageRecordValue(category);
  }

  return fallback;
}

const assessmentAnswerLabels = {
  airwayrisk: "Actual or potential airway risk?",
  breathingafterairwaymanagement: "Breathing after airway management?",
  breathingafterrescuebreaths: "Breathing after 5 rescue breaths?",
  breathingrisk: "Actual or potential breathing risk?",
  canwalk: "Can walk?",
  canwalkornovisibleinjuries: "Can walk or no visible injuries?",
  capillaryrefill: "Capillary refill",
  catastrophichemorrhage: "Catastrophic hemorrhage?",
  circulationrisk: "Actual or potential circulation risk?",
  delayedsurgerypermitted: "Surgery can be delayed safely?",
  disabilityrisk: "Actual or potential disability risk?",
  exposurerisk: "Actual or potential exposure risk?",
  finaltriage: "Final triage",
  followssimplecommands: "Mental status",
  gcs: "Glasgow Coma Scale",
  heartrate: "Heart rate",
  injury: "Injury",
  lifesavingsurgeryhighsurvival: "Life-saving surgery, high survival chance?",
  lowsurvivalcomplextreatment: "Complex treatment with low survival chance?",
  mentalstatus: "Mental status",
  minorselfcare: "Minor injuries, can self-care?",
  palpablepulseafterairwaymanagement:
    "Palpable pulse after airway management?",
  pulse: "Pulse",
  radialpulse: "Radial pulse",
  respirations: "Respirations",
  respiratoryrate: "Respiratory rate",
  savecategory: "SAVE category",
  specialpopulation: "Special population",
  spontaneousbreathing: "Spontaneous breathing?",
  suckingchestwound: "Sucking chest wound?",
  systolicbp: "Systolic BP",
};

function formatAssessmentAnswerLabel(key) {
  const raw = String(key || "").trim();
  const normalized = raw
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

  if (assessmentAnswerLabels[normalized]) {
    return assessmentAnswerLabels[normalized];
  }

  return raw
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim()
    .split(/\s+/)
    .map((part) => {
      const upperPart = part.toUpperCase();

      if (["BP", "CBG", "GCS", "PR", "RR", "SPO2"].includes(upperPart)) {
        return upperPart;
      }

      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(" ");
}

function renderTriageAssessmentAnswers(answers) {
  if (!answers || typeof answers !== "object") {
    return `
      <div class="empty-state">
        No assessment answers recorded.
      </div>
    `;
  }

  const entries = Object.entries(answers);

  if (!entries.length) {
    return `
      <div class="empty-state">
        No assessment answers recorded.
      </div>
    `;
  }

  return `
    <div class="casualty-detail-grid">
      ${entries
        .map(([key, value]) =>
          detailItem(
            formatAssessmentAnswerLabel(key),
            formatTriageRecordValue(value),
          ),
        )
        .join("")}
    </div>
  `;
}

function renderTriageHistoryContent(records) {
  return records.length
    ? records
        .map(
          (record, index) => `
            <div
              style="
                margin-top:14px;
                padding:16px;
                border:1px solid #e2e7ef;
                border-radius:12px;
              "
            >
              <div class="casualty-detail-grid">
                ${detailItem(
                  "Assessment",
                  `Triage ${index + 1}`,
                )}

                ${detailItem(
                  "Triage system",
                  String(
                    record.triage_system || "Not recorded",
                  ).toUpperCase(),
                )}

                ${detailItem(
                  "Triage category",
                  roleLabel(record.triage_category),
                )}

                ${detailItem(
                  "Triage time",
                  formatDate(record.triaged_at),
                )}

                ${detailItem(
                  "Location",
                  record.location,
                )}

                ${detailItem(
                  "Performed by",
                  record.triaged_by_user?.full_name,
                )}

                ${detailItem(
                  "Account role",
                  roleLabel(
                    record.triaged_by_user?.role,
                  ),
                )}

                ${detailItem(
                  "Notes",
                  record.notes || "No notes",
                )}
              </div>

              <div style="margin-top:14px">
                <strong>Assessment Answers</strong>

                <div style="margin-top:10px">
                  ${renderTriageAssessmentAnswers(
                    record.assessment_answers,
                  )}
                </div>
              </div>
            </div>
          `,
        )
        .join("")
    : `
      <div class="empty-state" style="margin-top:12px">
        No record yet.
      </div>
    `;
}

function renderTriageHistoryGroup(
  title,
  subtitle,
  records,
) {
  return `
    <section class="record-section">
      <h3>${escapeHtml(title)}</h3>

      <p class="panel-subtitle">
        ${escapeHtml(subtitle)}
      </p>

      ${renderTriageHistoryContent(records)}
    </section>
  `;
}

function renderFieldResponderTriageContent(records) {
  return records.length
    ? records
        .map((record, index) => {
          const victimCode =
            extractRecordSectionValue(
              record.notes,
              "Field Responder Codes",
              "Victim code",
            );

          const userCode =
            extractRecordSectionValue(
              record.notes,
              "Field Responder Codes",
              "User code",
            );

          const triageNotes =
            extractRecordBaseText(record.notes);

          return `
            <div
              style="
                margin-top:14px;
                padding:16px;
                border:1px solid #e2e7ef;
                border-radius:12px;
              "
            >
              <div class="casualty-detail-grid">
                ${detailItem(
                  "Assessment",
                  `Triage ${index + 1}`,
                )}

                ${detailItem(
                  "Victim Code",
                  victimCode,
                )}

                ${detailItem(
                  "User Code",
                  userCode,
                )}

                ${detailItem(
                  "Triage System",
                  String(
                    record.triage_system ||
                      "Not recorded",
                  ).toUpperCase(),
                )}

                ${detailItem(
                  "Triage Category",
                  roleLabel(record.triage_category),
                )}

                ${detailItem(
                  "Triage Time",
                  formatDate(record.triaged_at),
                )}

                ${detailItem(
                  "Performed By",
                  record.triaged_by_user?.full_name,
                )}

                ${detailItem(
                  "Account Role",
                  roleLabel(
                    record.triaged_by_user?.role,
                  ),
                )}

              </div>

              <div style="margin-top:14px">
                <strong>
                  Assessment Answers
                </strong>

                <div style="margin-top:10px">
                  ${renderTriageAssessmentAnswers(
                    record.assessment_answers,
                  )}
                </div>
              </div>
            </div>
          `;
        })
        .join("")
    : `
      <div
        class="empty-state"
        style="margin-top:12px"
      >
        No Field Responder triage record yet.
      </div>
    `;
}

function formatTreatmentStrategy(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();

  const labels = {
    scoop_and_run: "Scoop and Run/Load and Go",
    stay_and_play: "Stay and Play",
    play_and_run: "Scooter",
    scooter: "Scooter",
    unknown: "Unknown",
  };

  return labels[normalized] || roleLabel(value);
}

function renderFieldResponderTreatmentContent(records) {
  const treatment = (records || [])[0];

  if (!treatment) {
    return `
      <div class="empty-state" style="margin-top:12px">
        No automatic treatment record yet.
      </div>
    `;
  }

  return `
    <div
      style="
        margin-top:14px;
        padding:16px;
        border:1px solid #e2e7ef;
        border-radius:12px;
      "
    >
      <div class="casualty-detail-grid">
        ${detailItem(
          "On-site Stabilization",
          formatTreatmentStrategy(treatment.treatment_strategy),
        )}
        ${detailItem(
          "Action Notes",
          extractRecordBaseText(treatment.notes) || "No notes",
        )}
      </div>
    </div>
  `;
}

function renderSaTransportHistoryContent(records) {
  const saRecords = (records || []).filter((record) =>
    /\[[^\]]+transport \/ release\]/i.test(
      String(record.notes || ""),
    ),
  );

  return saRecords.length
    ? saRecords
        .map((record, index) => {
          const patientFor =
            extractLatestTransportSectionValue(record.notes, "Patient for");

          const normalizedPatientFor =
            String(patientFor || "").toLowerCase();

          const isRelease =
            normalizedPatientFor === "release";

          const isTransfer =
            normalizedPatientFor ===
            "referral or transfer to health facility";

          const conditionBeforeRelease =
            extractLatestTransportSectionValue(
              record.notes,
              "Condition before release",
            );

          const conditionBeforeTransfer =
            extractLatestTransportSectionValue(
              record.notes,
              "Condition before transfer",
            );

          const usedEmsVehicle =
            extractLatestTransportSectionValue(
              record.notes,
              "Used EMS vehicle",
            );

          return `
            <div
              style="
                margin-top:14px;
                padding:16px;
                border:1px solid #e2e7ef;
                border-radius:12px;
              "
            >
              ${
                saRecords.length > 1
                  ? `
                    <div style="margin-bottom:12px">
                      <strong>
                        Transport / Release ${index + 1}
                      </strong>
                    </div>
                  `
                  : ""
              }

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Patient For",
                  patientFor,
                )}

                ${
                  isRelease
                    ? `
                      ${detailItem(
                        "Condition Before Release",
                        conditionBeforeRelease,
                      )}

                      ${
                        String(
                          conditionBeforeRelease || "",
                        ).toLowerCase() === "dead"
                          ? detailItem(
                              "Medical Contact",
                              extractLatestTransportSectionValue(
                                record.notes,
                                "Medical contact if dead",
                              ),
                            )
                          : ""
                      }

                      ${detailItem(
                        "Departed Scene Time",
                        formatDate(
                          record.departed_scene_at,
                        ),
                      )}

                      ${detailItem(
                        "Release of Liability Accepted",
                        extractLatestTransportSectionValue(
                          record.notes,
                          "Release of liability accepted",
                        ),
                      )}
                    `
                    : ""
                }

                ${
                  isTransfer
                    ? `
                      ${detailItem(
                        "Condition Before Transfer",
                        conditionBeforeTransfer,
                      )}

                      ${
                        String(
                          conditionBeforeTransfer || "",
                        ).toLowerCase() === "dead"
                          ? detailItem(
                              "Medical Contact",
                              extractLatestTransportSectionValue(
                                record.notes,
                                "Medical contact if dead before transfer",
                              ),
                            )
                          : ""
                      }

                      ${detailItem(
                        "Precaution",
                        extractLatestTransportSectionValue(
                          record.notes,
                          "Precaution",
                        ),
                      )}

                      ${detailItem(
                        "Receiving Facility",
                        record.receiving_facility
                          ?.facility_name ||
                          extractLatestTransportSectionValue(
                            record.notes,
                            "Receiving facility",
                          ),
                      )}

                      ${detailItem(
                        "Used EMS Vehicle",
                        usedEmsVehicle,
                      )}

                      ${
                        String(
                          usedEmsVehicle || "",
                        ).toLowerCase() === "yes"
                          ? `
                            ${detailItem(
                              "Type of EMS Vehicle",
                              extractLatestTransportSectionValue(
                                record.notes,
                                "Type of EMS vehicle",
                              ),
                            )}

                            ${detailItem(
                              "Vehicle Make / Model / Plate",
                              extractLatestTransportSectionValue(
                                record.notes,
                                "Vehicle make/model/plate",
                              ),
                            )}
                          `
                          : ""
                      }

                      ${detailItem(
                        "Departed Scene Time",
                        formatDate(
                          record.departed_scene_at,
                        ),
                      )}

                      ${detailItem(
                        "Arrived Facility Time",
                        formatDate(
                          record.arrived_facility_at,
                        ),
                      )}
                    `
                    : ""
                }

                ${detailItem(
                  "Transport / Release Notes",
                  extractRecordBaseText(record.notes) ||
                    "No transport / release notes",
                )}
              </div>
            </div>
          `;
        })
        .join("")
    : `
      <div
        class="empty-state"
        style="margin-top:12px"
      >
        No AMP transport or release record yet.
      </div>
    `;
}

function renderSaTreatmentHistoryContent(
  records,
  item,
) {
  const saRecords = (records || []).filter(
    (record) => {
      const treatmentDetails =
        record.treatment_details;

      const hasHealthcareDetails =
        treatmentDetails &&
        typeof treatmentDetails === "object" &&
        !Array.isArray(treatmentDetails) &&
        Object.keys(treatmentDetails).length > 0;

      return !hasHealthcareDetails;
    },
  );

  return saRecords.length
    ? saRecords
        .map((record, index) => {
          const fillPatientCareReport =
            extractRecordSectionValue(
              record.notes,
              "Patient Care Report",
              "Fill in Patient Care Report",
            );

          const stabilizedTime =
            record.stabilized_at
              ? formatDate(record.stabilized_at)
              : extractRecordSectionValue(
                  record.notes,
                  "Patient Care Report",
                  "Stabilized time",
                );

          const treatmentNotes =
            extractRecordBaseText(record.notes);

          return `
            <div
              style="
                margin-top:14px;
                padding:16px;
                border:1px solid #e2e7ef;
                border-radius:12px;
              "
            >
              ${
                saRecords.length > 1
                  ? `
                    <div style="margin-bottom:12px">
                      <strong>
                        Treatment ${index + 1}
                      </strong>
                    </div>
                  `
                  : ""
              }

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Treatment",
                  roleLabel(
                    record.treatment_strategy,
                  ),
                )}

                ${detailItem(
                  "Stabilized Time",
                  stabilizedTime,
                )}

                ${detailItem(
                  "Fill in Patient Care Report?",
                  fillPatientCareReport,
                )}

                ${detailItem(
                  "Visible Injury",
                  item.visible_injury,
                )}

                ${detailItem(
                  "Medical Condition",
                  item.medical_condition,
                )}

                ${detailItem(
                  "Assistance Provided",
                  item.assistance_provided,
                )}

                ${detailItem(
                  "Treatment Notes",
                  treatmentNotes ||
                    "No treatment notes",
                )}

                ${detailItem(
                  "Performed By",
                  record.performed_by_user
                    ?.full_name,
                )}
              </div>
            </div>
          `;
        })
        .join("")
    : `
      <div
        class="empty-state"
        style="margin-top:12px"
      >
        No AMP treatment record yet.
      </div>
    `;
}

function renderMatchedCaseSummary(recordDetails) {
  const matchedRecords = recordDetails?.matchedRecords || [];
  const currentRecordId = recordDetails?.casualty?.id;

  if (matchedRecords.length <= 1) {
    return "";
  }

  return `
    <section class="record-section">
      <div class="section-card-header">
        <div>
          <h3>Matched Case</h3>
          <p class="panel-subtitle">These separate role records were linked by admin Case Matching.</p>
        </div>
        <span class="pill green">${matchedRecords.length} linked records</span>
      </div>

      <div class="grid three">
        ${matchedRecords
          .map((record) => {
            const role = matchCasingRoleBucket(record);
            const triage = getTriageDisplayLabel(
              record?.latest_triage_assessment,
              {
                preferFinalResult: [
                  "documenter",
                  "medical_personnel",
                ].includes(record?.encoder?.role),
              },
            );
            const isCurrent = record.id === currentRecordId;

            return `
              <article class="incident-section-card">
                <div class="section-card-header">
                  <div>
                    <h3>${escapeHtml(matchCasingRoleLabel(role))}</h3>
                    <p class="panel-subtitle">${escapeHtml(record?.encoder?.full_name || "Unknown encoder")}</p>
                  </div>
                  <span class="pill ${isCurrent ? "blue" : "green"}">${isCurrent ? "Current" : "Matched"}</span>
                </div>

                <div class="summary-facts">
                  <div><span>Victim Code</span><strong>${escapeHtml(record?.casualty?.id_number || "Not recorded")}</strong></div>
                  <div><span>Name</span><strong>${escapeHtml(fullCasualtyName(record?.casualty))}</strong></div>
                  <div><span>Triage</span><strong>${escapeHtml(roleLabel(triage))}</strong></div>
                  <div><span>Recorded</span><strong>${escapeHtml(formatDate(record?.reported_at || record?.created_at))}</strong></div>
                </div>

                <div class="button-row">
                  ${
                    isCurrent
                      ? `<button class="ghost-button mini" type="button" disabled>Opened record</button>`
                      : `<button class="ghost-button mini" type="button" data-open-casualty="${escapeHtml(record.id)}">Open matched record</button>`
                  }
                </div>
              </article>
            `;
          })
          .join("")}
      </div>
    </section>
  `;
}

function renderCasualtyRecordModal(
  item,
  recordDetails = null,
) {
  const casualty = item.casualty || {};
  const incident = item.incident || {};
  const evacuationCenter = item.evacuation_center || {};
  const healthcareFacility = item.healthcare_facility || {};
  const encoder = item.encoder || {};
  const matchedRecordDetails =
    recordDetails?.matchedRecordDetails?.length
      ? recordDetails.matchedRecordDetails
      : [recordDetails].filter(Boolean);
  const currentRecordRole =
    matchCasingRoleBucket(item) ||
    matchCasingRoleBucket(recordDetails?.casualty);
  const findMatchedDetails = (role) =>
    matchedRecordDetails.find(
      (details) => matchCasingRoleBucket(details?.casualty) === role,
    ) || null;
  const currentRecordDetails = currentRecordRole
    ? findMatchedDetails(currentRecordRole)
    : recordDetails;
  const fieldRecordDetails =
    currentRecordRole === "field_responder"
      ? currentRecordDetails
      : null;
  const saRecordDetails =
    currentRecordRole === "sa_responder"
      ? currentRecordDetails
      : null;
  const healthcareRecordDetails =
    currentRecordRole === "documenter"
      ? currentRecordDetails
      : null;
  const fieldItem = fieldRecordDetails?.casualty || {};
  const saItem = saRecordDetails?.casualty || {};
  const healthcareItem = healthcareRecordDetails?.casualty || {};
  const fieldCasualty = fieldItem.casualty || {};
  const saCasualty = saItem.casualty || {};
  const healthcareCasualty = healthcareItem.casualty || {};
  const isMinorIncidentDocumenterRecord =
    saItem.encoder?.role === "minor_incident_documenter";

  const fieldResponderTriage =
    (fieldRecordDetails?.triageHistory || []).filter(
      (record) => record.triage_stage === "on_site",
    );

  const saResponderTriage =
    (saRecordDetails?.triageHistory || []).filter(
      (record) => record.triage_stage === "reassessment",
    );

  const healthcareFacilityTriage =
    (healthcareRecordDetails?.triageHistory || []).filter(
      (record) =>
        record.triage_stage === "facility_arrival",
    );

    const healthcareDocumenterTreatment =
      (healthcareRecordDetails?.treatmentHistory || []).find(
        (record) => {
          const details = record?.treatment_details;

          return (
            details &&
            typeof details === "object" &&
            !Array.isArray(details) &&
            Object.keys(details).length > 0
          );
        },
      ) ||
      (healthcareRecordDetails?.treatmentHistory || [])[0] ||
      null;

const healthcareDocumenterDetails =
  healthcareDocumenterTreatment?.treatment_details ||
  {};

const healthcareFacilityEncounter =
  healthcareItem.latest_facility_encounter || {};

    const victimCode =
  getCasualtyVictimCode(
    saItem,
    saRecordDetails,
  );

const healthcareAdmittedUnit =
  healthcareDocumenterDetails.admittedToUnit || null;

const healthcareIsIcu =
  healthcareAdmittedUnit === "ICU";

const healthcareIsWard =
  healthcareAdmittedUnit === "Ward";

const healthcareIsOtherUnit =
  healthcareAdmittedUnit === "Other Unit";

const newborn =
  extractResponderDetailsValue(saItem.remarks, "Newborn");

const pregnant =
  extractResponderDetailsValue(saItem.remarks, "Pregnant");

const religion =
  extractResponderDetailsValue(saItem.remarks, "Religion");

  return `
    <div class="modal-backdrop" data-close-modal>
      <section class="record-modal" role="dialog" aria-modal="true" aria-labelledby="recordModalTitle">
        <div class="modal-header">
          <div>
            <span class="eyebrow">Victim Verification Record</span>
            <h2 id="recordModalTitle">${escapeHtml(fullCasualtyName(casualty))}</h2>
            <p>${escapeHtml(casualty.id_number || "No ID number")} - ${escapeHtml(incident.incident_name || "Unknown incident")}</p>
          </div>
          <button class="icon-button" type="button" data-close-modal aria-label="Close victim record">&times;</button>
        </div>

        <div class="modal-status-row">
          <span class="pill ${verificationPillClass(item.verification_status)}">${escapeHtml(roleLabel(item.verification_status))}</span>
          <span class="pill blue">${escapeHtml(roleLabel(item.current_status))}</span>
          <span class="pill">${escapeHtml(roleLabel(item.severity))}</span>
        </div>

        <div class="modal-body">

          ${renderMatchedCaseSummary(recordDetails)}

          <section
            class="record-section"
            style="display:${fieldRecordDetails ? "block" : "none"}"
          >
            <h3>Field Responder</h3>

            <p class="panel-subtitle">
              Complete Field Responder victim record
            </p>


            <!-- SAFETY -->
            <div style="margin-top:18px">
              <h4 style="margin:0 0 10px">
                Safety
              </h4>

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Are You Safe?",
                  extractRecordSectionValue(
                    fieldItem.remarks,
                    "Responder Safety",
                    "Are you safe",
                  ),
                )}

                ${detailItem(
                  "Time of PPE Use",
                  extractRecordSectionValue(
                    fieldItem.remarks,
                    "Responder Safety",
                    "Time of PPE Use",
                  ),
                )}
              </div>
            </div>


            <!-- TRIAGE -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 4px">
                Triage
              </h4>

              <p class="panel-subtitle">
                Primary / on-site triage assessment
              </p>

              ${renderFieldResponderTriageContent(
                fieldResponderTriage,
              )}
            </div>


            <!-- CARE / TREATMENT -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 4px">
                Interventions Done
              </h4>

              <p class="panel-subtitle">
                Selected on-site action
              </p>

              ${renderFieldResponderTreatmentContent(
                fieldRecordDetails?.treatmentHistory || [],
              )}
            </div>
          </section>

          <section
            class="record-section"
            style="display:${saRecordDetails ? "block" : "none"}"
          >
            <h3>${isMinorIncidentDocumenterRecord ? "Minor Incident Documenter" : "Advanced Medical Responder"}</h3>

            <p class="panel-subtitle">
              ${isMinorIncidentDocumenterRecord
                ? "Complete Minor Incident Documenter victim record"
                : "Complete Advanced Medical Responder victim record"}
            </p>


            <!-- SAFETY -->
            <div style="margin-top:18px">
              <h4 style="margin:0 0 10px">
                Safety
              </h4>

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Are You Safe?",
                  extractRecordSectionValue(
                    saItem.remarks,
                    "Responder Safety",
                    "Are you safe",
                  ),
                )}

                ${detailItem(
                  "Time of PPE Use",
                  extractRecordSectionValue(
                    saItem.remarks,
                    "Responder Safety",
                    "Time of PPE Use",
                  ),
                )}
              </div>
            </div>


            <!-- INTRODUCTION -->
            <div
              style="
                display:${isMinorIncidentDocumenterRecord ? "block" : "none"};
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Introduction
              </h4>

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Incident Name",
                  incident.incident_name,
                )}

                ${detailItem(
                  "Witness Present",
                  extractResponderDetailsValue(
                    saItem.remarks,
                    "Witness present",
                  ),
                )}

                ${detailItem(
                  "Other Witness",
                  extractResponderDetailsValue(
                    saItem.remarks,
                    "Witness other",
                  ),
                )}

                ${detailItem(
                  "Witness Response",
                  extractResponderDetailsValue(
                    saItem.remarks,
                    "Witness response",
                  ),
                )}

                ${detailItem(
                  "CPR Type",
                  extractResponderDetailsValue(
                    saItem.remarks,
                    "CPR type",
                  ),
                )}
              </div>
            </div>


            <!-- PERSONAL INFORMATION -->
            <div
              style="
                display:${isMinorIncidentDocumenterRecord ? "block" : "none"};
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Info
              </h4>

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Patient Identified",
                  formatPatientIdentified(saCasualty),
                )}

                ${detailItem(
                  "ID Number",
                  saCasualty.id_number,
                )}

                ${detailItem(
                  "Age",
                  saCasualty.estimated_age,
                )}

                ${detailItem(
                  "First Name",
                  saCasualty.first_name,
                )}

                ${detailItem(
                  "Middle Name",
                  saCasualty.middle_name,
                )}

                ${detailItem(
                  "Last Name",
                  saCasualty.last_name,
                )}

                ${detailItem(
                  "Sex",
                  saCasualty.sex,
                )}

                ${detailItem(
                  "Date of Birth",
                  saCasualty.date_of_birth,
                )}

                ${detailItem("Newborn", newborn)}
                ${detailItem("Pregnant", pregnant)}
                ${detailItem("Religion", religion)}

                ${detailItem(
                  "Contact Number",
                  saCasualty.contact_number,
                )}

                ${detailItem("Victim Code", victimCode)}
              </div>
            </div>


            <!-- ADDRESS -->
            <div
              style="
                display:${isMinorIncidentDocumenterRecord ? "block" : "none"};
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Address
              </h4>

              <div class="casualty-detail-grid">
                ${detailItem(
                  "House / Street",
                  saCasualty.house_street,
                )}

                ${detailItem(
                  "Barangay",
                  saCasualty.barangay,
                )}

                ${detailItem(
                  "Municipality / City",
                  saCasualty.municipality,
                )}

                ${detailItem(
                  "Province",
                  saCasualty.province,
                )}

                ${detailItem(
                  "Region",
                  saCasualty.region,
                )}
              </div>
            </div>


            <!-- TRIAGE -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 4px">
                Triage
              </h4>

              <p class="panel-subtitle">
                Secondary / reassessment triage
              </p>

              ${
                !isMinorIncidentDocumenterRecord
                  ? `
                    <div class="casualty-detail-grid">
                      ${detailItem("Victim Code", victimCode)}
                      ${detailItem("ID Number", saCasualty.id_number)}
                    </div>
                  `
                  : ""
              }

              ${renderTriageHistoryContent(
                saResponderTriage,
              )}
            </div>


            <!-- TREATMENT -->
            <div
              style="
                display:${isMinorIncidentDocumenterRecord ? "block" : "none"};
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
                <h4 style="margin:0 0 10px">
                On-site Stabilization
              </h4>

              ${renderSaTreatmentHistoryContent(
                saRecordDetails?.treatmentHistory || [],
                saItem,
              )}
            </div>
            


            <!-- TRANSPORT / RELEASE -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Transport / Release
              </h4>

              ${renderSaTransportHistoryContent(
                saRecordDetails?.transportHistory || [],
              )}
            </div>


            <!-- REMARKS -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Remarks
              </h4>

              <div class="casualty-detail-grid">
                ${detailItem(
                  "Remarks",
                  extractRecordBaseText(saItem.remarks) ||
                    "No remarks",
                )}
              </div>
            </div>
          </section>


          <section
            class="record-section"
            style="display:${healthcareRecordDetails ? "block" : "none"}"
          >
            <h3>Healthcare Facility Documenter</h3>

            <p class="panel-subtitle">
              Complete healthcare facility victim documentation
            </p>


            <!-- GENERAL INFORMATION -->
            <div
                style="
                  margin-top:20px;
                  padding-top:16px;
                  border-top:1px solid #e2e7ef;
                "
              >
                <h4 style="margin:0 0 10px">
                  General Information
                </h4>

                <div class="casualty-detail-grid">
                  ${detailItem(
                    "Incident Name",
                    incident.incident_name,
                  )}

                  ${detailItem(
                    "Receiving Facility",
                    healthcareFacility.facility_name ||
                      healthcareCasualty.hospital_name,
                  )}

                  ${detailItem(
                    "Time of Arrival of Victim",
                    formatDate(
                      healthcareFacilityEncounter.arrived_at,
                    ),
                  )}

                  ${detailItem(
                    "Disaster Plan Activation Time",
                    formatDate(
                      healthcareDocumenterDetails
                        .disasterPlanActivationTime,
                    ),
                  )}

                  ${detailItem(
                    "Triage Before Transport to Healthcare Facility",
                    formatTriageRecordValue(
                      healthcareFacilityEncounter
                        .pre_transport_triage_category,
                    ),
                  )}

                  ${detailItem(
                    "Disposition Upon Hospital Arrival",
                    healthcareDocumenterDetails
                      .dispositionUponHospitalArrival ||
                      healthcareFacilityEncounter.disposition,
                  )}
                </div>
              </div>

            <!-- PATIENT INFORMATION -->
            <div
                style="
                  margin-top:20px;
                  padding-top:16px;
                  border-top:1px solid #e2e7ef;
                "
              >
                <h4 style="margin:0 0 10px">
                  Patient Information
                </h4>

                <div class="casualty-detail-grid">

                  ${detailItem(
                    "First Name",
                    healthcareCasualty.first_name,
                  )}

                  ${detailItem(
                    "Middle Name",
                    healthcareCasualty.middle_name,
                  )}

                  ${detailItem(
                    "Last Name",
                    healthcareCasualty.last_name,
                  )}

                  ${detailItem(
                    "Sex",
                    healthcareCasualty.sex,
                  )}

                  ${detailItem(
                    "Date of Birth",
                    healthcareCasualty.date_of_birth,
                  )}

                  ${detailItem(
                    "Age",
                    healthcareCasualty.estimated_age,
                  )}

                  ${detailItem(
                    "Contact Number",
                    healthcareCasualty.contact_number,
                  )}

                </div>
              </div>


            <!-- TRIAGE -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 4px">
                Triage
              </h4>

              <p class="panel-subtitle">
                Tertiary / facility-arrival triage
              </p>

              ${renderTriageHistoryContent(
                healthcareFacilityTriage,
              )}
            </div>
            <!-- MANAGEMENT -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Management
              </h4>

              <div class="casualty-detail-grid">

                ${detailItem(
                  "Resuscitation Room Used?",
                  formatTriageRecordValue(
                    healthcareDocumenterDetails
                      .resuscitationRoomUsed,
                  ),
                )}

                ${
                  healthcareDocumenterDetails
                    .resuscitationRoomUsed === true
                    ? detailItem(
                        "Time of Resuscitation Room Use",
                        formatDate(
                          healthcareFacilityEncounter
                            .ed_resuscitation_started_at,
                        ),
                      )
                    : ""
                }


                ${detailItem(
                  "Surgical Intervention?",
                  formatTriageRecordValue(
                    healthcareDocumenterDetails
                      .surgicalInterventionRequired,
                  ),
                )}

                ${
                  healthcareDocumenterDetails
                    .surgicalInterventionRequired === true
                    ? `
                      ${detailItem(
                        "Surgical Intervention Start Time",
                        formatDate(
                          healthcareFacilityEncounter
                            .surgical_intervention_started_at,
                        ),
                      )}

                      ${detailItem(
                        "Surgical Intervention End Time",
                        formatDate(
                          healthcareFacilityEncounter
                            .surgical_intervention_ended_at,
                        ),
                      )}

                      ${detailItem(
                        "Operating Room Used?",
                        formatTriageRecordValue(
                          healthcareDocumenterDetails
                            .operatingRoomUsed,
                        ),
                      )}

                      ${
                        healthcareDocumenterDetails
                          .operatingRoomUsed === true
                          ? `
                            ${detailItem(
                              "Number of Operating Rooms",
                              healthcareDocumenterDetails
                                .numberOfOperatingRooms,
                            )}

                            ${detailItem(
                              "Operating Room Use Time",
                              formatDate(
                                healthcareFacilityEncounter
                                  .operating_room_started_at,
                              ),
                            )}
                          `
                          : ""
                      }
                    `
                    : ""
                }


                ${detailItem(
                  "X-Ray Used?",
                  formatTriageRecordValue(
                    healthcareFacilityEncounter.xray_required,
                  ),
                )}

                ${
                  healthcareFacilityEncounter.xray_required === true
                    ? detailItem(
                        "Time of X-Ray Use",
                        formatDate(
                          healthcareFacilityEncounter
                            .xray_performed_at,
                        ),
                      )
                    : ""
                }


                ${detailItem(
                  "Ultrasound Used?",
                  formatTriageRecordValue(
                    healthcareFacilityEncounter
                      .ultrasound_required,
                  ),
                )}

                ${
                  healthcareFacilityEncounter
                    .ultrasound_required === true
                    ? detailItem(
                        "Time of Ultrasound Use",
                        formatDate(
                          healthcareFacilityEncounter
                            .ultrasound_performed_at,
                        ),
                      )
                    : ""
                }


                ${detailItem(
                  "CT Scan Used?",
                  formatTriageRecordValue(
                    healthcareFacilityEncounter.ct_required,
                  ),
                )}

                ${
                  healthcareFacilityEncounter.ct_required === true
                    ? detailItem(
                        "Time of CT Scan Use",
                        formatDate(
                          healthcareFacilityEncounter
                            .ct_performed_at,
                        ),
                      )
                    : ""
                }


                ${detailItem(
                  "Admitted to Unit",
                  healthcareAdmittedUnit,
                )}


                ${
                  healthcareIsIcu
                    ? `
                      ${detailItem(
                        "ICU Admission Time",
                        formatDate(
                          healthcareFacilityEncounter
                            .icu_admitted_at,
                        ),
                      )}

                      ${detailItem(
                        "Mechanical Ventilation Used?",
                        formatTriageRecordValue(
                          healthcareFacilityEncounter
                            .mechanical_ventilation_required,
                        ),
                      )}

                      ${
                        healthcareFacilityEncounter
                          .mechanical_ventilation_required === true
                          ? `
                            ${detailItem(
                              "Ventilation Start Time",
                              formatDate(
                                healthcareFacilityEncounter
                                  .ventilation_started_at,
                              ),
                            )}

                            ${detailItem(
                              "Ventilation End Time",
                              formatDate(
                                healthcareFacilityEncounter
                                  .ventilation_ended_at,
                              ),
                            )}
                          `
                          : ""
                      }

                      ${detailItem(
                        "Alternative ICU Used?",
                        formatTriageRecordValue(
                          healthcareFacilityEncounter
                            .alternative_icu_used,
                        ),
                      )}
                    `
                    : ""
                }


                ${
                  healthcareIsWard
                    ? detailItem(
                        "Ward Admission Time",
                        formatDate(
                          healthcareDocumenterDetails
                            .unitAdmissionTime,
                        ),
                      )
                    : ""
                }


                ${
                  healthcareIsOtherUnit
                    ? `
                      ${detailItem(
                        "Other Unit",
                        healthcareDocumenterDetails
                          .otherAdmittedUnit,
                      )}

                      ${detailItem(
                        "Admission Time",
                        formatDate(
                          healthcareDocumenterDetails
                            .unitAdmissionTime,
                        ),
                      )}
                    `
                    : ""
                }

                            </div>
            </div>


            <!-- DISPOSITION -->
            <div
              style="
                margin-top:20px;
                padding-top:16px;
                border-top:1px solid #e2e7ef;
              "
            >
              <h4 style="margin:0 0 10px">
                Disposition
              </h4>

              <div class="casualty-detail-grid">

                ${
                  healthcareIsIcu
                    ? `
                      ${detailItem(
                        "Transferred to Ward",
                        formatTriageRecordValue(
                          healthcareDocumenterDetails
                            .transferredToWard,
                        ),
                      )}

                      ${
                        healthcareDocumenterDetails
                          .transferredToWard === true
                          ? detailItem(
                              "Time of Transfer to Ward",
                              formatDate(
                                healthcareFacilityEncounter
                                  .icu_discharged_at,
                              ),
                            )
                          : ""
                      }

                      ${detailItem(
                        "Discharged from Hospital",
                        formatTriageRecordValue(
                          healthcareFacilityEncounter
                            .discharged_home,
                        ),
                      )}

                      ${
                        healthcareFacilityEncounter
                          .discharged_home === true
                          ? detailItem(
                              "Time of Discharge",
                              formatDate(
                                healthcareFacilityEncounter
                                  .hospital_discharged_at,
                              ),
                            )
                          : ""
                      }
                    `
                    : ""
                }


                ${
                  (
                    healthcareIsWard ||
                    healthcareIsOtherUnit
                  )
                    ? `
                      ${detailItem(
                        "Active Care?",
                        formatTriageRecordValue(
                          healthcareDocumenterDetails
                            .inActiveCare,
                        ),
                      )}

                      ${
                        healthcareDocumenterDetails
                          .inActiveCare === false
                          ? `
                            ${detailItem(
                              "Discharged from Hospital",
                              formatTriageRecordValue(
                                healthcareFacilityEncounter
                                  .discharged_home,
                              ),
                            )}

                            ${
                              healthcareFacilityEncounter
                                .discharged_home === true
                                ? detailItem(
                                    "Time of Discharge",
                                    formatDate(
                                      healthcareFacilityEncounter
                                        .hospital_discharged_at,
                                    ),
                                  )
                                : ""
                            }
                          `
                          : ""
                      }
                    `
                    : ""
                }


                ${
                  healthcareAdmittedUnit === "Not Admitted"
                    ? `
                      ${detailItem(
                        "Discharged from Hospital",
                        formatTriageRecordValue(
                          healthcareFacilityEncounter
                            .discharged_home,
                        ),
                      )}

                      ${
                        healthcareFacilityEncounter
                          .discharged_home === true
                          ? detailItem(
                              "Time of Discharge",
                              formatDate(
                                healthcareFacilityEncounter
                                  .hospital_discharged_at,
                              ),
                            )
                          : ""
                      }
                    `
                    : ""
                }


                ${
                  healthcareAdmittedUnit === "Unknown" ||
                  !healthcareAdmittedUnit
                    ? `
                      ${detailItem(
                        "Active Care?",
                        formatTriageRecordValue(
                          healthcareDocumenterDetails
                            .inActiveCare,
                        ),
                      )}

                      ${detailItem(
                        "Discharged from Hospital",
                        formatTriageRecordValue(
                          healthcareFacilityEncounter
                            .discharged_home,
                        ),
                      )}
                    `
                    : ""
                }

              </div>
            </div>


          </section>
          
          <section class="record-section">
            <h3>Record History</h3>

            <div class="casualty-detail-grid">
              ${detailItem(
                "Status updates",
                recordDetails?.statusHistory?.length ?? 0,
              )}

              ${detailItem(
                "Triage assessments",
                recordDetails?.triageHistory?.length ?? 0,
              )}

              ${detailItem(
                "Transport records",
                recordDetails?.transportHistory?.length ?? 0,
              )}

              ${detailItem(
                "Verification actions",
                recordDetails?.verificationHistory?.length ?? 0,
              )}

              ${detailItem(
                "Attachments",
                recordDetails?.attachments?.length ?? 0,
              )}
            </div>
          </section>

          ${renderAttachmentSection(recordDetails)}
        </div>
      </section>
    </div>
  `;
}

function closeRecordModal() {
  document.querySelector(".modal-backdrop")?.remove();
}

async function loadSingleCasualtyRecordDetails(casualtyId) {
  const encodedId = encodeURIComponent(casualtyId);

  const existingRecord = state.casualties.find(
    (record) => record.id === casualtyId,
  );

  const [
  casualtyResult,
  statusHistoryResult,
  triageHistoryResult,
  treatmentHistoryResult,
  transportHistoryResult,
  verificationHistoryResult,
  attachmentResult,
] = await Promise.allSettled([
    apiRequest(`/casualties/${encodedId}`),
    apiRequest(`/casualties/${encodedId}/status-history`),
    apiRequest(`/casualties/${encodedId}/triage-history`),
    apiRequest(`/casualties/${encodedId}/treatment-history`),
    apiRequest(`/casualties/${encodedId}/transport-history`),
    apiRequest(`/casualties/${encodedId}/verification-history`),
    apiRequest(`/attachments?casualtyIncidentId=${encodedId}`),
  ]);

  const casualty =
    casualtyResult.status === "fulfilled"
      ? casualtyResult.value.data
      : existingRecord;

  if (!casualty) {
    throw new Error("Victim record could not be found.");
  }

  return {
    casualty,

    statusHistory:
      statusHistoryResult.status === "fulfilled"
        ? statusHistoryResult.value.data || []
        : [],

    triageHistory:
      triageHistoryResult.status === "fulfilled"
        ? triageHistoryResult.value.data || []
        : [],

    treatmentHistory:
  treatmentHistoryResult.status === "fulfilled"
    ? treatmentHistoryResult.value.data || []
    : [],

transportHistory:
      transportHistoryResult.status === "fulfilled"
        ? transportHistoryResult.value.data || []
        : [],

    verificationHistory:
      verificationHistoryResult.status === "fulfilled"
        ? verificationHistoryResult.value.data || []
        : [],

    attachments:
      attachmentResult.status === "fulfilled"
        ? attachmentResult.value.data || []
        : [],
  };
}

async function loadCasualtyRecordDetails(casualtyId) {
  const primaryDetails = await loadSingleCasualtyRecordDetails(casualtyId);
  const currentCaseLink = (state.caseLinks || []).find(
    (link) => link.casualty_incident_id === casualtyId,
  );

  if (!currentCaseLink) {
    return {
      ...primaryDetails,
      matchedRecords: [primaryDetails.casualty],
      matchedRecordDetails: [primaryDetails],
    };
  }

  const matchedIds = (state.caseLinks || [])
    .filter((link) => link.case_id === currentCaseLink.case_id)
    .map((link) => link.casualty_incident_id)
    .filter(Boolean);

  const otherIds = matchedIds.filter((id) => id !== casualtyId);
  const otherDetails = await Promise.all(
    otherIds.map((id) => loadSingleCasualtyRecordDetails(id)),
  );
  const matchedRecordDetails = [
    primaryDetails,
    ...otherDetails,
  ].sort((first, second) =>
    compareText(
      matchCasingRoleLabel(matchCasingRoleBucket(first.casualty)),
      matchCasingRoleLabel(matchCasingRoleBucket(second.casualty)),
    ),
  );

  return {
    ...primaryDetails,
    matchedRecords: matchedRecordDetails.map((details) => details.casualty),
    matchedRecordDetails,
  };
}

async function openCasualtyRecordModal(casualtyId) {
  if (!casualtyId) {
    return;
  }

  try {
    const details =
      await loadCasualtyRecordDetails(casualtyId);

    closeRecordModal();

    document.body.insertAdjacentHTML(
      "beforeend",
      renderCasualtyRecordModal(
        details.casualty,
        details,
      ),
    );

    document
      .querySelectorAll("[data-close-modal]")
      .forEach((element) => {
        element.addEventListener("click", (event) => {
          if (
            event.target === element ||
            element.matches("button")
          ) {
            closeRecordModal();
          }
        });
      });

    bindVerificationReviewActions();
    bindAttachmentPreviewActions();
    bindOpenCasualtyRecord();
  } catch (error) {
    console.error(
      "Failed to load victim record details:",
      error,
    );

    showDashboardToast(
      error instanceof Error
        ? error.message
        : "Unable to load victim record.",
      "error",
    );
  }
}

function bindOpenCasualtyRecord() {
  document.querySelectorAll("[data-open-casualty]").forEach((element) => {
    if (element.dataset.openBound === "true") return;
    element.dataset.openBound = "true";

    element.addEventListener("click", (event) => {
      if (
        event.target.closest("[data-review-action]") ||
        event.target.closest("[data-delete-casualty]")
      ) {
        return;
      }
      event.stopPropagation();
      openCasualtyRecordModal(element.dataset.openCasualty);
    });
  });
}

function bindVerificationReviewActions() {
  document.querySelectorAll("[data-review-action]").forEach((button) => {
    if (button.dataset.reviewBound === "true") return;
    button.dataset.reviewBound = "true";

    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const casualtyId = button.dataset.casualtyId;
      const status = button.dataset.reviewAction;

      if (!casualtyId || !status) return;

      let notes = "";

      if (status === "rejected") {
        notes = await showDashboardTextPrompt({
          title: "Reject victim record",
          message:
            "Add the reason this victim record is being returned to the responder.",
          label: "Rejection notes",
          placeholder: "Example: Missing triage details or incorrect victim code",
          confirmLabel: "Reject record",
          cancelLabel: "Cancel",
          required: true,
          requiredMessage: "Rejection notes are required.",
        }) || "";

        if (!notes) {
          setMessage("verificationMessage", "Rejection notes are required.", "error");
          return;
        }
      }

      setMessage("verificationMessage", "Updating verification status...");

      try {
        await apiRequest(`/casualties/${encodeURIComponent(casualtyId)}/verification`, {
          method: "PATCH",
          body: JSON.stringify({
            status,
            notes,
          }),
        });

        await loadSharedData();
        closeRecordModal();
        renderCurrentView();
        bindView();
        setMessage("verificationMessage", "Verification status updated.", "success");
        showDashboardToast("Verification status updated.", "success");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to update verification status.";
        setMessage("verificationMessage", message, "error");
        showDashboardToast(message, "error");
      }
    });
  });
}

function bindDeleteCasualtyActions() {
  document.querySelectorAll("[data-delete-casualty]").forEach((button) => {
    if (button.dataset.deleteBound === "true") return;
    button.dataset.deleteBound = "true";

    button.addEventListener("click", async (event) => {
      event.stopPropagation();

      const casualtyId = button.dataset.deleteCasualty;

      if (!casualtyId) {
        return;
      }

      const confirmed = await showDashboardConfirm({
        title: "Delete victim record?",
        message:
          "This record will disappear from the web dashboard and mobile app records.",
        confirmLabel: "Delete record",
        cancelLabel: "Keep record",
        danger: true,
      });

      if (!confirmed) {
        return;
      }

      try {
        button.disabled = true;
        button.textContent = "Deleting...";

        await apiRequest(`/casualties/${encodeURIComponent(casualtyId)}`, {
          method: "DELETE",
        });

        await loadSharedData();
        renderCurrentView();
        bindView();
        setMessage(
          "verificationMessage",
          "Victim record deleted successfully.",
          "success",
        );
        showDashboardToast(
          "Victim record deleted successfully.",
          "success",
        );
      } catch (error) {
        button.disabled = false;
        button.textContent = "Delete";
        const message =
          error instanceof Error
            ? error.message
            : "Unable to delete victim record.";
        setMessage("verificationMessage", message, "error");
        showDashboardToast(
          message,
          "error",
        );
      }
    });
  });
}

function renderAdminActionLogs() {
  return renderActionLogsShell();
}

function formatAuditAction(action) {
  const labels = {
    "account.created": "Account created",
    "account.updated": "Account updated",
    "account.deleted": "Account deleted",
    "account.deactivated": "Account deactivated",
    "casualty.created": "Victim added",
    "casualty.verified": "Victim verified",
    "casualty.rejected": "Victim rejected",
    "casualty.deleted": "Victim deleted",
    "casualty.resubmitted": "Victim resubmitted",
    "casualty.updated": "Victim record updated",
    "casualty.case_name_updated": "Matched case name updated",
    "casualty.verification_updated": "Verification updated",
    "incident.created": "Incident created",
    "incident.updated": "Incident updated",
    "incident.closed": "Incident closed",
    "operational_data.reset": "Records reset",
    "healthcare_facility.created": "Healthcare facility created",
    "healthcare_facility.updated": "Healthcare facility updated",
    "evacuation_center.created": "Evacuation center created",
    "bulk_import.admin_accounts": "Bulk admin account import",
    "bulk_import.unit_accounts": "Bulk unit account import",
    "bulk_import.healthcare_facilities": "Bulk healthcare facility import",
    "bulk_import.evacuation_centers": "Bulk evacuation center import",
  };

  return labels[action] || String(action || "Unknown action")
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatAuditEntityType(entityType) {
  return String(entityType || "record")
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatAuditDetails(log) {
  const metadata = log?.metadata || {};
  const parts = [];

  if (
    typeof metadata.created === "number" ||
    typeof metadata.skipped === "number" ||
    typeof metadata.failed === "number"
  ) {
    parts.push(
      `Created ${metadata.created ?? 0}`,
      `Skipped ${metadata.skipped ?? 0}`,
      `Failed ${metadata.failed ?? 0}`,
    );
  }

  if (metadata.oldStatus || metadata.newStatus) {
    parts.push(
      `${metadata.oldStatus || "none"} -> ${metadata.newStatus || "none"}`,
    );
  }

  if (Array.isArray(metadata.updatedFields) && metadata.updatedFields.length) {
    parts.push(`Fields: ${metadata.updatedFields.join(", ")}`);
  }

  if (Array.isArray(metadata.updatedSections) && metadata.updatedSections.length) {
    parts.push(`Sections: ${metadata.updatedSections.join(", ")}`);
  }

  if (metadata.source) {
    parts.push(`Source: ${metadata.source}`);
  }

  if (metadata.incidentCode) {
    parts.push(`Incident ${metadata.incidentCode}`);
  }

  if (metadata.accountRole) {
    parts.push(`Role: ${metadata.accountRole}`);
  }

  if (metadata.scope) {
    parts.push(`Scope: ${metadata.scope}`);
  }

  return parts.length ? parts.join(" | ") : "No extra details";
}

function renderAuditLogsTable() {
  const logs = (state.auditLogs || [])
    .filter((log) => {
      if (!state.auditLogDateFilter) return true;
      return formatDateFilterValue(log.created_at) === state.auditLogDateFilter;
    })
    .sort(
      (first, second) =>
        new Date(second.created_at).getTime() -
        new Date(first.created_at).getTime(),
    );

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Action Logs</h2>
          <p class="panel-subtitle">${isSuperAdmin() ? "Audit trail for admin accounts only." : "Audit trail scoped to your admin unit, including responders and documenters you created."}</p>
        </div>
      </div>
      <div class="form-grid two" style="margin-top:16px">
        <label class="field">
          <span>Filter by date</span>
          <input
            id="auditLogDateFilterInput"
            type="date"
            value="${escapeHtml(state.auditLogDateFilter)}"
          />
        </label>
        <div class="field">
          <span>Showing</span>
          <div class="readonly-field">${logs.length} newest-first action logs</div>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Record</th>
              <th>Actor</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            ${
              logs
                .map(
                  (log) => `
                    <tr>
                      <td>${formatDate(log.created_at)}</td>
                      <td><span class="pill blue">${escapeHtml(formatAuditAction(log.action))}</span></td>
                      <td>
                        <strong>${escapeHtml(log.entity_label || "Unknown record")}</strong><br />
                        <span class="panel-subtitle">${escapeHtml(formatAuditEntityType(log.entity_type))}</span>
                      </td>
                      <td>
                        <strong>${escapeHtml(log.actor_full_name || "Unknown user")}</strong><br />
                        <span class="panel-subtitle">${escapeHtml(log.actor_role || "Unknown role")}</span>
                      </td>
                      <td>${escapeHtml(formatAuditDetails(log))}</td>
                    </tr>
                  `,
                )
                .join("") ||
              `<tr><td colspan="5"><div class="empty-state">No audit logs yet.</div></td></tr>`
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderIncidentHistory() {
  const allVisibleIncidents = state.allIncidents.length
    ? state.allIncidents
    : state.incidents;
  const incidents = filterIncidentsBySearchAndDate(allVisibleIncidents);
  const subtitle = isUnitScopedAdmin()
    ? "All official incidents created by this admin account, including active and closed incidents."
    : "All official incidents created by admin users, including active and closed incidents.";

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Incident history</h2>
          <p class="panel-subtitle">${escapeHtml(subtitle)}</p>
        </div>
      </div>
      ${renderIncidentSearchFilters(incidents.length, allVisibleIncidents.length)}
      <div class="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Hazard</th><th>Location</th><th>Status</th><th>Started</th><th>Actions</th></tr></thead>
          <tbody>
            ${incidents
              .map(
                (incident) => `
                  <tr>
                    <td>${escapeHtml(incident.incident_code)}</td>
                    <td><strong>${escapeHtml(incident.incident_name)}</strong></td>
                    <td>${escapeHtml(incident.disaster_type)}</td>
                    <td>${escapeHtml([incident.barangay, incident.municipality, incident.province].filter(Boolean).join(", "))}</td>
                    <td><span class="pill blue">${escapeHtml(incident.status)}</span></td>
                    <td>${formatDate(incident.started_at)}</td>
                    <td>
                      <div class="table-actions">
                        <button class="ghost-button mini" type="button" data-view-incident-records="${escapeHtml(incident.id)}">View records</button>
                        <button class="ghost-button mini" type="button" data-view-incident-analytics="${escapeHtml(incident.id)}">View analytics</button>
                      </div>
                    </td>
                  </tr>
                `,
              )
              .join("") || `<tr><td colspan="7"><div class="empty-state">No incidents match the current search filters.</div></td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderActionLogsShell() {
  return renderAuditLogsTable();
}

function renderRecentActivity() {
  return `
    <section class="panel">
      <h2>Recent mobile activity</h2>
      <p class="panel-subtitle">Latest victim records from responders and documenters.</p>
      <div class="table-wrap" style="margin-top:12px">
        <table>
          <thead><tr><th>Incident</th><th>Status</th><th>Verification</th><th>Reported</th></tr></thead>
          <tbody>
            ${state.recentActivity
              .map(
                (item) => `
                  <tr>
                    <td>${escapeHtml(item.incident?.incident_name || "Unknown incident")}</td>
                    <td>${escapeHtml(item.current_status)}</td>
                    <td><span class="pill orange">${escapeHtml(item.verification_status)}</span></td>
                    <td>${formatDate(item.reported_at)}</td>
                  </tr>
                `,
              )
              .join("") || `<tr><td colspan="4"><div class="empty-state">No recent activity yet.</div></td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function bindAuditLogsFilters() {
  const dateInput = qs("#auditLogDateFilterInput");

  if (!dateInput) return;

  dateInput.addEventListener("input", () => {
    state.auditLogDateFilter = dateInput.value;
    renderCurrentView();
    bindView();
  });
}

function renderCallDownList() {
  const activeStaff = state.callDownStaff.filter((staff) => staff.is_active !== false);

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Call Down List</h2>
          <p class="panel-subtitle">Extra operational staff contacts used by DMMP Staff Call Down. System account users are added automatically.</p>
        </div>
        <span class="pill blue">${activeStaff.length} active contacts</span>
      </div>
      <form id="callDownStaffForm" class="form-grid">
        <input name="staffId" type="hidden" />
        <div class="form-grid two">
          <label class="field"><span>Full name</span><input name="fullName" required placeholder="Staff full name" /></label>
          <label class="field"><span>Role / position</span><input name="rolePosition" placeholder="Doctor, nurse, driver, coordinator" /></label>
          <label class="field"><span>Contact number</span><input name="contactNumber" placeholder="Mobile or radio contact" /></label>
          <label class="field"><span>Assigned team / unit</span><input name="assignedTeamUnit" placeholder="DMMP, EMS, ER, logistics" /></label>
        </div>
        <label class="field"><span>Notes</span><textarea name="notes" placeholder="Availability, specialty, or contact instruction"></textarea></label>
        <div class="button-row">
          <button class="primary-button" type="submit" id="callDownStaffSubmitButton">Add staff contact</button>
          <button class="ghost-button" type="button" data-clear-call-down-staff-form>Clear form</button>
        </div>
        <div id="callDownStaffMessage" class="status-message" hidden></div>
      </form>
      <div class="table-wrap" style="margin-top:18px">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role / Position</th>
              <th>Contact</th>
              <th>Team / Unit</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.callDownStaff
              .map(
                (staff) => `
                  <tr>
                    <td><strong>${escapeHtml(staff.full_name || "Unnamed staff")}</strong></td>
                    <td>${escapeHtml(staff.role_position || "Not recorded")}</td>
                    <td>${escapeHtml(staff.contact_number || "Not recorded")}</td>
                    <td>${escapeHtml(staff.assigned_team_unit || "Not recorded")}</td>
                    <td><span class="pill ${staff.is_active === false ? "orange" : "green"}">${staff.is_active === false ? "Inactive" : "Active"}</span></td>
                    <td>
                      <div class="table-actions">
                        <button class="ghost-button mini" type="button" data-edit-call-down-staff="${escapeHtml(staff.id)}">Edit</button>
                        ${
                          staff.is_active === false
                            ? `<button class="secondary-button mini" type="button" data-activate-call-down-staff="${escapeHtml(staff.id)}">Reactivate</button>`
                            : `<button class="danger-button mini" type="button" data-deactivate-call-down-staff="${escapeHtml(staff.id)}">Deactivate</button>`
                        }
                      </div>
                    </td>
                  </tr>
                `,
              )
              .join("") || `<tr><td colspan="6"><div class="empty-state">No call down staff contacts yet.</div></td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function setCallDownStaffForm(staff = null) {
  const form = qs("#callDownStaffForm");
  if (!form) return;

  form.elements.staffId.value = staff?.id || "";
  form.elements.fullName.value = staff?.full_name || "";
  form.elements.rolePosition.value = staff?.role_position || "";
  form.elements.contactNumber.value = staff?.contact_number || "";
  form.elements.assignedTeamUnit.value = staff?.assigned_team_unit || "";
  form.elements.notes.value = staff?.notes || "";

  const button = qs("#callDownStaffSubmitButton");
  if (button) {
    button.textContent = staff ? "Save staff contact" : "Add staff contact";
  }
}

function bindCallDownStaffActions() {
  const form = qs("#callDownStaffForm");

  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      if (form.dataset.submitting === "true") return;

      const staffId = formValue(form, "staffId");
      const isEditing = Boolean(staffId);
      const payload = {
        fullName: formValue(form, "fullName"),
        rolePosition: nullableFormText(form, "rolePosition"),
        contactNumber: nullableFormText(form, "contactNumber"),
        assignedTeamUnit: nullableFormText(form, "assignedTeamUnit"),
        notes: nullableFormText(form, "notes"),
      };

      if (!isEditing) {
        const isExactDuplicate = state.callDownStaff.some(
          (staff) =>
            staff.is_active !== false &&
            staff.full_name?.trim() === payload.fullName.trim() &&
            (staff.role_position || null) === payload.rolePosition &&
            (staff.contact_number || null) === payload.contactNumber &&
            (staff.assigned_team_unit || null) === payload.assignedTeamUnit &&
            (staff.notes || null) === payload.notes,
        );

        if (isExactDuplicate) {
          setMessage(
            "callDownStaffMessage",
            "This call-down staff contact already exists.",
            "error",
          );
          return;
        }
      }

      form.dataset.submitting = "true";
      const submitButton = qs("#callDownStaffSubmitButton");
      if (submitButton) submitButton.disabled = true;

      try {
        setMessage("callDownStaffMessage", isEditing ? "Saving staff contact..." : "Adding staff contact...");
        await apiRequest(
          isEditing
            ? `/call-down-staff/${encodeURIComponent(staffId)}`
            : "/call-down-staff",
          {
            method: isEditing ? "PATCH" : "POST",
            body: JSON.stringify(payload),
          },
        );
        await loadSharedData();
        renderCurrentView();
        bindView();
        setMessage("callDownStaffMessage", isEditing ? "Staff contact saved." : "Staff contact added.", "success");
      } catch (error) {
        setMessage("callDownStaffMessage", getErrorMessage(error), "error");
      } finally {
        form.dataset.submitting = "false";
        if (submitButton) submitButton.disabled = false;
      }
    });
  }

  qs("[data-clear-call-down-staff-form]")?.addEventListener("click", () => {
    setCallDownStaffForm(null);
  });

  document.querySelectorAll("[data-edit-call-down-staff]").forEach((button) => {
    button.addEventListener("click", () => {
      const staff = state.callDownStaff.find(
        (item) => item.id === button.dataset.editCallDownStaff,
      );
      setCallDownStaffForm(staff || null);
      qs("#callDownStaffForm")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  document
    .querySelectorAll("[data-deactivate-call-down-staff], [data-activate-call-down-staff]")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        if (button.dataset.actionBusy === "true") return;

        const staffId =
          button.dataset.deactivateCallDownStaff ||
          button.dataset.activateCallDownStaff;
        const isActive = Boolean(button.dataset.activateCallDownStaff);

        if (!staffId) return;

        button.dataset.actionBusy = "true";
        button.disabled = true;

        try {
          await apiRequest(`/call-down-staff/${encodeURIComponent(staffId)}`, {
            method: "PATCH",
            body: JSON.stringify({ isActive }),
          });
          await loadSharedData();
          renderCurrentView();
          bindView();
          showDashboardToast(
            isActive ? "Staff contact reactivated." : "Staff contact deactivated.",
            "success",
          );
        } catch (error) {
          showDashboardToast(getErrorMessage(error), "error");
        } finally {
          button.dataset.actionBusy = "false";
          button.disabled = false;
        }
      });
    });
}

const incidentTimelineFields = [
  ["disasterOccurredAt", "Incident Onset", "disaster_occurred_at"],
  ["eventNotificationAt", "Event Notification", "event_notification_at"],
  ["dmmpActivatedAt", "Activation of DMMP", "dmmp_activated_at"],
  [
    "medicalCoordinatorNotifiedAt",
    "Notification of First Appropriate Staff Person to Assume Medical Management Coordination Role",
    "medical_coordinator_notified_at",
  ],
  ["firstEmsOnSceneAt", "First EMS Vehicle Arrived", "first_ems_on_scene_at"],
  ["triageOrderedAt", "Triage Ordered", "triage_ordered_at"],
  ["sceneDemobilizedAt", "Scene Demobilized", "scene_demobilized_at"],
];

const coordinationFields = [
  ["initialActionsRating", "Initial actions", "initial_actions_rating"],
  ["sceneCoordinationRating", "Scene coordination", "scene_coordination_rating"],
  ["systemCoordinationRating", "System coordination", "system_coordination_rating"],
  ["communicationsRating", "Communications", "communications_rating"],
  ["resourceManagementRating", "Resource management", "resource_management_rating"],
];

const disruptionOptions = ["none", "minimal", "moderate", "total", "unknown"];
const safetyOptions = ["yes", "no", "unknown"];

const incidentManagementSections = [
  ["edit-incident", "Edit Incident", true, "accent"],
  ["incident-control", "Incident Control", false],
  ["sitrep-close", "SitRep & Close Incident", true, "accent"],
  ["timeline", "Response Timeline", true],
  ["dmmp-safety", "DMMP & Responder Safety", true],
  ["coordination", "Coordination Assessment", true],
  ["deactivation", "Deactivation & Continuity", true],
  ["scene-clearance", "Scene Clearance", true],
  ["onsite-triage", "Onsite Triage", false],
  ["facility-triage", "Facility Triage", false],
  ["onsite-care", "Onsite Care", false],
  ["survivor-distribution", "Survivor Distribution", false],
  ["ed-resources", "ED Resources", false],
  ["hospital-resources", "Hospital Resources", false],
  ["morbidity-mortality", "Morbidity & Mortality", false],
];

async function loadIncidentManagementDetails(incidentId, options = {}) {
  const { renderLoading = true } = options;

  state.loadingIncidentManagementId = incidentId;

  if (renderLoading) {
    renderCurrentView();
    bindView();
  }

  const endpoints = {
    actingIc: `/incidents/${encodeURIComponent(incidentId)}/acting-ic`,
    analytics: `/incidents/${encodeURIComponent(incidentId)}/analytics`,
    timeline: `/incidents/${encodeURIComponent(incidentId)}/timeline`,
    dmmpStaff: `/incidents/${encodeURIComponent(incidentId)}/dmmp-staff`,
    dmmpStaffSummary: `/incidents/${encodeURIComponent(incidentId)}/dmmp-staff-summary`,
    coordination: `/incidents/${encodeURIComponent(incidentId)}/coordination-assessment`,
    responderSafety: `/incidents/${encodeURIComponent(incidentId)}/responder-safety-report`,
    deactivation: `/incidents/${encodeURIComponent(incidentId)}/deactivation-continuity`,
    facilityOperational: `/incidents/${encodeURIComponent(incidentId)}/facility-operational-summary`,
    onsiteTriage: `/incidents/${encodeURIComponent(incidentId)}/onsite-triage-summary`,
    facilityTriage: `/incidents/${encodeURIComponent(incidentId)}/facility-triage-summary`,
    onsiteCare: `/incidents/${encodeURIComponent(incidentId)}/onsite-care-summary`,
    sceneClearance: `/incidents/${encodeURIComponent(incidentId)}/scene-clearance-summary`,
    survivorDistribution: `/incidents/${encodeURIComponent(incidentId)}/survivor-distribution-summary`,
    edResources: `/incidents/${encodeURIComponent(incidentId)}/ed-resource-summary`,
    hospitalResources: `/incidents/${encodeURIComponent(incidentId)}/hospital-resources`,
    hospitalResourceSummary: `/incidents/${encodeURIComponent(incidentId)}/hospital-resource-summary`,
    morbidityMortality: `/incidents/${encodeURIComponent(incidentId)}/morbidity-mortality-summary`,
  };

  const results = await Promise.allSettled(
    Object.entries(endpoints).map(async ([key, path]) => {
      const response = await apiRequest(path);
      return [key, response];
    }),
  );

  state.incidentManagementDetails[incidentId] = results.reduce((details, result) => {
    if (result.status === "fulfilled") {
      const [key, response] = result.value;
      details[key] = response;
    }
    return details;
  }, {});
  if (state.loadingIncidentManagementId === incidentId) {
    state.loadingIncidentManagementId = null;
  }
}

function getIncidentManagementPermission(incident, details = {}) {
  const assignment = details.actingIc?.data;
  if (assignment) {
    return Boolean(assignment.canManageIncident);
  }

  return isAdminRole();
}

function getActingIcUserLabel(user) {
  return user?.full_name || user?.email || "Unnamed user";
}

function renderIncidentActingIcPanel(incident, details) {
  const assignment = details.actingIc?.data;
  if (!assignment) return "";

  const activeDelegation = assignment.activeDelegation;
  const backups = assignment.backups || [];
  const activeName = getActingIcUserLabel(activeDelegation?.actingUser);
  const isClosed = isIncidentManagementLocked(incident);
  const canDesignate = Boolean(assignment.canDelegate) && !isClosed;
  const canResume = Boolean(assignment.canResume) && Boolean(activeDelegation);
  const canManageResponsibleOfficers =
    !isClosed &&
    ["super_admin", "admin", "administrator"].includes(state.user?.role) &&
    (assignment.isSuperAdmin || assignment.isPrimaryOwner);
  const responsibleOfficers = state.unitUsers.filter(
    (user) =>
      user.role === "responsible_officer" &&
      user.created_by === incident.created_by,
  );
  const availableUsers = state.unitUsers.filter(
    (user) =>
      user.is_active !== false &&
      user.role !== "responsible_officer" &&
      user.id !== incident.created_by &&
      !backups.some((backup) => backup.user_id === user.id),
  );

  return `
    <section class="incident-acting-ic-panel" aria-labelledby="actingIcTitle-${escapeHtml(incident.id)}">
      <div class="incident-acting-ic-header">
        <div>
          <span class="eyebrow">Incident control</span>
          <h3 id="actingIcTitle-${escapeHtml(incident.id)}">Acting Incident Commander</h3>
          <p>Permanent ownership stays with the primary admin. Delegation only changes who may manage this incident until ownership is resumed.</p>
        </div>
        <span class="pill ${activeDelegation ? "orange" : "blue"}">${activeDelegation ? "Delegated" : "Primary owner"}</span>
      </div>
      ${activeDelegation
        ? `<div class="incident-acting-ic-active" role="status">
            <strong>${escapeHtml(activeName)} is the Acting IC.</strong>
            <span>Delegated ${escapeHtml(formatDate(activeDelegation.delegated_at))}${activeDelegation.reason ? ` · ${escapeHtml(activeDelegation.reason)}` : ""}</span>
            ${canResume ? `<button class="secondary-button" type="button" data-resume-primary-ownership="${escapeHtml(incident.id)}">Resume Primary Ownership</button>` : ""}
          </div>`
        : `<div class="incident-acting-ic-active"><strong>No Acting IC is active.</strong><span>The primary admin can manage this incident.</span></div>`}
      ${backups.length
        ? `<div class="incident-acting-ic-backups"><strong>Designated backup ICs</strong>${backups
            .map(
              (backup) => `
                <div class="incident-acting-ic-backup-row">
                  <span>${escapeHtml(getActingIcUserLabel(backup.user))} <small>${escapeHtml(roleLabel(backup.user?.role))}</small></span>
                  ${canDesignate && !activeDelegation ? `<button class="ghost-button mini" type="button" data-remove-acting-ic-backup="${escapeHtml(incident.id)}" data-acting-ic-user-id="${escapeHtml(backup.user_id)}">Remove</button>` : ""}
                </div>
              `,
            )
            .join("")}</div>`
        : `<p class="incident-acting-ic-empty">No Acting IC has been designated for this incident.</p>`}
      ${canDesignate && !activeDelegation
        ? `<div class="incident-acting-ic-designation">
            <div class="incident-acting-ic-designation-copy">
              <span class="eyebrow">Acting IC coverage</span>
              <strong>Designate an Acting Incident Commander</strong>
              <p>Select an active unit user who can take control when needed.</p>
            </div>
            <form class="incident-acting-ic-form" data-designate-acting-ic-form="${escapeHtml(incident.id)}">
            <label>
              <span>Designate Acting IC</span>
              <div class="incident-acting-ic-picker" data-acting-ic-picker>
                <input type="hidden" name="userId" data-acting-ic-value />
                <button class="incident-acting-ic-picker-trigger" type="button" data-acting-ic-trigger aria-haspopup="listbox" aria-expanded="false" ${availableUsers.length ? "" : "disabled"}>
                  <span data-acting-ic-selected>Select an active unit user</span>
                  <span class="incident-acting-ic-picker-chevron" aria-hidden="true">&#9662;</span>
                </button>
                <div class="incident-acting-ic-picker-menu" data-acting-ic-menu hidden>
                  <input class="incident-acting-ic-picker-search" type="search" placeholder="Search by name or role" data-acting-ic-search />
                  <div class="incident-acting-ic-picker-options" role="listbox" aria-label="Available backup IC users">
                    ${availableUsers
                      .map((user) => {
                        const name = getActingIcUserLabel(user);
                        const role = roleLabel(user.role);
                        return `<button class="incident-acting-ic-picker-option" type="button" role="option" data-acting-ic-option data-user-id="${escapeHtml(user.id)}" data-search-text="${escapeHtml(`${name} ${role}`.toLowerCase())}">
                          <span class="incident-acting-ic-picker-option-name">${escapeHtml(name)}</span>
                          <span class="incident-acting-ic-picker-option-role">${escapeHtml(role)}</span>
                        </button>`;
                      })
                      .join("") || `<span class="incident-acting-ic-picker-empty">No active unit users are available.</span>`}
                  </div>
                </div>
              </div>
            </label>
            <button class="primary-button" type="submit" ${availableUsers.length ? "" : "disabled"}>Save Acting IC</button>
            </form>
          </div>`
        : ""}
      ${canDesignate && backups.length && !activeDelegation
        ? `<button class="primary-button" type="button" data-delegate-acting-ic="${escapeHtml(incident.id)}">Delegate Incident Control</button>`
        : ""}
      ${canManageResponsibleOfficers
        ? `<section class="incident-responsible-officer-section" aria-labelledby="responsibleOfficerTitle-${escapeHtml(incident.id)}">
            <div class="incident-acting-ic-designation-copy">
              <span class="eyebrow">Responsible officer access</span>
              <strong id="responsibleOfficerTitle-${escapeHtml(incident.id)}">Create a Responsible Officer account</strong>
              <p>Responsible Officers can sign in to the web dashboard and access Incident Management and Incident Analytics without incident delegation.</p>
            </div>
            <form class="responsible-officer-form" data-responsible-officer-form="${escapeHtml(incident.id)}">
              <div class="form-grid three">
                <label class="field"><span>Name</span><input name="fullName" required placeholder="Full name" /></label>
                <label class="field"><span>Email</span><input name="email" type="email" required placeholder="name@example.com" /></label>
                <label class="field"><span>Password</span><input name="password" type="password" minlength="6" required placeholder="At least 6 characters" /></label>
              </div>
              <div class="button-row">
                <button class="primary-button" type="submit">Create Responsible Officer</button>
              </div>
            </form>
            <div class="incident-responsible-officer-list">
              <div class="section-card-header compact">
                <div><h4>Responsible Officer accounts</h4><p class="panel-subtitle">Accounts created under this admin unit.</p></div>
              </div>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>
                    ${responsibleOfficers.map((user) => `
                      <tr>
                        <td><strong>${escapeHtml(user.full_name || "Unnamed account")}</strong></td>
                        <td>${escapeHtml(user.email || "No email")}</td>
                        <td><span class="pill ${user.is_active ? "green" : "red"}">${user.is_active ? "Active" : "Suspended"}</span></td>
                        <td class="table-actions">
                          <button class="ghost-button mini" type="button" data-edit-account="${escapeHtml(user.id)}">Edit</button>
                          <button class="ghost-button mini" type="button" data-toggle-responsible-officer="${escapeHtml(user.id)}" data-responsible-officer-active="${user.is_active ? "true" : "false"}">${user.is_active ? "Suspend" : "Reactivate"}</button>
                        </td>
                      </tr>
                    `).join("") || `<tr><td colspan="4"><div class="empty-state">No Responsible Officer accounts created yet.</div></td></tr>`}
                  </tbody>
                </table>
              </div>
            </div>
            <div id="responsibleOfficerMessage-${escapeHtml(incident.id)}" class="status-message" hidden></div>
          </section>`
        : ""}
      <div id="actingIcMessage-${escapeHtml(incident.id)}" class="status-message" hidden></div>
    </section>
  `;
}

function renderIncidentManagement() {
  const sourceIncidents = state.allIncidents.length ? state.allIncidents : state.incidents;
  const incidents = filterIncidentsBySearchAndDate(sourceIncidents);

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Incident Management</h2>
          <p class="panel-subtitle">Manage every incident record, including active, closed, archived, and draft incidents.</p>
        </div>
        <span class="pill blue">${sourceIncidents.length} incidents</span>
      </div>
      ${renderIncidentSearchFilters(incidents.length, sourceIncidents.length)}
      <div class="incident-management-list">
        ${
          incidents
            .map((incident) => renderIncidentManagementItem(incident))
            .join("") || `<div class="empty-state">No incidents found.</div>`
        }
      </div>
      <div id="incidentManagementMessage" class="status-message" hidden></div>
    </section>
    ${renderIncidentSectionModal()}
  `;
}

function renderActingIcWorkspace() {
  const isResponsibleOfficer = responsibleOfficerRolesForWeb.includes(state.user?.role);
  const assignedIncidentIds = new Set(
    state.actingIcAssignments.map((assignment) => assignment.incident_id),
  );
  const sourceIncidents = [...state.allIncidents, ...state.incidents].filter(
    (incident, index, all) =>
      (isResponsibleOfficer || assignedIncidentIds.has(incident.id)) &&
      all.findIndex((candidate) => candidate.id === incident.id) === index,
  );

  return `
    <section class="panel acting-ic-workspace">
      <div class="panel-header">
        <div>
          <span class="eyebrow">Incident command</span>
          <h2>${isResponsibleOfficer ? "Responsible Officer Workspace" : "Acting IC Workspace"}</h2>
          <p class="panel-subtitle">${isResponsibleOfficer ? "Read-only access to Incident Management and Incident Analytics for your admin unit." : "You have temporary management access only for the incident assigned to you. Your responder account and unit scope remain unchanged."}</p>
        </div>
        <span class="pill ${isResponsibleOfficer ? "blue" : "orange"}">${sourceIncidents.length} ${isResponsibleOfficer ? "available" : "assigned"}</span>
      </div>
      <div class="status-message ${isResponsibleOfficer ? "info" : "warning"}">${isResponsibleOfficer ? "Responsible Officer access is read-only. Incident changes remain with the primary admin or Acting IC." : "Primary ownership remains with the original admin. Your access ends when primary ownership is resumed."}</div>
      <div class="incident-management-list">
        ${sourceIncidents.map((incident) => renderIncidentManagementItem(incident)).join("") || `<div class="empty-state">The assigned incident is not currently available. Refresh or contact the primary IC.</div>`}
      </div>
      <div id="incidentManagementMessage" class="status-message" hidden></div>
    </section>
    ${renderIncidentSectionModal()}
  `;
}

function renderIncidentManagementItem(incident) {
  const isExpanded = state.expandedIncidentId === incident.id;
  const isCurrentIncident =
    isExpanded || state.activeIncidentSectionModal?.incidentId === incident.id;
  const location = [incident.barangay, incident.municipality, incident.province]
    .filter(Boolean)
    .join(", ");
  const details = state.incidentManagementDetails[incident.id];
  const isLoading = state.loadingIncidentManagementId === incident.id;

  return `
    <article class="incident-management-item ${isCurrentIncident ? "is-current" : ""}">
      <button class="incident-management-toggle" type="button" data-incident-toggle="${escapeHtml(incident.id)}" aria-expanded="${isExpanded ? "true" : "false"}"${isCurrentIncident ? ' aria-current="true"' : ""}>
        <div>
          <span class="eyebrow">${escapeHtml(incident.incident_code)}</span>
          <h3>${escapeHtml(incident.incident_name)}</h3>
          <p>${escapeHtml(location || incident.description || "No location recorded")}</p>
        </div>
        <div class="incident-management-meta">
          ${isCurrentIncident ? '<span class="pill blue incident-current-pill">Currently editing</span>' : ""}
          <span class="pill ${incident.status === "active" ? "green" : "blue"}">${escapeHtml(roleLabel(incident.status))}</span>
          <span>${formatDate(incident.started_at)}</span>
          <strong>${isExpanded ? "Collapse" : "Expand"}</strong>
        </div>
      </button>
      ${
        isExpanded
          ? isLoading
            ? `<div class="incident-management-body"><div class="empty-state">Loading incident sections...</div></div>`
            : renderIncidentManagementSections(incident, details || {})
          : ""
      }
    </article>
  `;
}

function getIncidentSectionLauncherSubtitle(sectionId, canEdit, details) {
  const incident = details?.incident;
  if (canEdit && isIncidentManagementLocked(incident)) {
    return "Locked after closure";
  }

  if (sectionId === "incident-control") {
    const assignment = details?.actingIc?.data;
    if (assignment?.activeDelegation?.actingUser) {
      return `${getActingIcUserLabel(assignment.activeDelegation.actingUser)} is Acting IC`;
    }
    return "Designate or delegate incident control";
  }

  if (sectionId === "dmmp-safety") {
    return canEdit ? "View or edit" : "View summary";
  }

  return canEdit ? "View or edit" : "View summary";
}

function renderIncidentManagementSections(incident, details) {
  const sectionDetails = {
    ...details,
    incident,
  };
  const isClosed = String(incident?.status || "").toLowerCase() === "closed";

  return `
    <div class="incident-management-body">
      ${isClosed
        ? `<div class="incident-final-sitrep-ready" role="status">
            <strong>INCIDENT CLOSED</strong>
            <span>Final SitRep is now available for export.</span>
          </div>`
        : ""}
      ${isIncidentManagementLocked(incident)
        ? `<div class="status-message warning incident-management-lock-notice">This incident is ${escapeHtml(roleLabel(incident.status))}. Incident management sections are view-only.</div>`
        : ""}
      <div class="section-launcher-grid">
        ${incidentManagementSections
          .map(
            ([id, title, canEdit]) => `
              <button class="section-launcher ${["edit-incident", "incident-control", "sitrep-close"].includes(id) ? "section-launcher-control" : canEdit ? "section-launcher-editable" : ""}" type="button" data-open-incident-section="${id}" data-incident-id="${escapeHtml(incident.id)}">
                <span>${escapeHtml(title)}</span>
                <small>${escapeHtml(getIncidentSectionLauncherSubtitle(id, canEdit && getIncidentManagementPermission(incident, details), sectionDetails))}</small>
              </button>
            `,
          )
          .join("")}
      </div>
    </div>
  `;
}

function getIncidentSectionMeta(sectionId) {
  const found = incidentManagementSections.find(([id]) => id === sectionId);
  return found
    ? { id: found[0], title: found[1], canEdit: found[2] }
    : null;
}

function getIncidentById(incidentId) {
  return [...state.allIncidents, ...state.incidents].find(
    (incident) => incident.id === incidentId,
  );
}

function isIncidentManagementLocked(incident) {
  return ["closed", "archived"].includes(
    String(incident?.status || "").toLowerCase(),
  );
}

function renderIncidentSectionModal() {
  const modal = state.activeIncidentSectionModal;
  if (!modal) return "";

  const incident = getIncidentById(modal.incidentId);
  const meta = getIncidentSectionMeta(modal.section);

  if (!incident || !meta) return "";

  const details = state.incidentManagementDetails[incident.id] || {};
  const isLocked = isIncidentManagementLocked(incident);
  const canManageIncident = getIncidentManagementPermission(incident, details);
  const isEditMode = Boolean(modal.editMode) && !isLocked && canManageIncident;
  const modalBody = isEditMode
    ? renderIncidentSectionEditContent(incident, details, meta.id)
    : renderIncidentSectionViewContent(incident, details, meta.id);

  return `
    <div class="modal-backdrop" data-close-incident-section-modal>
      <section class="record-modal incident-section-modal ${meta.id === "incident-control" ? "incident-control-modal" : ""}" role="dialog" aria-modal="true" aria-labelledby="incidentSectionModalTitle">
        <div class="modal-header">
          <div>
            <span class="eyebrow">${escapeHtml(incident.incident_code)}</span>
            <h2 id="incidentSectionModalTitle">${escapeHtml(meta.title)}</h2>
            <p>${escapeHtml(incident.incident_name)}</p>
          </div>
          <button class="icon-button" type="button" data-close-incident-section-modal aria-label="Close section">&times;</button>
        </div>
        <div class="modal-body">
          ${(!canManageIncident || isLocked) && meta.canEdit
            ? `<div class="status-message warning modal-lock-notice">This incident is ${escapeHtml(roleLabel(incident.status))}. This section is view-only and cannot be edited unless the incident is reopened.</div>`
            : ""}
          ${modalBody}
        </div>
        <div class="modal-footer">
          <div id="incidentSectionModalMessage" class="status-message modal-inline-message" hidden></div>
          <div class="modal-footer-spacer"></div>
          <button class="ghost-button" type="button" data-close-incident-section-modal>Close</button>
          ${
            meta.canEdit && canManageIncident && !isLocked && meta.id !== "sitrep-close"
              ? isEditMode
                ? `<button class="primary-button" type="button" form="incidentSectionEditForm" data-save-incident-section>Save</button>`
                : `<button class="primary-button" type="button" data-edit-incident-section>Edit</button>`
              : ""
          }
        </div>
      </section>
    </div>
  `;
}

function renderIncidentSectionEditContent(incident, details, sectionId) {
  switch (sectionId) {
    case "timeline":
      return renderTimelineManagementForm(incident, details, true);
    case "dmmp-safety":
      return `
        <section class="incident-section-card">
          <div class="section-card-header">
            <div>
              <h3>Responder Safety</h3>
              <p class="panel-subtitle">Responder safety status and incident-level safety summary.</p>
            </div>
          </div>
          ${renderResponderSafetySummaryView(details)}
        </section>
        ${renderDmmpStaffManagement(
          details.dmmpStaff?.data || [],
          details.dmmpStaffSummary?.data,
          true,
        )}
      `;
    case "coordination":
      return renderCoordinationManagementForm(details.coordination?.data, true);
    case "deactivation":
      return renderDeactivationManagementForm(details, true);
    case "scene-clearance":
      return renderSceneClearanceManagementForm(details, true);
    case "hospital-resources":
      return renderHospitalResourcesManagementForm(
        details.hospitalResources?.data,
        details.hospitalResourceSummary?.data,
        true,
      );
    case "edit-incident":
      return renderIncidentEditForm(incident);
    default:
      return renderIncidentSectionViewContent(incident, details, sectionId);
  }
}

function renderIncidentSectionViewContent(incident, details, sectionId) {
  switch (sectionId) {
    case "timeline":
      return renderIncidentTimelineView(incident, details);
    case "dmmp-safety":
      return `
        <section class="incident-section-card">
          <div class="section-card-header">
            <div>
              <h3>Responder Safety</h3>
              <p class="panel-subtitle">Responder safety status and incident-level safety summary.</p>
            </div>
          </div>
          ${renderResponderSafetySummaryView(details)}
        </section>
        <section class="incident-section-card">
          <div class="section-card-header">
            <div>
              <h3>DMMP Staff Call-down</h3>
              <p class="panel-subtitle">Staff call-down summary and arrival status.</p>
            </div>
          </div>
          ${renderDmmpStaffView(
            details.dmmpStaff?.data || [],
            details.dmmpStaffSummary?.data,
          )}
        </section>
      `;
    case "coordination":
      return renderKeyValueSection([
        ...coordinationFields.map(([, label, key]) => [
          label,
          details.coordination?.data?.[key] ?? "Not recorded",
        ]),
        ["Assessed at", formatDate(details.coordination?.data?.assessed_at)],
        ["Notes", details.coordination?.data?.notes || "Not recorded"],
      ]);
    case "deactivation":
      return renderDeactivationSummaryView(details);
    case "onsite-triage":
      return renderSummaryFacts(details.onsiteTriage?.data);
    case "facility-triage":
      return renderSummaryFacts(details.facilityTriage?.data, null);
    case "onsite-care":
      return renderSummaryFacts(details.onsiteCare?.data);
    case "scene-clearance":
      return renderSceneClearanceView(details.sceneClearance?.data);
    case "survivor-distribution":
      return renderSurvivorDistributionView(details.survivorDistribution?.data);
    case "ed-resources":
      return renderEdResourceView(details.edResources?.data);
    case "hospital-resources":
      return renderHospitalResourceSummaryView(details);
    case "morbidity-mortality":
      return renderMorbidityMortalityView(details.morbidityMortality?.data);
    case "incident-control":
      return renderIncidentActingIcPanel(incident, details);
    case "sitrep-close":
      return renderSitrepAndCloseSection(
        incident,
        getIncidentManagementPermission(incident, details),
      );
    case "edit-incident":
      return renderIncidentEditView(incident);
    default:
      return `<div class="empty-state">Section unavailable.</div>`;
  }
}

function renderIncidentEditView(incident) {
  const triageModeLabel = incident.triage_mode === "both"
    ? "Both"
    : incident.triage_mode === "unassisted"
      ? "Unassisted"
      : "Assisted";

  return renderKeyValueSection([
    ["Incident code", incident.incident_code],
    ["Incident name", incident.incident_name],
    ["Type of hazard", incident.disaster_type],
    ["Triage mode", triageModeLabel],
    ["Incident exact location", incident.description || "Not recorded"],
    ["Barangay", incident.barangay || "Not recorded"],
    ["Municipality / City", incident.municipality || "Not recorded"],
    ["Province", incident.province || "Not recorded"],
    ["Status", roleLabel(incident.status)],
    ["Incident onset", formatDate(incident.started_at)],
    ["Closed / ended at", formatDate(incident.ended_at)],
  ]);
}

function renderIncidentEditForm(incident) {
  const hazardOptions = hazardTypes.includes(incident.disaster_type)
    ? hazardTypes
    : [incident.disaster_type, ...hazardTypes].filter(Boolean);

  return `
    <form id="incidentSectionEditForm" class="incident-section-card" data-incident-section-form="edit-incident">
      <div class="section-card-header">
        <div>
          <h3>Edit Incident</h3>
          <p class="panel-subtitle">Update the official incident fields synced to the mobile app.</p>
        </div>
      </div>
      <div class="form-grid two">
        <label class="field">
          <span>Incident name</span>
          <input name="incidentName" required value="${escapeHtml(incident.incident_name)}" />
        </label>
        <label class="field">
          <span>Type of hazard</span>
          <select name="disasterType" required>
            ${hazardOptions
              .map(
                (item) =>
                  `<option ${item === incident.disaster_type ? "selected" : ""}>${escapeHtml(item)}</option>`,
              )
              .join("")}
          </select>
        </label>
      </div>
      <label class="field">
        <span>Triage mode</span>
        <select name="triageMode" required>
          ${[
            ["assisted", "Assisted"],
            ["unassisted", "Unassisted"],
            ["both", "Both"],
          ]
            .map(
              ([value, label]) =>
                `<option value="${value}" ${value === (incident.triage_mode || "assisted") ? "selected" : ""}>${label}</option>`,
            )
            .join("")}
        </select>
        <small class="field-hint">Controls which triage workflows responders can use for this incident.</small>
      </label>
      <label class="field">
        <span>Incident exact location</span>
        <input name="description" value="${escapeHtml(incident.description || "")}" placeholder="Street, landmark, building, purok, or coordinates" />
      </label>
      <div class="form-grid three">
        <label class="field">
          <span>Barangay</span>
          <input name="barangay" value="${escapeHtml(incident.barangay || "")}" />
        </label>
        <label class="field">
          <span>Municipality / City</span>
          <input name="municipality" value="${escapeHtml(incident.municipality || "")}" />
        </label>
        <label class="field">
          <span>Province</span>
          <input name="province" value="${escapeHtml(incident.province || "")}" />
        </label>
      </div>
      <div class="form-grid three">
        <label class="field">
          <span>Incident onset</span>
          <input name="startedAt" type="datetime-local" value="${toLocalDateTimeInput(incident.started_at)}" />
        </label>
        <label class="field">
          <span>Closed / ended at</span>
          <input name="endedAt" type="datetime-local" value="${toLocalDateTimeInput(incident.ended_at)}" />
        </label>
        <label class="field">
          <span>Status</span>
          <select name="status">
            ${["draft", "active", "closed", "archived"]
              .map(
                (status) =>
                  `<option value="${status}" ${status === incident.status ? "selected" : ""}>${escapeHtml(roleLabel(status))}</option>`,
              )
              .join("")}
          </select>
        </label>
      </div>
      <div id="editIncidentMessage" class="status-message" hidden></div>
    </form>
  `;
}

function renderKeyValueSection(rows) {
  return `
    <div class="summary-facts">
      ${rows
        .map(
          ([label, value]) => `
            <div>
              <span>${escapeHtml(label)}</span>
              <strong>${escapeHtml(value ?? "Not recorded")}</strong>
            </div>
          `,
        )
        .join("")}
    </div>
  `;
}

function timelineSortValue(value) {
  const timestamp = new Date(value || "").getTime();
  return Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : timestamp;
}

function getIncidentTimelineValue(incident, timeline, name, key) {
  return name === "disasterOccurredAt" ? incident?.started_at : timeline?.[key];
}

function getAnalyticsTimelineVisualAt(details, key) {
  const items = details?.analytics?.data?.timelineVisuals || [];
  const found = items.find((item) => item?.key === key);

  return found?.at || null;
}

function normalizeCustomTimelineEvents(value) {
  return Array.isArray(value)
    ? value
        .map((event, index) => ({
          id: event?.id || `custom-${index + 1}`,
          label: String(event?.label || "").trim(),
          at: event?.at || null,
        }))
        .filter((event) => event.label || event.at)
    : [];
}

function renderCustomTimelineEventRow(event = {}, index = 0) {
  return `
    <div class="custom-timeline-row" data-custom-timeline-row>
      <input type="hidden" data-custom-timeline-field="id" value="${escapeHtml(event.id || `custom-${index + 1}`)}" />
      <label class="field">
        <span>Custom event name</span>
        <input data-custom-timeline-field="label" placeholder="Example: Arrival of food" value="${escapeHtml(event.label || "")}" />
      </label>
      <label class="field timeline-timepoint-field">
        <span>Custom event time</span>
        <div class="timeline-timepoint-control">
          <input
            data-custom-timeline-field="at"
            inputmode="text"
            placeholder="MM/DD/YYYY HH:MM AM/PM"
            value="${escapeHtml(formatManualDateTimeInput(event.at))}"
          />
          <button class="ghost-button mini" type="button" data-use-current-custom-timeline-time>Use current time</button>
        </div>
      </label>
      <button class="ghost-button mini custom-timeline-remove" type="button" data-remove-custom-timeline-event>Remove</button>
    </div>
  `;
}

function renderSavedCustomTimelineEvent(event = {}, index = 0) {
  return `
    <div class="custom-timeline-saved-row" data-custom-timeline-row data-custom-timeline-saved-row>
      <input type="hidden" data-custom-timeline-field="id" value="${escapeHtml(event.id || `custom-${index + 1}`)}" />
      <input type="hidden" data-custom-timeline-field="label" value="${escapeHtml(event.label || "")}" />
      <input type="hidden" data-custom-timeline-field="at" value="${escapeHtml(event.at || "")}" />
      <div class="custom-timeline-saved-copy">
        <strong>${escapeHtml(event.label || "Custom event")}</strong>
        <time>${escapeHtml(formatDate(event.at))}</time>
      </div>
      <div class="custom-timeline-saved-actions">
        <button class="ghost-button mini" type="button" data-edit-custom-timeline-event>Edit</button>
        <button class="ghost-button mini custom-timeline-remove" type="button" data-remove-custom-timeline-event>Remove</button>
      </div>
    </div>
  `;
}

function buildIncidentTimelineEntries(incident, details) {
  const timeline = details?.timeline?.data ?? null;
  const manualEntries = incidentTimelineFields.map(([name, label, key], index) => ({
    label,
    value: getIncidentTimelineValue(incident, timeline, name, key),
    source: "Manual",
    order: index,
  }));
  const mobileEntries = [
    [
      "First site triage",
      details?.onsiteTriage?.data?.firstSiteTriageAt,
    ],
    [
      "Last site triage",
      details?.onsiteTriage?.data?.lastSiteTriageAt,
    ],
    [
      "First transport from scene",
      details?.sceneClearance?.data?.firstTransportFromSceneAt,
    ],
    [
      "Last transport from scene",
      details?.sceneClearance?.data?.lastTransportFromSceneAt,
    ],
    [
      "Time of arrival of medical staff on the scene",
      getAnalyticsTimelineVisualAt(details, "firstMedicalStaffArrivalOnScene"),
    ],
    [
      "Last responder to arrive on the scene",
      getAnalyticsTimelineVisualAt(details, "lastResponderArrivalOnScene"),
    ],
    [
      "Time of first victim stabilized at the advanced medical post",
      getAnalyticsTimelineVisualAt(details, "firstVictimStabilizedAtAmp"),
    ],
    [
      "Time of last victim stabilized at the advanced medical post",
      getAnalyticsTimelineVisualAt(details, "lastVictimStabilizedAtAmp"),
    ],
  ].map(([label, value], index) => ({
    label,
    value,
    source: "Mobile-derived",
    order: incidentTimelineFields.length + index,
  }));
  const customEntries = normalizeCustomTimelineEvents(timeline?.custom_events)
    .map((event, index) => ({
      label: event.label,
      value: event.at,
      source: "Manual custom",
      order: incidentTimelineFields.length + mobileEntries.length + index,
    }));

  return [...manualEntries, ...customEntries, ...mobileEntries].sort(
    (first, second) =>
      timelineSortValue(first.value) -
        timelineSortValue(second.value) ||
      first.order - second.order,
  );
}

function renderIncidentTimelineView(incident, details) {
  const timeline = details?.timeline?.data ?? null;
  const entries = buildIncidentTimelineEntries(incident, details);

  return `
    ${renderKeyValueSection(
      entries.map((entry) => [
        `${entry.label} (${entry.source})`,
        formatDate(entry.value),
      ]),
    )}
    <section class="incident-section-card summary-preview full-width">
      <div class="section-card-header">
        <div>
          <h3>DMMP activation details</h3>
          <p class="panel-subtitle">Manual status fields stored with the incident response timeline.</p>
        </div>
      </div>
      ${renderKeyValueSection([
        ["DMMP activated?", formatBoolean(timeline?.dmmp_activated)],
        ["DMMP activation trigger", timeline?.dmmp_activation_trigger || "Not recorded"],
      ])}
    </section>
  `;
}

function renderExtractedTimelineFacts(details) {
  return `
    <section class="incident-section-card summary-preview full-width">
      <div class="section-card-header">
        <div>
          <h3>Extracted from records</h3>
          <p class="panel-subtitle">Calculated from mobile responder, triage, transport, and AMP treatment records.</p>
        </div>
      </div>
      ${renderKeyValueSection([
        ["First site triage", formatDate(details?.onsiteTriage?.data?.firstSiteTriageAt)],
        ["Last site triage", formatDate(details?.onsiteTriage?.data?.lastSiteTriageAt)],
        ["First transport from scene", formatDate(details?.sceneClearance?.data?.firstTransportFromSceneAt)],
        ["Last transport from scene", formatDate(details?.sceneClearance?.data?.lastTransportFromSceneAt)],
        ["Time of arrival of medical staff on the scene", formatDate(getAnalyticsTimelineVisualAt(details, "firstMedicalStaffArrivalOnScene"))],
        ["Last responder to arrive on the scene", formatDate(getAnalyticsTimelineVisualAt(details, "lastResponderArrivalOnScene"))],
        ["Time of first victim stabilized at the advanced medical post", formatDate(getAnalyticsTimelineVisualAt(details, "firstVictimStabilizedAtAmp"))],
        ["Time of last victim stabilized at the advanced medical post", formatDate(getAnalyticsTimelineVisualAt(details, "lastVictimStabilizedAtAmp"))],
      ])}
    </section>
  `;
}

function stripFacilityOperationNotes(notes) {
  if (!notes) return null;

  const isFacilityOperationBlock = (block) => {
    const lines = block
      .split("\n")
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean);

    return Boolean(
      /^\[.+\]$/.test(lines[0] || "") &&
        lines.some((line) => line.startsWith("healthcare facility id:")) &&
        lines.some((line) => line.startsWith("recorded at:")),
    );
  };

  const visibleNotes = String(notes)
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .filter((block) => !isFacilityOperationBlock(block));

  return visibleNotes.length > 0 ? visibleNotes.join("\n\n") : null;
}

function renderDeactivationSummaryView(details) {
  return `
    ${renderKeyValueSection([
      ["Scene demobilized", formatDate(details.deactivation?.summary?.sceneDemobilizedAt)],
      ["EMS coverage disruption", roleLabel(details.deactivation?.summary?.emsCoverageDisruption || "unknown")],
      ["Assessed at", formatDate(details.deactivation?.summary?.assessedAt)],
      [
        "Notes",
        stripFacilityOperationNotes(details.deactivation?.summary?.notes) ||
          "Not recorded",
      ],
    ])}
    ${renderFacilityOperationalSummary(details.facilityOperational?.data, "continuity")}
  `;
}

function renderHospitalResourceSummaryView(details) {
  return `
    ${renderKeyValueSection([
      ["ICU admissions", details.hospitalResourceSummary?.data?.icu?.admittedTotal ?? 0],
      ["Ventilated percentage", `${details.hospitalResourceSummary?.data?.icu?.ventilatedPercentage ?? 0}%`],
      ["First surgical intervention", formatDate(details.hospitalResourceSummary?.data?.surgery?.firstSurgicalInterventionAt)],
      ["Last surgical intervention", formatDate(details.hospitalResourceSummary?.data?.surgery?.lastSurgicalInterventionAt)],
      ["Mean surgery minutes", details.hospitalResourceSummary?.data?.surgery?.meanDurationMinutes ?? "Not recorded"],
    ])}
    ${renderFacilityOperationalSummary(details.facilityOperational?.data, "resources")}
  `;
}

function renderFacilityOperationalSummary(summary, mode = "continuity") {
  const facilities = summary?.facilities || [];

  return `
    <section class="incident-section-card summary-preview full-width">
      <div class="section-card-header">
        <div>
          <h3>View Summary by Hospital</h3>
          <p class="panel-subtitle">Extracted from HCFD entries and healthcare facility records.</p>
        </div>
      </div>
      <div class="facility-summary-list">
        ${
          facilities
            .map((facility) => {
              const subtitle = [
                facility.facilityLevel ? roleLabel(facility.facilityLevel) : null,
                facility.municipality,
                facility.province,
              ]
                .filter(Boolean)
                .join(" - ");

              return `
                <article class="facility-summary-card">
                  <div>
                    <h4>${escapeHtml(facility.facilityName)}</h4>
                    <p>${escapeHtml(subtitle || "Official healthcare facility")}</p>
                  </div>
                  ${
                    mode === "continuity"
                      ? renderKeyValueSection([
                          ["Facility care disruption", roleLabel(facility.continuity?.facilityCareDisruption || "unknown")],
                          ["Last facility deactivation", formatDate(facility.continuity?.lastFacilityDeactivatedAt)],
                        ])
                      : renderKeyValueSection([
                          ["HCFD encounters", facility.hofdEntries?.encountersTotal ?? 0],
                          ["Arrivals", facility.hofdEntries?.arrivedTotal ?? 0],
                          ["Admitted / discharged", `${facility.hofdEntries?.admittedTotal ?? 0}/${facility.hofdEntries?.dischargedTotal ?? 0}`],
                          ["Surgery / OR use", `${facility.hofdEntries?.surgeryTotal ?? 0}/${facility.hofdEntries?.operatingRoomUseTotal ?? 0}`],
                          ["X-ray / US / CT", `${facility.hofdEntries?.xrayUseTotal ?? 0}/${facility.hofdEntries?.ultrasoundUseTotal ?? 0}/${facility.hofdEntries?.ctUseTotal ?? 0}`],
                          ["ICU / ventilated", `${facility.hofdEntries?.icuAdmissions ?? 0}/${facility.hofdEntries?.ventilatedTotal ?? 0}`],
                          [
                            "Resource snapshot",
                            facility.resources
                              ? `${facility.resources.totalOperatingRooms ?? "?"} OR, ${facility.resources.totalResuscitationRooms ?? "?"} resus`
                              : "Not recorded",
                          ],
                        ])
                  }
                </article>
              `;
            })
            .join("") || `<div class="empty-state">No hospital summary is available yet.</div>`
        }
      </div>
    </section>
  `;
}

function getDmmpStaffRosterRows(staffRecords) {
  const accountStaff = state.unitUsers
    .filter(
      (user) =>
        user.is_active !== false && user.role !== "responsible_officer",
    )
    .slice()
    .sort((first, second) => compareText(first.full_name, second.full_name));
  const extraStaff = state.callDownStaff
    .filter((staff) => staff.is_active !== false)
    .slice()
    .sort((first, second) => compareText(first.full_name, second.full_name));
  const recordsByUserId = new Map(
    staffRecords
      .filter((record) => record.linked_user_id)
      .map((record) => [record.linked_user_id, record]),
  );
  const recordsByStaffId = new Map(
    staffRecords
      .filter((record) => record.call_down_staff_id)
      .map((record) => [record.call_down_staff_id, record]),
  );
  const accountRows = accountStaff.map((user) => ({
    source: "account",
    sourceId: user.id,
    name: user.full_name || user.email || "Unnamed account",
    roleName: roleLabel(user.role),
    teamName: user.assigned_barangay || user.assigned_municipality || "System account",
    record: recordsByUserId.get(user.id) || null,
  }));
  const extraRows = extraStaff.map((staff) => ({
    source: "staff",
    sourceId: staff.id,
    name: staff.full_name || "Unnamed staff",
    roleName: staff.role_position || "No role",
    teamName: staff.assigned_team_unit || "Extra staff",
    record: recordsByStaffId.get(staff.id) || null,
  }));
  const legacyRows = staffRecords
    .filter((record) => !record.call_down_staff_id && !record.linked_user_id)
    .map((record) => ({
      source: "legacy",
      sourceId: record.id,
      name: record.staff_name || "Unnamed staff",
      roleName: record.role_name || "No role",
      teamName: "Legacy record",
      record,
    }));

  return [...accountRows, ...extraRows, ...legacyRows];
}

function renderDmmpStaffView(staffRecords, summary) {
  const rosterRows = getDmmpStaffRosterRows(staffRecords);
  const totalStaffRecords = Math.max(
    summary?.totalStaffRecords ?? 0,
    rosterRows.length,
  );

  return `
    ${renderKeyValueSection([
      ["Total staff records", totalStaffRecords],
      ["Contacted", summary?.totalContacted ?? 0],
      ["Arrived", summary?.totalArrived ?? 0],
      ["Arrived within standard", summary?.totalArrivedWithinStandard ?? 0],
      ["Reporting percentage", `${summary?.reportingPercentage ?? 0}%`],
      ["Time of arrival of last person contacted", formatDate(summary?.lastPersonContactedArrivalAt)],
    ])}
    <div class="table-wrap" style="margin-top:14px">
      <table>
        <thead>
          <tr><th>Staff</th><th>Role</th><th>Contacted?</th><th>Arrived?</th><th>Status</th><th>Arrival time</th></tr>
        </thead>
        <tbody>
          ${rosterRows
            .map(
              ({ source, name, roleName, teamName, record }) => {
                const displayRole = [roleName, teamName].filter(Boolean).join(" / ");

                return `
                <tr>
                  <td>
                    <strong>${escapeHtml(name)}</strong>
                    <div class="panel-subtitle">${source === "account" ? "System account" : source === "staff" ? "Call Down List" : "Legacy entry"}</div>
                  </td>
                  <td>${escapeHtml(displayRole || "No role")}</td>
                  <td>${record?.was_contacted ? "Yes" : "No"}</td>
                  <td>${record?.has_arrived || record?.arrived_at ? "Yes" : "No"}</td>
                  <td>${escapeHtml(formatDmmpStaffStatus(record?.status))}</td>
                  <td>${formatDate(record?.arrived_at)}</td>
                </tr>
              `;
              },
            )
            .join("") || `<tr><td colspan="6"><div class="empty-state">No account users or extra call down staff contacts yet.</div></td></tr>`}
        </tbody>
      </table>
    </div>
  `;
}

function formatDmmpStaffStatus(status) {
  if (status === "safe") return "Safe";
  if (status === "unsafe") return "Unsafe";
  if (status === "seeking_medical_care") return "Seeking medical care";
  if (status === "deceased") return "Deceased";
  return "Not recorded";
}

function formatBoolean(value) {
  if (value === true) return "Yes";
  if (value === false) return "No";
  return "Unknown";
}

function sceneClearanceAmbulanceTypeLabel(value) {
  switch (value) {
    case "bls":
      return "BLS";
    case "acls":
      return "ACLS";
    case "patient_transport_vehicle":
      return "Patient Transport Vehicle";
    case "other":
      return "Other";
    default:
      return value || "Other";
  }
}

function renderSceneClearanceAmbulanceRow(record = {}, index = 0) {
  return `
    <div class="scene-clearance-ambulance-row" data-scene-clearance-row>
      <input type="hidden" data-scene-clearance-field="id" value="${escapeHtml(record.id || `ambulance-${index + 1}`)}" />
      <label class="field">
        <span>Ambulance Provider</span>
        <input data-scene-clearance-field="ambulanceProvider" placeholder="Example: Manila DRRMO" value="${escapeHtml(record.ambulance_provider || record.ambulanceProvider || "")}" />
      </label>
      <label class="field">
        <span>Plate Number</span>
        <input data-scene-clearance-field="plateNumber" placeholder="Example: ABC-1234" value="${escapeHtml(record.plate_number || record.plateNumber || "")}" />
      </label>
      <label class="field">
        <span>Type</span>
        <select data-scene-clearance-field="ambulanceType">
          ${[
            ["bls", "BLS"],
            ["acls", "ACLS"],
            ["patient_transport_vehicle", "Patient Transport Vehicle"],
            ["other", "Other"],
          ]
            .map(
              ([value, label]) =>
                `<option value="${value}" ${(record.ambulance_type || record.ambulanceType || "bls") === value ? "selected" : ""}>${label}</option>`,
            )
            .join("")}
        </select>
      </label>
      <label class="field timeline-timepoint-field">
        <span>Arrival on Scene</span>
        <input data-scene-clearance-field="arrivedOnSceneAt" inputmode="text" placeholder="MM/DD/YYYY HH:MM AM/PM" value="${escapeHtml(formatManualDateTimeInput(record.arrived_on_scene_at || record.arrivedOnSceneAt))}" />
      </label>
      <div class="scene-clearance-ambulance-actions">
        <button class="ghost-button mini" type="button" data-use-current-scene-clearance-time>Use current time</button>
        <button class="ghost-button mini scene-clearance-remove" type="button" data-remove-scene-clearance-ambulance>Remove</button>
      </div>
    </div>
  `;
}

function renderSceneClearanceView(data) {
  const ambulances = Array.isArray(data?.sceneAmbulances)
    ? data.sceneAmbulances
    : [];

  return `
    ${renderSummaryFacts(data)}
    <section class="incident-section-card summary-preview full-width">
      <div class="section-card-header">
        <div>
          <h3>Ambulances Arrived on Scene</h3>
          <p class="panel-subtitle">Recorded EMS BLS, ACLS, patient transport vehicle, and other ambulance arrivals.</p>
        </div>
      </div>
      ${ambulances.length
        ? `<div class="scene-clearance-ambulance-list">
            ${ambulances
              .map(
                (ambulance) => `
                  <div class="scene-clearance-ambulance-card">
                    <strong>${escapeHtml(sceneClearanceAmbulanceTypeLabel(ambulance.ambulance_type))}</strong>
                    <span>${escapeHtml(ambulance.ambulance_provider)} · ${escapeHtml(ambulance.plate_number)}</span>
                    <time>${escapeHtml(formatDate(ambulance.arrived_on_scene_at))}</time>
                  </div>
                `,
              )
              .join("")}
          </div>`
        : `<div class="empty-state">No ambulance arrival records recorded.</div>`}
    </section>
  `;
}

function renderSceneClearanceManagementForm(details, forModal = false) {
  const ambulances = Array.isArray(details?.sceneClearance?.data?.sceneAmbulances)
    ? details.sceneClearance.data.sceneAmbulances
    : [];
  const rows = [{ id: "ambulance-new", ambulance_type: "bls" }];

  return `
    <section class="incident-section-card scene-clearance-summary-panel">
      <div class="section-card-header">
        <div>
          <h3>Scene Clearance Summary</h3>
          <p class="panel-subtitle">Existing transport and response-clearance information.</p>
        </div>
      </div>
      ${renderSummaryFacts(details?.sceneClearance?.data)}
    </section>
    <form id="${forModal ? "incidentSectionEditForm" : ""}" class="incident-section-card" data-incident-section-form="scene-clearance">
      <div class="section-card-header">
        <div>
          <h3>Scene Clearance</h3>
          <p class="panel-subtitle">Add each ambulance that arrived on scene. Saved records appear below.</p>
        </div>
      </div>
      <div class="scene-clearance-ambulances" data-scene-clearance-ambulances>
        ${rows.map((record, index) => renderSceneClearanceAmbulanceRow(record, index)).join("")}
      </div>
      <button class="ghost-button mini" type="button" data-add-scene-clearance-ambulance>Add ambulance</button>
      <div id="sceneClearanceMessage" class="status-message" hidden></div>
    </form>
    <section class="incident-section-card scene-clearance-records-panel">
      <div class="section-card-header">
        <div>
          <h3>Saved Ambulance Records</h3>
          <p class="panel-subtitle">Ambulances recorded for this incident.</p>
        </div>
      </div>
      ${renderSceneClearanceRecordsTable(ambulances)}
    </section>
  `;
}

function renderSceneClearanceRecordsTable(ambulances) {
  if (!ambulances.length) {
    return `<div class="empty-state">No ambulance records saved yet.</div>`;
  }

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Ambulance Provider</th>
            <th>Plate Number</th>
            <th>Type</th>
            <th>Arrival on Scene</th>
          </tr>
        </thead>
        <tbody>
          ${ambulances
            .map(
              (ambulance) => `
                <tr>
                  <td>${escapeHtml(ambulance.ambulance_provider)}</td>
                  <td>${escapeHtml(ambulance.plate_number)}</td>
                  <td>${escapeHtml(sceneClearanceAmbulanceTypeLabel(ambulance.ambulance_type))}</td>
                  <td>${escapeHtml(formatDate(ambulance.arrived_on_scene_at))}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderTimelineManagementForm(incident, details, forModal = false) {
  const timeline = details?.timeline?.data ?? null;
  const customEvents = normalizeCustomTimelineEvents(timeline?.custom_events);

  return `
    <form id="${forModal ? "incidentSectionEditForm" : ""}" class="incident-section-card" data-incident-section-form="timeline">
      <div class="section-card-header">
        <div>
          <h3>Response Timeline</h3>
          <p class="panel-subtitle">Matches the mobile incident response timeline section.</p>
        </div>
        ${forModal ? "" : `<button class="primary-button mini" type="button" data-save-incident-timeline>Save timeline</button>`}
      </div>
      <div class="form-grid two">
        <label class="field">
          <span>DMMP activated?</span>
          <select name="dmmpActivated">
            <option value="">Unknown</option>
            <option value="true" ${timeline?.dmmp_activated === true ? "selected" : ""}>Yes</option>
            <option value="false" ${timeline?.dmmp_activated === false ? "selected" : ""}>No</option>
          </select>
        </label>
        <label class="field"><span>DMMP activation trigger</span><input name="dmmpActivationTrigger" value="${escapeHtml(timeline?.dmmp_activation_trigger || "")}" /></label>
      </div>
      <div class="form-section-title">Manual timeline time points</div>
      <div class="timeline-fields">
        ${incidentTimelineFields
          .map(([name, label, key]) => {
            const value = getIncidentTimelineValue(incident, timeline, name, key);

            return `
              <label class="field timeline-timepoint-field">
                <span>${label}</span>
                <div class="timeline-timepoint-control">
                  <input
                    name="${name}"
                    inputmode="text"
                    placeholder="MM/DD/YYYY HH:MM AM/PM"
                    value="${escapeHtml(formatManualDateTimeInput(value))}"
                  />
                  <button class="ghost-button mini" type="button" data-use-current-timeline-time="${name}">Use current time</button>
                </div>
              </label>
            `;
          })
          .join("")}
      </div>
      <div class="custom-timeline-section">
        <div class="form-section-title">Add custom timeline event</div>
        <p class="panel-subtitle custom-timeline-help">Add one or more events, then save the timeline to store them.</p>
        <div class="custom-timeline-events" data-custom-timeline-events>
          ${renderCustomTimelineEventRow({ id: "custom-new-1", label: "", at: null }, 0)}
        </div>
        <div class="custom-timeline-actions">
          <button class="ghost-button mini" type="button" data-add-custom-timeline-event>Add another event</button>
          ${forModal ? '<button class="primary-button mini" type="button" data-save-incident-timeline>Save timeline</button>' : ""}
        </div>
      </div>
      <section class="custom-timeline-saved-section">
        <div class="section-card-header">
          <div>
            <h3>Saved Custom Timeline Events</h3>
            <p class="panel-subtitle">Edit or remove saved events, then save the timeline to apply changes.</p>
          </div>
        </div>
        <div class="custom-timeline-saved-events" data-custom-timeline-saved-events>
          ${customEvents.length
            ? customEvents.map((event, index) => renderSavedCustomTimelineEvent(event, index)).join("")
            : '<div class="empty-state">No custom timeline events saved yet.</div>'}
        </div>
      </section>
      ${renderExtractedTimelineFacts(details)}
      <div id="timelineMessage" class="status-message" hidden></div>
    </form>
  `;
}

function renderDmmpStaffManagement(staffRecords, summary, forModal = false) {
  const rosterRows = getDmmpStaffRosterRows(staffRecords);
  const hasRosterRows = rosterRows.length > 0;
  const allContacted =
    hasRosterRows &&
    rosterRows.every(({ record }) => Boolean(record?.was_contacted));
  const allArrived =
    hasRosterRows &&
    rosterRows.every(({ record }) => Boolean(record?.has_arrived || record?.arrived_at));
  const totalStaffRecords = Math.max(
    summary?.totalStaffRecords ?? 0,
    rosterRows.length,
  );

  return `
    <section class="incident-section-card">
      <div class="section-card-header">
        <div>
          <h3>DMMP Staff Call-down</h3>
          <p class="panel-subtitle">${summary ? `${summary.totalArrived || 0}/${summary.totalStaffRecords || 0} arrived. Reporting ${summary.reportingPercentage || 0}%. Last contacted-staff arrival: ${formatDate(summary.lastPersonContactedArrivalAt)}.` : "Update incident-specific staff call-down status."}</p>
        </div>
      </div>
      <form id="${forModal ? "incidentSectionEditForm" : ""}" class="form-grid" data-incident-section-form="dmmp-staff">
        <div class="summary-facts">
          <div><span>Total staff records</span><strong>${totalStaffRecords}</strong></div>
          <div><span>Contacted</span><strong>${summary?.totalContacted ?? 0}</strong></div>
          <div><span>Arrived</span><strong>${summary?.totalArrived ?? 0}</strong></div>
          <div><span>Reporting percentage</span><strong>${summary?.reportingPercentage ?? 0}%</strong></div>
          <div><span>Last contacted-staff arrival</span><strong>${formatDate(summary?.lastPersonContactedArrivalAt)}</strong></div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Staff</th>
                <th>Role / Team</th>
                <th class="dmmp-bulk-header">
                  <label class="dmmp-bulk-toggle">
                    <input
                      type="checkbox"
                      data-dmmp-select-all="wasContacted"
                      ${allContacted ? "checked" : ""}
                      ${hasRosterRows ? "" : "disabled"}
                      aria-label="Select all contacted staff"
                    />
                    <span>Contacted?</span>
                  </label>
                </th>
                <th class="dmmp-bulk-header">
                  <label class="dmmp-bulk-toggle">
                    <input
                      type="checkbox"
                      data-dmmp-select-all="hasArrived"
                      ${allArrived ? "checked" : ""}
                      ${hasRosterRows ? "" : "disabled"}
                      aria-label="Select all arrived staff"
                    />
                    <span>Arrived?</span>
                  </label>
                </th>
                <th>Status</th>
                <th>Arrival time</th>
              </tr>
            </thead>
            <tbody>
              ${rosterRows
                .map(({ source, sourceId, name, roleName, teamName, record }) => {
                  const displayRole = [roleName, teamName].filter(Boolean).join(" / ");

                  return `
                    <tr data-dmmp-staff-row>
                      <td>
                        <strong>${escapeHtml(name)}</strong>
                        <div class="panel-subtitle">${source === "account" ? "System account" : source === "staff" ? "Call Down List" : "Legacy entry"}</div>
                        <input type="hidden" data-dmmp-field="recordId" value="${escapeHtml(record?.id || "")}" />
                        <input type="hidden" data-dmmp-field="linkedUserId" value="${escapeHtml(source === "account" ? sourceId : record?.linked_user_id || "")}" />
                        <input type="hidden" data-dmmp-field="callDownStaffId" value="${escapeHtml(source === "staff" ? sourceId : record?.call_down_staff_id || "")}" />
                        <input type="hidden" data-dmmp-field="staffName" value="${escapeHtml(name)}" />
                        <input type="hidden" data-dmmp-field="roleName" value="${escapeHtml(displayRole || "No role")}" />
                      </td>
                      <td>${escapeHtml(displayRole || "No role")}</td>
                      <td><input type="checkbox" data-dmmp-field="wasContacted" ${record?.was_contacted ? "checked" : ""} aria-label="Contacted ${escapeHtml(name)}" /></td>
                      <td><input type="checkbox" data-dmmp-field="hasArrived" ${record?.has_arrived || record?.arrived_at ? "checked" : ""} aria-label="Arrived ${escapeHtml(name)}" /></td>
                      <td>
                        <select data-dmmp-field="status" aria-label="Status for ${escapeHtml(name)}">
                          ${renderDmmpStaffStatusOptions(record?.status)}
                        </select>
                      </td>
                      <td>
                        <div class="dmmp-arrival-time-control">
                          <input type="datetime-local" data-dmmp-field="arrivedAt" value="${toLocalDateTimeInput(record?.arrived_at)}" />
                          <button class="ghost-button mini" type="button" data-use-current-arrival-time>
                            Use current arrival time
                          </button>
                        </div>
                      </td>
                    </tr>
                  `;
                })
                .join("") || `<tr><td colspan="6"><div class="empty-state">No account users or extra call down staff contacts yet.</div></td></tr>`}
            </tbody>
          </table>
        </div>
        <div id="dmmpStaffMessage" class="status-message" hidden></div>
      </form>
    </section>
  `;
}

function renderDmmpStaffStatusOptions(selected) {
  const options = [
    ["", "Not recorded"],
    ["safe", "Safe"],
    ["unsafe", "Unsafe"],
    ["seeking_medical_care", "Seeking medical care"],
    ["deceased", "Deceased"],
  ];

  return options
    .map(
      ([value, label]) =>
        `<option value="${escapeHtml(value)}" ${selected === value ? "selected" : ""}>${escapeHtml(label)}</option>`,
    )
    .join("");
}

function buildResponderSafetyStatusSummary(details) {
  const staffRecords = details?.dmmpStaff?.data || [];
  const rosterRows = getDmmpStaffRosterRows(staffRecords);
  const statusCounts = {
    safe: 0,
    unsafe: 0,
    ill: 0,
    injured: 0,
    seekingMedicalCare: 0,
    deceased: 0,
    notRecorded: 0,
  };

  rosterRows.forEach(({ record }) => {
    const status = record?.status;

    const normalizedStatus =
      status === "seeking_medical_care" ? "seekingMedicalCare" : status;

    if (
      normalizedStatus &&
      Object.prototype.hasOwnProperty.call(statusCounts, normalizedStatus)
    ) {
      statusCounts[normalizedStatus] += 1;
    } else {
      statusCounts.notRecorded += 1;
    }
  });

  const analyticsSafety =
    details?.analytics?.data?.barGraphs?.responderSafety || {};
  const analyticsSafe = Number(analyticsSafety.safe || 0);
  const analyticsUnsafe = Number(analyticsSafety.unsafe || 0);

  return {
    rosterRows,
    statusCounts,
    totalResponders: rosterRows.length,
    analyticsSafe,
    analyticsUnsafe,
  };
}

function renderResponderSafetySummaryView(details) {
  const {
    statusCounts,
    totalResponders,
    analyticsSafe,
    analyticsUnsafe,
  } = buildResponderSafetyStatusSummary(details);
  const totalUnsafeStatus =
    statusCounts.unsafe +
    statusCounts.ill +
    statusCounts.injured +
    statusCounts.seekingMedicalCare +
    statusCounts.deceased;

  return `
    ${renderKeyValueSection([
      ["Total responders / staff in call-down", totalResponders],
      ["Safe from Call Down", statusCounts.safe],
      ["Unsafe from Call Down", totalUnsafeStatus],
      ["Seeking medical care", statusCounts.seekingMedicalCare],
      ["Deceased", statusCounts.deceased],
      ["Not recorded", statusCounts.notRecorded],
      ["Analytics safe responders", analyticsSafe],
      ["Analytics unsafe responders", analyticsUnsafe],
    ])}
  `;
}

function renderCoordinationManagementForm(assessment, forModal = false) {
  const ratingGuide = [
    ["1", "No coordination / absent"],
    ["2", "Very poor"],
    ["3", "Poor"],
    ["4", "Adequate"],
    ["5", "Good"],
    ["6", "Very good"],
    ["7", "Excellent / optimal"],
  ];

  return `
    <form id="${forModal ? "incidentSectionEditForm" : ""}" class="incident-section-card" data-incident-section-form="coordination">
      <div class="section-card-header">
        <div>
          <h3>Coordination Assessment</h3>
          <p class="panel-subtitle">Rate each coordination area using the Utstein 1 to 7 scale.</p>
        </div>
        ${forModal ? "" : `<button class="primary-button mini" type="submit">Save coordination</button>`}
      </div>
      <div class="rating-guide" aria-label="Utstein coordination rating guide">
        ${ratingGuide
          .map(([score, meaning]) => `<span><strong>${score}</strong> ${escapeHtml(meaning)}</span>`)
          .join("")}
      </div>
      <div class="form-grid two">
        ${coordinationFields
          .map(
            ([name, label, key]) => `
              <label class="field">
                <span>${label}</span>
                <select name="${name}">
                  <option value="">Not recorded</option>
                  ${[1, 2, 3, 4, 5, 6, 7]
                    .map((value) => `<option value="${value}" ${assessment?.[key] === value ? "selected" : ""}>${value}</option>`)
                    .join("")}
                </select>
              </label>
            `,
          )
          .join("")}
        <label class="field"><span>Assessed at</span><input name="assessedAt" type="datetime-local" value="${toLocalDateTimeInput(assessment?.assessed_at)}" /></label>
      </div>
      <label class="field"><span>Notes</span><textarea name="notes">${escapeHtml(assessment?.notes || "")}</textarea></label>
      <div id="coordinationMessage" class="status-message" hidden></div>
    </form>
  `;
}

function renderResponderSafetyManagementForm(report, summary, forModal = false) {
  return `
    <form id="${forModal ? "incidentSectionEditForm" : ""}" class="incident-section-card" data-incident-section-form="responder-safety">
      <div class="section-card-header">
        <div>
          <h3>Responder Safety</h3>
          <p class="panel-subtitle">${summary ? `${summary.deceasedResponders || 0} deceased, ${summary.illOrInjuredResponders || 0} ill or injured responders.` : "Record responder safety counts and times."}</p>
        </div>
        ${forModal ? "" : `<button class="primary-button mini" type="submit">Save safety</button>`}
      </div>
      <div class="form-grid two">
        ${renderSafetySelect("safetyActionsEstablished", "Safety actions established?", report?.safety_actions_established)}
        <label class="field"><span>PPE decision at</span><input name="ppeDecisionAt" type="datetime-local" value="${toLocalDateTimeInput(report?.ppe_decision_at)}" /></label>
        <label class="field"><span>Response deactivated at</span><input name="responseDeactivatedAt" type="datetime-local" value="${toLocalDateTimeInput(report?.response_deactivated_at)}" /></label>
        <label class="field"><span>Deployed responders</span><input name="deployedResponders" type="number" min="0" value="${escapeHtml(report?.deployed_responders ?? "")}" /></label>
        <label class="field"><span>Injured responders</span><input name="injuredResponders" type="number" min="0" value="${escapeHtml(report?.injured_responders ?? "")}" /></label>
        <label class="field"><span>Ill responders</span><input name="illResponders" type="number" min="0" value="${escapeHtml(report?.ill_responders ?? "")}" /></label>
        <label class="field"><span>Deceased responders</span><input name="deceasedResponders" type="number" min="0" value="${escapeHtml(report?.deceased_responders ?? "")}" /></label>
      </div>
      <div id="responderSafetyMessage" class="status-message" hidden></div>
    </form>
  `;
}

function renderDeactivationManagementForm(details, forModal = false) {
  const summary = details?.deactivation?.summary ?? details ?? null;
  const visibleNotes = stripFacilityOperationNotes(summary?.notes) || "";

  return `
    <form id="${forModal ? "incidentSectionEditForm" : ""}" class="incident-section-card" data-incident-section-form="deactivation">
      <div class="section-card-header">
        <div>
          <h3>Deactivation & Continuity</h3>
          <p class="panel-subtitle">Record scene demobilization and continuity of care disruption.</p>
        </div>
        ${forModal ? "" : `<button class="primary-button mini" type="submit">Save deactivation</button>`}
      </div>
      <div class="form-grid two">
        <label class="field"><span>Scene demobilized</span><input name="sceneDemobilizedAt" type="datetime-local" value="${toLocalDateTimeInput(summary?.sceneDemobilizedAt)}" /></label>
        ${renderDisruptionSelect("emsCoverageDisruption", "EMS coverage disruption", summary?.emsCoverageDisruption)}
        <label class="field"><span>Assessed at</span><input name="assessedAt" type="datetime-local" value="${toLocalDateTimeInput(summary?.assessedAt)}" /></label>
      </div>
      ${renderFacilityOperationalSummary(details?.facilityOperational?.data, "continuity")}
      <label class="field"><span>Notes</span><textarea name="notes">${escapeHtml(visibleNotes)}</textarea></label>
      <div id="deactivationMessage" class="status-message" hidden></div>
    </form>
  `;
}

function renderHospitalResourcesManagementForm(resources, summary, forModal = false) {
  return `
    <form id="${forModal ? "incidentSectionEditForm" : ""}" class="incident-section-card" data-incident-section-form="hospital-resources">
      <div class="section-card-header">
        <div>
          <h3>Hospital Resources</h3>
          <p class="panel-subtitle">${summary ? `${summary.icu?.admittedTotal || 0} ICU admissions, ${summary.icu?.ventilatedPercentage || 0}% ventilated.` : "Record hospital resource snapshot values."}</p>
        </div>
        ${forModal ? "" : `<button class="primary-button mini" type="submit">Save resources</button>`}
      </div>
      <div class="form-grid two">
        <label class="field"><span>Recorded at</span><input name="recordedAt" type="datetime-local" value="${toLocalDateTimeInput(resources?.recorded_at)}" /></label>
        <label class="field"><span>Total operating rooms</span><input name="totalOperatingRooms" type="number" min="0" value="${escapeHtml(resources?.total_operating_rooms ?? "")}" /></label>
        <label class="field"><span>Total resuscitation rooms</span><input name="totalResuscitationRooms" type="number" min="0" value="${escapeHtml(resources?.total_resuscitation_rooms ?? "")}" /></label>
        <label class="field">
          <span>Alternative ICU in use?</span>
          <select name="alternativeIcuInUse">
            <option value="">Unknown</option>
            <option value="true" ${resources?.alternative_icu_in_use === true ? "selected" : ""}>Yes</option>
            <option value="false" ${resources?.alternative_icu_in_use === false ? "selected" : ""}>No</option>
          </select>
        </label>
      </div>
      <label class="field"><span>Notes</span><textarea name="notes">${escapeHtml(resources?.notes || "")}</textarea></label>
      <div id="hospitalResourcesMessage" class="status-message" hidden></div>
    </form>
  `;
}

function renderSafetySelect(name, label, selected) {
  return `
    <label class="field">
      <span>${label}</span>
      <select name="${name}">
        ${safetyOptions.map((option) => `<option value="${option}" ${selected === option ? "selected" : ""}>${roleLabel(option)}</option>`).join("")}
      </select>
    </label>
  `;
}

function renderDisruptionSelect(name, label, selected) {
  return `
    <label class="field">
      <span>${label}</span>
      <select name="${name}">
        ${disruptionOptions.map((option) => `<option value="${option}" ${selected === option ? "selected" : ""}>${roleLabel(option)}</option>`).join("")}
      </select>
    </label>
  `;
}

function renderSummarySection(title, data, fullWidth = false) {
  return `
    <section class="incident-section-card summary-preview ${fullWidth ? "full-width" : ""}">
      <div class="section-card-header">
        <div>
          <h3>${escapeHtml(title)}</h3>
          <p class="panel-subtitle">Computed from victim records and timeline data.</p>
        </div>
      </div>
      ${data ? renderSummaryFacts(data) : `<div class="empty-state">No summary data available.</div>`}
    </section>
  `;
}

function renderSummaryFacts(data, limit = 10) {
  const allFacts = flattenSummaryFacts(data);
  const facts = limit === null ? allFacts : allFacts.slice(0, limit);
  return `
    <div class="summary-facts">
      ${
        facts
          .map(([label, value]) => `
            <div>
              <span>${escapeHtml(label)}</span>
              <strong>${escapeHtml(value)}</strong>
            </div>
          `)
          .join("") || `<div class="empty-state">No values recorded.</div>`
      }
    </div>
  `;
}

function formatDistributionMetricValue(metric) {
  if (!metric || Number(metric.denominator || 0) === 0) {
    return "No recorded arrivals";
  }

  return `${Number(metric.numerator || 0)} of ${Number(
    metric.denominator || 0,
  )} (${Number(metric.percentage || 0)}%)`;
}

function formatDistributionCategoryLabel(category) {
  return roleLabel(category)
    .replace(/\bMinimal\b/i, "Minor")
    .replace(/\bExpectant\b/i, "Expectant");
}

function renderDistributionMetricFact(label, description, metric) {
  return `
    <div>
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(formatDistributionMetricValue(metric))}</strong>
      <small>${escapeHtml(description)}</small>
    </div>
  `;
}

function renderSurvivorDistributionView(data) {
  if (!data) {
    return `<div class="empty-state">No survivor distribution data available.</div>`;
  }

  const categoryOrder = ["immediate", "delayed", "minimal", "expectant"];
  const primaryTriageTransport = data.primaryTriageTransport || {};
  const primaryTriageFacts = categoryOrder.flatMap((category) => {
    const distribution = primaryTriageTransport[category];

    if (!distribution || Number(distribution.totalFacilityArrivals || 0) === 0) {
      return [];
    }

    const categoryLabel = formatDistributionCategoryLabel(category);
    return [
      renderDistributionMetricFact(
        `${categoryLabel} survivors transported by EMS`,
        "Primary triage category; arrived at a recorded healthcare facility.",
        distribution.ems,
      ),
      renderDistributionMetricFact(
        `${categoryLabel} survivors without EMS transport`,
        "Primary triage category; arrived without EMS transport.",
        distribution.nonEms,
      ),
    ];
  });

  const facilityLevelLabels = {
    primary: "Primary healthcare facility",
    secondary: "Secondary healthcare facility",
    tertiary: "Tertiary healthcare facility",
    specialized: "Specialized healthcare facility",
  };
  const facilityLevelFacts = ["primary", "secondary", "tertiary", "specialized"].flatMap(
    (level) => {
      const metrics = data.facilityLevels?.[level];

      if (!metrics) return [];

      return [
        renderDistributionMetricFact(
          `${facilityLevelLabels[level]} arrivals transported by EMS`,
          "Utstein facility-level arrival measure.",
          metrics.ems,
        ),
        renderDistributionMetricFact(
          `${facilityLevelLabels[level]} arrivals without EMS transport`,
          "Utstein facility-level arrival measure.",
          metrics.nonEms,
        ),
      ];
    },
  );

  const intervalFacts = (data.edArrivalsByInterval || []).map((row) => ({
    label: `Facility arrivals within ${row.minutes === 60 ? "1 hour" : `${row.minutes} minutes`}`,
    value: `${Number(row.count || 0)} of ${Number(row.totalArrivals || 0)} (${Number(row.percentage || 0)}%)`,
  }));

  return `
    <div class="summary-facts">
      <div><span>Total survivors</span><strong>${escapeHtml(data.totalSurvivors ?? 0)}</strong></div>
      <div><span>Total facility arrivals</span><strong>${escapeHtml(data.totalFacilityArrivals ?? 0)}</strong></div>
      <div><span>Response initiated</span><strong>${escapeHtml(formatDate(data.responseInitiatedAt))}</strong></div>
      ${
        data.interhospitalTransfer
          ? `<div><span>Interhospital transfers</span><strong>${escapeHtml(
              formatDistributionMetricValue(data.interhospitalTransfer),
            )}</strong></div>`
          : ""
      }
    </div>
    <h4 class="summary-subsection-title">Primary triage survivor distribution</h4>
    <div class="summary-facts">
      ${
        primaryTriageFacts.join("") ||
        `<div class="empty-state">No primary-triage facility arrivals recorded.</div>`
      }
    </div>
    <h4 class="summary-subsection-title">Facility arrivals by healthcare level</h4>
    <div class="summary-facts">
      ${facilityLevelFacts.join("")}
    </div>
    <h4 class="summary-subsection-title">Facility arrivals by response interval</h4>
    <div class="summary-facts">
      ${
        intervalFacts
          .map(
            (fact) =>
              `<div><span>${escapeHtml(fact.label)}</span><strong>${escapeHtml(fact.value)}</strong></div>`,
          )
          .join("") || `<div class="empty-state">No interval data available.</div>`
      }
    </div>
  `;
}

function formatEdResourceMetricValue(metric) {
  if (!metric || Number(metric.denominator || 0) === 0) {
    return "No recorded cases";
  }

  return `${Number(metric.numerator || 0)} of ${Number(
    metric.denominator || 0,
  )} (${Number(metric.percentage || 0)}%)`;
}

function renderEdResourceView(data) {
  if (!data) {
    return `<div class="empty-state">No ED resource data available.</div>`;
  }

  const categoryOrder = ["immediate", "delayed", "minimal", "expectant"];
  const categoryFacts = categoryOrder.flatMap((category) => {
    const summary = data.categories?.[category];

    if (!summary) return [];

    const categoryLabel = formatDistributionCategoryLabel(category);
    const arrivalTime =
      summary.medianArrivalMinutes === null ||
      summary.medianArrivalMinutes === undefined
        ? "No recorded arrival time"
        : `${summary.medianArrivalMinutes} minutes`;

    return [
      renderDistributionMetricFact(
        `${categoryLabel} survivors among ED care seekers`,
        "Share of survivors who sought ED or similar facility care.",
        summary.soughtCare,
      ),
      renderDistributionMetricFact(
        `${categoryLabel} survivors admitted after ED care`,
        "Share of this triage category's ED care seekers admitted to hospital.",
        summary.admitted,
      ),
      renderDistributionMetricFact(
        `${categoryLabel} survivors discharged after ED care`,
        "Share of this triage category's ED care seekers discharged home.",
        summary.discharged,
      ),
      `<div><span>${escapeHtml(categoryLabel)} median arrival time</span><strong>${escapeHtml(arrivalTime)}</strong><small>${escapeHtml(
        `${Number(summary.arrivalIntervalCount || 0)} arrival times recorded`,
      )}</small></div>`,
    ];
  });

  const resuscitationFacts = (data.resuscitationIntervals || []).map((row) => ({
    label: `Immediate-category resuscitation started by ${row.minutes === 0 ? "response initiation" : row.minutes === 60 ? "1 hour" : `${row.minutes} minutes`}`,
    value: `${Number(row.count || 0)} of ${Number(row.totalT1EdCareSeekers || 0)}`,
  }));

  const roomUseFacts = (data.resuscitationRoomUseByInterval || []).map((row) => ({
    label: `Resuscitation rooms used by ${row.minutes === 0 ? "response initiation" : row.minutes === 60 ? "1 hour" : `${row.minutes} minutes`}`,
    value: `${Number(row.count || 0)} of ${Number(row.totalResuscitationRooms || 0)} (${Number(row.percentage || 0)}%)`,
  }));

  return `
    <div class="summary-facts">
      <div><span>Total survivors</span><strong>${escapeHtml(data.totalSurvivors ?? 0)}</strong></div>
      <div><span>Survivors who sought ED or similar facility care</span><strong>${escapeHtml(data.totalEdCareSeekers ?? 0)}</strong></div>
      <div><span>Response initiated</span><strong>${escapeHtml(formatDate(data.responseInitiatedAt))}</strong></div>
      <div><span>Disaster onset</span><strong>${escapeHtml(formatDate(data.disasterOnsetAt))}</strong></div>
    </div>
    <h4 class="summary-subsection-title">ED care outcomes by primary triage category</h4>
    <div class="summary-facts">
      ${categoryFacts.join("") || `<div class="empty-state">No ED care records available.</div>`}
    </div>
    <h4 class="summary-subsection-title">Immediate-category resuscitation</h4>
    <div class="summary-facts">
      ${
        resuscitationFacts
          .map(
            (fact) =>
              `<div><span>${escapeHtml(fact.label)}</span><strong>${escapeHtml(fact.value)}</strong></div>`,
          )
          .join("") || `<div class="empty-state">No resuscitation interval data available.</div>`
      }
    </div>
    <h4 class="summary-subsection-title">Resuscitation room use</h4>
    <div class="summary-facts">
      ${
        roomUseFacts
          .map(
            (fact) =>
              `<div><span>${escapeHtml(fact.label)}</span><strong>${escapeHtml(fact.value)}</strong></div>`,
          )
          .join("") || `<div class="empty-state">No resuscitation room data available.</div>`
      }
    </div>
  `;
}

function renderMorbidityFact(label, value, description = "") {
  return `
    <div>
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value ?? "Not recorded")}</strong>
      ${description ? `<small>${escapeHtml(description)}</small>` : ""}
    </div>
  `;
}

function formatMorbidityStayValue(value, unit) {
  return value === null || value === undefined
    ? "Not recorded"
    : `${value} ${unit}`;
}

function formatMortalityMetricValue(metric) {
  if (!metric || Number(metric.denominator || 0) === 0) {
    return "No recorded cases";
  }

  return `${Number(metric.numerator || 0)} of ${Number(
    metric.denominator || 0,
  )} (${Number(metric.percentage || 0)}%)`;
}

function renderMorbidityMortalityView(data) {
  if (!data) {
    return `<div class="empty-state">No morbidity or mortality data available.</div>`;
  }

  const edImmediate = data.morbidity?.ed?.immediate || {};
  const edDelayed = data.morbidity?.ed?.delayed || {};
  const icuImmediate = data.morbidity?.icu?.immediate || {};
  const ventilator = data.morbidity?.ventilator || {};
  const hospital = data.morbidity?.hospital || {};
  const mortality = data.mortality || {};

  const mortalityFacts = [
    ["Impact deaths", mortality.impactDeaths, "Deaths before medical contact / total victims."],
    ["Pre-hospital deaths", mortality.prehospitalDeaths, "Deaths after medical contact but before hospital arrival / total victims."],
    ["In-hospital deaths", mortality.inHospitalDeaths, "Deaths after arrival at a healthcare facility / total victims."],
    ["Immediate-category deaths", mortality.immediateDeaths, "Deaths among immediate-category victims / total immediate-category victims."],
  ]
    .map(([label, metric, description]) =>
      renderMorbidityFact(label, formatMortalityMetricValue(metric), description),
    )
    .join("");

  return `
    <div class="summary-facts">
      ${renderMorbidityFact("Total victims", data.totalVictims ?? 0)}
      ${renderMorbidityFact("Total recorded deaths", data.totalDeaths ?? 0)}
    </div>
    <h4 class="summary-subsection-title">Emergency department length of stay</h4>
    <div class="summary-facts">
      ${renderMorbidityFact(
        "Average LOS (minutes) of immediate category in the ED",
        formatMorbidityStayValue(edImmediate.meanMinutes, "minutes"),
      )}
      ${renderMorbidityFact(
        "Median LOS (minutes) of immediate category in the ED",
        formatMorbidityStayValue(edImmediate.medianMinutes, "minutes"),
      )}
      ${renderMorbidityFact(
        "Total immediate category transferred out of the ED",
        edImmediate.transferredOutCount ?? 0,
      )}
      ${renderMorbidityFact(
        "Average LOS (minutes) of delayed category in the ED",
        formatMorbidityStayValue(edDelayed.meanMinutes, "minutes"),
      )}
      ${renderMorbidityFact(
        "Median LOS (minutes) of delayed category in the ED",
        formatMorbidityStayValue(edDelayed.medianMinutes, "minutes"),
      )}
      ${renderMorbidityFact(
        "Total delayed category transferred out of the ED",
        edDelayed.transferredOutCount ?? 0,
      )}
    </div>
    <h4 class="summary-subsection-title">Intensive care unit length of stay</h4>
    <div class="summary-facts">
      ${renderMorbidityFact(
        "Average LOS (days) of immediate category in the ICU",
        formatMorbidityStayValue(icuImmediate.meanDays, "days"),
      )}
      ${renderMorbidityFact(
        "Median LOS (days) of immediate category in the ICU",
        formatMorbidityStayValue(icuImmediate.medianDays, "days"),
      )}
      ${renderMorbidityFact(
        "Total immediate category transferred out of the ICU",
        icuImmediate.transferredOutCount ?? 0,
      )}
    </div>
    <h4 class="summary-subsection-title">Additional hospital stay measures</h4>
    <div class="summary-facts">
      ${renderMorbidityFact(
        "Average ventilator LOS (days)",
        formatMorbidityStayValue(ventilator.meanDays, "days"),
      )}
      ${renderMorbidityFact(
        "Median ventilator LOS (days)",
        formatMorbidityStayValue(ventilator.medianDays, "days"),
      )}
      ${renderMorbidityFact(
        "Completed ventilator stays",
        ventilator.count ?? 0,
      )}
      ${renderMorbidityFact(
        "Average hospital LOS (days)",
        formatMorbidityStayValue(hospital.meanDays, "days"),
      )}
      ${renderMorbidityFact(
        "Median hospital LOS (days)",
        formatMorbidityStayValue(hospital.medianDays, "days"),
      )}
      ${renderMorbidityFact(
        "Completed hospital stays",
        hospital.count ?? 0,
      )}
    </div>
    <h4 class="summary-subsection-title">Mortality by Utstein category</h4>
    <div class="summary-facts">
      ${mortalityFacts || `<div class="empty-state">No mortality records available.</div>`}
    </div>
  `;
}

const summaryFactLabels = {
  totalSurvivors: "Total survivors",
  onSiteTriagedTotal: "On-site triaged total",
  primaryTriageTotal: "Primary Triage Total",
  secondaryTriageTotal: "Secondary Triage Total",
  facilityTriagedTotal: "Facility triaged total",
  tertiaryTriageSystemUsed: "Tertiary triage system used",
  tertiaryTriageSystemCounts: "Tertiary triage system totals",
  "accuracy.undertriagedImmediatePrimary":
    "Undertriaged Immediate Category - Primary",
  "accuracy.undertriagedDelayedSecondary":
    "Undertriaged Delayed Category - Secondary",
  "accuracy.overtriagedImmediatePrimary":
    "Overtriaged Immediate Category - Primary",
  "accuracy.overtriagedDelayedSecondary":
    "Overtriaged Delayed Category - Secondary",
  treatmentRecordedTotal: "Treatment records total",
  stabilizedImmediateCategoryTotal: "Stabilized Immediate Category Total",
  stabilizedDelayedCategoryTotal: "Stabilized Delayed Category Total",
  firstEmsVehicleOnSceneAt: "First EMS vehicle on scene",
  lastEmsVehicleOnSceneAt: "Last EMS vehicle on scene",
  firstTransportFromSceneAt: "First transport from scene",
  lastTransportFromSceneAt: "Last transport from scene",
  emsTransportedTotal: "EMS transported total",
  totalFacilityArrivals: "Total facility arrivals",
  totalEdCareSeekers: "Total ED care seekers",
  totalHospitalAdmissions: "Total hospital admissions",
  totalIcuAdmissions: "Total ICU admissions",
  totalVentilated: "Total mechanically ventilated",
  lastFacilityDeactivatedAt: "Last facility deactivation",
  firstFacilityTriageAt: "First facility triage",
  lastFacilityTriageAt: "Last facility triage",
  firstSiteTriageAt: "First site triage",
  lastSiteTriageAt: "Last site triage",
  firstFacilityDisasterPlanActivationAt:
    "First facility disaster response activation",
  disasterOnsetAt: "Disaster onset",
  responseInitiatedAt: "Response initiated",
  responseInitiationSource: "Response initiation source",
  intervalMinutes: "Time intervals",
  onsiteActionTotals: "Onsite action totals",
  "categories.immediate": "Immediate category intervals",
  "categories.delayed": "Delayed category intervals",
  "transported.immediate": "Immediate transported intervals",
  "transported.delayed": "Delayed transported intervals",
  "ambulances.bls": "BLS ambulance intervals",
  "ambulances.als": "ALS ambulance intervals",
};

const summarySourceLabels = {
  dmmp_activated_at: "DMMP activation time",
  triage_ordered_at: "Triage ordered time",
  incident_started_at: "Incident start time",
};

function formatSummaryKeySegment(segment) {
  return roleLabel(
    String(segment || "unknown")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .trim()
      .toLowerCase()
      .replace(/\bems\b/g, "EMS")
      .replace(/\bed\b/g, "ED")
      .replace(/\bdmmp\b/g, "DMMP")
      .replace(/\bt1\b/g, "T1")
      .replace(/\bt2\b/g, "T2"),
  );
}

function formatSummaryFactLabel(path) {
  if (summaryFactLabels[path]) {
    return summaryFactLabels[path];
  }

  if (/^tertiaryTriageSystemCounts\./.test(path)) {
    const system = String(path).split(".").pop() || "UNKNOWN";
    return `Tertiary Triage - ${system.toUpperCase()} Total`;
  }

  if (/^onsiteActionTotals\./.test(path)) {
    const action = String(path).split(".").pop() || "UNKNOWN";
    return `Onsite Action Total - ${action}`;
  }

  if (/TriageSystemCounts\./.test(path)) {
    const system = String(path).split(".").pop() || "UNKNOWN";
    return `Triage system used: ${system.toUpperCase()}`;
  }

  const parts = String(path || "")
    .split(".")
    .filter(Boolean);

  return parts.length
    ? parts.map(formatSummaryKeySegment).join(" - ")
    : "Summary value";
}

function formatSummaryFactValue(path, value) {
  if (value === null || value === undefined) {
    return "Not recorded";
  }

  if (path === "responseInitiationSource") {
    return summarySourceLabels[value] || roleLabel(value);
  }

  if (
    /triageSystemUsed$/i.test(path) ||
    /TriageSystemCounts\./.test(path)
  ) {
    return String(value).toUpperCase();
  }

  if (
    typeof value === "string" &&
    /(?:At|Date|Time)$/.test(path)
  ) {
    return formatDate(value);
  }

  if (typeof value === "boolean") {
    return formatBoolean(value);
  }

  return String(value);
}

function flattenSummaryFacts(data, prefix = "") {
  if (!data || typeof data !== "object") return [];

  return Object.entries(data).flatMap(([key, value]) => {
    if (key.toLowerCase().includes("formula") || key === "incidentId") return [];
    const path = prefix ? `${prefix}.${key}` : key;
    const label = formatSummaryFactLabel(path);

    if (value === null || value === undefined) {
      return [[label, "Not recorded"]];
    }

    if (typeof value === "object" && !Array.isArray(value)) {
      return flattenSummaryFacts(value, path);
    }

    if (Array.isArray(value)) {
      return [[label, `${value.length} entries`]];
    }

    return [[label, formatSummaryFactValue(path, value)]];
  });
}

function renderSitrepAndCloseSection(incident, canManageIncident = true) {
  const isClosed = String(incident?.status || "").toLowerCase() === "closed";
  const sitrepOfficeName =
    state.user?.office_organization ||
    state.user?.assigned_municipality ||
    "ManilaDRRMO";
  const sitrepIncidentName = incident.incident_name || "Incident";
  const finalSitrepExportDisabled = isClosed
    ? ""
    : `disabled aria-disabled="true" title="Close incident before exporting the Final SitRep."`;

  return `
    <section class="incident-section-card">
      <div class="section-card-header">
        <div>
          <h3>SitRep & Close Incident</h3>
          <p class="panel-subtitle">Generate an incident-wide situation report covering FR, AMP, and HCFD records.</p>
        </div>
      </div>
      <div class="selected-incident-summary">
        <span>Selected incident</span>
        <strong>${escapeHtml(incident.incident_name || "Unnamed incident")}</strong>
        <small>${escapeHtml(incident.incident_code || incident.id)} · ${escapeHtml(roleLabel(incident.status || "unknown"))}</small>
      </div>
      ${isClosed
        ? `<div class="incident-final-sitrep-ready incident-final-sitrep-ready-inline" role="status">
            <strong>INCIDENT CLOSED</strong>
            <span>Final SitRep is now available for export.</span>
          </div>`
        : `<div class="status-message warning">Close this incident before exporting the Final SitRep.</div>`}
      ${canManageIncident
        ? `<div class="button-row">
             <button class="secondary-button sitrep-final-button" type="button" data-generate-sitrep="${escapeHtml(incident.id)}" data-incident-status="${escapeHtml(incident.status || "")}" data-office-name="${escapeHtml(sitrepOfficeName)}" data-incident-name="${escapeHtml(sitrepIncidentName)}">Generate Final Incident SitRep</button>
             <button class="ghost-button" type="button" data-download-sitrep="pdf" data-incident-id="${escapeHtml(incident.id)}" data-office-name="${escapeHtml(sitrepOfficeName)}" data-incident-name="${escapeHtml(sitrepIncidentName)}" ${finalSitrepExportDisabled}>Download Incident SitRep Draft</button>
            ${
              incident.status === "closed"
                ? isSuperAdmin()
                  ? incident.reopen_request_status === "pending"
                    ? `<button class="primary-button" type="button" data-approve-reopen-incident="${escapeHtml(incident.id)}">Approve Reopen</button>`
                    : `<span class="pill blue">Closed</span>`
                  : incident.reopen_request_status === "pending"
                      ? `<span class="pill orange">Reopen requested</span>`
                      : `<button class="secondary-button reopen-request-button" type="button" data-request-reopen-incident="${escapeHtml(incident.id)}">Request Reopen</button>`
                : `<button class="danger-button" type="button" data-close-incident="${escapeHtml(incident.id)}">Close Incident</button>`
            }
           </div>`
        : `<div class="status-message warning">This section is view-only while another user is the Acting IC.</div>`}
      <div id="incidentActionMessage" class="status-message" hidden></div>
    </section>
  `;
}

function getIncidentCloseWarnings(incidentId) {
  const details = state.incidentManagementDetails[incidentId] || {};
  const missing = [];

  if (!details.timeline?.data?.dmmp_activated_at) {
    missing.push("DMMP activation time");
  }

  if (!details.dmmpStaffSummary?.data?.totalStaffRecords) {
    missing.push("DMMP staff call-down records");
  }

  if (!details.coordination?.data) {
    missing.push("Coordination assessment");
  }

  if (
    !buildResponderSafetyStatusSummary(details).rosterRows.some(
      ({ record }) => Boolean(record?.status),
    )
  ) {
    missing.push("Responder safety");
  }

  if (!details.deactivation?.summary?.sceneDemobilizedAt) {
    missing.push("Scene demobilization");
  }

  return missing;
}

function bindIncidentManagementActions() {
  document.querySelectorAll("[data-acting-ic-picker]").forEach((picker) => {
    const trigger = picker.querySelector("[data-acting-ic-trigger]");
    const menu = picker.querySelector("[data-acting-ic-menu]");
    const search = picker.querySelector("[data-acting-ic-search]");
    const hiddenValue = picker.querySelector("[data-acting-ic-value]");
    const selectedLabel = picker.querySelector("[data-acting-ic-selected]");
    const options = [...picker.querySelectorAll("[data-acting-ic-option]")];

    if (!trigger || !menu || !hiddenValue || !selectedLabel) return;

    const closePicker = () => {
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
    };

    trigger.addEventListener("click", () => {
      const isOpen = !menu.hidden;
      document.querySelectorAll("[data-acting-ic-menu]").forEach((otherMenu) => {
        otherMenu.hidden = true;
      });
      document.querySelectorAll("[data-acting-ic-trigger]").forEach((otherTrigger) => {
        otherTrigger.setAttribute("aria-expanded", "false");
      });

      menu.hidden = isOpen;
      trigger.setAttribute("aria-expanded", isOpen ? "false" : "true");
      if (!isOpen) search?.focus();
    });

    search?.addEventListener("input", () => {
      const query = search.value.trim().toLowerCase();
      options.forEach((option) => {
        option.hidden = Boolean(query) && !option.dataset.searchText?.includes(query);
      });
    });

    options.forEach((option) => {
      option.addEventListener("click", () => {
        hiddenValue.value = option.dataset.userId || "";
        const name = option.querySelector(".incident-acting-ic-picker-option-name")?.textContent || "Select an active unit user";
        const role = option.querySelector(".incident-acting-ic-picker-option-role")?.textContent || "";
        selectedLabel.textContent = role ? `${name} · ${role}` : name;
        trigger.classList.add("has-selection");
        if (search) search.value = "";
        options.forEach((item) => {
          item.hidden = false;
          item.setAttribute("aria-selected", item === option ? "true" : "false");
        });
        closePicker();
      });
    });

    trigger.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closePicker();
    });
  });

  if (document.body.dataset.actingIcPickerBound !== "true") {
    document.addEventListener("click", (event) => {
      if (event.target?.closest?.("[data-acting-ic-picker]")) return;
      document.querySelectorAll("[data-acting-ic-menu]").forEach((menu) => {
        menu.hidden = true;
      });
      document.querySelectorAll("[data-acting-ic-trigger]").forEach((trigger) => {
        trigger.setAttribute("aria-expanded", "false");
      });
    });
    document.body.dataset.actingIcPickerBound = "true";
  }

  document.querySelectorAll("[data-designate-acting-ic-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const incidentId = form.dataset.designateActingIcForm;
      const userId = new FormData(form).get("userId");
      if (!incidentId || typeof userId !== "string" || !userId) return;

      const messageId = `actingIcMessage-${incidentId}`;
      setMessage(messageId, "Saving backup IC designation...", "loading");
      try {
        await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/acting-ic/backups`, {
          method: "POST",
          body: JSON.stringify({ userId, priority: 1 }),
        });
        delete state.incidentManagementDetails[incidentId];
        await loadIncidentManagementDetails(incidentId, { renderLoading: false });
        renderCurrentView();
        bindView();
        setMessage(`actingIcMessage-${incidentId}`, "Backup IC designated.", "success");
      } catch (error) {
        setMessage(messageId, error.message, "error");
      }
    });
  });

  document.querySelectorAll("[data-responsible-officer-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const incidentId = form.dataset.responsibleOfficerForm;
      const messageId = `responsibleOfficerMessage-${incidentId}`;
      setMessage(messageId, "Creating Responsible Officer account...", "loading");

      try {
        await apiRequest("/auth/register-unit-user", {
          method: "POST",
          body: JSON.stringify({
            fullName: formValue(form, "fullName"),
            email: formValue(form, "email"),
            password: form.elements.password.value,
            role: "responsible_officer",
          }),
        });
        await loadSharedData();
        renderCurrentView();
        bindView();
        showDashboardToast("Responsible Officer account created.", "success");
      } catch (error) {
        setMessage(messageId, getErrorMessage(error), "error");
      }
    });
  });

  document.querySelectorAll("[data-toggle-responsible-officer]").forEach((button) => {
    button.addEventListener("click", async () => {
      const userId = button.dataset.toggleResponsibleOfficer;
      const user = state.unitUsers.find((item) => item.id === userId);
      if (!user) return;

      const nextActive = button.dataset.responsibleOfficerActive !== "true";
      const confirmed = await showDashboardConfirm({
        title: nextActive ? "Reactivate account?" : "Suspend account?",
        message: `${nextActive ? "Reactivate" : "Suspend"} ${user.full_name || user.email}'s Responsible Officer access?`,
        confirmLabel: nextActive ? "Reactivate" : "Suspend",
        cancelLabel: "Cancel",
        danger: !nextActive,
      });
      if (!confirmed) return;

      button.disabled = true;
      try {
        await apiRequest(`/auth/unit-users/${encodeURIComponent(userId)}`, {
          method: "PATCH",
          body: JSON.stringify({
            fullName: user.full_name,
            email: user.email,
            role: "responsible_officer",
            isActive: nextActive,
          }),
        });
        await loadSharedData();
        renderCurrentView();
        bindView();
        showDashboardToast(`Responsible Officer account ${nextActive ? "reactivated" : "suspended"}.`, "success");
      } catch (error) {
        button.disabled = false;
        showDashboardToast(getErrorMessage(error), "error");
      }
    });
  });

  document.querySelectorAll("[data-remove-acting-ic-backup]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.removeActingIcBackup;
      const userId = button.dataset.actingIcUserId;
      if (!incidentId || !userId) return;

      try {
        await apiRequest(
          `/incidents/${encodeURIComponent(incidentId)}/acting-ic/backups/${encodeURIComponent(userId)}`,
          { method: "DELETE" },
        );
        delete state.incidentManagementDetails[incidentId];
        await loadIncidentManagementDetails(incidentId, { renderLoading: false });
        renderCurrentView();
        bindView();
      } catch (error) {
        setMessage(`actingIcMessage-${incidentId}`, error.message, "error");
      }
    });
  });

  document.querySelectorAll("[data-delegate-acting-ic]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.delegateActingIc;
      const assignment = state.incidentManagementDetails[incidentId]?.actingIc?.data;
      const backup = assignment?.backups?.[0];
      if (!incidentId || !backup?.user_id) return;

      const reason = await showDashboardTextPrompt({
        title: "Delegate incident control",
        message: `This pauses the primary admin's management access until primary ownership is resumed. ${getActingIcUserLabel(backup.user)} will become the Acting IC for this incident.`,
        label: "Reason",
        placeholder: "For example: primary IC unavailable for the next shift",
        confirmLabel: "Delegate control",
        required: true,
        requiredMessage: "Enter a reason before delegating control.",
      });
      if (!reason) return;

      try {
        await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/acting-ic/delegate`, {
          method: "POST",
          body: JSON.stringify({ userId: backup.user_id, reason }),
        });
        delete state.incidentManagementDetails[incidentId];
        await loadIncidentManagementDetails(incidentId, { renderLoading: false });
        renderCurrentView();
        bindView();
      } catch (error) {
        setMessage(`actingIcMessage-${incidentId}`, error.message, "error");
      }
    });
  });

  document.querySelectorAll("[data-resume-primary-ownership]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.resumePrimaryOwnership;
      if (!incidentId) return;

      const reason = await showDashboardTextPrompt({
        title: "Resume primary ownership",
        message: "The permanent incident owner will regain management access and the Acting IC session will be closed.",
        label: "Reason",
        placeholder: "For example: primary IC returned for the next shift",
        confirmLabel: "Resume ownership",
        required: true,
        requiredMessage: "Enter a reason before resuming ownership.",
      });
      if (!reason) return;

      try {
        await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/acting-ic/resume`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        delete state.incidentManagementDetails[incidentId];
        await loadIncidentManagementDetails(incidentId, { renderLoading: false });
        renderCurrentView();
        bindView();
      } catch (error) {
        setMessage(`actingIcMessage-${incidentId}`, error.message, "error");
      }
    });
  });

  document.querySelectorAll("[data-focus-incident-management]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.focusIncidentManagement;

      if (!incidentId) return;

      state.expandedIncidentId = incidentId;
      setActiveView("incident-management");

      if (!state.incidentManagementDetails[incidentId]) {
        await loadIncidentManagementDetails(incidentId);
      }

      renderCurrentView();
      bindView();
    });
  });

  document.querySelectorAll("[data-incident-toggle]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.incidentToggle;

      if (!incidentId) return;

      if (state.expandedIncidentId === incidentId) {
        state.expandedIncidentId = null;
        renderCurrentView();
        bindView();
        return;
      }

      state.expandedIncidentId = incidentId;

      if (!state.incidentManagementDetails[incidentId]) {
        await loadIncidentManagementDetails(incidentId);
      }

      renderCurrentView();
      bindView();
    });
  });

  document.querySelectorAll("[data-open-incident-section]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.incidentId;
      const section = button.dataset.openIncidentSection;

      if (!incidentId || !section) return;

      if (!state.incidentManagementDetails[incidentId]) {
        state.expandedIncidentId = incidentId;
        await loadIncidentManagementDetails(incidentId);
      }

      const details = state.incidentManagementDetails[incidentId] || {};
      const incident = getIncidentById(incidentId);
      const canManageIncident = getIncidentManagementPermission(incident, details);
      state.activeIncidentSectionModal = {
        incidentId,
        section,
        editMode:
          ["timeline", "scene-clearance"].includes(section) &&
          canManageIncident,
      };
      resetResponseTimelineFormSnapshot();
      renderCurrentView();
      bindView();
      captureResponseTimelineFormSnapshot();
    });
  });

  document.querySelectorAll("[data-close-incident-section-modal]").forEach((element) => {
    element.addEventListener("click", async (event) => {
      if (event.target !== element && !element.matches("button")) return;

      const modal = state.activeIncidentSectionModal;

      if (hasUnsavedResponseTimelineChanges()) {
        const choice = await showResponseTimelineClosePrompt();

        if (choice === "cancel") return;

        if (choice === "save") {
          const form = document.querySelector(
            '[data-incident-section-form="timeline"]',
          );
          const saved = form ? await handleIncidentSectionSubmit(form) : false;

          if (!saved) return;
        } else if (choice === "discard") {
          clearResponseTimelineSessionDraft(modal?.incidentId);
        }
      }

      if (["timeline", "scene-clearance"].includes(modal?.section)) {
        clearResponseTimelineSessionDraft(modal.incidentId);
      }

      state.activeIncidentSectionModal = null;
      resetResponseTimelineFormSnapshot();
      renderCurrentView();
      bindView();
    });
  });

  const editSectionButton = qs("[data-edit-incident-section]");
  if (editSectionButton) {
    editSectionButton.addEventListener("click", () => {
      if (!state.activeIncidentSectionModal) return;

      const incident = getIncidentById(state.activeIncidentSectionModal.incidentId);
      const details = state.incidentManagementDetails[incident.id] || {};
      if (isIncidentManagementLocked(incident) || !getIncidentManagementPermission(incident, details)) {
        setMessage(
          "incidentSectionModalMessage",
          "This incident is currently view-only because management control is delegated or the incident is closed.",
          "warning",
        );
        return;
      }

      state.activeIncidentSectionModal = {
        ...state.activeIncidentSectionModal,
        editMode: true,
      };
      resetResponseTimelineFormSnapshot();
      renderCurrentView();
      bindView();
      captureResponseTimelineFormSnapshot();
    });
  }

  document.querySelectorAll("[data-incident-section-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      await handleIncidentSectionSubmit(form);
    });
  });

  document.querySelectorAll("[data-save-incident-timeline]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();

      const formId = button.getAttribute("form");
      const form = formId
        ? document.getElementById(formId)
        : button.closest('[data-incident-section-form="timeline"]');

      if (!form) return;

      button.disabled = true;
      try {
        await handleIncidentSectionSubmit(form);
      } finally {
        button.disabled = false;
      }
    });
  });

  document.querySelectorAll("[data-save-incident-section]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.preventDefault();

      const formId = button.getAttribute("form");
      const form = formId ? document.getElementById(formId) : null;
      if (!form) return;

      button.disabled = true;
      try {
        await handleIncidentSectionSubmit(form);
      } finally {
        button.disabled = false;
      }
    });
  });

  document.querySelectorAll("[data-use-current-arrival-time]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("[data-dmmp-staff-row]");
      const arrivedAtInput = row?.querySelector('[data-dmmp-field="arrivedAt"]');
      const hasArrivedInput = row?.querySelector('[data-dmmp-field="hasArrived"]');

      if (!arrivedAtInput) return;

      arrivedAtInput.value = toLocalDateTimeInput(new Date().toISOString());

      if (hasArrivedInput) {
        hasArrivedInput.checked = true;
      }
    });
  });

  const syncDmmpSelectAllState = (selectAll) => {
    const field = selectAll.dataset.dmmpSelectAll;
    const table = selectAll.closest("table");
    const rowInputs = field
      ? Array.from(
          table?.querySelectorAll(`[data-dmmp-field="${field}"]`) || [],
        )
      : [];
    const checkedCount = rowInputs.filter((input) => input.checked).length;

    selectAll.disabled = rowInputs.length === 0;
    selectAll.checked = rowInputs.length > 0 && checkedCount === rowInputs.length;
    selectAll.indeterminate = checkedCount > 0 && checkedCount < rowInputs.length;
  };

  document.querySelectorAll("[data-dmmp-select-all]").forEach((selectAll) => {
    selectAll.addEventListener("change", () => {
      const field = selectAll.dataset.dmmpSelectAll;
      const table = selectAll.closest("table");

      if (!field || !table) return;

      table
        .querySelectorAll(`[data-dmmp-field="${field}"]`)
        .forEach((input) => {
          input.checked = selectAll.checked;
        });

      syncDmmpSelectAllState(selectAll);
    });

    syncDmmpSelectAllState(selectAll);
  });

  document
    .querySelectorAll(
      '[data-dmmp-field="wasContacted"], [data-dmmp-field="hasArrived"]',
    )
    .forEach((input) => {
      input.addEventListener("change", () => {
        const field = input.dataset.dmmpField;
        const table = input.closest("table");
        const selectAll = table?.querySelector(
          `[data-dmmp-select-all="${field}"]`,
        );

        if (selectAll) {
          syncDmmpSelectAllState(selectAll);
        }
      });
    });

  document.querySelectorAll("[data-use-current-timeline-time]").forEach((button) => {
    button.addEventListener("click", () => {
      const inputName = button.dataset.useCurrentTimelineTime;
      const form = button.closest("form");
      const input = inputName ? form?.elements?.[inputName] : null;

      if (!input) return;

      input.value = formatManualDateTimeInput(new Date().toISOString());
    });
  });

  document.querySelectorAll("[data-scene-clearance-ambulances]").forEach((container) => {
    container.addEventListener("click", (event) => {
      const currentTimeButton = event.target.closest(
        "[data-use-current-scene-clearance-time]",
      );
      const removeButton = event.target.closest(
        "[data-remove-scene-clearance-ambulance]",
      );

      if (currentTimeButton) {
        const row = currentTimeButton.closest("[data-scene-clearance-row]");
        const input = row?.querySelector(
          '[data-scene-clearance-field="arrivedOnSceneAt"]',
        );

        if (input) {
          input.value = formatManualDateTimeInput(new Date().toISOString());
        }
      }

      if (removeButton) {
        const row = removeButton.closest("[data-scene-clearance-row]");
        const rows = container.querySelectorAll("[data-scene-clearance-row]");

        if (row && rows.length > 1) {
          row.remove();
        } else if (row) {
          row.querySelectorAll("input").forEach((input) => {
            if (input.type !== "hidden") input.value = "";
          });
        }
      }
    });
  });

  document.querySelectorAll("[data-add-scene-clearance-ambulance]").forEach((button) => {
    button.addEventListener("click", () => {
      const form = button.closest("form");
      const container = form?.querySelector("[data-scene-clearance-ambulances]");

      if (!container) return;

      const index = container.querySelectorAll("[data-scene-clearance-row]").length;
      container.insertAdjacentHTML(
        "beforeend",
        renderSceneClearanceAmbulanceRow(
          { id: `ambulance-${Date.now()}-${index + 1}`, ambulance_type: "bls" },
          index,
        ),
      );
    });
  });

  document.querySelectorAll('[data-incident-section-form="timeline"]').forEach((form) => {
    form.addEventListener("click", (event) => {
      const currentTimeButton = event.target.closest("[data-use-current-custom-timeline-time]");
      const removeButton = event.target.closest("[data-remove-custom-timeline-event]");
      const editButton = event.target.closest("[data-edit-custom-timeline-event]");

      if (currentTimeButton) {
        const row = currentTimeButton.closest("[data-custom-timeline-row]");
        const input = row?.querySelector('[data-custom-timeline-field="at"]');

        if (input) {
          input.value = formatManualDateTimeInput(new Date().toISOString());
        }
      }

      if (editButton) {
        const row = editButton.closest("[data-custom-timeline-saved-row]");
        if (row) {
          const valueFor = (field) =>
            row.querySelector(`[data-custom-timeline-field="${field}"]`)?.value || "";
          row.outerHTML = renderCustomTimelineEventRow(
            {
              id: valueFor("id"),
              label: valueFor("label"),
              at: valueFor("at"),
            },
            form.querySelectorAll("[data-custom-timeline-row]").length,
          );
        }
      }

      if (removeButton) {
        const row = removeButton.closest("[data-custom-timeline-row]");
        if (row) {
          row.remove();
          const savedContainer = form.querySelector("[data-custom-timeline-saved-events]");
          if (savedContainer && !savedContainer.querySelector("[data-custom-timeline-row]")) {
            savedContainer.innerHTML =
              '<div class="empty-state">No custom timeline events saved yet.</div>';
          }
        }
      }
    });
  });

  document.querySelectorAll("[data-add-custom-timeline-event]").forEach((button) => {
    button.addEventListener("click", () => {
      const form = button.closest("form");
      const container = form?.querySelector("[data-custom-timeline-events]");

      if (!container) return;

      const index = container.querySelectorAll("[data-custom-timeline-row]").length;
      container.insertAdjacentHTML(
        "beforeend",
        renderCustomTimelineEventRow(
          { id: `custom-${Date.now()}-${index + 1}`, label: "", at: null },
          index,
        ),
      );
    });
  });

  document.querySelectorAll("[data-delete-dmmp-staff]").forEach((button) => {
    button.addEventListener("click", async () => {
      const staffId = button.dataset.deleteDmmpStaff;

      if (!staffId) return;

      const confirmed = await showDashboardConfirm({
        title: "Delete DMMP staff record?",
        message:
          "This removes the staff call-down record from this incident. This cannot be undone from the dashboard.",
        confirmLabel: "Delete record",
        cancelLabel: "Keep record",
        danger: true,
      });

      if (!confirmed) return;

      try {
        await apiRequest(`/dmmp-staff/${encodeURIComponent(staffId)}`, {
          method: "DELETE",
        });
        await reloadExpandedIncident("DMMP staff record deleted.");
        showDashboardToast("DMMP staff record deleted.", "success");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to delete DMMP staff record.";
        setMessage("incidentManagementMessage", message, "error");
        showDashboardToast(message, "error");
      }
    });
  });

  document.querySelectorAll("[data-generate-sitrep]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.generateSitrep;
      const incidentStatus = String(button.dataset.incidentStatus || "").toLowerCase();

      if (!incidentId) {
        setMessage("incidentActionMessage", "Select an incident before generating a SitRep.", "error");
        return;
      }

      try {
        setMessage("incidentActionMessage", "Generating SitRep...");
        const response = await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/sitreps`, {
          method: "POST",
          body: JSON.stringify({}),
        });
        const reportNumber = response.data?.report_number || "latest-sitrep";
        const generatedAt = response.data?.generated_at || new Date().toISOString();
        state.sitrepMetadata[incidentId] = {
          generatedAt,
          reportNumber,
        };
        if (incidentStatus !== "closed") {
          setMessage(
            "incidentActionMessage",
            `SitRep generated: ${reportNumber}. Close the incident before exporting the Final SitRep.`,
            "error",
          );
          return;
        }

        await downloadApiFile(
          `/incidents/${encodeURIComponent(incidentId)}/export/sitrep.pdf`,
          buildSitrepFileName({
            officeName: button.dataset.officeName,
            incidentName: button.dataset.incidentName,
            generatedAt,
            extension: "pdf",
          }),
        );
        setMessage(
          "incidentActionMessage",
          `SitRep generated and downloaded: ${reportNumber}.pdf.`,
          "success",
        );
      } catch (error) {
        setMessage("incidentActionMessage", error.message, "error");
      }
    });
  });

  document.querySelectorAll("[data-download-sitrep]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.incidentId;
      const format = button.dataset.downloadSitrep;

      if (!incidentId) {
        setMessage("incidentActionMessage", "Select an incident before downloading a SitRep.", "error");
        return;
      }

      if (!["pdf", "csv"].includes(format)) return;

      try {
        setMessage("incidentActionMessage", `Preparing SitRep ${format.toUpperCase()}...`);
        let metadata = state.sitrepMetadata[incidentId] || {};

        if (!metadata.generatedAt) {
          setMessage("incidentActionMessage", "Generating the current SitRep...");
          const generated = await apiRequest(
            `/incidents/${encodeURIComponent(incidentId)}/sitreps`,
            {
              method: "POST",
              body: JSON.stringify({}),
            },
          );
          metadata = {
            generatedAt:
              generated.data?.generated_at || new Date().toISOString(),
            reportNumber: generated.data?.report_number || "latest-sitrep",
          };
          state.sitrepMetadata[incidentId] = metadata;
        }

        await downloadApiFile(
          `/incidents/${encodeURIComponent(incidentId)}/export/sitrep.${format}`,
          buildSitrepFileName({
            officeName: button.dataset.officeName,
            incidentName: button.dataset.incidentName,
            generatedAt: metadata.generatedAt,
            extension: format,
          }),
        );
        setMessage(
          "incidentActionMessage",
          `SitRep ${format.toUpperCase()} downloaded.`,
          "success",
        );
      } catch (error) {
        setMessage("incidentActionMessage", error.message, "error");
      }
    });
  });

  document.querySelectorAll("[data-close-incident]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.closeIncident;

      if (!incidentId) return;

      if (!state.incidentManagementDetails[incidentId]) {
        await loadIncidentManagementDetails(incidentId, { renderLoading: false });
      }

      const warnings = getIncidentCloseWarnings(incidentId);
      const warningText = warnings.length
        ? `Missing or incomplete items: ${warnings.join(", ")}. You can still proceed if the incident must be closed now.`
        : "All key incident management sections have recorded data.";
      const confirmed = await showDashboardConfirm({
        title: "Close incident?",
        message:
          `This marks the incident as closed and removes it from active incident workflows. Historical records remain available. ${warningText}`,
        confirmLabel: "Close incident",
        cancelLabel: "Keep active",
        danger: true,
      });

      if (!confirmed) return;

      try {
        setMessage("incidentActionMessage", "Closing incident...");
        await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/close`, {
          method: "PATCH",
        });
        delete state.incidentManagementDetails[incidentId];
        await loadSharedData();
        await loadIncidentManagementDetails(incidentId);
        renderCurrentView();
        bindView();
        setMessage("incidentManagementMessage", "Incident closed.", "success");
        showDashboardToast("Incident closed.", "success");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to close incident.";
        setMessage("incidentActionMessage", message, "error");
        showDashboardToast(message, "error");
      }
    });
  });
}

async function handleIncidentSectionSubmit(form) {
  const incidentId =
    state.activeIncidentSectionModal?.incidentId ??
    state.expandedIncidentId;
  const section = form.dataset.incidentSectionForm;

  if (!incidentId || !section) return false;

  const sectionHandlers = {
    "edit-incident": saveIncidentDetailsSection,
    timeline: saveIncidentTimelineSection,
    "dmmp-staff": saveDmmpStaffSection,
    coordination: saveCoordinationSection,
    deactivation: saveDeactivationSection,
    "scene-clearance": saveSceneClearanceSection,
    "hospital-resources": saveHospitalResourcesSection,
  };

  const handler = sectionHandlers[section];
  if (!handler) return false;

  const incident = getIncidentById(incidentId);
  if (isIncidentManagementLocked(incident)) {
    const message = "This incident is closed. Reopen it before editing incident management sections.";
    const messageId = {
      "edit-incident": "editIncidentMessage",
      timeline: "timelineMessage",
      "dmmp-staff": "dmmpStaffMessage",
      coordination: "coordinationMessage",
      deactivation: "deactivationMessage",
      "scene-clearance": "sceneClearanceMessage",
      "hospital-resources": "hospitalResourcesMessage",
    }[section] || "incidentSectionModalMessage";

    setMessage(messageId, message, "warning");
    setMessage("incidentSectionModalMessage", message, "warning");
    return false;
  }

  try {
    await handler(incidentId, form);
    return true;
  } catch (error) {
    const messageId = {
      "edit-incident": "editIncidentMessage",
      timeline: "timelineMessage",
      "dmmp-staff": "dmmpStaffMessage",
      coordination: "coordinationMessage",
      deactivation: "deactivationMessage",
      "scene-clearance": "sceneClearanceMessage",
      "hospital-resources": "hospitalResourcesMessage",
    }[section];

    const message = error instanceof Error ? error.message : "Unable to save the timeline.";
    setMessage(messageId, message, "error");
    showDashboardToast(message, "error");
    return false;
  }
}

async function saveIncidentDetailsSection(incidentId, form) {
  setMessage("editIncidentMessage", "Saving incident...");

  const updated = await apiRequest(`/incidents/${encodeURIComponent(incidentId)}`, {
    method: "PUT",
    body: JSON.stringify({
      incidentName: formValue(form, "incidentName"),
      disasterType: formValue(form, "disasterType"),
      triageMode: formValue(form, "triageMode"),
      description: formValue(form, "description"),
      barangay: formValue(form, "barangay"),
      municipality: formValue(form, "municipality"),
      province: formValue(form, "province"),
      startedAt: toIsoFromLocal(formValue(form, "startedAt")),
      endedAt: toNullableIsoFromLocal(formValue(form, "endedAt")),
      status: formValue(form, "status"),
    }),
  });

  await loadSharedData();
  await reloadExpandedIncident("Incident details saved.");
}

async function reloadExpandedIncident(successMessage, keepEditMode = false) {
  const incidentId =
    state.activeIncidentSectionModal?.incidentId ??
    state.expandedIncidentId;
  if (!incidentId) return;

  delete state.incidentManagementDetails[incidentId];
  await loadIncidentManagementDetails(incidentId);

  if (state.activeIncidentSectionModal) {
    state.activeIncidentSectionModal = {
      ...state.activeIncidentSectionModal,
      editMode: keepEditMode,
    };
  }

  resetResponseTimelineFormSnapshot();

  renderCurrentView();
  bindView();
  setMessage("incidentSectionModalMessage", successMessage, "success");
  setMessage("incidentManagementMessage", successMessage, "success");
}

async function saveIncidentTimelineSection(incidentId, form) {
  setMessage("timelineMessage", "Saving timeline...");

  const payload = {
    dmmpActivated: nullableFormBoolean(form, "dmmpActivated"),
    dmmpActivationTrigger: nullableFormText(form, "dmmpActivationTrigger"),
  };

  incidentTimelineFields.forEach(([name, label]) => {
    const parsedValue = toNullableIsoFromManualDateTime(formValue(form, name));

    if (parsedValue === undefined) {
      throw new Error(`${label} must use MM/DD/YYYY HH:MM AM/PM.`);
    }

    payload[name] = parsedValue;
  });

  payload.customTimelineEvents = Array.from(
    form.querySelectorAll("[data-custom-timeline-row]"),
  ).flatMap((row, index) => {
    const valueFor = (field) =>
      row.querySelector(`[data-custom-timeline-field="${field}"]`)?.value || "";
    const label = valueFor("label").trim();
    const rawAt = valueFor("at").trim();

    if (!label && !rawAt) {
      return [];
    }

    if (!label) {
      throw new Error("Custom timeline event name is required.");
    }

    const parsedAt = row.matches("[data-custom-timeline-saved-row]")
      ? toIsoFromStoredTimelineDate(rawAt)
      : toNullableIsoFromManualDateTime(rawAt);

    if (!parsedAt) {
      throw new Error(`${label} must use MM/DD/YYYY HH:MM AM/PM.`);
    }

    return [{
      id: valueFor("id") || `custom-${index + 1}`,
      label,
      at: parsedAt,
    }];
  });

  const savedTimeline = await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/timeline`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

  clearResponseTimelineSessionDraft(incidentId);

  // Use the saved response immediately so the modal reflects newly added
  // custom events without requiring a close/reopen cycle.
  state.incidentManagementDetails[incidentId] = {
    ...(state.incidentManagementDetails[incidentId] || {}),
    timeline: savedTimeline,
  };

  if (state.activeIncidentSectionModal?.incidentId === incidentId) {
    state.activeIncidentSectionModal = {
      ...state.activeIncidentSectionModal,
      editMode: false,
    };
  }

  resetResponseTimelineFormSnapshot();
  renderCurrentView();
  bindView();
  setMessage("incidentSectionModalMessage", "Response timeline saved.", "success");
  setMessage("incidentManagementMessage", "Response timeline saved.", "success");
  showDashboardToast("Response timeline saved.", "success");
}

async function saveDmmpStaffSection(incidentId, form) {
  setMessage("dmmpStaffMessage", "Saving DMMP staff call-down...");

  const rows = Array.from(form.querySelectorAll("[data-dmmp-staff-row]"));

  if (rows.length === 0) {
    throw new Error("Add staff contacts in Call Down List before saving DMMP staff call-down.");
  }

  await Promise.all(
    rows.map((row) => {
      const valueFor = (field) =>
        row.querySelector(`[data-dmmp-field="${field}"]`)?.value || "";
      const checkedFor = (field) =>
        Boolean(row.querySelector(`[data-dmmp-field="${field}"]`)?.checked);
      const recordId = valueFor("recordId");
      const arrivedAt = toNullableIsoFromLocal(valueFor("arrivedAt"));
      const hasArrived = checkedFor("hasArrived");
      const payload = {
        linkedUserId: nullableTextValue(valueFor("linkedUserId")),
        callDownStaffId: nullableTextValue(valueFor("callDownStaffId")),
        staffName: nullableTextValue(valueFor("staffName")),
        roleName: nullableTextValue(valueFor("roleName")),
        wasContacted: checkedFor("wasContacted"),
        hasArrived,
        status: nullableTextValue(valueFor("status")),
        arrivedAt,
      };

      return apiRequest(
        recordId
          ? `/dmmp-staff/${encodeURIComponent(recordId)}`
          : `/incidents/${encodeURIComponent(incidentId)}/dmmp-staff`,
        {
          method: recordId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        },
      );
    }),
  );

  await reloadExpandedIncident("DMMP staff call-down saved.");
}

async function saveCoordinationSection(incidentId, form) {
  setMessage("coordinationMessage", "Saving coordination assessment...");

  const payload = {
    notes: nullableFormText(form, "notes"),
    assessedAt: toNullableIsoFromLocal(formValue(form, "assessedAt")),
  };

  coordinationFields.forEach(([name]) => {
    payload[name] = nullableFormNumber(form, name);
  });

  await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/coordination-assessment`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  await reloadExpandedIncident("Coordination assessment saved.");
}

async function saveResponderSafetySection(incidentId, form) {
  setMessage("responderSafetyMessage", "Saving responder safety...");

  await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/responder-safety-report`, {
    method: "PUT",
    body: JSON.stringify({
      safetyActionsEstablished: nullableFormText(form, "safetyActionsEstablished"),
      ppeDecisionAt: toNullableIsoFromLocal(formValue(form, "ppeDecisionAt")),
      responseDeactivatedAt: toNullableIsoFromLocal(formValue(form, "responseDeactivatedAt")),
      deployedResponders: nullableFormNumber(form, "deployedResponders"),
      injuredResponders: nullableFormNumber(form, "injuredResponders"),
      illResponders: nullableFormNumber(form, "illResponders"),
      deceasedResponders: nullableFormNumber(form, "deceasedResponders"),
    }),
  });
  await reloadExpandedIncident("Responder safety saved.");
}

async function saveDeactivationSection(incidentId, form) {
  setMessage("deactivationMessage", "Saving deactivation and continuity...");

  await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/deactivation-continuity`, {
    method: "PUT",
    body: JSON.stringify({
      sceneDemobilizedAt: toNullableIsoFromLocal(formValue(form, "sceneDemobilizedAt")),
      emsCoverageDisruption: nullableFormText(form, "emsCoverageDisruption"),
      notes: nullableFormText(form, "notes"),
      assessedAt: toNullableIsoFromLocal(formValue(form, "assessedAt")),
    }),
  });
  await reloadExpandedIncident("Deactivation and continuity saved.");
}

async function saveSceneClearanceSection(incidentId, form) {
  setMessage("sceneClearanceMessage", "Saving scene clearance...");

  const ambulances = Array.from(
    form.querySelectorAll("[data-scene-clearance-row]"),
  ).flatMap((row, index) => {
    const valueFor = (field) =>
      row.querySelector(`[data-scene-clearance-field="${field}"]`)?.value || "";
    const provider = valueFor("ambulanceProvider").trim();
    const plateNumber = valueFor("plateNumber").trim();
    const ambulanceType = valueFor("ambulanceType");
    const rawArrival = valueFor("arrivedOnSceneAt").trim();

    if (!provider && !plateNumber && !rawArrival) {
      return [];
    }

    if (!provider || !plateNumber || !rawArrival) {
      throw new Error(
        `Ambulance ${index + 1} requires a provider, plate number, and arrival-on-scene time.`,
      );
    }

    const arrivedOnSceneAt = toNullableIsoFromManualDateTime(rawArrival);
    if (!arrivedOnSceneAt) {
      throw new Error(
        `Ambulance ${index + 1} must use MM/DD/YYYY HH:MM AM/PM for arrival-on-scene time.`,
      );
    }

    return [{
      ambulanceProvider: provider,
      plateNumber,
      ambulanceType,
      arrivedOnSceneAt,
    }];
  });

  await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/scene-clearance`, {
    method: "PUT",
    body: JSON.stringify({ ambulances }),
  });
  clearResponseTimelineSessionDraft(incidentId);
  await reloadExpandedIncident("Scene clearance saved.", true);
}

async function saveHospitalResourcesSection(incidentId, form) {
  setMessage("hospitalResourcesMessage", "Saving hospital resources...");

  await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/hospital-resources`, {
    method: "PUT",
    body: JSON.stringify({
      recordedAt: toNullableIsoFromLocal(formValue(form, "recordedAt")),
      totalOperatingRooms: nullableFormNumber(form, "totalOperatingRooms"),
      totalResuscitationRooms: nullableFormNumber(form, "totalResuscitationRooms"),
      alternativeIcuInUse: nullableFormBoolean(form, "alternativeIcuInUse"),
      notes: nullableFormText(form, "notes"),
    }),
  });
  await reloadExpandedIncident("Hospital resources saved.");
}

function draftFormLabel(formType) {
  const labels = {
    incident: "Official Incident",
    healthcare_facility: "Healthcare Facility",
    casualty_field_responder: "Field Responder Victim",
    casualty_sar: "AMP Victim",
    casualty_hcfd: "HCFD Victim",
    account: "Account",
  };

  return labels[formType] || roleLabel(formType);
}

function draftTargetView(formType) {
  switch (formType) {
    case "incident":
      return "incidents";
    case "healthcare_facility":
      return "facilities";
    case "account":
      return isSuperAdmin() ? "registration" : "users";
    default:
      return null;
  }
}

function getIncidentDraftPayload(form) {
  return {
    incidentName: formValue(form, "incidentName"),
    disasterType: formValue(form, "disasterType"),
    otherHazard: formValue(form, "otherHazard"),
    triageMode: formValue(form, "triageMode"),
    description: formValue(form, "description"),
    barangay: formValue(form, "barangay"),
    municipality: formValue(form, "municipality"),
    province: formValue(form, "province"),
    assignedAdminId: formValue(form, "assignedAdminId"),
    startedAt: formValue(form, "startedAt"),
    emsAlertedAt: formValue(form, "emsAlertedAt"),
    emsDeployedAt: formValue(form, "emsDeployedAt"),
    emsArrivedAt: formValue(form, "emsArrivedAt"),
  };
}

function getHealthcareFacilityDraftPayload(form) {
  return {
    facilityName: formValue(form, "facilityName"),
    facilityLevel: formValue(form, "facilityLevel"),
    assignedAdminId: formValue(form, "assignedAdminId"),
    address: formValue(form, "address"),
    barangay: formValue(form, "barangay"),
    municipality: formValue(form, "municipality"),
    province: formValue(form, "province"),
    contactPerson: formValue(form, "contactPerson"),
    contactNumber: formValue(form, "contactNumber"),
  };
}

function getAccountDraftPayload(form) {
  return {
    fullName: formValue(form, "fullName"),
    userCode: formValue(form, "userCode"),
    email: formValue(form, "email"),
    role: formValue(form, "role"),
    phoneNumber: formValue(form, "phoneNumber"),
    officeOrganization: formValue(form, "officeOrganization"),
    assignedMunicipality: formValue(form, "assignedMunicipality"),
    assignedBarangay: formValue(form, "assignedBarangay"),
  };
}

function setFormValues(form, payload = {}) {
  Object.entries(payload || {}).forEach(([name, value]) => {
    const field = form.elements[name];
    if (!field) return;

    field.value = value ?? "";
  });
}

function getDraftTitle(formType, payload) {
  if (formType === "incident") {
    return payload.incidentName || "Untitled official incident";
  }

  if (formType === "healthcare_facility") {
    return payload.facilityName || "Untitled healthcare facility";
  }

  if (formType === "account") {
    return payload.fullName || payload.email || "Untitled account";
  }

  return `${draftFormLabel(formType)} draft`;
}

async function saveFormDraft({
  form,
  formType,
  payload,
  messageId,
}) {
  setMessage(messageId, "Saving draft...");

  const existingDraftId = form.dataset.draftId;
  const savedDraft = await apiRequest(
    existingDraftId
      ? `/drafts/${encodeURIComponent(existingDraftId)}`
      : "/drafts",
    {
      method: existingDraftId ? "PATCH" : "POST",
      body: JSON.stringify({
        ...(existingDraftId ? {} : { formType }),
        title: getDraftTitle(formType, payload),
        payload,
      }),
    },
  );

  form.dataset.draftId = savedDraft.data.id;

  await loadSharedData();
  setMessage(messageId, "Draft saved. You can resume it from Drafts.", "success");
  showDashboardToast("Draft saved.", "success");
  return savedDraft.data;
}

function clearFormAfterDraftSave(form) {
  if (!form) return;

  form.reset();
  delete form.dataset.draftId;
}

async function deleteSubmittedFormDraft(form) {
  const draftId = form?.dataset?.draftId;
  if (!draftId) return;

  try {
    await apiRequest(`/drafts/${encodeURIComponent(draftId)}`, {
      method: "DELETE",
    });
    delete form.dataset.draftId;
  } catch (error) {
    console.warn("Unable to remove submitted draft:", error);
  }
}

function applyPendingDraftToForm(form, formType, messageId) {
  const draft = state.draftToResume;
  if (!draft || draft.form_type !== formType) return;

  form.dataset.draftId = draft.id;
  setFormValues(form, draft.payload || {});
  setMessage(messageId, `Loaded draft: ${draft.title}`, "success");
  state.draftToResume = null;
}

function renderDrafts() {
  const rows = state.formDrafts
    .slice()
    .sort(
      (first, second) =>
        new Date(second.updated_at || 0).getTime() -
        new Date(first.updated_at || 0).getTime(),
    )
    .map((draft) => {
      const targetView = draftTargetView(draft.form_type);

      return `
        <tr>
          <td><strong>${escapeHtml(draft.title || "Untitled draft")}</strong></td>
          <td>${escapeHtml(draftFormLabel(draft.form_type))}</td>
          <td>${formatDate(draft.updated_at || draft.created_at)}</td>
          <td>
            <div class="table-actions">
              ${
                targetView
                  ? `<button class="ghost-button mini" type="button" data-resume-draft="${escapeHtml(draft.id)}">Resume</button>`
                  : `<button class="ghost-button mini" type="button" disabled>Mobile draft</button>`
              }
              <button class="danger-button mini" type="button" data-delete-draft="${escapeHtml(draft.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    });

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Drafts</h2>
          <p class="panel-subtitle">Resume saved forms that have not been submitted yet.</p>
        </div>
        <span class="pill blue">${state.formDrafts.length} draft${state.formDrafts.length === 1 ? "" : "s"}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Draft</th>
              <th>Form</th>
              <th>Last saved</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.join("") || `<tr><td colspan="4"><div class="empty-state">No saved drafts yet.</div></td></tr>`}
          </tbody>
        </table>
      </div>
      <div id="draftsMessage" class="status-message" hidden></div>
    </section>
  `;
}

function bindDraftActions() {
  document.querySelectorAll("[data-resume-draft]").forEach((button) => {
    if (button.dataset.draftBound === "true") return;
    button.dataset.draftBound = "true";

    button.addEventListener("click", () => {
      const draft = state.formDrafts.find(
        (item) => item.id === button.dataset.resumeDraft,
      );
      if (!draft) return;

      const targetView = draftTargetView(draft.form_type);
      if (!targetView) {
        setMessage("draftsMessage", "This draft can only be resumed in the mobile app.", "error");
        return;
      }

      state.draftToResume = draft;
      setActiveView(targetView);
      renderDashboardShellIntoExisting();
    });
  });

  document.querySelectorAll("[data-delete-draft]").forEach((button) => {
    if (button.dataset.deleteDraftBound === "true") return;
    button.dataset.deleteDraftBound = "true";

    button.addEventListener("click", async () => {
      const draftId = button.dataset.deleteDraft;
      if (!draftId) return;

      const confirmed = await showDashboardConfirm({
        title: "Delete draft?",
        message: "This removes the saved draft. Submitted records are not affected.",
        confirmLabel: "Delete draft",
        cancelLabel: "Keep draft",
        tone: "danger",
      });

      if (!confirmed) return;

      try {
        await apiRequest(`/drafts/${encodeURIComponent(draftId)}`, {
          method: "DELETE",
        });
        await loadSharedData();
        renderCurrentView();
        bindView();
        showDashboardToast("Draft deleted.", "success");
      } catch (error) {
        setMessage("draftsMessage", getErrorMessage(error), "error");
      }
    });
  });

  document.querySelectorAll("[data-request-reopen-incident]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.requestReopenIncident;

      if (!incidentId) return;

      const reason = await showDashboardTextPrompt({
        title: "Request incident reopen",
        message:
          "Send a reopen request to the super admin. The incident remains closed until approved.",
        label: "Reason",
        placeholder: "Explain why this closed incident should be reopened.",
        confirmLabel: "Request reopen",
        required: true,
      });

      if (reason === null) return;

      try {
        setMessage("incidentActionMessage", "Submitting reopen request...");
        await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/reopen-request`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
        delete state.incidentManagementDetails[incidentId];
        await loadSharedData();
        await loadIncidentManagementDetails(incidentId);
        renderCurrentView();
        bindView();
        showDashboardToast("Reopen request submitted.", "success");
      } catch (error) {
        showDashboardToast(getErrorMessage(error), "error");
      }
    });
  });

  document.querySelectorAll("[data-approve-reopen-incident]").forEach((button) => {
    button.addEventListener("click", async () => {
      const incidentId = button.dataset.approveReopenIncident;

      if (!incidentId) return;

      const confirmed = await showDashboardConfirm({
        title: "Approve reopen request?",
        message:
          "This returns the incident to active status and clears its closed timestamp.",
        confirmLabel: "Approve reopen",
        cancelLabel: "Cancel",
      });

      if (!confirmed) return;

      try {
        setMessage("incidentActionMessage", "Approving reopen request...");
        await apiRequest(`/incidents/${encodeURIComponent(incidentId)}/reopen-approval`, {
          method: "PATCH",
        });
        delete state.incidentManagementDetails[incidentId];
        await loadSharedData();
        await loadIncidentManagementDetails(incidentId);
        renderCurrentView();
        bindView();
        showDashboardToast("Incident reopened.", "success");
      } catch (error) {
        showDashboardToast(getErrorMessage(error), "error");
      }
    });
  });
}

function renderIncidentCreator(compact = false) {
  const adminAccounts = isSuperAdmin()
    ? getAdminAccountUsers()
    : [];

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Add official incident</h2>
          <p class="panel-subtitle">Created incidents sync to the mobile Add Victim incident picker.</p>
        </div>
      </div>
      <form id="incidentForm" class="form-grid">
        <div class="form-section-title">Incident identity</div>
        <div class="form-grid two">
          <label class="field"><span>Incident name</span><input name="incidentName" required placeholder="e.g. Flood in Barangay San Isidro" /></label>
          <label class="field">
            <span>Type of hazard</span>
            <input
              name="disasterType"
              list="officialHazardTypes"
              value=""
              autocomplete="off"
              placeholder="Search or select a hazard type"
              required
            />
            <datalist id="officialHazardTypes">
              ${hazardTypes.map((item) => `<option value="${escapeHtml(item)}"></option>`).join("")}
            </datalist>
          </label>
          <label class="field" id="otherHazardField" hidden>
            <span>Specify other hazard</span>
            <input
              name="otherHazard"
              placeholder="Enter the type of hazard"
              autocomplete="off"
            />
            <small class="field-hint">Describe the hazard for this incident.</small>
          </label>
        </div>
        <label class="field">
          <span>Triage mode for this incident</span>
          <select name="triageMode" required>
            <option value="assisted">Assisted</option>
            <option value="unassisted">Unassisted</option>
            <option value="both">Both</option>
          </select>
          <small class="field-hint">This setting is applied to all mobile victim records under this incident.</small>
        </label>
        ${
          isSuperAdmin()
            ? `
              <label class="field">
                <span>Assign Incident to</span>
                <select name="assignedAdminId" required>
                  <option value="">Select an admin account</option>
                  ${adminAccounts
                    .map(
                      (admin) => `
                        <option value="${escapeHtml(admin.id)}">
                          ${escapeHtml(adminOrganizationLabel(admin))}
                        </option>
                      `,
                    )
                    .join("")}
                </select>
                <small class="field-hint">Uses the admin office or organization; if none is set, the admin group name is shown.</small>
              </label>
            `
            : ""
        }
        <label class="field"><span>Incident exact location</span><input name="description" placeholder="Street, landmark, building, purok, or coordinates" /></label>
        <div class="form-grid three">
          <label class="field"><span>Barangay</span><input name="barangay" /></label>
          <label class="field"><span>Municipality / City</span><input name="municipality" /></label>
          <label class="field"><span>Province</span><input name="province" /></label>
        </div>
        <div class="form-section-title">Response timeline</div>
        <div class="timeline-fields">
          <label class="field"><span>Incident onset</span><input name="startedAt" type="datetime-local" /></label>
          <label class="field"><span>EMS alerted</span><input name="emsAlertedAt" type="datetime-local" /></label>
          <label class="field"><span>EMS deployed</span><input name="emsDeployedAt" type="datetime-local" /></label>
          <label class="field"><span>EMS arrived</span><input name="emsArrivedAt" type="datetime-local" /></label>
        </div>
        <div class="button-row">
          <button class="primary-button" type="submit">Create official incident</button>
          <button class="ghost-button" type="button" data-save-draft="incident">Save draft</button>
          <button class="ghost-button" type="button" data-view-link="drafts">Open drafts</button>
        </div>
        <div id="incidentMessage" class="status-message" hidden></div>
      </form>
    </section>
    ${compact ? "" : `<div style="margin-top:16px">${renderIncidentHistory()}</div>`}
  `;
}

function bindCreateIncidentForm() {
  const form = qs("#incidentForm");
  if (!form) return;

  applyPendingDraftToForm(form, "incident", "incidentMessage");

  const hazardInput = form.elements.disasterType;
  const otherHazardField = form.querySelector("#otherHazardField");
  const otherHazardInput = form.elements.otherHazard;
  const syncOtherHazardField = () => {
    const isOther = hazardInput?.value.trim().toLowerCase() === "other";
    if (otherHazardField) {
      otherHazardField.hidden = !isOther;
      otherHazardField.style.display = isOther ? "" : "none";
      otherHazardField.setAttribute("aria-hidden", String(!isOther));
    }
    if (otherHazardInput) otherHazardInput.required = isOther;
  };

  hazardInput?.addEventListener("input", syncOtherHazardField);
  hazardInput?.addEventListener("change", syncOtherHazardField);
  syncOtherHazardField();

  qs('[data-save-draft="incident"]')?.addEventListener("click", async () => {
    try {
      await saveFormDraft({
        form,
        formType: "incident",
        payload: getIncidentDraftPayload(form),
        messageId: "incidentMessage",
      });
      clearFormAfterDraftSave(form);
      await showDashboardNotice({
        eyebrow: "Draft saved",
        title: "Saved as draft",
        message:
          "This official incident form was saved in Drafts. The form has been cleared so you can start a new entry.",
        confirmLabel: "Done",
      });
    } catch (error) {
      setMessage("incidentMessage", getErrorMessage(error), "error");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("incidentMessage", "Creating incident...");

    try {
      const disasterType = formValue(form, "disasterType");
      if (!hazardTypes.includes(disasterType)) {
        setMessage("incidentMessage", "Select a hazard type from the list.", "error");
        form.elements.disasterType?.focus();
        return;
      }

      const otherHazard = formValue(form, "otherHazard").trim();
      if (disasterType === "Other" && !otherHazard) {
        setMessage("incidentMessage", "Specify the other hazard before creating the incident.", "error");
        form.elements.otherHazard?.focus();
        return;
      }

      const created = await apiRequest("/incidents", {
        method: "POST",
        body: JSON.stringify({
          incidentName: formValue(form, "incidentName"),
          disasterType: disasterType === "Other" ? otherHazard : disasterType,
          triageMode: formValue(form, "triageMode"),
          assignedAdminId: formValue(form, "assignedAdminId") || undefined,
          description: formValue(form, "description"),
          barangay: formValue(form, "barangay"),
          municipality: formValue(form, "municipality"),
          province: formValue(form, "province"),
          startedAt: toIsoFromLocal(formValue(form, "startedAt")),
        }),
      });

      const timelinePayload = {
        eventNotificationAt: toIsoFromLocal(formValue(form, "emsAlertedAt")),
        dmmpActivatedAt: toIsoFromLocal(formValue(form, "emsDeployedAt")),
        firstEmsOnSceneAt: toIsoFromLocal(formValue(form, "emsArrivedAt")),
      };

      if (Object.values(timelinePayload).some(Boolean)) {
        await apiRequest(`/incidents/${encodeURIComponent(created.data.id)}/timeline`, {
          method: "PUT",
          body: JSON.stringify(timelinePayload),
        });
      }

      await deleteSubmittedFormDraft(form);
      form.reset();
      setMessage("incidentMessage", "Official incident created and synced to mobile incident selection.", "success");
      await loadSharedData();
    } catch (error) {
      setMessage("incidentMessage", error.message, "error");
    }
  });
}

function bindCreateEvacuationForm() {
  const form = qs("#evacuationForm");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("evacuationMessage", "Creating evacuation center...");

    try {
      await apiRequest("/evacuation-centers", {
        method: "POST",
        body: JSON.stringify({
          incidentId: formValue(form, "incidentId"),
          centerName: formValue(form, "centerName"),
          address: formValue(form, "address"),
          barangay: formValue(form, "barangay"),
          municipality: formValue(form, "municipality"),
          province: formValue(form, "province"),
          capacity: numberOrUndefined(formValue(form, "capacity")),
          contactPerson: formValue(form, "contactPerson"),
          contactNumber: formValue(form, "contactNumber"),
        }),
      });

      form.reset();
      setMessage("evacuationMessage", "Evacuation center created.", "success");
    } catch (error) {
      setMessage("evacuationMessage", error.message, "error");
    }
  });
}

function renderFacilityCreator() {
  const adminAccounts = isSuperAdmin()
    ? getAdminAccountUsers()
    : [];

  return `
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2>Add healthcare facility</h2>
          <p class="panel-subtitle">Facilities created here become selectable from transport and hospital care workflows.</p>
        </div>
        <button
          class="ghost-button mini"
          type="button"
          data-export-download="/exports/healthcare-facilities.csv"
          data-export-file="scriber-healthcare-facilities.csv"
        >
          Export CSV
        </button>
      </div>
      <form id="facilityForm" class="form-grid" style="margin-top:14px">
        <div class="form-section-title">Facility profile</div>
        <div class="form-grid two">
          <label class="field"><span>Facility name</span><input name="facilityName" required /></label>
          <label class="field"><span>Facility level</span><select name="facilityLevel">${facilityLevels.map((level) => `<option value="${level}">${roleLabel(level)}</option>`).join("")}</select></label>
        </div>
        ${
          isSuperAdmin()
            ? `
              <label class="field">
                <span>Assign healthcare facility to</span>
                <select name="assignedAdminId" required>
                  <option value="">Select an admin account</option>
                  ${adminAccounts
                    .map(
                      (admin) => `
                        <option value="${escapeHtml(admin.id)}">
                          ${escapeHtml(adminOrganizationLabel(admin))}
                        </option>
                      `,
                    )
                    .join("")}
                </select>
                <small class="field-hint">Uses the admin office or organization; if none is set, the admin group name is shown.</small>
              </label>
            `
            : ""
        }
        <label class="field"><span>Street</span><input name="address" /></label>
        <div class="form-grid three">
          <label class="field"><span>Barangay</span><input name="barangay" /></label>
          <label class="field"><span>Municipality</span><input name="municipality" /></label>
          <label class="field"><span>Province</span><input name="province" /></label>
        </div>
        <div class="form-grid two">
          <label class="field"><span>Contact person</span><input name="contactPerson" /></label>
          <label class="field"><span>Contact number</span><input name="contactNumber" /></label>
        </div>
        <div class="button-row">
          <button class="primary-button" type="submit">Create healthcare facility</button>
          <button class="ghost-button" type="button" data-save-draft="healthcare_facility">Save draft</button>
          <button class="ghost-button" type="button" data-view-link="drafts">Open drafts</button>
        </div>
        <div id="facilityMessage" class="status-message" hidden></div>
      </form>
      ${renderBulkImportPanel(
        "healthcareFacilities",
        " Upload Healthcare Facilities",
        "Upload a CSV or Excel file to create multiple official healthcare facilities.",
      )}
    </section>
    ${renderHealthcareFacilitiesTable()}
  `;
}

function renderHealthcareFacilitiesTable() {
  const rows = state.healthcareFacilities
    .slice()
    .sort((first, second) =>
      compareText(first.facility_name, second.facility_name),
    )
    .map((facility) => {
      const location = formatLocation(
        facility.address,
        facility.barangay,
        facility.municipality,
        facility.province,
      );

      return `
        <tr>
          <td><strong>${escapeHtml(facility.facility_name)}</strong></td>
          <td>${escapeHtml(roleLabel(facility.facility_level))}</td>
          <td>${escapeHtml(location)}</td>
          <td>${escapeHtml(facility.contact_person || "Not recorded")}</td>
          <td>${escapeHtml(facility.contact_number || "Not recorded")}</td>
          <td><span class="pill ${facility.is_active ? "green" : "red"}">${facility.is_active ? "Active" : "Inactive"}</span></td>
          <td>${formatDate(facility.created_at)}</td>
          <td><button class="ghost-button mini" type="button" data-edit-healthcare-facility="${escapeHtml(facility.id)}">Edit facility</button></td>
        </tr>
      `;
    });

  return `
    <section class="panel" style="margin-top:18px">
      <div class="panel-header">
        <div>
          <h2>Added healthcare facilities</h2>
          <p class="panel-subtitle">Facilities available to healthcare facility documenters and responder workflows.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Facility</th>
              <th>Level</th>
              <th>Location</th>
              <th>Contact person</th>
              <th>Contact number</th>
              <th>Status</th>
              <th>Date added</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.join("") || `<tr><td colspan="8"><div class="empty-state">No healthcare facilities added yet.</div></td></tr>`}
          </tbody>
        </table>
      </div>
      <div id="facilityTableMessage" class="status-message" hidden></div>
    </section>
  `;
}

function renderHealthcareFacilityEditModal(facility) {
  return `
    <div class="modal-backdrop" data-close-modal>
      <section class="record-modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="facilityModalTitle">
        <form id="facilityEditForm">
          <div class="modal-header">
            <div>
              <span class="eyebrow">Healthcare Facilities</span>
              <h2 id="facilityModalTitle">Edit facility</h2>
              <p>${escapeHtml(facility.facility_name || "Healthcare facility")}</p>
            </div>
            <button class="icon-button" type="button" data-close-modal aria-label="Close facility editor">&times;</button>
          </div>

          <div class="modal-body">
            <div class="form-grid two">
              <label class="field"><span>Facility name</span><input name="facilityName" required value="${escapeHtml(facility.facility_name || "")}" /></label>
              <label class="field">
                <span>Facility level</span>
                <select name="facilityLevel">
                  ${facilityLevels
                    .map(
                      (level) =>
                        `<option value="${escapeHtml(level)}" ${facility.facility_level === level ? "selected" : ""}>${escapeHtml(roleLabel(level))}</option>`,
                    )
                    .join("")}
                </select>
              </label>
              <label class="field">
                <span>Status</span>
                <select name="isActive">
                  <option value="true" ${facility.is_active ? "selected" : ""}>Active</option>
                  <option value="false" ${!facility.is_active ? "selected" : ""}>Inactive</option>
                </select>
              </label>
              <label class="field"><span>Contact person</span><input name="contactPerson" value="${escapeHtml(facility.contact_person || "")}" /></label>
              <label class="field"><span>Contact number</span><input name="contactNumber" value="${escapeHtml(facility.contact_number || "")}" /></label>
              <label class="field"><span>Barangay</span><input name="barangay" value="${escapeHtml(facility.barangay || "")}" /></label>
              <label class="field"><span>Municipality</span><input name="municipality" value="${escapeHtml(facility.municipality || "")}" /></label>
              <label class="field"><span>Province</span><input name="province" value="${escapeHtml(facility.province || "")}" /></label>
            </div>
            <label class="field"><span>Street</span><input name="address" value="${escapeHtml(facility.address || "")}" /></label>
            <div class="account-status-strip">
              <span class="pill ${facility.is_active ? "green" : "red"}">${facility.is_active ? "Active" : "Inactive"}</span>
              <span>${facility.created_at ? `Created ${formatDate(facility.created_at)}` : "No creation date recorded"}</span>
              <span>${facility.updated_at ? `Last updated ${formatDate(facility.updated_at)}` : "No update recorded"}</span>
            </div>
            <div id="facilityEditMessage" class="status-message" hidden></div>
          </div>

          <div class="modal-footer">
            <button class="ghost-button" type="button" data-close-modal>Cancel</button>
            <button class="primary-button" type="submit">Save facility</button>
          </div>
        </form>
      </section>
    </div>
  `;
}

function openHealthcareFacilityEditModal(facilityId) {
  const facility = state.healthcareFacilities.find(
    (item) => item.id === facilityId,
  );

  if (!facility) {
    setMessage("facilityTableMessage", "Healthcare facility could not be found.", "error");
    return;
  }

  closeRecordModal();
  document.body.insertAdjacentHTML(
    "beforeend",
    renderHealthcareFacilityEditModal(facility),
  );

  document.querySelectorAll("[data-close-modal]").forEach((element) => {
    element.addEventListener("click", (event) => {
      if (event.target === element || element.matches("button")) {
        closeRecordModal();
      }
    });
  });

  bindHealthcareFacilityEditForm(facility.id);
}

function bindHealthcareFacilityActions() {
  document.querySelectorAll("[data-edit-healthcare-facility]").forEach((button) => {
    if (button.dataset.editBound === "true") return;
    button.dataset.editBound = "true";

    button.addEventListener("click", () => {
      openHealthcareFacilityEditModal(button.dataset.editHealthcareFacility);
    });
  });
}

function bindHealthcareFacilityEditForm(facilityId) {
  const form = qs("#facilityEditForm");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("facilityEditMessage", "Saving healthcare facility...");

    try {
      await apiRequest(`/healthcare-facilities/${encodeURIComponent(facilityId)}`, {
        method: "PATCH",
        body: JSON.stringify({
          facilityName: formValue(form, "facilityName"),
          facilityLevel: formValue(form, "facilityLevel"),
          isActive: formValue(form, "isActive") === "true",
          address: formValue(form, "address"),
          barangay: formValue(form, "barangay"),
          municipality: formValue(form, "municipality"),
          province: formValue(form, "province"),
          contactPerson: formValue(form, "contactPerson"),
          contactNumber: formValue(form, "contactNumber"),
        }),
      });

      await loadSharedData();
      closeRecordModal();
      renderCurrentView();
      bindView();
      setMessage("facilityTableMessage", "Healthcare facility updated successfully.", "success");
      showDashboardToast("Healthcare facility updated successfully.", "success");
    } catch (error) {
      setMessage("facilityEditMessage", error.message, "error");
    }
  });
}

function bindCreateFacilityForm() {
  const form = qs("#facilityForm");
  if (!form) return;

  applyPendingDraftToForm(form, "healthcare_facility", "facilityMessage");

  qs('[data-save-draft="healthcare_facility"]')?.addEventListener("click", async () => {
    try {
      await saveFormDraft({
        form,
        formType: "healthcare_facility",
        payload: getHealthcareFacilityDraftPayload(form),
        messageId: "facilityMessage",
      });
      clearFormAfterDraftSave(form);
      await showDashboardNotice({
        eyebrow: "Draft saved",
        title: "Saved as draft",
        message:
          "This healthcare facility form was saved in Drafts. The form has been cleared so you can start a new entry.",
        confirmLabel: "Done",
      });
    } catch (error) {
      setMessage("facilityMessage", getErrorMessage(error), "error");
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage("facilityMessage", "Creating healthcare facility...");

    try {
      await apiRequest("/healthcare-facilities", {
        method: "POST",
        body: JSON.stringify({
          facilityName: formValue(form, "facilityName"),
          facilityLevel: formValue(form, "facilityLevel"),
          assignedAdminId: formValue(form, "assignedAdminId") || undefined,
          address: formValue(form, "address"),
          barangay: formValue(form, "barangay"),
          municipality: formValue(form, "municipality"),
          province: formValue(form, "province"),
          contactPerson: formValue(form, "contactPerson"),
          contactNumber: formValue(form, "contactNumber"),
        }),
      });

      await deleteSubmittedFormDraft(form);
      form.reset();
      await loadSharedData();
      renderCurrentView();
      bindView();
      setMessage("facilityMessage", "Healthcare facility created.", "success");
    } catch (error) {
      setMessage("facilityMessage", error.message, "error");
    }
  });
}

function incidentOptions() {
  return state.incidents
    .filter((incident) => incident.status === "active")
    .map(
      (incident) =>
        `<option value="${escapeHtml(incident.id)}">${escapeHtml(incident.incident_name)} (${escapeHtml(incident.incident_code)})</option>`,
    )
    .join("");
}

scheduleWebSessionRefresh();
bindSystemThemeListener();
bindDashboardDataRefreshOnFocus();
scheduleApplicationUpdateCheck();
render();
