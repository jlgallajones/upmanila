import { Ionicons } from "@expo/vector-icons";
import { createThemePalette } from "@/constants/theme";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  getNextCasualtyIdSequence,
  getCasualties,
  type CasualtyRecord,
} from "../../api/casualties";
import {
  closeIncident,
  downloadIncidentExport,
  generateIncidentSitrep,
  getIncidents,
  type Incident,
} from "../../api/incidents";
import { isAuthenticationTokenError } from "../../api/client";
import {
  getAccessToken,
  getCurrentUser,
} from "../../auth/session";
import {
  getResponderAssignment,
  type ResponderAssignment,
} from "../../auth/responderAssignment";
import { getTriageDisplayLabel } from "../../utils/triageDisplay";
import {
  assignQueuedCasualtyIncident,
  getQueuedCasualtySubmissions,
  retryQueuedCasualtySubmission,
  syncQueuedCasualtySubmissions,
  updateQueuedCasualtyVictimCode,
  type QueuedCasualtySubmission,
} from "../../offline/casualtyQueue";
import { useThemeMode } from "../../theme/theme-mode";

const COLORS = createThemePalette({
  maroon: "#242424",
  white: "#FFFFFF",
  background: "#F3F5F9",
  text: "#17213A",
  secondaryText: "#6B6B6B",
  border: "#E4E8EF",

  paleRed: "#FFF4F4",
  red: "#C92D32",

  paleOrange: "#FFF0DF",
  orange: "#D96D12",

  paleBlue: "#DFF2FC",
  blue: "#0B6B9B",

  paleGreen: "#E8F4EA",
  green: "#3C6D4A",

  paleGray: "#F3F5F9",
  gray: "#68758A",

  synced: "#28B463",
  pending: "#F0A000",
});

const filters = [
  "All",
  "Missing",
  "Injured",
  "Evacuated",
  "Safe",
] as const;

const fieldResponderReviewFilters = [
  "Draft",
  "Unsynced",
  "Under Review",
  "Returned",
  "Confirmed",
] as const;

const saResponderReviewFilters = [
  ...fieldResponderReviewFilters,
  "Released",
  "Referred",
] as const;

const fieldResponderTriageFilters = [
  "All",
  "Immediate",
  "Delayed",
  "Minor",
  "Expectant",
] as const;

const healthcareDocumenterTriageFilters = [
  "All",
  "ESI 1",
  "ESI 2",
  "ESI 3",
  "ESI 4",
  "ESI 5",
] as const;

const healthcareDocumenterLocationFilters = [
  "All",
  "Emergency Department",
  "Ward",
  "ICU",
  "Discharged",
] as const;

const transportStatusFilters = [
  "All Transport",
  "Pending Transport",
  "Transport Required",
  "Transport Not Required",
] as const;

const incidentFilters = [
  "All Incidents",
  "Active Incidents",
  "Closed Incidents",
] as const;

const SCREEN_PADDING = 16;

type FilterOption = (typeof filters)[number];
type IncidentFilterOption = (typeof incidentFilters)[number];
type FieldResponderReviewFilter =
  (typeof saResponderReviewFilters)[number];
type FieldResponderTriageFilter =
  (typeof fieldResponderTriageFilters)[number];

type HealthcareDocumenterTriageFilter =
  (typeof healthcareDocumenterTriageFilters)[number];
type HealthcareDocumenterLocationFilter =
  (typeof healthcareDocumenterLocationFilters)[number];
type TransportStatusFilter =
  (typeof transportStatusFilters)[number];

function getFullName(record: CasualtyRecord): string {
  const parts = [
    record.casualty.first_name,
    record.casualty.middle_name,
    record.casualty.last_name,
  ].filter(
    (part): part is string =>
      typeof part === "string" && part.trim().length > 0,
  );

  return parts.length > 0
    ? parts.join(" ")
    : "Unidentified Victim";
}

function extractRecordSectionValue(
  text: string | null | undefined,
  sectionTitle: string,
  label: string,
): string | null {
  if (!text) {
    return null;
  }

  const normalizeSectionTitle = (value: string) =>
    value
      .toLowerCase()
      .replace(/\bpost\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const targetSection = normalizeSectionTitle(sectionTitle);
  const targetLabel = `${label}:`.toLowerCase();
  let insideSection = false;

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (line.startsWith("[") && line.endsWith("]")) {
      insideSection =
        normalizeSectionTitle(line.slice(1, -1)) === targetSection;
      continue;
    }

    if (insideSection && line.toLowerCase().startsWith(targetLabel)) {
      return line.slice(label.length + 1).trim() || null;
    }
  }

  return null;
}

function getRecordVictimCode(record: CasualtyRecord): string | null {
  const notes = [
    record.remarks,
    record.latest_triage_assessment?.notes,
  ];
  const sections = [
    "Field Responder Codes",
    "Advanced Medical Responder Details",
    "SA Responder Details",
    "Minor Incident Documenter Details",
  ];

  for (const text of notes) {
    for (const section of sections) {
      const value = extractRecordSectionValue(
        text,
        section,
        "Victim code",
      );

      if (value) {
        return value;
      }
    }
  }

  return null;
}

function getRecordIdentifier(record: CasualtyRecord): {
  label: "Victim Code" | "ID Number";
  value: string;
} {
  const victimCode = getRecordVictimCode(record);

  if (victimCode) {
    return { label: "Victim Code", value: victimCode };
  }

  return {
    label: "ID Number",
    value: record.casualty.id_number?.trim() || "Unavailable",
  };
}

function getQueuedCasualtyName(
  item: QueuedCasualtySubmission,
): string {
  const person = item.payload.person;
  const parts = [
    person.firstName,
    person.middleName,
    person.lastName,
  ].filter(
    (part): part is string =>
      typeof part === "string" && part.trim().length > 0,
  );

  return parts.length > 0
    ? parts.join(" ")
    : "Unidentified Victim";
}

function getQueuedCasualtyLocation(
  item: QueuedCasualtySubmission,
): string {
  const person = item.payload.person;
  const details = item.payload.incidentDetails;
  const parts = [
    person.barangay,
    person.municipality,
    person.province,
  ].filter(
    (part): part is string =>
      typeof part === "string" && part.trim().length > 0,
  );

  if (parts.length > 0) {
    return parts.join(", ");
  }

  return details.currentLocation?.trim() || "Location unavailable";
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);

  const initials = parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return initials || "UC";
}

type QueuedVictimCodeCorrection = {
  queueId: string;
  oldVictimCode: string;
  newVictimCode: string;
  userCode: string;
};

function formatCasualtyIdDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);

  return `${month}${day}${year}`;
}

function extractQueuedVictimCode(
  item: QueuedCasualtySubmission,
): string {
  const notes = item.payload.triageAssessment?.notes ?? "";
  const noteMatch = /Victim code:\s*([^\r\n]+)/i.exec(notes);
  const noteCode = noteMatch?.[1]?.trim();

  return noteCode || item.payload.person.idNumber?.trim() || "";
}

function parseVictimCodeParts(
  victimCode: string,
): { userCode: string; sequence: number } | null {
  const match = /^([A-Z]+)(\d+)$/i.exec(victimCode.trim());

  if (!match) {
    return null;
  }

  const sequence = Number(match[2]);

  if (!Number.isFinite(sequence) || sequence < 1) {
    return null;
  }

  return {
    userCode: match[1].toUpperCase(),
    sequence,
  };
}

function confirmQueuedVictimCodeCorrections(
  corrections: QueuedVictimCodeCorrection[],
): Promise<boolean> {
  if (corrections.length === 0) {
    return Promise.resolve(true);
  }

  const preview = corrections
    .slice(0, 5)
    .map(
      (correction) =>
        `${correction.oldVictimCode} will be changed to ${correction.newVictimCode}`,
    )
    .join("\n");
  const extra =
    corrections.length > 5
      ? `\n...and ${corrections.length - 5} more.`
      : "";

  return new Promise((resolve) => {
    Alert.alert(
      "Update offline victim code?",
      `${preview}${extra}\n\nThe saved offline record already uses a victim code that exists online for this incident. The app will update both the victim code and internal ID number before syncing.`,
      [
        {
          text: "Cancel",
          style: "cancel",
          onPress: () => resolve(false),
        },
        {
          text: "Update and sync",
          onPress: () => resolve(true),
        },
      ],
    );
  });
}

function getLocation(record: CasualtyRecord): string {
  const parts = [
    record.casualty.barangay,
    record.casualty.municipality,
    record.casualty.province,
  ].filter(
    (part): part is string =>
      typeof part === "string" && part.trim().length > 0,
  );

  if (parts.length > 0) {
    return parts.join(", ");
  }

  return record.current_location?.trim() || "Unavailable";
}

function getRecordTransportStatusFilter(
  record: CasualtyRecord,
): TransportStatusFilter {
  const transport = record.latest_transport_record;

  if (!transport) {
    return "Pending Transport";
  }

  if (transport.transport_required === "no") {
    return "Transport Not Required";
  }

  if (transport.transport_required === "yes") {
    return "Transport Required";
  }

  return "Pending Transport";
}

function getRecordTransportStatusLabel(record: CasualtyRecord): string {
  const transport = record.latest_transport_record;

  if (!transport) {
    return "Transport: Pending";
  }

  if (transport.transport_required === "no") {
    return "Transport: Not required";
  }

  if (transport.transport_required === "yes") {
    const mode = transport.transport_mode?.trim();
    return mode
      ? `Transport: Required (${mode})`
      : "Transport: Required";
  }

  return "Transport: Pending";
}

function recordHasTransportSection(record: CasualtyRecord): boolean {
  const role = record.encoder?.role;

  return (
    role === "sa_responder" ||
    role === "minor_incident_documenter" ||
    (role === "responder" && Boolean(record.latest_transport_record))
  );
}

function getIncidentLocation(incident: Incident): string {
  const parts = [
    incident.barangay,
    incident.municipality,
    incident.province,
  ].filter(
    (part): part is string =>
      typeof part === "string" && part.trim().length > 0,
  );

  return parts.length > 0 ? parts.join(", ") : "Location not set";
}

function formatTime(dateString: string): string {
  const date = new Date(dateString);

  if (Number.isNaN(date.getTime())) {
    return "Unknown time";
  }

  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return "Not set";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function formatDateFilterValue(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatDateObjectForFilter(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatStatus(status: string): string {
  if (!status) {
    return "Unknown";
  }

  return status.charAt(0).toUpperCase() + status.slice(1);
}

function formatRecordTriageCategory(record: CasualtyRecord): string {
  const assessment = record.latest_triage_assessment;
  const isHealthcareDocumenterRecord = [
    "documenter",
    "medical_personnel",
  ].includes(record.encoder?.role ?? "");

  if (assessment) {
    return getTriageDisplayLabel(assessment, {
      preferFinalResult: isHealthcareDocumenterRecord,
      fallback: "Unknown",
    });
  }

  return formatStatus(
    record.latest_facility_encounter?.pre_transport_triage_category ?? "",
  );
}

function getStatusStyle(status: string) {
  switch (status.toLowerCase()) {
    case "missing":
      return {
        backgroundColor: COLORS.paleRed,
        color: COLORS.red,
      };

    case "injured":
      return {
        backgroundColor: COLORS.paleOrange,
        color: COLORS.orange,
      };

    case "evacuated":
      return {
        backgroundColor: COLORS.paleBlue,
        color: COLORS.blue,
      };

    case "safe":
      return {
        backgroundColor: COLORS.paleGreen,
        color: COLORS.green,
      };

    default:
      return {
        backgroundColor: COLORS.paleGray,
        color: COLORS.gray,
      };
  }
}

function getTriageFilterStyle(filter: FieldResponderTriageFilter) {
  switch (filter) {
    case "Immediate":
      return {
        backgroundColor: COLORS.paleRed,
        borderColor: COLORS.red,
        color: COLORS.red,
      };
    case "Delayed":
      return {
        backgroundColor: COLORS.paleOrange,
        borderColor: COLORS.orange,
        color: COLORS.orange,
      };
    case "Minor":
      return {
        backgroundColor: COLORS.paleGreen,
        borderColor: COLORS.green,
        color: COLORS.green,
      };
    case "Expectant":
      return {
        backgroundColor: COLORS.paleGray,
        borderColor: COLORS.gray,
        color: COLORS.gray,
      };
    default:
      return null;
  }
}

function isRecordSynced(record: CasualtyRecord): boolean {
  return record.verification_status !== "draft";
}

function isFieldResponderView(
  role: string | null,
  assignment: ResponderAssignment | null,
): boolean {
  return (
    role === "field_responder" ||
    (role === "responder" && assignment === "field_responder")
  );
}

function isSaResponderView(
  role: string | null,
  assignment: ResponderAssignment | null,
): boolean {
  return (
    role === "sa_responder" ||
    role === "minor_incident_documenter" ||
    (role === "responder" && assignment === "sa_responder")
  );
}

function isAmpResponderView(
  role: string | null,
  assignment: ResponderAssignment | null,
): boolean {
  return (
    role === "sa_responder" ||
    (role === "responder" && assignment === "sa_responder")
  );
}

function isHealthcareDocumenterView(
  role: string | null,
): boolean {
  return (
    role === "documenter" ||
    role === "medical_personnel"
  );
}

function normalizeRecordFilterValue(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function getEsiFilterFromValue(
  value: unknown,
  isEsiSystem: boolean,
): HealthcareDocumenterTriageFilter | null {
  const normalized = normalizeRecordFilterValue(value);

  switch (normalized) {
    case "esi_1":
    case "esi1":
      return "ESI 1";

    case "esi_2":
    case "esi2":
      return "ESI 2";

    case "esi_3":
    case "esi3":
      return "ESI 3";

    case "esi_4":
    case "esi4":
      return "ESI 4";

    case "esi_5":
    case "esi5":
      return "ESI 5";

    default:
      break;
  }

  if (!isEsiSystem) {
    return null;
  }

  switch (normalized) {
    case "1":
    case "level_1":
    case "level1":
      return "ESI 1";

    case "2":
    case "level_2":
    case "level2":
      return "ESI 2";

    case "3":
    case "level_3":
    case "level3":
      return "ESI 3";

    case "4":
    case "level_4":
    case "level4":
      return "ESI 4";

    case "5":
    case "level_5":
    case "level5":
      return "ESI 5";

    default:
      return null;
  }
}

function getRecordEsiTriageFilter(
  record: CasualtyRecord,
): HealthcareDocumenterTriageFilter | null {
  const assessment =
    record.latest_triage_assessment;

  if (!assessment) {
    return null;
  }

  const normalizedSystem = normalizeRecordFilterValue(
    assessment.triage_system,
  );
  const isEsiSystem =
    normalizedSystem === "esi" ||
    normalizedSystem === "ed_triage" ||
    normalizedSystem === "emergency_severity_index";
  const answers =
    assessment.assessment_answers &&
    typeof assessment.assessment_answers === "object"
      ? assessment.assessment_answers
      : {};

  const candidateValues = [
    answers.finalTriage,
    answers.esiLevel,
    answers.esiTriage,
    answers.esilevel,
    assessment.triage_category,
    assessment.calculated_category,
    assessment.responder_category,
  ];

  for (const value of candidateValues) {
    const filter = getEsiFilterFromValue(
      value,
      isEsiSystem,
    );

    if (filter) {
      return filter;
    }
  }

  return null;
}

function getRecordHealthcareLocation(
  record: CasualtyRecord,
  ): HealthcareDocumenterLocationFilter | null {
    const encounter =
      record.latest_facility_encounter;

    if (!encounter) {
      return null;
    }

  const discharged =
    encounter.discharged_home === true ||
    Boolean(encounter.hospital_discharged_at) ||
    encounter.disposition === "discharged_home";

  if (discharged) {
    return "Discharged";
  }

  const currentlyInIcu =
    Boolean(encounter.icu_admitted_at) &&
    !encounter.icu_discharged_at;

  if (currentlyInIcu) {
    return "ICU";
  }

  const admittedToHospital =
    encounter.admitted_to_hospital === true ||
    Boolean(encounter.hospital_admitted_at);

  if (admittedToHospital) {
    return "Ward";
  }

  const currentlyInEd =
    Boolean(encounter.ed_admitted_at) &&
    !encounter.ed_departed_at;

  if (currentlyInEd) {
    return "Emergency Department";
  }

  return null;
}

function isAdminRecordsRole(role: string | null): boolean {
  return (
    role === "super_admin" ||
    role === "admin" ||
    role === "administrator"
  );
}

function filterOwnRecordsForDataEntryRole(
  records: CasualtyRecord[],
  userId: string | null | undefined,
  role: string | null | undefined,
): CasualtyRecord[] {
  if (!userId || isAdminRecordsRole(role ?? null)) {
    return records;
  }

  return records.filter((record) => record.encoder?.id === userId);
}

function getRecordReviewFilters(
  record: CasualtyRecord,
  includeTransportDisposition = false,
): FieldResponderReviewFilter[] {
  const filters: FieldResponderReviewFilter[] = [];
  const transportFilter = includeTransportDisposition
    ? getRecordTransportDispositionFilter(record)
    : null;

  if (transportFilter) {
    filters.push(transportFilter);
  }

  switch (record.verification_status) {
    case "draft":
      filters.push("Draft");
      break;
    case "unsynced":
      filters.push("Unsynced");
      break;
    case "submitted":
    case "under_review":
      filters.push("Under Review");
      break;
    case "rejected":
      filters.push("Returned");
      break;
    case "verified":
      filters.push("Confirmed");
      break;
    default:
      break;
  }

  return filters;
}

function getRecordTransportDispositionFilter(
  record: CasualtyRecord,
): FieldResponderReviewFilter | null {
  const transport = record.latest_transport_record;

  if (!transport) {
    return null;
  }

  const notes = transport.notes?.toLowerCase() ?? "";

  if (
    notes.includes("patient for: release") ||
    transport.transport_required === "no"
  ) {
    return "Released";
  }

  if (
    notes.includes("patient for: referral") ||
    notes.includes("patient for: transfer") ||
    transport.transport_required === "yes"
  ) {
    return "Referred";
  }

  return null;
}

function isPendingDepartureRecord(record: CasualtyRecord): boolean {
  const transport = record.latest_transport_record;

  if (!transport) {
    return false;
  }

  if (
    transport.transport_required === "yes" ||
    transport.transport_required === "no"
  ) {
    return false;
  }

  const notes = transport.notes?.toLowerCase() ?? "";

  return (
    notes.includes("patient for: pending departure") ||
    transport.transport_required === "unknown"
  );
}

function getRecordTriageFilter(
  record: CasualtyRecord,
): FieldResponderTriageFilter | null {
  const category =
    record.latest_triage_assessment?.triage_category ??
    record.latest_triage_assessment?.responder_category ??
    record.latest_triage_assessment?.calculated_category ??
    record.latest_facility_encounter?.pre_transport_triage_category ??
    "";

  switch (category.toLowerCase()) {
    case "immediate":
      return "Immediate";
    case "delayed":
      return "Delayed";
    case "minor":
    case "minimal":
      return "Minor";
    case "expectant":
      return "Expectant";
    default:
      return null;
  }
}

function CasualtyCard({
  item,
  canEditPendingDeparture,
  currentUserId,
  currentUserRole,
}: {
  item: CasualtyRecord;
  canEditPendingDeparture: boolean;
  currentUserId: string | null;
  currentUserRole: string | null;
}) {
  const fullName = getFullName(item);
  const identifier = getRecordIdentifier(item);
  const transportStatus = getRecordTransportStatusLabel(item);
  const showTransportStatus = recordHasTransportSection(item);
  const statusLabel = formatRecordTriageCategory(item);
  const triageFilter = getRecordTriageFilter(item);
  const statusStyle = triageFilter
    ? getTriageFilterStyle(triageFilter) ?? getStatusStyle(item.current_status)
    : getStatusStyle(item.current_status);
  const synced = isRecordSynced(item);
  const canEditRejectedRecord =
    item.verification_status === "rejected" &&
    !isAdminRecordsRole(currentUserRole) &&
    item.encoder?.id === currentUserId;
  const showEditButton =
    canEditRejectedRecord ||
    (canEditPendingDeparture && isPendingDepartureRecord(item));

  return (
    <View style={styles.recordCard}>
      <Pressable
        onPress={() =>
          router.push(`/casualty/${encodeURIComponent(item.id)}` as never)
        }
        style={({ pressed }) => [
          styles.recordCardContent,
          pressed && styles.recordCardPressed,
        ]}
      >
      <View style={styles.recordTopRow}>
        <View
          style={[
            styles.avatar,
            {
              backgroundColor: statusStyle.backgroundColor,
            },
          ]}
        >
          <Text
            style={[
              styles.avatarText,
              {
                color: statusStyle.color,
              },
            ]}
          >
            {getInitials(fullName)}
          </Text>
        </View>

        <View style={styles.recordMain}>
          <Text style={styles.recordName} numberOfLines={1}>
            {fullName}
          </Text>

          <Text style={styles.recordMeta} numberOfLines={1}>
            {identifier.label}: {identifier.value}
            {" · "}
            Age: {item.casualty.estimated_age ?? "Unavailable"}
          </Text>
        </View>

        <View
          style={[
            styles.statusBadge,
            {
              backgroundColor: statusStyle.backgroundColor,
            },
          ]}
        >
          <Text
            style={[
              styles.statusText,
              {
                color: statusStyle.color,
              },
            ]}
          >
            {statusLabel}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.recordBottomRow}>
        {showTransportStatus ? (
          <View style={styles.locationRow}>
            <Ionicons
              name="car-outline"
              size={14}
              color={COLORS.secondaryText}
            />

            <Text
              style={styles.locationText}
              numberOfLines={1}
            >
              {transportStatus}
            </Text>
          </View>
        ) : (
          <View />
        )}

        <View style={styles.syncRow}>
          <View
            style={[
              styles.syncDot,
              {
                backgroundColor: synced
                  ? COLORS.synced
                  : COLORS.pending,
              },
            ]}
          />

          <Text style={styles.syncText}>
            {synced ? "Synced" : "Pending"}
          </Text>

          <Text style={styles.timeText}>
            · {formatTime(item.reported_at)}
          </Text>
        </View>
      </View>
      </Pressable>

      {showEditButton ? (
        <Pressable
          onPress={() => {
            const params = canEditRejectedRecord
              ? { editId: item.id }
              : { editId: item.id, focusStep: "Transport" };

            router.push({
              pathname: "/add-casualty",
              params,
            } as never);
          }}
          style={({ pressed }) => [
            styles.recordEditButton,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel={
            canEditRejectedRecord
              ? "Edit rejected record"
              : "Edit pending departure record"
          }
        >
          <Ionicons
            name="create-outline"
            size={16}
            color={COLORS.text}
          />
          <Text style={styles.recordEditButtonText}>
            {canEditRejectedRecord ? "Edit rejected record" : "Edit record"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function QueuedCasualtyCard({
  item,
  isRetrying,
  onRetry,
  canAssignIncident,
  onOpenIncidentAssignment,
}: {
  item: QueuedCasualtySubmission;
  isRetrying: boolean;
  onRetry: () => void;
  canAssignIncident: boolean;
  onOpenIncidentAssignment: () => void;
}) {
  const fullName = getQueuedCasualtyName(item);
  const location = getQueuedCasualtyLocation(item);
  const needsIncidentAssignment = !item.payload.incidentId;
  const statusStyle =
    needsIncidentAssignment
      ? {
          backgroundColor: COLORS.paleOrange,
          color: COLORS.orange,
          label: "NEEDS INCIDENT",
          icon: "link-outline" as const,
        }
      : item.status === "failed"
      ? {
          backgroundColor: COLORS.paleRed,
          color: COLORS.red,
          label: "FAILED",
          icon: "alert-circle-outline" as const,
        }
      : item.status === "syncing" || isRetrying
        ? {
            backgroundColor: COLORS.paleBlue,
            color: COLORS.blue,
            label: "SYNCING",
            icon: "sync-outline" as const,
          }
        : {
            backgroundColor: COLORS.paleOrange,
            color: COLORS.orange,
            label: "PENDING",
            icon: "cloud-upload-outline" as const,
          };
  const attachmentCount = item.attachments?.length ?? 0;

  return (
    <View style={styles.recordCard}>
      <View style={styles.recordTopRow}>
        <View
          style={[
            styles.avatar,
            {
              backgroundColor: statusStyle.backgroundColor,
            },
          ]}
        >
          <Ionicons
            name={statusStyle.icon}
            size={19}
            color={statusStyle.color}
          />
        </View>

        <View style={styles.recordMain}>
          <Text style={styles.recordName} numberOfLines={1}>
            {fullName}
          </Text>

          <Text style={styles.recordMeta} numberOfLines={1}>
            {item.payload.clientRecordId}
          </Text>
        </View>

        <View
          style={[
            styles.statusBadge,
            {
              backgroundColor: statusStyle.backgroundColor,
            },
          ]}
        >
          <Text
            style={[
              styles.statusText,
              {
                color: statusStyle.color,
              },
            ]}
          >
            {statusStyle.label}
          </Text>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.recordBottomRow}>
        <View style={styles.locationRow}>
          <Ionicons
            name="location-outline"
            size={14}
            color={COLORS.secondaryText}
          />

          <Text
            style={styles.locationText}
            numberOfLines={1}
          >
            {location}
          </Text>
        </View>

        <View style={styles.syncRow}>
          <View
            style={[
              styles.syncDot,
              {
                backgroundColor:
                  item.status === "failed"
                    ? COLORS.red
                    : COLORS.pending,
              },
            ]}
          />

          <Text style={styles.syncText}>
            {item.status === "failed"
              ? "Failed"
              : item.status === "syncing" || isRetrying
                ? "Syncing"
                : "Submitted offline"}
          </Text>

          <Text style={styles.timeText}>
            {"\u00B7"} {formatTime(item.createdAt)}
          </Text>
        </View>
      </View>

      {attachmentCount > 0 ? (
        <Text style={styles.queuedAttachmentText}>
          {attachmentCount} attachment
          {attachmentCount === 1 ? "" : "s"} stored for sync.
        </Text>
      ) : null}

      {needsIncidentAssignment ? (
        <View style={styles.queuedIncidentWarning}>
          <Ionicons
            name="information-circle-outline"
            size={16}
            color={COLORS.orange}
          />
          <Text style={styles.queuedIncidentWarningText}>
            This victim was encoded before an incident list was available.
            Assign an active incident before syncing.
          </Text>
        </View>
      ) : null}

      {item.lastError ? (
        <Text style={styles.queuedErrorText}>
          {item.lastError}
        </Text>
      ) : null}

      {needsIncidentAssignment ? (
        <Pressable
          disabled={!canAssignIncident || isRetrying}
          onPress={onOpenIncidentAssignment}
          style={({ pressed }) => [
            styles.queuedRetryButton,
            (!canAssignIncident || isRetrying) &&
              styles.queuedRetryButtonDisabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.queuedRetryButtonText}>
            {canAssignIncident
              ? "Assign incident"
              : "Refresh when online to load incidents"}
          </Text>
        </Pressable>
      ) : null}

      {item.status === "failed" && !needsIncidentAssignment ? (
        <Pressable
          disabled={isRetrying}
          onPress={onRetry}
          style={({ pressed }) => [
            styles.queuedRetryButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.queuedRetryButtonText}>
            {isRetrying ? "Syncing..." : "Sync now"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function IncidentRecordCard({
  incident,
  casualtyCount,
  onCloseIncident,
  onIncidentInformation,
  onCasualtySummary,
  onManageReports,
  onExportReport,
  isClosing,
  isExporting,
}: {
  incident: Incident;
  casualtyCount: number;
  onCloseIncident: () => void;
  onIncidentInformation: () => void;
  onCasualtySummary: () => void;
  onManageReports: () => void;
  onExportReport: () => void;
  isClosing: boolean;
  isExporting: boolean;
}) {
  const isClosed = Boolean(incident.ended_at) || incident.status === "closed";
  const statusStyle = isClosed
    ? {
        backgroundColor: COLORS.paleGray,
        color: COLORS.gray,
      }
    : {
        backgroundColor: COLORS.paleGreen,
        color: COLORS.green,
      };

  return (
    <View style={styles.incidentRecordCard}>
      <View style={styles.recordTopRow}>
        <View style={styles.incidentAvatar}>
          <Ionicons
            name="warning-outline"
            size={20}
            color={COLORS.text}
          />
        </View>

        <View style={styles.recordMain}>
          <Text style={styles.recordName} numberOfLines={2}>
            {incident.incident_name}
          </Text>
          <Text style={styles.recordMeta} numberOfLines={1}>
            {incident.disaster_type} {"\u00B7"} {incident.incident_code}
          </Text>
        </View>

        <View
          style={[
            styles.statusBadge,
            {
              backgroundColor: statusStyle.backgroundColor,
            },
          ]}
        >
          <Text
            style={[
              styles.statusText,
              {
                color: statusStyle.color,
              },
            ]}
          >
            {isClosed ? "CLOSED" : "ACTIVE"}
          </Text>
        </View>
      </View>

      <View style={styles.incidentInfoGrid}>
        <View style={styles.incidentInfoItem}>
          <Text style={styles.incidentInfoLabel}>Unit / Location</Text>
          <Text style={styles.incidentInfoValue} numberOfLines={2}>
            {getIncidentLocation(incident)}
          </Text>
        </View>

        <View style={styles.incidentInfoItem}>
          <Text style={styles.incidentInfoLabel}>Sync Status</Text>
          <Text style={styles.incidentInfoValue}>Synced</Text>
        </View>

        <View style={styles.incidentInfoItem}>
          <Text style={styles.incidentInfoLabel}>Started</Text>
          <Text style={styles.incidentInfoValue}>
            {formatDateTime(incident.started_at)}
          </Text>
        </View>

        <View style={styles.incidentInfoItem}>
          <Text style={styles.incidentInfoLabel}>Victims</Text>
          <Text style={styles.incidentInfoValue}>{casualtyCount}</Text>
        </View>
      </View>

      {isClosed ? (
        <View style={styles.closedTimeBanner}>
          <Ionicons
            name="time-outline"
            size={15}
            color={COLORS.red}
          />
          <Text style={styles.closedTimeText}>
            Closed {formatDateTime(incident.ended_at)}
          </Text>
        </View>
      ) : null}

      <View style={styles.incidentActionGrid}>
        {!isClosed ? (
          <Pressable
            disabled={isClosing}
            onPress={onCloseIncident}
            style={({ pressed }) => [
              styles.incidentActionButton,
              styles.incidentDangerAction,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="close-circle-outline"
              size={16}
              color={COLORS.red}
            />
            <Text style={styles.incidentDangerActionText}>
              {isClosing ? "Closing..." : "Close Incident"}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={onIncidentInformation}
          style={({ pressed }) => [
            styles.incidentActionButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="information-circle-outline"
            size={16}
            color={COLORS.text}
          />
          <Text style={styles.incidentActionText}>
            Incident Information
          </Text>
        </Pressable>

        <Pressable
          onPress={onCasualtySummary}
          style={({ pressed }) => [
            styles.incidentActionButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="people-outline"
            size={16}
            color={COLORS.text}
          />
          <Text style={styles.incidentActionText}>
            Victim Summary
          </Text>
        </Pressable>

        <Pressable
          onPress={onManageReports}
          style={({ pressed }) => [
            styles.incidentActionButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="file-tray-full-outline"
            size={16}
            color={COLORS.text}
          />
          <Text style={styles.incidentActionText}>
            Manage Reports
          </Text>
        </Pressable>

        <Pressable
          disabled={isExporting}
          onPress={onExportReport}
          style={({ pressed }) => [
            styles.incidentActionButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="download-outline"
            size={16}
            color={COLORS.text}
          />
          <Text style={styles.incidentActionText}>
            {isExporting ? "Exporting..." : "Export Report"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function FilterCheckbox({
  label,
  selected,
  onPress,
  accent,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  accent?: {
    backgroundColor: string;
    borderColor: string;
    color: string;
  } | null;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.checkboxRow,
        accent && styles.checkboxRowAccent,
        accent && {
          backgroundColor: selected
            ? accent.color
            : accent.backgroundColor,
          borderColor: accent.borderColor,
        },
        pressed && styles.pressed,
      ]}
    >
      <View
        style={[
          styles.checkboxBox,
          accent && {
            borderColor: selected ? COLORS.white : accent.color,
          },
          selected && styles.checkboxBoxSelected,
          accent &&
            selected && {
              borderColor: COLORS.white,
              backgroundColor: COLORS.surface,
            },
        ]}
      >
        {selected ? (
          <Ionicons
            name="checkmark"
            size={13}
            color={accent ? accent.color : COLORS.text}
          />
        ) : null}
      </View>

      <Text
        style={[
          styles.checkboxLabel,
          accent && {
            color: selected ? COLORS.white : accent.color,
          },
          selected && styles.checkboxLabelSelected,
          accent &&
            selected && {
              color: COLORS.white,
            },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function RecordsScreen() {
  const { colors, isDark } = useThemeMode();
  const headerBackground = isDark ? colors.background : "#F2F2F2";
  const headerText = isDark ? colors.text : "#3A3A3A";
  const headerMutedText = isDark ? colors.textSecondary : "#6B6B6B";
  const headerControlBackground = isDark
    ? "rgba(255,255,255,0.16)"
    : "#E6E6E6";

  const [records, setRecords] = useState<CasualtyRecord[]>([]);
  const [queuedSubmissions, setQueuedSubmissions] = useState<
    QueuedCasualtySubmission[]
  >([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [incidentDateRangeStart, setIncidentDateRangeStart] =
    useState("");
  const [incidentDateRangeEnd, setIncidentDateRangeEnd] =
    useState("");
  const [isDateFilterPickerVisible, setIsDateFilterPickerVisible] =
    useState(false);
  const [dateFilterPickerMonth, setDateFilterPickerMonth] =
    useState(() => new Date());
  const [dateFilterSelectionMode, setDateFilterSelectionMode] =
    useState<"start" | "end">("start");
  const [activeFilter, setActiveFilter] =
    useState<FilterOption>("All");
  const [activeIncidentFilter, setActiveIncidentFilter] =
    useState<IncidentFilterOption>("All Incidents");
  const [selectedRecordIncidentId, setSelectedRecordIncidentId] =
    useState("all");
  const [activeTransportFilter, setActiveTransportFilter] =
    useState<TransportStatusFilter>("All Transport");
  const [isRecordIncidentPickerVisible, setIsRecordIncidentPickerVisible] =
    useState(false);
  const [isTransportFilterPickerVisible, setIsTransportFilterPickerVisible] =
    useState(false);
  const [
    activeReviewFilters,
    setActiveReviewFilters,
  ] = useState<FieldResponderReviewFilter[]>([]);
  const [
    activeTriageFilters,
    setActiveTriageFilters,
  ] = useState<FieldResponderTriageFilter[]>(["All"]);

  const [
    activeHealthcareTriageFilters,
    setActiveHealthcareTriageFilters,
  ] = useState<HealthcareDocumenterTriageFilter[]>([
    "All",
  ]);

  const [
  activeHealthcareLocationFilters,
  setActiveHealthcareLocationFilters,
] = useState<HealthcareDocumenterLocationFilter[]>([
  "All",
]);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [formattedDate, setFormattedDate] = useState("");
  const [currentUserId, setCurrentUserId] = useState<string | null>(
    null,
  );
  const [currentUserRole, setCurrentUserRole] =
    useState<string | null>(null);
  const [
    currentResponderAssignment,
    setCurrentResponderAssignment,
  ] = useState<ResponderAssignment | null>(null);
  const useFieldResponderFilters = isFieldResponderView(
    currentUserRole,
    currentResponderAssignment,
  );
  const useSaResponderFilters = isSaResponderView(
    currentUserRole,
    currentResponderAssignment,
  );

  const useHealthcareDocumenterFilters =
  isHealthcareDocumenterView(
    currentUserRole,
  );
  const useResponderFunctionFilters =
    useFieldResponderFilters || useSaResponderFilters;
  const useSpecialRecordFilters =
  useResponderFunctionFilters ||
  useHealthcareDocumenterFilters;
  const reviewFilterOptions = useSaResponderFilters
    ? saResponderReviewFilters
    : fieldResponderReviewFilters;
  const [filtersExpanded, setFiltersExpanded] =
    useState(false);
  const [closingIncidentId, setClosingIncidentId] =
    useState<string | null>(null);
  const [exportingIncidentId, setExportingIncidentId] =
    useState<string | null>(null);
  const [syncingQueueId, setSyncingQueueId] =
    useState<string | null>(null);
  const [isRetryingAllQueued, setIsRetryingAllQueued] =
    useState(false);
  const [isOfflineQueueExpanded, setIsOfflineQueueExpanded] =
    useState(true);
  const [queueMessage, setQueueMessage] =
    useState<string | null>(null);
  const [
    assigningIncidentQueueId,
    setAssigningIncidentQueueId,
  ] = useState<string | null>(null);

  const loadQueuedSubmissions = useCallback(async () => {
    const queue = await getQueuedCasualtySubmissions();
    setQueuedSubmissions(queue);
  }, []);

  const loadRecords = useCallback(async () => {
    try {
      setErrorMessage(null);
      await loadQueuedSubmissions();

      const [token, user, responderAssignment] = await Promise.all([
        getAccessToken(),
        getCurrentUser(),
        getResponderAssignment(),
      ]);
      setCurrentUserId(user?.id ?? null);
      setCurrentUserRole(user?.role ?? null);
      setCurrentResponderAssignment(responderAssignment);

      if (!token) {
        setRecords([]);
        setIncidents([]);
        setIsGuestMode(false);
        setCurrentUserId(null);
        setCurrentUserRole(null);
        setCurrentResponderAssignment(null);
        router.replace("/login");
        return;
      }

      setIsGuestMode(false);

      if (isAdminRecordsRole(user?.role ?? null)) {
        const [incidentData, casualtyData] = await Promise.all([
          getIncidents({
            scope: "all",
          }),
          getCasualties(),
        ]);

        setIncidents(incidentData);
        setRecords(casualtyData);
        return;
      }

      const [incidentData, data] = await Promise.all([
        getIncidents(),
        getCasualties(),
      ]);
      setIncidents(incidentData);
      setRecords(
        filterOwnRecordsForDataEntryRole(
          data,
          user?.id,
          user?.role,
        ),
      );
    } catch (error) {
      console.error("Failed to load victim records:", error);

      if (isAuthenticationTokenError(error)) {
        setRecords([]);
        setIncidents([]);
        setIsGuestMode(false);
        setCurrentUserId(null);
        setCurrentUserRole(null);
        setCurrentResponderAssignment(null);
        setErrorMessage(null);
        router.replace("/login");
        return;
      }

      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load victim records.",
      );
    }
  }, [loadQueuedSubmissions]);

  const prepareQueuedVictimCodeCorrections = useCallback(
    async (
      items: QueuedCasualtySubmission[],
    ): Promise<QueuedVictimCodeCorrection[]> => {
      const nextSequenceByIncidentAndUser = new Map<string, number>();
      const corrections: QueuedVictimCodeCorrection[] = [];
      const dateCode = formatCasualtyIdDate();

      for (const item of items) {
        const incidentId = item.payload.incidentId;
        const victimCode = extractQueuedVictimCode(item);
        const parsedCode = parseVictimCodeParts(victimCode);

        if (!incidentId || !parsedCode) {
          continue;
        }

        const key = `${incidentId}:${parsedCode.userCode}`;
        let nextSequence = nextSequenceByIncidentAndUser.get(key);

        if (!nextSequence) {
          nextSequence = await getNextCasualtyIdSequence(
            parsedCode.userCode,
            dateCode,
            {
              incidentId,
              format: "victim",
            },
          );
        }

        if (parsedCode.sequence < nextSequence) {
          const correctedCode = `${parsedCode.userCode}${nextSequence}`;
          corrections.push({
            queueId: item.id,
            oldVictimCode: victimCode,
            newVictimCode: correctedCode,
            userCode: parsedCode.userCode,
          });
          nextSequence += 1;
        } else {
          nextSequence = parsedCode.sequence + 1;
        }

        nextSequenceByIncidentAndUser.set(key, nextSequence);
      }

      return corrections;
    },
    [],
  );

  const applyQueuedVictimCodeCorrections = useCallback(
    async (corrections: QueuedVictimCodeCorrection[]) => {
      for (const correction of corrections) {
        await updateQueuedCasualtyVictimCode(
          correction.queueId,
          correction.newVictimCode,
          correction.userCode,
        );
      }
    },
    [],
  );

  useFocusEffect(
    useCallback(() => {
      setIsLoading(true);
      void loadRecords().finally(() => {
        setIsLoading(false);
      });

      return undefined;
    }, [loadRecords]),
  );

  useEffect(() => {
    setFormattedDate(
      new Intl.DateTimeFormat("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      }).format(new Date()),
    );
  }, []);

  const handleRefresh = useCallback(async () => {
    try {
      setIsRefreshing(true);
      await loadRecords();
    } finally {
      setIsRefreshing(false);
    }
  }, [loadRecords]);

  const handleRetryQueuedSubmission = useCallback(
    async (queueId: string) => {
      try {
        setSyncingQueueId(queueId);
        setQueueMessage(null);

        const queuedItem = queuedSubmissions.find(
          (item) => item.id === queueId,
        );
        const corrections = queuedItem
          ? await prepareQueuedVictimCodeCorrections([queuedItem])
          : [];
        const confirmed =
          await confirmQueuedVictimCodeCorrections(corrections);

        if (!confirmed) {
          setQueueMessage("Sync cancelled. Offline record was not changed.");
          return;
        }

        await applyQueuedVictimCodeCorrections(corrections);

        const result =
          await retryQueuedCasualtySubmission(queueId);

        await loadQueuedSubmissions();
        await loadRecords();

        if (result.synced > 0) {
          setQueueMessage(
            "Queued victim synced successfully.",
          );
          return;
        }

        setQueueMessage(
          result.issues[0]?.reason ||
            "Unable to sync this victim. Check your connection and try again.",
        );
      } catch (error) {
        console.error("Failed to retry queued victim:", error);
        setQueueMessage(
          error instanceof Error
            ? error.message
            : "Unable to reach the API. Check your connection and try again.",
        );
        await loadQueuedSubmissions();
      } finally {
        setSyncingQueueId(null);
      }
    },
    [
      applyQueuedVictimCodeCorrections,
      loadQueuedSubmissions,
      loadRecords,
      prepareQueuedVictimCodeCorrections,
      queuedSubmissions,
    ],
  );

  const handleRetryAllQueuedSubmissions = useCallback(async () => {
    try {
      setIsRetryingAllQueued(true);
      setQueueMessage(null);

      const corrections =
        await prepareQueuedVictimCodeCorrections(queuedSubmissions);
      const confirmed =
        await confirmQueuedVictimCodeCorrections(corrections);

      if (!confirmed) {
        setQueueMessage("Sync cancelled. Offline records were not changed.");
        return;
      }

      await applyQueuedVictimCodeCorrections(corrections);

      const result = await syncQueuedCasualtySubmissions();

      await loadQueuedSubmissions();
      await loadRecords();

      if (result.synced > 0 && result.remaining === 0) {
        setQueueMessage(
          `Synced ${result.synced} queued victim record${result.synced === 1 ? "" : "s"}.`,
        );
        return;
      }

      if (result.synced > 0) {
        setQueueMessage(
          `Synced ${result.synced} record${result.synced === 1 ? "" : "s"}. ${result.remaining} still need attention.`,
        );
        return;
      }

      setQueueMessage(
        result.issues[0]?.reason ||
          "No queued records synced. Check your connection and try again.",
      );
    } catch (error) {
      console.error("Failed to retry queued casualties:", error);
      setQueueMessage(
        error instanceof Error
          ? error.message
          : "Unable to reach the API. Check your connection and try again.",
      );
      await loadQueuedSubmissions();
    } finally {
      setIsRetryingAllQueued(false);
    }
  }, [
    applyQueuedVictimCodeCorrections,
    loadQueuedSubmissions,
    loadRecords,
    prepareQueuedVictimCodeCorrections,
    queuedSubmissions,
  ]);

  const handleAssignQueuedIncident = useCallback(
    async (incident: Incident) => {
      if (!assigningIncidentQueueId) {
        return;
      }

      try {
        await assignQueuedCasualtyIncident(assigningIncidentQueueId, {
          id: incident.id,
          name: incident.incident_name,
        });
        setAssigningIncidentQueueId(null);
        setQueueMessage(
          "Incident assigned. Sync this queued record when the connection is stable.",
        );
        await loadQueuedSubmissions();
      } catch (error) {
        setQueueMessage(
          error instanceof Error
            ? error.message
            : "Unable to assign incident to queued victim.",
        );
      }
    },
    [assigningIncidentQueueId, loadQueuedSubmissions],
  );

  function toggleReviewFilter(filter: FieldResponderReviewFilter) {
    setActiveReviewFilters((current) =>
      current.includes(filter)
        ? current.filter((item) => item !== filter)
        : [...current, filter],
    );
  }

  function toggleTriageFilter(filter: FieldResponderTriageFilter) {
    setActiveTriageFilters((current) => {
      if (filter === "All") {
        return ["All"];
      }

      const withoutAll = current.filter((item) => item !== "All");
      const next = withoutAll.includes(filter)
        ? withoutAll.filter((item) => item !== filter)
        : [...withoutAll, filter];

      return next.length > 0 ? next : ["All"];
    });
  }

  function toggleHealthcareTriageFilter(
  filter: HealthcareDocumenterTriageFilter,
) {
  setActiveHealthcareTriageFilters((current) => {
    if (filter === "All") {
      return ["All"];
    }

    const withoutAll =
      current.filter((item) => item !== "All");

    const next = withoutAll.includes(filter)
      ? withoutAll.filter(
          (item) => item !== filter,
        )
      : [...withoutAll, filter];

    return next.length > 0
      ? next
      : ["All"];
  });
}

  const filteredRecords = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();

    return records.filter((record) => {
      const fullName = getFullName(record).toLowerCase();
      const idNumber =
        record.casualty.id_number?.toLowerCase() ?? "";
      const location = getLocation(record).toLowerCase();
      const transportStatus =
        getRecordTransportStatusLabel(record).toLowerCase();
      const incidentName =
        record.incident?.incident_name?.toLowerCase() ?? "";
      const status = formatStatus(record.current_status);
      const recordTransportFilter =
        getRecordTransportStatusFilter(record);

      let matchesFilter =
  activeFilter === "All" ||
  status === activeFilter;

if (useHealthcareDocumenterFilters) {
  const esiFilter =
    getRecordEsiTriageFilter(record);

  const healthcareLocation =
    getRecordHealthcareLocation(record);

  const matchesReview =
    activeReviewFilters.length === 0 ||
    getRecordReviewFilters(record).some(
      (filter) =>
        activeReviewFilters.includes(filter),
    );

  const matchesEsi =
    activeHealthcareTriageFilters.includes("All") ||
    (
      esiFilter !== null &&
      activeHealthcareTriageFilters.includes(
        esiFilter,
      )
    );

  const matchesHealthcareLocation =
    activeHealthcareLocationFilters.includes("All") ||
    (
      healthcareLocation !== null &&
      activeHealthcareLocationFilters.includes(
        healthcareLocation,
      )
    );

  matchesFilter =
    matchesReview &&
    matchesEsi &&
    matchesHealthcareLocation;
} else if (useResponderFunctionFilters) {
  const recordReviewFilters =
    getRecordReviewFilters(
      record,
      useSaResponderFilters,
    );

  const recordTriageFilter =
    getRecordTriageFilter(record);

  const matchesReview =
    activeReviewFilters.length === 0 ||
    recordReviewFilters.some(
      (filter) =>
        activeReviewFilters.includes(filter),
    );

  const matchesTriage =
    activeTriageFilters.includes("All") ||
    (
      recordTriageFilter !== null &&
      activeTriageFilters.includes(
        recordTriageFilter,
      )
    );

  matchesFilter =
    matchesReview &&
    matchesTriage;
}

      const matchesSearch =
        normalizedSearch.length === 0 ||
        fullName.includes(normalizedSearch) ||
        idNumber.includes(normalizedSearch) ||
        location.includes(normalizedSearch) ||
        transportStatus.includes(normalizedSearch) ||
        incidentName.includes(normalizedSearch);

      const matchesIncident =
        selectedRecordIncidentId === "all" ||
        record.incident?.id === selectedRecordIncidentId;

      const matchesTransport =
        activeTransportFilter === "All Transport" ||
        recordTransportFilter === activeTransportFilter;

      return (
        matchesFilter &&
        matchesSearch &&
        matchesIncident &&
        matchesTransport
      );
    });
  }, [
    activeFilter,
    activeReviewFilters,
    activeTransportFilter,
    activeTriageFilters,
    activeHealthcareTriageFilters,
    activeHealthcareLocationFilters,
    selectedRecordIncidentId,
    records,
    searchQuery,
    useHealthcareDocumenterFilters,
    useResponderFunctionFilters,
    useSaResponderFilters,
  ]);

  const isAdminRecordsView = isAdminRecordsRole(currentUserRole);

  const filteredQueuedSubmissions = useMemo(() => {
    if (isAdminRecordsView) {
      return [];
    }

    const normalizedSearch = searchQuery.trim().toLowerCase();

    return queuedSubmissions.filter((item) => {
      if (normalizedSearch.length === 0) {
        return true;
      }

      const searchableText = [
        getQueuedCasualtyName(item),
        item.payload.clientRecordId,
        item.payload.person.idNumber,
        item.payload.offlineIncidentName,
        getQueuedCasualtyLocation(item),
        item.status,
      ]
        .join(" ")
        .toLowerCase();

      return searchableText.includes(normalizedSearch);
    });
  }, [isAdminRecordsView, queuedSubmissions, searchQuery]);

  const failedQueuedCount = queuedSubmissions.filter(
    (item) => item.status === "failed",
  ).length;
  const pendingQueuedCount =
    queuedSubmissions.length - failedQueuedCount;
  const activeIncidentAssignmentOptions = useMemo(
    () =>
      incidents.filter(
        (incident) =>
          !incident.ended_at && incident.status !== "closed",
      ),
    [incidents],
  );
  const recordIncidentOptions = useMemo(() => {
    const incidentMap = new Map<string, Incident>();

    incidents.forEach((incident) => {
      incidentMap.set(incident.id, incident);
    });

    records.forEach((record) => {
      if (record.incident?.id && !incidentMap.has(record.incident.id)) {
        incidentMap.set(record.incident.id, {
          id: record.incident.id,
          incident_name:
            record.incident.incident_name ?? "Unknown incident",
          incident_code: "",
          disaster_type: "",
          description: null,
          province: null,
          municipality: null,
          barangay: null,
          started_at: record.reported_at,
          ended_at: null,
          status: "active",
          created_at: record.reported_at,
          updated_at: record.reported_at,
        } as Incident);
      }
    });

    return Array.from(incidentMap.values()).sort((first, second) =>
      first.incident_name.localeCompare(second.incident_name),
    );
  }, [incidents, records]);
  const selectedRecordIncidentLabel =
    selectedRecordIncidentId === "all"
      ? "All incidents"
      : recordIncidentOptions.find(
          (incident) => incident.id === selectedRecordIncidentId,
        )?.incident_name ?? "Selected incident";
  const assigningQueuedSubmission = queuedSubmissions.find(
    (item) => item.id === assigningIncidentQueueId,
  );

  const casualtyCountByIncidentId = useMemo(() => {
    return records.reduce<Record<string, number>>((counts, record) => {
      const incidentId = record.incident?.id;

      if (incidentId) {
        counts[incidentId] = (counts[incidentId] ?? 0) + 1;
      }

      return counts;
    }, {});
  }, [records]);

  const filteredIncidents = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();
    const normalizedStart = incidentDateRangeStart.trim();
    const normalizedEnd = incidentDateRangeEnd.trim();
    const rangeStart =
      normalizedStart && normalizedEnd && normalizedStart > normalizedEnd
        ? normalizedEnd
        : normalizedStart;
    const rangeEnd =
      normalizedStart && normalizedEnd && normalizedStart > normalizedEnd
        ? normalizedStart
        : normalizedEnd;

    return incidents
      .filter((incident) => {
        const isClosed =
          Boolean(incident.ended_at) || incident.status === "closed";
        const matchesFilter =
          activeIncidentFilter === "All Incidents" ||
          (activeIncidentFilter === "Active Incidents" && !isClosed) ||
          (activeIncidentFilter === "Closed Incidents" && isClosed);
        const searchableText = [
          incident.incident_name,
          incident.incident_code,
          incident.disaster_type,
          getIncidentLocation(incident),
          incident.status,
        ]
          .join(" ")
          .toLowerCase();
        const incidentDate = formatDateFilterValue(incident.started_at);

        return (
          matchesFilter &&
          (normalizedSearch.length === 0 ||
            searchableText.includes(normalizedSearch)) &&
          (!rangeStart || incidentDate >= rangeStart) &&
          (!rangeEnd || incidentDate <= rangeEnd)
        );
      })
      .sort(
        (first, second) =>
          new Date(second.started_at).getTime() -
          new Date(first.started_at).getTime(),
      );
  }, [
    activeIncidentFilter,
    incidentDateRangeEnd,
    incidentDateRangeStart,
    incidents,
    searchQuery,
  ]);

  const dateFilterMonthDays = useMemo(() => {
    const year = dateFilterPickerMonth.getFullYear();
    const month = dateFilterPickerMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    return [
      ...Array.from({ length: firstDay }, () => null),
      ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
    ];
  }, [dateFilterPickerMonth]);

  const dateFilterMonthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
      }).format(dateFilterPickerMonth),
    [dateFilterPickerMonth],
  );

  function openDateFilterPicker() {
    const selectedDate = incidentDateRangeStart
      ? new Date(`${incidentDateRangeStart}T00:00:00`)
      : new Date();

    setDateFilterPickerMonth(
      Number.isNaN(selectedDate.getTime())
        ? new Date()
        : selectedDate,
    );
    setDateFilterSelectionMode(
      incidentDateRangeStart && !incidentDateRangeEnd ? "end" : "start",
    );
    setIsDateFilterPickerVisible(true);
  }

  function changeDateFilterMonth(offset: number) {
    setDateFilterPickerMonth(
      (current) =>
        new Date(
          current.getFullYear(),
          current.getMonth() + offset,
          1,
        ),
    );
  }

  function selectDateFilterDay(day: number) {
    const selectedDate = new Date(
      dateFilterPickerMonth.getFullYear(),
      dateFilterPickerMonth.getMonth(),
      day,
    );
    const selectedValue = formatDateObjectForFilter(selectedDate);

    if (dateFilterSelectionMode === "start") {
      setIncidentDateRangeStart(selectedValue);
      if (incidentDateRangeEnd && selectedValue > incidentDateRangeEnd) {
        setIncidentDateRangeEnd("");
      }
      setDateFilterSelectionMode("end");
      return;
    }

    setIncidentDateRangeEnd(selectedValue);
  }

function toggleHealthcareLocationFilter(
  filter: HealthcareDocumenterLocationFilter,
) {
  setActiveHealthcareLocationFilters(
    (current) => {
      if (filter === "All") {
        return ["All"];
      }

      const withoutAll =
        current.filter(
          (item) => item !== "All",
        );

      const next = withoutAll.includes(filter)
        ? withoutAll.filter(
            (item) => item !== filter,
          )
        : [...withoutAll, filter];

      return next.length > 0
        ? next
        : ["All"];
    },
  );
}

  function handleIncidentInformation(incident: Incident) {
    router.push({
      pathname: "/incidents",
      params: {
        incidentId: incident.id,
        incidentName: incident.incident_name,
      },
    } as never);
  }

  function handleCasualtySummary(incident: Incident) {
    setSelectedRecordIncidentId(incident.id);
    setActiveTransportFilter("All Transport");
  }

  function handleManageReports(incident: Incident) {
    setSelectedRecordIncidentId(incident.id);
    setActiveTransportFilter("All Transport");
  }

  function handleCloseIncidentRecord(incident: Incident) {
    Alert.alert(
      "Close incident",
      `Close ${incident.incident_name}? The closed time will be recorded by the server.`,
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Close",
          style: "destructive",
          onPress: async () => {
            try {
              setClosingIncidentId(incident.id);
              const closed = await closeIncident(incident.id);
              setIncidents((current) =>
                current.map((item) =>
                  item.id === closed.id ? closed : item,
                ),
              );
            } catch (error) {
              Alert.alert(
                "Unable to close incident",
                error instanceof Error
                  ? error.message
                  : "Please try again.",
              );
            } finally {
              setClosingIncidentId(null);
            }
          },
        },
      ],
    );
  }

  async function handleExportIncidentReport(incident: Incident) {
    try {
      setExportingIncidentId(incident.id);
      const generated = await generateIncidentSitrep(incident.id);
      const file = await downloadIncidentExport(
        incident.id,
        "sitrep-pdf",
        generated.generated_payload.responderFunctionFilter,
        {
          officeName: "SCRIBER",
          incidentName: incident.incident_name,
          generatedAt: generated.generated_at,
        },
      );
      Alert.alert("Export ready", `Incident report saved: ${file}`);
    } catch (error) {
      Alert.alert(
        "Unable to export report",
        error instanceof Error
          ? error.message
          : "Please try again.",
      );
    } finally {
      setExportingIncidentId(null);
    }
  }

  if (isLoading) {
    return (
      <View style={styles.centerState}>
        <ActivityIndicator
          size="large"
          color={COLORS.text}
        />

        <Text style={styles.centerStateText}>
          Loading victim records...
        </Text>
      </View>
    );
  }

  if (isAdminRecordsView) {
    const activeIncidentCount = incidents.filter(
      (incident) =>
        !incident.ended_at && incident.status !== "closed",
    ).length;
    const closedIncidentCount = incidents.filter(
      (incident) =>
        Boolean(incident.ended_at) || incident.status === "closed",
    ).length;

    return (
      <View style={styles.screen}>
        <StatusBar
          barStyle={isDark ? "light-content" : "dark-content"}
          backgroundColor={headerBackground}
        />

        <SafeAreaView
          edges={["top"]}
          style={[styles.headerSafeArea, { backgroundColor: headerBackground }]}
        >
          <View style={[styles.header, { backgroundColor: headerBackground }]}>
            <Text style={[styles.headerTitle, { color: headerText }]}>
              Incident Records
            </Text>

            <Text style={[styles.headerSubtitle, { color: headerMutedText }]}>
              {incidents.length} total {"\u00B7"} {activeIncidentCount} active {"\u00B7"}{" "}
              {closedIncidentCount} closed
            </Text>

            <View style={[styles.searchBar, { backgroundColor: headerControlBackground }]}>
              <Ionicons
                name="search-outline"
                size={19}
                color={headerMutedText}
              />

              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                style={[styles.searchInput, { color: headerText }]}
                placeholder="Search incident, unit, or hazard..."
                placeholderTextColor={headerMutedText}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
              />
            </View>

            <View style={[styles.searchBar, { backgroundColor: headerControlBackground }]}>
              <Ionicons
                name="calendar-outline"
                size={19}
                color={headerMutedText}
              />

              <Pressable
                onPress={openDateFilterPicker}
                style={({ pressed }) => [
                  styles.dateFilterButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.dateFilterButtonText,
                    { color: headerText },
                    !incidentDateRangeStart &&
                      !incidentDateRangeEnd &&
                      styles.dateFilterPlaceholderText,
                  ]}
                >
                  {incidentDateRangeStart && incidentDateRangeEnd
                    ? `${incidentDateRangeStart} to ${incidentDateRangeEnd}`
                    : incidentDateRangeStart
                      ? `From ${incidentDateRangeStart}`
                      : incidentDateRangeEnd
                        ? `Until ${incidentDateRangeEnd}`
                        : "Filter by date range"}
                </Text>
              </Pressable>
              {incidentDateRangeStart || incidentDateRangeEnd ? (
                <Pressable
                  onPress={() => {
                    setIncidentDateRangeStart("");
                    setIncidentDateRangeEnd("");
                  }}
                  style={({ pressed }) => [
                    styles.dateFilterClearButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name="close"
                    size={16}
                    color={headerText}
                  />
                </Pressable>
              ) : null}
            </View>
          </View>
        </SafeAreaView>

        <View style={styles.filterSection}>
          <FlatList
            horizontal
            data={incidentFilters}
            keyExtractor={(item) => item}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterList}
            renderItem={({ item }) => {
              const isActive = activeIncidentFilter === item;

              return (
                <Pressable
                  onPress={() => setActiveIncidentFilter(item)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    isActive && styles.filterChipActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      isActive && styles.filterChipTextActive,
                    ]}
                  >
                    {item}
                  </Text>
                </Pressable>
              );
            }}
          />
        </View>

        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Ionicons
              name="alert-circle-outline"
              size={20}
              color={COLORS.red}
            />
            <View style={styles.errorContent}>
              <Text style={styles.errorTitle}>
                Unable to load incident records
              </Text>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
            <Pressable
              onPress={() => {
                void handleRefresh();
              }}
              style={styles.retryButton}
            >
              <Text style={styles.retryButtonText}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        <FlatList
          data={filteredIncidents}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <IncidentRecordCard
              incident={item}
              casualtyCount={
                casualtyCountByIncidentId[item.id] ?? 0
              }
              onCloseIncident={() => handleCloseIncidentRecord(item)}
              onIncidentInformation={() =>
                handleIncidentInformation(item)
              }
              onCasualtySummary={() => handleCasualtySummary(item)}
              onManageReports={() => handleManageReports(item)}
              onExportReport={() => {
                void handleExportIncidentReport(item);
              }}
              isClosing={closingIncidentId === item.id}
              isExporting={exportingIncidentId === item.id}
            />
          )}
          style={styles.list}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              colors={[COLORS.text]}
              tintColor={COLORS.text}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons
                name="file-tray-outline"
                size={48}
                color={COLORS.secondaryText}
              />
              <Text style={styles.emptyTitle}>
                No incident records found
              </Text>
              <Text style={styles.emptyDescription}>
                Pull down to refresh or change the selected incident filter.
              </Text>
            </View>
          }
        />

        <Modal
          visible={isDateFilterPickerVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setIsDateFilterPickerVisible(false)}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setIsDateFilterPickerVisible(false)}
          >
            <Pressable style={styles.datePickerSheet}>
              <View style={styles.sheetHandle} />

              <View style={styles.datePickerHeader}>
                <Pressable
                  onPress={() => changeDateFilterMonth(-1)}
                  style={({ pressed }) => [
                    styles.datePickerNavButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name="chevron-back"
                    size={19}
                    color={COLORS.text}
                  />
                </Pressable>

                <Text style={styles.datePickerTitle}>
                  {dateFilterMonthLabel}
                </Text>

                <Pressable
                  onPress={() => changeDateFilterMonth(1)}
                  style={({ pressed }) => [
                    styles.datePickerNavButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={19}
                    color={COLORS.text}
                  />
                </Pressable>
              </View>

              <View style={styles.datePickerModeRow}>
                {[
                  ["start", incidentDateRangeStart || "From date"],
                  ["end", incidentDateRangeEnd || "To date"],
                ].map(([mode, label]) => {
                  const isActive = dateFilterSelectionMode === mode;

                  return (
                    <Pressable
                      key={mode}
                      onPress={() =>
                        setDateFilterSelectionMode(
                          mode as "start" | "end",
                        )
                      }
                      style={({ pressed }) => [
                        styles.datePickerModeButton,
                        isActive && styles.datePickerModeButtonActive,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.datePickerModeButtonText,
                          isActive &&
                            styles.datePickerModeButtonTextActive,
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.datePickerWeekRow}>
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                  (day) => (
                    <Text key={day} style={styles.datePickerWeekday}>
                      {day}
                    </Text>
                  ),
                )}
              </View>

              <View style={styles.datePickerGrid}>
                {dateFilterMonthDays.map((day, index) => {
                  const dateValue =
                    day === null
                      ? ""
                      : formatDateObjectForFilter(
                          new Date(
                            dateFilterPickerMonth.getFullYear(),
                            dateFilterPickerMonth.getMonth(),
                            day,
                          ),
                        );
                  const isSelected =
                    Boolean(dateValue) &&
                    (dateValue === incidentDateRangeStart ||
                      dateValue === incidentDateRangeEnd);
                  const rangeStart =
                    incidentDateRangeStart &&
                    incidentDateRangeEnd &&
                    incidentDateRangeStart > incidentDateRangeEnd
                      ? incidentDateRangeEnd
                      : incidentDateRangeStart;
                  const rangeEnd =
                    incidentDateRangeStart &&
                    incidentDateRangeEnd &&
                    incidentDateRangeStart > incidentDateRangeEnd
                      ? incidentDateRangeStart
                      : incidentDateRangeEnd;
                  const isInRange =
                    Boolean(dateValue && rangeStart && rangeEnd) &&
                    dateValue > rangeStart &&
                    dateValue < rangeEnd;

                  return day === null ? (
                    <View
                      key={`blank-${index}`}
                      style={styles.datePickerDaySpacer}
                    />
                  ) : (
                    <Pressable
                      key={dateValue}
                      onPress={() => selectDateFilterDay(day)}
                      style={({ pressed }) => [
                        styles.datePickerDay,
                        isInRange && styles.datePickerDayInRange,
                        isSelected && styles.datePickerDaySelected,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.datePickerDayText,
                          isSelected &&
                            styles.datePickerDayTextSelected,
                        ]}
                      >
                        {day}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.datePickerActions}>
                <Pressable
                  onPress={() => {
                    setIncidentDateRangeStart("");
                    setIncidentDateRangeEnd("");
                    setIsDateFilterPickerVisible(false);
                  }}
                  style={({ pressed }) => [
                    styles.datePickerGhostButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.datePickerGhostButtonText}>
                    Clear
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setIsDateFilterPickerVisible(false)}
                  style={({ pressed }) => [
                    styles.datePickerDoneButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.datePickerDoneButtonText}>
                    Done
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar
        barStyle={isDark ? "light-content" : "dark-content"}
        backgroundColor={headerBackground}
      />

      <SafeAreaView
        edges={["top"]}
        style={[styles.headerSafeArea, { backgroundColor: headerBackground }]}
      >
        <View style={[styles.header, { backgroundColor: headerBackground }]}>
          <Text style={[styles.headerTitle, { color: headerText }]}>
            Victim Records
          </Text>

          <Text style={[styles.headerSubtitle, { color: headerMutedText }]}>
            {records.length} synced
            {queuedSubmissions.length > 0
              ? ` \u00B7 ${queuedSubmissions.length} queued`
              : ""}{" "}
            {"\u00B7"} {formattedDate}
          </Text>

          <View style={[styles.searchBar, { backgroundColor: headerControlBackground }]}>
            <Ionicons
              name="search-outline"
              size={19}
              color={headerMutedText}
            />

            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              style={[styles.searchInput, { color: headerText }]}
              placeholder="Search name or ID..."
              placeholderTextColor={headerMutedText}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />

            <Pressable
              onPress={() =>
                setFiltersExpanded((current) => !current)
              }
              style={({ pressed }) => [
                styles.filterButton,
                filtersExpanded && styles.filterButtonActive,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Open advanced filters"
            >
              <Ionicons
                name="options-outline"
                size={18}
                color={headerText}
              />
            </Pressable>
          </View>
        </View>
      </SafeAreaView>

      <View style={styles.filterSection}>
        <View style={styles.recordFilterSelectRow}>
          <Pressable
            onPress={() => setIsRecordIncidentPickerVisible(true)}
            style={({ pressed }) => [
              styles.recordFilterSelect,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="warning-outline"
              size={15}
              color={COLORS.text}
            />
            <Text
              style={styles.recordFilterSelectText}
              numberOfLines={1}
            >
              {selectedRecordIncidentLabel}
            </Text>
            <Ionicons
              name="chevron-down-outline"
              size={15}
              color={COLORS.secondaryText}
            />
          </Pressable>

          <Pressable
            onPress={() => setIsTransportFilterPickerVisible(true)}
            style={({ pressed }) => [
              styles.recordFilterSelect,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="car-outline"
              size={15}
              color={COLORS.text}
            />
            <Text
              style={styles.recordFilterSelectText}
              numberOfLines={1}
            >
              {activeTransportFilter}
            </Text>
            <Ionicons
              name="chevron-down-outline"
              size={15}
              color={COLORS.secondaryText}
            />
          </Pressable>
        </View>

        {useSpecialRecordFilters ? (
          <>
            <Pressable
              onPress={() =>
                setFiltersExpanded((current) => !current)
              }
              style={({ pressed }) => [
                styles.filterToggle,
                pressed && styles.pressed,
              ]}
            >
              <View>
                <Text style={styles.filterToggleTitle}>
                  Filters
                </Text>
                <Text style={styles.filterToggleSubtitle}>
                  {useHealthcareDocumenterFilters
                    ? "Healthcare Facility Documenter"
                    : useSaResponderFilters
                      ? "Advanced Medical Responder"
                      : "Field Responder"}
                </Text>
              </View>

              <Ionicons
                name={
                  filtersExpanded
                    ? "chevron-up-outline"
                    : "chevron-down-outline"
                }
                size={20}
                color={COLORS.text}
              />
            </Pressable>

            {filtersExpanded ? (
              <View style={styles.fieldResponderFilters}>
                <View style={styles.filterGroup}>
                  <Text style={styles.filterGroupTitle}>
                    Record Status
                  </Text>
                  {reviewFilterOptions.map((item) => (
                    <FilterCheckbox
                      key={item}
                      label={item}
                      selected={activeReviewFilters.includes(item)}
                      onPress={() => toggleReviewFilter(item)}
                    />
                  ))}
                </View>

                <View style={styles.filterGroup}>
                  <Text style={styles.filterGroupTitle}>
                    Triage
                  </Text>

                  {useHealthcareDocumenterFilters
                    ? healthcareDocumenterTriageFilters.map(
                        (item) => (
                          <FilterCheckbox
                            key={item}
                            label={item}
                            selected={activeHealthcareTriageFilters.includes(
                              item,
                            )}
                            onPress={() =>
                              toggleHealthcareTriageFilter(item)
                            }
                          />
                        ),
                      )
                    : fieldResponderTriageFilters.map(
                        (item) => (
                          <FilterCheckbox
                            key={item}
                            label={item}
                            selected={activeTriageFilters.includes(
                              item,
                            )}
                            onPress={() =>
                              toggleTriageFilter(item)
                            }
                            accent={getTriageFilterStyle(item)}
                          />
                        ),
                      )}
                </View>
                  {useHealthcareDocumenterFilters ? (
  <View
    style={[
      styles.filterGroup,
      styles.hcfdLocationFilterGroup,
    ]}
  >
    <Text style={styles.filterGroupTitle}>
      Patient Location
    </Text>

    {healthcareDocumenterLocationFilters.map(
      (item) => (
        <FilterCheckbox
          key={item}
          label={item}
          selected={activeHealthcareLocationFilters.includes(
            item,
          )}
          onPress={() =>
            toggleHealthcareLocationFilter(item)
          }
        />
      ),
    )}
  </View>
) : null}
                </View>
              
            ) : null}
          </>
        ) : filtersExpanded ? (
          <FlatList
            horizontal
            data={filters}
            keyExtractor={(item) => item}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterList}
            renderItem={({ item }) => {
              const isActive = activeFilter === item;

              return (
                <Pressable
                  onPress={() => setActiveFilter(item)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    isActive && styles.filterChipActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      isActive &&
                        styles.filterChipTextActive,
                    ]}
                  >
                    {item}
                  </Text>
                </Pressable>
              );
            }}
          />
        ) : null}
      </View>

      {errorMessage ? (
        <View style={styles.errorBanner}>
          <Ionicons
            name="alert-circle-outline"
            size={20}
            color={COLORS.red}
          />

          <View style={styles.errorContent}>
            <Text style={styles.errorTitle}>
              Unable to load records
            </Text>

            <Text style={styles.errorText}>
              {errorMessage}
            </Text>
          </View>

          <Pressable
            onPress={() => {
              void handleRefresh();
            }}
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>
              Retry
            </Text>
          </Pressable>
        </View>
      ) : null}

      {!isAdminRecordsView && queuedSubmissions.length > 0 ? (
        <View style={styles.offlineQueuePanel}>
          <View style={styles.offlineQueueHeader}>
            <Pressable
              onPress={() =>
                setIsOfflineQueueExpanded((current) => !current)
              }
              style={({ pressed }) => [
                styles.offlineQueueTitleGroup,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Toggle submitted offline queue"
            >
              <Text style={styles.offlineQueueTitle}>
                Submitted Offline Queue
              </Text>
              <Text style={styles.offlineQueueSubtitle}>
                {pendingQueuedCount} pending {"\u00B7"}{" "}
                {failedQueuedCount} failed
              </Text>
            </Pressable>

            <View style={styles.offlineQueueHeaderActions}>
              <Pressable
                disabled={isRetryingAllQueued}
                onPress={() => {
                  void handleRetryAllQueuedSubmissions();
                }}
                style={({ pressed }) => [
                  styles.offlineQueueRetryAll,
                  isRetryingAllQueued &&
                    styles.offlineQueueRetryAllDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.offlineQueueRetryAllText}>
                  {isRetryingAllQueued ? "Syncing..." : "Sync all queued"}
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  setIsOfflineQueueExpanded((current) => !current)
                }
                style={({ pressed }) => [
                  styles.offlineQueueToggle,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  isOfflineQueueExpanded
                    ? "Collapse submitted offline queue"
                    : "Expand submitted offline queue"
                }
              >
                <Ionicons
                  name={
                    isOfflineQueueExpanded
                      ? "chevron-up-outline"
                      : "chevron-down-outline"
                  }
                  size={18}
                  color={COLORS.text}
                />
              </Pressable>
            </View>
          </View>

          {isOfflineQueueExpanded ? (
            <>
              <Text style={styles.offlineQueueMessage}>
                These are submitted offline records waiting to sync to the
                server. They are not editable drafts and will appear in the
                dashboard after successful sync.
              </Text>

              {queueMessage ? (
                <Text
                  style={[
                    styles.offlineQueueMessage,
                    styles.offlineQueueStatusMessage,
                  ]}
                >
                  {queueMessage}
                </Text>
              ) : null}

              {filteredQueuedSubmissions.length > 0 ? (
                <ScrollView
                  style={styles.offlineQueueList}
                  contentContainerStyle={styles.offlineQueueListContent}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  keyboardShouldPersistTaps="handled"
                >
                  {filteredQueuedSubmissions.map((item) => (
                    <QueuedCasualtyCard
                      key={item.id}
                      item={item}
                      isRetrying={
                        syncingQueueId === item.id ||
                        isRetryingAllQueued
                      }
                      canAssignIncident={
                        activeIncidentAssignmentOptions.length > 0
                      }
                      onOpenIncidentAssignment={() =>
                        setAssigningIncidentQueueId(item.id)
                      }
                      onRetry={() => {
                        void handleRetryQueuedSubmission(item.id);
                      }}
                    />
                  ))}
                </ScrollView>
              ) : (
                <Text style={styles.offlineQueueMessage}>
                  No queued records match the current search.
                </Text>
              )}
            </>
          ) : null}
        </View>
      ) : null}

      <Modal
        visible={Boolean(assigningIncidentQueueId)}
        transparent
        animationType="fade"
        onRequestClose={() => setAssigningIncidentQueueId(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setAssigningIncidentQueueId(null)}
        >
          <Pressable
            style={styles.incidentAssignSheet}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.sheetHandle} />

            <Text style={styles.incidentAssignTitle}>
              Assign Incident
            </Text>

            <Text style={styles.incidentAssignSubtitle}>
              {assigningQueuedSubmission
                ? `${getQueuedCasualtyName(assigningQueuedSubmission)} will sync under the selected active incident.`
                : "Select the active incident for this queued victim."}
            </Text>

            {activeIncidentAssignmentOptions.length > 0 ? (
              <View style={styles.incidentAssignList}>
                {activeIncidentAssignmentOptions.map((incident) => (
                  <Pressable
                    key={incident.id}
                    onPress={() => {
                      void handleAssignQueuedIncident(incident);
                    }}
                    style={({ pressed }) => [
                      styles.incidentAssignOption,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.incidentAssignOptionIcon}>
                      <Ionicons
                        name="radio-button-on-outline"
                        size={16}
                        color={COLORS.text}
                      />
                    </View>

                    <View style={styles.incidentAssignOptionText}>
                      <Text style={styles.incidentAssignOptionTitle}>
                        {incident.incident_name}
                      </Text>
                      <Text style={styles.incidentAssignOptionMeta}>
                        {incident.disaster_type || "Incident"}{" "}
                        {"\u00B7"} {incident.incident_code}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text style={styles.incidentAssignEmpty}>
                No active incidents are available yet. Refresh this page
                after reconnecting to the internet.
              </Text>
            )}

            <Pressable
              onPress={() => setAssigningIncidentQueueId(null)}
              style={({ pressed }) => [
                styles.incidentAssignCancel,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.incidentAssignCancelText}>
                Cancel
              </Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={isRecordIncidentPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsRecordIncidentPickerVisible(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setIsRecordIncidentPickerVisible(false)}
        >
          <Pressable
            style={styles.incidentAssignSheet}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.incidentAssignTitle}>
              Filter by Incident
            </Text>
            <View style={styles.incidentAssignList}>
              <Pressable
                onPress={() => {
                  setSelectedRecordIncidentId("all");
                  setIsRecordIncidentPickerVisible(false);
                }}
                style={({ pressed }) => [
                  styles.incidentAssignOption,
                  selectedRecordIncidentId === "all" &&
                    styles.recordFilterOptionActive,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.incidentAssignOptionTitle}>
                  All incidents
                </Text>
              </Pressable>

              {recordIncidentOptions.map((incident) => (
                <Pressable
                  key={incident.id}
                  onPress={() => {
                    setSelectedRecordIncidentId(incident.id);
                    setIsRecordIncidentPickerVisible(false);
                  }}
                  style={({ pressed }) => [
                    styles.incidentAssignOption,
                    selectedRecordIncidentId === incident.id &&
                      styles.recordFilterOptionActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.incidentAssignOptionText}>
                    <Text style={styles.incidentAssignOptionTitle}>
                      {incident.incident_name}
                    </Text>
                    <Text style={styles.incidentAssignOptionMeta}>
                      {incident.incident_code || "Incident"}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={isTransportFilterPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsTransportFilterPickerVisible(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setIsTransportFilterPickerVisible(false)}
        >
          <Pressable
            style={styles.incidentAssignSheet}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.sheetHandle} />
            <Text style={styles.incidentAssignTitle}>
              Filter by Transport
            </Text>
            <View style={styles.incidentAssignList}>
              {transportStatusFilters.map((filter) => (
                <Pressable
                  key={filter}
                  onPress={() => {
                    setActiveTransportFilter(filter);
                    setIsTransportFilterPickerVisible(false);
                  }}
                  style={({ pressed }) => [
                    styles.incidentAssignOption,
                    activeTransportFilter === filter &&
                      styles.recordFilterOptionActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.incidentAssignOptionTitle}>
                    {filter}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <FlatList
        data={filteredRecords}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <CasualtyCard
            item={item}
            canEditPendingDeparture={isAmpResponderView(
              currentUserRole,
              currentResponderAssignment,
            )}
            currentUserId={currentUserId}
            currentUserRole={currentUserRole}
          />
        )}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            colors={[COLORS.text]}
            tintColor={COLORS.text}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons
              name={
                isGuestMode
                  ? "lock-closed-outline"
                  : "people-outline"
              }
              size={48}
              color={COLORS.secondaryText}
            />

            <Text style={styles.emptyTitle}>
              {isGuestMode
                ? "Login required to view records"
                : "No victim records found"}
            </Text>

            <Text style={styles.emptyDescription}>
              {isGuestMode
                ? "You can add victims offline now. Log in from Profile to view synced database records."
                : "Pull down to refresh or change the search and selected status."}
            </Text>
          </View>
        }
      />

      <Pressable
        onPress={() => router.push("/add-casualty")}
        style={({ pressed }) => [
          styles.floatingButton,
          pressed && styles.floatingButtonPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="Add victim"
      >
        <Ionicons
          name="add"
          size={31}
          color={COLORS.white}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.background,
  },

  centerStateText: {
    color: COLORS.secondaryText,
    fontSize: 13,
    marginTop: 12,
  },

  headerSafeArea: {
    backgroundColor: COLORS.maroon,
  },

  header: {
    backgroundColor: COLORS.maroon,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 10,
    paddingBottom: 18,
  },

  headerTitle: {
    color: COLORS.white,
    fontSize: 21,
    fontWeight: "800",
  },

  headerSubtitle: {
    color: "rgba(255,255,255,0.80)",
    fontSize: 12,
    marginTop: 7,
  },

  searchBar: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    marginTop: 17,
    paddingLeft: 14,
    paddingRight: 9,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
  },

  searchInput: {
    flex: 1,
    minHeight: 46,
    color: COLORS.white,
    fontSize: 14,
    paddingHorizontal: 11,
  },
  dateFilterButton: {
    flex: 1,
    minHeight: 46,
    justifyContent: "center",
    paddingHorizontal: 11,
  },
  dateFilterButtonText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "800",
  },
  dateFilterPlaceholderText: {
    color: "rgba(255,255,255,0.65)",
    fontWeight: "600",
  },
  dateFilterClearButton: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
  },

  filterButton: {
    width: 37,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.17)",
  },
  filterButtonActive: {
    backgroundColor: "rgba(255,255,255,0.32)",
  },
  modalBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
    backgroundColor: "rgba(15, 23, 42, 0.42)",
  },
  sheetHandle: {
    width: 42,
    height: 4,
    alignSelf: "center",
    borderRadius: 999,
    backgroundColor: COLORS.border,
  },
  datePickerSheet: {
    width: "100%",
    maxWidth: 390,
    borderRadius: 24,
    padding: 18,
    backgroundColor: COLORS.surface,
  },
  datePickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
    marginBottom: 14,
  },
  datePickerNavButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.paleRed,
  },
  datePickerTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: "900",
  },
  datePickerModeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  datePickerModeButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    backgroundColor: COLORS.paleGray,
  },
  datePickerModeButtonActive: {
    backgroundColor: COLORS.maroon,
  },
  datePickerModeButtonText: {
    color: COLORS.secondaryText,
    fontSize: 12,
    fontWeight: "900",
  },
  datePickerModeButtonTextActive: {
    color: COLORS.white,
  },
  datePickerWeekRow: {
    flexDirection: "row",
    marginBottom: 8,
  },
  datePickerWeekday: {
    flex: 1,
    textAlign: "center",
    color: COLORS.secondaryText,
    fontSize: 11,
    fontWeight: "900",
  },
  datePickerGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  datePickerDaySpacer: {
    width: "12.57%",
    aspectRatio: 1,
  },
  datePickerDay: {
    width: "12.57%",
    aspectRatio: 1,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.paleGray,
  },
  datePickerDaySelected: {
    backgroundColor: COLORS.maroon,
  },
  datePickerDayInRange: {
    backgroundColor: COLORS.paleRed,
  },
  datePickerDayText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "800",
  },
  datePickerDayTextSelected: {
    color: COLORS.white,
  },
  datePickerActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  datePickerGhostButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.paleGray,
  },
  datePickerGhostButtonText: {
    color: COLORS.secondaryText,
    fontWeight: "900",
  },
  datePickerDoneButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.maroon,
  },
  datePickerDoneButtonText: {
    color: COLORS.white,
    fontWeight: "900",
  },

  filterSection: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },

  filterList: {
    paddingHorizontal: SCREEN_PADDING,
    paddingVertical: 12,
    gap: 8,
  },

  recordFilterSelectRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 12,
    paddingBottom: 6,
  },

  recordFilterSelect: {
    flex: 1,
    minHeight: 39,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: COLORS.fieldBackground,
    paddingHorizontal: 10,
    gap: 6,
  },

  recordFilterSelectText: {
    flex: 1,
    minWidth: 0,
    color: COLORS.text,
    fontSize: 11,
    fontWeight: "900",
  },

  filterToggle: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SCREEN_PADDING,
    paddingVertical: 10,
  },

  filterToggleTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "900",
  },

  filterToggleSubtitle: {
    color: COLORS.secondaryText,
    fontSize: 10,
    marginTop: 3,
    fontWeight: "700",
  },

  fieldResponderFilters: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 2,
    paddingBottom: 12,
    gap: 26,
  },

  filterGroup: {
    flex: 1,
    gap: 7,
  },

  hcfdLocationFilterGroup: {
  flexBasis: "100%",
  flexGrow: 0,
  flexShrink: 0,
  width: "100%",
  marginTop: 4,
},

  filterGroupTitle: {
  color: COLORS.secondaryText,
  fontSize: 10,
  fontWeight: "900",
  textTransform: "uppercase",
  marginBottom: 3,
},

  checkboxRow: {
    minHeight: 24,
    flexDirection: "row",
    alignItems: "center",
  },

  checkboxRowAccent: {
    minHeight: 34,
    borderWidth: 1,
    borderRadius: 17,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  checkboxBox: {
    width: 14,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.red,
    backgroundColor: COLORS.surface,
    marginRight: 7,
  },

  checkboxBoxSelected: {
    borderColor: COLORS.gray,
    backgroundColor: COLORS.surface,
  },

  checkboxLabel: {
    color: COLORS.red,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },

  checkboxLabelSelected: {
    color: COLORS.text,
  },

  filterChip: {
    minHeight: 33,
    paddingHorizontal: 16,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.fieldBackground,
  },

  filterChipActive: {
    backgroundColor: COLORS.maroon,
  },

  filterChipText: {
    color: "#35415B",
    fontSize: 12,
    fontWeight: "600",
  },

  filterChipTextActive: {
    color: COLORS.white,
  },

  errorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginHorizontal: SCREEN_PADDING,
    marginTop: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBackground,
  },

  errorContent: {
    flex: 1,
    marginLeft: 9,
  },

  errorTitle: {
    color: COLORS.red,
    fontSize: 12,
    fontWeight: "800",
  },

  errorText: {
    color: COLORS.secondaryText,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 3,
  },

  retryButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  retryButtonText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: "800",
  },

  offlineQueuePanel: {
    marginHorizontal: SCREEN_PADDING,
    marginTop: 12,
    marginBottom: 2,
    padding: 13,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: "#F2D7A6",
    backgroundColor: COLORS.warningBackground,
  },

  offlineQueueHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },

  offlineQueueHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  offlineQueueTitleGroup: {
    flex: 1,
    minWidth: 0,
  },

  offlineQueueTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "900",
  },

  offlineQueueSubtitle: {
    color: COLORS.secondaryText,
    fontSize: 10,
    marginTop: 4,
    fontWeight: "800",
  },

  offlineQueueRetryAll: {
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    paddingHorizontal: 12,
    backgroundColor: COLORS.maroon,
  },

  offlineQueueRetryAllDisabled: {
    opacity: 0.68,
  },

  offlineQueueRetryAllText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: "900",
  },

  offlineQueueToggle: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: COLORS.surface,
  },

  offlineQueueMessage: {
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 9,
  },

  offlineQueueStatusMessage: {
    color: COLORS.text,
    fontWeight: "800",
  },

  offlineQueueList: {
    maxHeight: 310,
    marginTop: 11,
  },

  offlineQueueListContent: {
    gap: 9,
    paddingBottom: 2,
  },

  incidentAssignSheet: {
    width: "100%",
    maxWidth: 390,
    maxHeight: "82%",
    borderRadius: 24,
    padding: 18,
    backgroundColor: COLORS.surface,
  },

  incidentAssignTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: "900",
    marginTop: 12,
  },

  incidentAssignSubtitle: {
    color: COLORS.secondaryText,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },

  incidentAssignList: {
    gap: 9,
    marginTop: 14,
  },

  incidentAssignOption: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    backgroundColor: COLORS.fieldBackground,
  },

  incidentAssignOptionIcon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: COLORS.paleRed,
  },

  incidentAssignOptionText: {
    flex: 1,
    minWidth: 0,
  },

  recordFilterOptionActive: {
    borderColor: COLORS.text,
    backgroundColor: COLORS.paleRed,
  },

  incidentAssignOptionTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "900",
  },

  incidentAssignOptionMeta: {
    color: COLORS.secondaryText,
    fontSize: 10,
    fontWeight: "700",
    marginTop: 4,
  },

  incidentAssignEmpty: {
    color: COLORS.secondaryText,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 14,
  },

  incidentAssignCancel: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    marginTop: 14,
    backgroundColor: COLORS.paleGray,
  },

  incidentAssignCancelText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "900",
  },

  list: {
    flex: 1,
  },

  listContent: {
    flexGrow: 1,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: 13,
    paddingBottom: 110,
    gap: 10,
  },

  recordCard: {
    minHeight: 112,
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 13,
    borderRadius: 17,
    backgroundColor: COLORS.surface,
    elevation: 3,
    shadowColor: "#728099",
    shadowOpacity: 0.1,
    shadowRadius: 9,
    shadowOffset: {
      width: 0,
      height: 4,
    },
  },

  recordCardContent: {
    flex: 1,
  },

  recordEditButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.fieldBackground,
    paddingHorizontal: 12,
  },

  recordEditButtonText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: "900",
  },

  incidentRecordCard: {
    padding: 15,
    borderRadius: 17,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    elevation: 3,
    shadowColor: "#728099",
    shadowOpacity: 0.1,
    shadowRadius: 9,
    shadowOffset: {
      width: 0,
      height: 4,
    },
  },

  recordCardPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },

  recordTopRow: {
    flexDirection: "row",
    alignItems: "center",
  },

  avatar: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
  },

  avatarText: {
    fontSize: 14,
    fontWeight: "900",
  },

  incidentAvatar: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
    backgroundColor: COLORS.paleRed,
  },

  recordMain: {
    flex: 1,
    minWidth: 0,
  },

  recordName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "800",
  },

  recordMeta: {
    color: COLORS.secondaryText,
    fontSize: 11,
    marginTop: 5,
  },

  statusBadge: {
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 6,
    marginLeft: 8,
  },

  statusText: {
    fontSize: 10,
    fontWeight: "800",
  },

  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginTop: 12,
    marginBottom: 10,
  },

  incidentInfoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
    marginTop: 13,
  },

  incidentInfoItem: {
    width: "48%",
    minHeight: 62,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.fieldBackground,
    padding: 10,
  },

  incidentInfoLabel: {
    color: COLORS.secondaryText,
    fontSize: 9,
    fontWeight: "800",
    textTransform: "uppercase",
  },

  incidentInfoValue: {
    color: COLORS.text,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
    marginTop: 5,
  },

  closedTimeBanner: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 11,
    borderRadius: 11,
    paddingHorizontal: 11,
    backgroundColor: COLORS.paleRed,
  },

  closedTimeText: {
    color: COLORS.red,
    fontSize: 11,
    fontWeight: "800",
  },

  incidentActionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
    marginTop: 12,
  },

  incidentActionButton: {
    flexGrow: 1,
    flexBasis: "47%",
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.fieldBackground,
    paddingHorizontal: 10,
  },

  incidentDangerAction: {
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.paleRed,
  },

  incidentActionText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: "900",
    textAlign: "center",
  },

  incidentDangerActionText: {
    color: COLORS.red,
    fontSize: 11,
    fontWeight: "900",
    textAlign: "center",
  },

  recordBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  locationRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    minWidth: 0,
  },

  locationText: {
    flex: 1,
    color: COLORS.secondaryText,
    fontSize: 10,
    marginLeft: 5,
    marginRight: 8,
  },

  syncRow: {
    flexDirection: "row",
    alignItems: "center",
  },

  syncDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },

  syncText: {
    color: COLORS.secondaryText,
    fontSize: 9,
  },

  timeText: {
    color: COLORS.secondaryText,
    fontSize: 9,
    marginLeft: 5,
  },

  queuedAttachmentText: {
    color: COLORS.blue,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 9,
    fontWeight: "800",
  },

  queuedErrorText: {
    color: COLORS.red,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 7,
    fontWeight: "700",
  },

  queuedIncidentWarning: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    marginTop: 9,
    borderRadius: 11,
    padding: 10,
    backgroundColor: COLORS.paleOrange,
  },

  queuedIncidentWarningText: {
    flex: 1,
    color: COLORS.orange,
    fontSize: 10,
    lineHeight: 15,
    fontWeight: "800",
  },

  queuedRetryButton: {
    alignSelf: "flex-start",
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    paddingHorizontal: 13,
    marginTop: 10,
    backgroundColor: COLORS.paleRed,
  },

  queuedRetryButtonDisabled: {
    opacity: 0.62,
  },

  queuedRetryButtonText: {
    color: COLORS.red,
    fontSize: 11,
    fontWeight: "900",
  },

  floatingButton: {
    position: "absolute",
    right: 20,
    // Keep the action above the floating tab bar on narrow screens.
    bottom: Platform.OS === "android" ? 78 : 86,
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.maroon,
    elevation: 10,
    shadowColor: COLORS.text,
    shadowOpacity: 0.34,
    shadowRadius: 11,
    shadowOffset: {
      width: 0,
      height: 6,
    },
  },

  floatingButtonPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.95 }],
  },

  pressed: {
    opacity: 0.76,
  },

  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
    paddingTop: 70,
    paddingBottom: 70,
  },

  emptyTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: "800",
    marginTop: 14,
  },

  emptyDescription: {
    color: COLORS.secondaryText,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 7,
  },
});
