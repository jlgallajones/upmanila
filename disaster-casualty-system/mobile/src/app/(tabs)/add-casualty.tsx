import { Ionicons } from "@expo/vector-icons";
import { createThemePalette } from "@/constants/theme";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";

import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  type StyleProp,
  Text,
  TextInput,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  createCasualty,
  getCasualties,
  getCasualty,
  getCasualtyTriageHistory,
  getCasualtyTransportHistory,
  getNextCasualtyIdSequence,
  updateCasualty,
  type CasualtyTransportHistoryItem,
  type CasualtyTriageHistoryItem,
  type CasualtyRecord,
  type CreateCasualtyPayload,
  type UpdateCasualtyPayload,
} from "../../api/casualties";
import {
  getAttachments,
  uploadAttachment,
  type Attachment,
} from "../../api/attachments";
import { isAuthenticationTokenError } from "../../api/client";
import {
  createIncident,
  getIncidents,
  getResponderSafetyResponse,
  saveResponderSafetyResponse,
  type Incident,
  type ResponderSafetyResponseRecord,
} from "../../api/incidents";
import {
  createEvacuationCenter,
  getEvacuationCenters,
  type EvacuationCenter,
} from "../../api/evacuation-centers";
import {
  createHealthcareFacility,
  getHealthcareFacilities,
  type HealthcareFacility,
} from "../../api/healthcare-facilities";
import type {
  ReportingContext,
  UserRole,
} from "../../api/profile";
import { getProfile } from "../../api/profile";
import {
  getCurrentUser,
  saveCurrentUser,
} from "../../auth/session";
import {
  isNetworkSubmissionError,
  queueCasualtySubmission,
  type QueuedCasualtyAttachment,
  type QueuedCasualtyPayload,
} from "../../offline/casualtyQueue";
import {
  deleteLocalFormDraft,
  getLocalFormDraft,
  saveLocalFormDraft,
} from "../../offline/formDrafts";
import { useThemeMode } from "../../theme/theme-mode";

const COLORS = createThemePalette({
  maroon: "#242424",
  darkMaroon: "#6B6B6B",
  white: "#FFFFFF",
  background: "#FFFFFF",
  fieldBackground: "#F3F5F9",
  fieldBorder: "#D9E0EA",
  text: "#17213A",
  secondaryText: "#6B6B6B",
  muted: "#6B6B6B",
  green: "#2E7D4F",
  primaryDark: "#005B63",
});

const AMP_RESPONDER_FULL_LABEL =
  "Advanced Medical Post Responder";

const AMP_RESPONDER_SHORT_LABEL =
  "AMP Responder";

const MINOR_INCIDENT_DOCUMENTER_LABEL =
  "Minor Incident Documenter";

const FLOATING_TAB_BAR_CLEARANCE =
  Platform.OS === "android" ? 66 : 78;

const DEFAULT_STEPS = [
  "Personal",
  "Address",
  "Incident",
  "Triage",
  "Status",
  "Transport",
  "Hospital Care",
  "Remarks",
] as const;

const FIELD_RESPONDER_STEPS = [
  "Safety",
  "Triage",
  "Treatment",
  "Status",
] as const;

const MINOR_INCIDENT_DOCUMENTER_STEPS = [
  "Safety",
  "Intro",
  "Info",
  "Address",
  "Triage",
  "Treatment",
  "Transport",
  "Remarks",
] as const;

const SA_RESPONDER_STEPS = [
  "Safety",
  "Triage",
  "Transport",
  "Remarks",
] as const;

const HEALTHCARE_DOCUMENTER_STEPS = [
  "General Information",
  "Patient Information",
  "Triage",
  "Management",
  "Disposition",
] as const;

const incidentCacheKey = "dcms.cachedIncidents";

const ALL_STEPS = [
  ...DEFAULT_STEPS,
  ...FIELD_RESPONDER_STEPS,
  ...SA_RESPONDER_STEPS,
  ...MINOR_INCIDENT_DOCUMENTER_STEPS,
  ...HEALTHCARE_DOCUMENTER_STEPS,
] as const;

const SEX_OPTIONS = ["Male", "Female", "Unknown"] as const;

const YES_NO_OPTIONS_TEXT = ["Yes", "No"] as const;

const WITNESS_PRESENT_OPTIONS = [
  "Bystander",
  "EMS",
  "Police Officer",
  "Traffic Enforcer",
  "Fire Volunteer",
  "Relative",
  "Others",
] as const;

const WITNESS_RESPONSE_OPTIONS = [
  "First Aid",
  "CPR",
  "AED",
  "Unknown",
  "None",
] as const;

const CPR_TYPE_OPTIONS = [
  "Compression only",
  "Compression with ventilation",
] as const;

const PATIENT_FOR_OPTIONS = [
  "Pending Departure",
  "Release",
  "Referral or Transfer to Health Facility",
] as const;

const RELEASE_CONDITION_OPTIONS = ["Alive", "Dead"] as const;

const RELEASE_MEDICAL_CONTACT_OPTIONS = [
  "With medical contact",
  "Without medical contact",
] as const;

const EMS_VEHICLE_TYPE_OPTIONS = ["BLS", "ALS"] as const;

const PRECAUTION_OPTIONS = [
  "Standard",
  "Airborne",
  "Droplet",
  "Contact",
  "Protective Isolation",
  "Source Isolation",
] as const;

const RELEASE_OF_LIABILITY_TEXT =
  "The patient or authorized representative was informed of the risks, benefits, and possible consequences of refusing referral, transfer, or further medical care. The patient or representative accepts responsibility for the decision to release from care.";

const HOSPITAL_ARRIVAL_DISPOSITION_OPTIONS = [
  "Admitted to ED",
  "Admitted to Hospital",
  "Discharged",
  "Transferred",
  "Deceased",
  "Unknown",
] as const;

const HCFD_PRE_TRANSPORT_TRIAGE_OPTIONS = [
  { label: "Red (Immediate)", value: "immediate" },
  { label: "Yellow (Delayed)", value: "delayed" },
  { label: "Green (Minor)", value: "minimal" },
  { label: "Black (Expectant)", value: "expectant" },
] as const;

function getHcfdPreTransportTriageLabel(value: string): string {
  return (
    HCFD_PRE_TRANSPORT_TRIAGE_OPTIONS.find(
      (option) => option.value === value,
    )?.label ?? value
  );
}

const ADMITTED_UNIT_OPTIONS = [
  "ICU",
  "Ward",
  "Other Unit",
  "Not Admitted",
  "Unknown",
] as const;

const HAZARD_TYPE_OPTIONS = [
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
] as const;

const STATUS_OPTIONS = [
  "Safe",
  "Displaced",
  "Evacuated",
  "Rescued",
  "Missing",
  "Injured",
  "Hospitalized",
  "Deceased",
  "Unknown",
] as const;

const SEVERITY_OPTIONS = [
  "None",
  "Minor",
  "Moderate",
  "Severe",
  "Critical",
] as const;

const PRIMARY_TRIAGE_SYSTEM_OPTIONS = [
  "STIEVE",
  "START",
  "mSTART",
  "JumpSTART",
  "SIEVE",
  "Care Flight",
  "SALT",
  "PTT",
  "MITT",
  "Homebush",
  "MPTT",
  "STM",
] as const;

const FIELD_RESPONDER_TRIAGE_SYSTEM_OPTIONS = [
  "STIEVE",
  "START",
  "mSTART",
  "JumpSTART",
  "SIEVE",
  "Care Flight",
  "SALT",
  "PTT",
  "MITT",
  "Homebush",
  "MPTT",
] as const;

const SECONDARY_TRIAGE_SYSTEM_OPTIONS = [
  "SAVE",
  "SORT",
  "META",
  "SwiFT",
  "SMART",
  "Other",
] as const;

const SA_RESPONDER_TRIAGE_SYSTEM_OPTIONS = [
  ...SECONDARY_TRIAGE_SYSTEM_OPTIONS,
] as const;

const TERTIARY_TRIAGE_SYSTEM_OPTIONS = [
  "ESI",
  "NATO",
  "MASS",
  "METTS",
  "ED Triage",
  "Other",
] as const;

const HCFD_TERTIARY_TRIAGE_SYSTEM_OPTIONS = [
  "ESI",
  "NATO",
  "MASS",
  "METTS",
  "Other",
] as const;

const TRIAGE_SYSTEM_OPTIONS = [
  ...PRIMARY_TRIAGE_SYSTEM_OPTIONS,
  ...SECONDARY_TRIAGE_SYSTEM_OPTIONS,
  ...TERTIARY_TRIAGE_SYSTEM_OPTIONS,
  "SIEVE/SORT",
  "RTS",
] as const;

type TriageSystemOption = (typeof TRIAGE_SYSTEM_OPTIONS)[number];

type AppendixAnswerOption = {
  label: string;
  value: string;
};

type AppendixQuestion = {
  key: string;
  label: string;
  options?: AppendixAnswerOption[];
  inputType?: "numeric";
};

const YES_NO_OPTIONS: AppendixAnswerOption[] = [
  { label: "Yes", value: "yes" },
  { label: "No", value: "no" },
];

const PRESENT_ABSENT_OPTIONS: AppendixAnswerOption[] = [
  { label: "Present", value: "present" },
  { label: "Absent", value: "absent" },
];

const FINAL_TRIAGE_COLOR_OPTIONS: AppendixAnswerOption[] = [
  { label: "Green", value: "green" },
  { label: "Yellow", value: "yellow" },
  { label: "Red", value: "red" },
  { label: "Black", value: "black" },
];

const FINAL_TRIAGE_WITH_WHITE_OPTIONS: AppendixAnswerOption[] = [
  { label: "Green", value: "green" },
  { label: "Yellow", value: "yellow" },
  { label: "Red", value: "red" },
  { label: "Black", value: "black" },
  { label: "White", value: "white" },
];

const ESI_TRIAGE_OPTIONS: AppendixAnswerOption[] = [
  { label: "ESI 1", value: "esi_1" },
  { label: "ESI 2", value: "esi_2" },
  { label: "ESI 3", value: "esi_3" },
  { label: "ESI 4", value: "esi_4" },
  { label: "ESI 5", value: "esi_5" },
];

const METTS_TRIAGE_OPTIONS: AppendixAnswerOption[] = [
  { label: "Red", value: "red" },
  { label: "Orange", value: "orange" },
  { label: "Yellow", value: "yellow" },
  { label: "Green", value: "green" },
  { label: "Blue", value: "blue" },
];

const MANUAL_FINAL_TRIAGE_OPTIONS: AppendixQuestion[] = [
  {
    key: "finalTriage",
    label: "Final triage",
    options: FINAL_TRIAGE_COLOR_OPTIONS,
  },
];

const START_RESPIRATION_OPTIONS: AppendixAnswerOption[] = [
  { label: "Absent", value: "absent" },
  { label: "More than 30", value: "more_than_30" },
  { label: "Less than 30", value: "less_than_30" },
];

const START_AIRWAY_QUESTION: AppendixQuestion = {
  key: "breathingAfterAirwayManagement",
  label: "Breathing after airway management?",
  options: YES_NO_OPTIONS,
};

const CAPILLARY_REFILL_OPTIONS: AppendixAnswerOption[] = [
  { label: "More than 2 sec", value: "more_than_2_seconds" },
  { label: "2 sec or less", value: "less_than_or_equal_to_2_seconds" },
];

const SIMPLE_COMMAND_OPTIONS: AppendixAnswerOption[] = [
  { label: "Follows commands", value: "yes" },
  { label: "Cannot follow", value: "no" },
];

const APPENDIX_TRIAGE_FIELDS: Record<string, AppendixQuestion[]> = {
  stieve: [
    {
      key: "canWalkOrNoVisibleInjuries",
      label: "Can walk or has no visible injuries?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "specialPopulation",
      label: "Considered special population?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "catastrophicHemorrhage",
      label: "Catastrophic hemorrhage?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "suckingChestWound",
      label: "Sucking chest wound?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respirations",
      label: "Respirations",
      options: [
        { label: "Absent", value: "absent" },
        { label: "Less than 10", value: "less_than_10" },
        { label: "10-29", value: "10_to_29" },
        { label: "More than 30", value: "more_than_30" },
      ],
    },
    START_AIRWAY_QUESTION,
    {
      key: "pulse",
      label: "Pulse",
      options: [
        { label: "Absent", value: "absent" },
        { label: "Weak", value: "weak" },
        { label: "Strong", value: "strong" },
      ],
    },
    {
      key: "capillaryRefill",
      label: "Capillary refill",
      options: CAPILLARY_REFILL_OPTIONS,
    },
    {
      key: "followsSimpleCommands",
      label: "Mental status",
      options: SIMPLE_COMMAND_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  start: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    START_AIRWAY_QUESTION,
    {
      key: "respirations",
      label: "Respirations",
      options: START_RESPIRATION_OPTIONS,
    },
    {
      key: "capillaryRefill",
      label: "Capillary refill",
      options: CAPILLARY_REFILL_OPTIONS,
    },
    {
      key: "radialPulse",
      label: "Radial pulse",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "followsSimpleCommands",
      label: "Mental status",
      options: SIMPLE_COMMAND_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  mstart: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    START_AIRWAY_QUESTION,
    {
      key: "respirations",
      label: "Respirations",
      options: START_RESPIRATION_OPTIONS,
    },
    {
      key: "radialPulse",
      label: "Radial pulse",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "followsSimpleCommands",
      label: "Mental status",
      options: SIMPLE_COMMAND_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  jumpstart: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    START_AIRWAY_QUESTION,
    {
      key: "palpablePulseAfterAirwayManagement",
      label: "Palpable pulse after airway management?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "breathingAfterRescueBreaths",
      label: "Breathing after 5 rescue breaths?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respirations",
      label: "Respirations",
      options: [
        { label: "Absent", value: "absent" },
        { label: "More than 45", value: "more_than_45" },
        { label: "Less than 15", value: "less_than_15" },
        { label: "15-45", value: "15_to_45" },
      ],
    },
    {
      key: "radialPulse",
      label: "Radial pulse",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "mentalStatus",
      label: "Mental status",
      options: [
        { label: "Alert", value: "alert" },
        { label: "Responds to verbal stimuli", value: "verbal" },
        {
          label: "Appropriate response to painful stimuli",
          value: "painful_appropriate",
        },
        {
          label: "Inappropriate response / posturing",
          value: "painful",
        },
        { label: "Unresponsive to noxious stimuli", value: "unresponsive" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  nato: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "minorSelfCare",
      label: "Minor injuries, can self-care?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "lifeSavingSurgeryHighSurvival",
      label: "Life-threatening injuries with good survival chance?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "delayedSurgeryPermitted",
      label: "Can treatment wait a few hours without undue danger?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "lowSurvivalComplexTreatment",
      label:
        "Serious multiple injuries needing significant resources with signs of impending death?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  sieve: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "respirations",
      label: "Respirations",
      options: [
        { label: "Absent", value: "absent" },
        {
          label: "9 and below",
          value: "less_than_or_equal_to_9",
        },
        {
          label: "30 or above",
          value: "more_than_or_equal_to_30",
        },
        { label: "11-29", value: "eleven_to_twenty_nine" },
      ],
    },
    START_AIRWAY_QUESTION,
    {
      key: "pulseRate",
      label: "Pulse rate",
      options: [
        { label: "121 and above", value: "more_than_or_equal_to_121" },
        { label: "120 and below", value: "less_than_or_equal_to_120" },
      ],
    },
    {
      key: "capillaryRefill",
      label: "Capillary refill",
      options: [
        { label: "More than 2 sec", value: "more_than_2_seconds" },
        { label: "Less than 2 sec", value: "less_than_2_seconds" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  sort: [
    {
      key: "gcsEye",
      label: "GCS Eye Opening",
      options: [
        { label: "4 - Opens spontaneously", value: "4" },
        { label: "3 - Opens to voice", value: "3" },
        { label: "2 - Opens to pain", value: "2" },
        { label: "1 - No response", value: "1" },
      ],
    },
    {
      key: "gcsVerbal",
      label: "GCS Verbal Response",
      options: [
        { label: "5 - Oriented", value: "5" },
        { label: "4 - Confused", value: "4" },
        { label: "3 - Inappropriate words", value: "3" },
        { label: "2 - Incomprehensible sounds", value: "2" },
        { label: "1 - No response", value: "1" },
      ],
    },
    {
      key: "gcsMotor",
      label: "GCS Motor Response",
      options: [
        { label: "6 - Obeys commands", value: "6" },
        { label: "5 - Localizes pain", value: "5" },
        { label: "4 - Withdraws from pain", value: "4" },
        { label: "3 - Abnormal flexion", value: "3" },
        { label: "2 - Abnormal extension", value: "2" },
        { label: "1 - No response", value: "1" },
      ],
    },
    {
      key: "respiratoryRate",
      label: "Respiratory rate",
      options: [
        { label: "10-29", value: "10_to_29" },
        { label: ">=30", value: "more_than_or_equal_to_30" },
        { label: "6-9", value: "6_to_9" },
        { label: "1-5", value: "1_to_5" },
        { label: "0", value: "0" },
      ],
    },
    {
      key: "systolicBp",
      label: "Systolic BP",
      options: [
        { label: ">=90", value: "more_than_or_equal_to_90" },
        { label: "76-89", value: "76_to_89" },
        { label: "50-75", value: "50_to_75" },
        { label: "1-49", value: "1_to_49" },
        { label: "0", value: "0" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  save: [
    {
      key: "saveCategory",
      label: "SAVE category",
      options: [
        {
          label: "Requires immediate interventions to live",
          value: "immediate_intervention_to_live",
        },
        {
          label: "Requires interventions but can tolerate brief delay",
          value: "brief_delay_tolerated",
        },
        {
          label: "No intervention needed to prevent loss of life or limb",
          value: "no_life_or_limb_intervention_needed",
        },
        { label: "Dead / unsalvageable", value: "dead_unsalvageable" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  meta: [
    {
      key: "airwayRisk",
      label: "Actual or potential airway risk?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "breathingRisk",
      label: "Actual or potential breathing risk?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "circulationRisk",
      label: "Actual or potential circulation risk?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "disabilityRisk",
      label: "Actual or potential disability risk?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "exposureRisk",
      label: "Actual or potential exposure risk?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: [
        { label: "Green", value: "green" },
        { label: "Yellow", value: "yellow" },
        { label: "Red", value: "red" },
      ],
    },
  ],
  swift: MANUAL_FINAL_TRIAGE_OPTIONS,
  smart: MANUAL_FINAL_TRIAGE_OPTIONS,
  other: MANUAL_FINAL_TRIAGE_OPTIONS,
  rts: [
    {
      key: "gcs",
      label: "Glasgow Coma Scale",
      options: [
        { label: "13-15", value: "13_to_15" },
        { label: "9-12", value: "9_to_12" },
        { label: "6-8", value: "6_to_8" },
        { label: "4-5", value: "4_to_5" },
        { label: "3", value: "3" },
      ],
    },
    {
      key: "respiratoryRate",
      label: "Respiratory rate",
      options: [
        { label: "10-29", value: "10_to_29" },
        { label: ">29", value: "more_than_29" },
        { label: "6-9", value: "6_to_9" },
        { label: "1-5", value: "1_to_5" },
        { label: "0", value: "0" },
      ],
    },
    {
      key: "systolicBp",
      label: "Systolic BP",
      options: [
        { label: ">89", value: "more_than_89" },
        { label: "76-89", value: "76_to_89" },
        { label: "50-75", value: "50_to_75" },
        { label: "1-49", value: "1_to_49" },
        { label: "0", value: "0" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  care_flight: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "canObeyCommands",
      label: "Can obey commands?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "palpableRadialPulse",
      label: "Palpable radial pulse",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "breathingWithOpenAirway",
      label: "Breathing with open airway",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  salt: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    { key: "canWave", label: "Can wave?", options: YES_NO_OPTIONS },
    { key: "breathing", label: "Breathing?", options: YES_NO_OPTIONS },
    {
      key: "respirations",
      label: "Respirations",
      options: PRESENT_ABSENT_OPTIONS,
    },
    START_AIRWAY_QUESTION,
    {
      key: "obeysCommandsOrPurposefulMovement",
      label: "Obeys commands or purposeful movement?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "hasPeripheralPulse",
      label: "Has peripheral pulse?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respiratoryDistress",
      label: "In respiratory distress?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "majorHemorrhageControlled",
      label: "Major hemorrhage controlled?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "minorInjuriesOnly",
      label: "Minor injuries only?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "likelyToSurviveGivenResources",
      label: "Likely to survive with current resources?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  ptt: [
    {
      key: "height",
      label: "Height",
      options: [
        { label: "40-80 cm", value: "40_to_80_cm" },
        { label: "80-100 cm", value: "80_to_100_cm" },
        { label: "100-140 cm", value: "100_to_140_cm" },
      ],
    },
    {
      key: "alertAndMovingAllLimbs",
      label: "Alert and moving all limbs?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    START_AIRWAY_QUESTION,
    {
      key: "pttRespiratoryRate",
      label: "Respiratory rate",
      inputType: "numeric",
    },
    {
      key: "capillaryRefill",
      label: "Capillary refill",
      options: CAPILLARY_REFILL_OPTIONS,
    },
    {
      key: "pttPulseRate",
      label: "Pulse rate",
      inputType: "numeric",
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  mitt: [
    {
      key: "catastrophicHemorrhage",
      label: "Catastrophic hemorrhage?",
      options: YES_NO_OPTIONS,
    },
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respondsToVoice",
      label: "Responds to voice?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "agedOverTwoYears",
      label: "Aged over 2 years?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respirations",
      label: "Respirations",
      options: [
        { label: "Absent", value: "absent" },
        { label: "Less than 12", value: "less_than_12" },
        { label: "More than 23", value: "more_than_23" },
        { label: "12-23", value: "12_to_23" },
      ],
    },
    {
      key: "heartRate",
      label: "Heart rate",
      options: [
        { label: "Absent", value: "absent" },
        { label: "More than 100", value: "more_than_100" },
        { label: "Less than 100", value: "less_than_100" },
        { label: "100", value: "100" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  homebush: [
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    START_AIRWAY_QUESTION,
    {
      key: "respirations",
      label: "Respirations",
      options: START_RESPIRATION_OPTIONS,
    },
    {
      key: "capillaryRefill",
      label: "Capillary refill",
      options: CAPILLARY_REFILL_OPTIONS,
    },
    {
      key: "radialPulse",
      label: "Radial pulse",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "followsSimpleCommands",
      label: "Mental status",
      options: SIMPLE_COMMAND_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_WITH_WHITE_OPTIONS,
    },
  ],
  mptt: [
    {
      key: "catastrophicHemorrhage",
      label: "Catastrophic hemorrhage?",
      options: YES_NO_OPTIONS,
    },
    { key: "canWalk", label: "Can walk?", options: YES_NO_OPTIONS },
    {
      key: "spontaneousBreathing",
      label: "Spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respondsToVoice",
      label: "Responds to voice?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "respirations",
      label: "Respirations",
      options: [
        { label: "Absent", value: "absent" },
        { label: "Less than 12", value: "less_than_12" },
        { label: "More than 23", value: "more_than_23" },
        { label: "12-23", value: "12_to_23" },
      ],
    },
    {
      key: "heartRate",
      label: "Heart rate",
      options: [
        { label: "Absent", value: "absent" },
        { label: "More than 100", value: "more_than_100" },
        { label: "Less than 100", value: "less_than_100" },
        { label: "100", value: "100" },
      ],
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  mass: [
    { key: "canWalk", label: "Able to walk?", options: YES_NO_OPTIONS },
    {
      key: "canWave",
      label: "Able to wave or make purposeful movement?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "lifeSavingInterventionPerformed",
      label: "Life-saving intervention needed and performed?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "breathing",
      label: "With spontaneous breathing?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "obeysCommands",
      label: "Obeys commands?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "breathingNormally",
      label: "Breathing normally?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "purposefulMovements",
      label: "With purposeful movements?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "majorBleedingControlled",
      label: "Major bleeding is controlled?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "radialPulse",
      label: "Radial pulse",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "minorInjuriesOnly",
      label: "Minor injuries only?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "likelyToSurviveGivenResources",
      label: "Likely to survive with current resources?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: FINAL_TRIAGE_COLOR_OPTIONS,
    },
  ],
  esi: [
    {
      key: "requiresImmediateLifeSavingIntervention",
      label: "Patient dying / immediate life-saving intervention required?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "highRiskSituation",
      label: "Shouldn't wait?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "painScore",
      label: "Pain score",
      inputType: "numeric",
    },
    {
      key: "resourcesNeeded",
      label: "Resources needed to stabilize patient",
      options: [
        { label: "None", value: "none" },
        { label: "One", value: "one" },
        { label: "Multiple", value: "multiple" },
      ],
    },
    {
      key: "dangerZoneVitals",
      label: "Danger-zone vital signs?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: ESI_TRIAGE_OPTIONS,
    },
  ],
  metts: [
    {
      key: "airway",
      label: "Airway",
      options: [
        { label: "Obstructed", value: "obstructed" },
        { label: "Unobstructed", value: "unobstructed" },
      ],
    },
    {
      key: "stridor",
      label: "Stridor",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "oxygenSaturation",
      label: "Oxygen saturation",
      options: [
        { label: "Less than 90%", value: "less_than_90" },
        { label: "90-95%", value: "90_to_95" },
        { label: "More than 95%", value: "more_than_95" },
      ],
    },
    {
      key: "oxygenSupport",
      label: "Oxygen support",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "respirations",
      label: "Respirations",
      options: [
        { label: "More than 30", value: "more_than_30" },
        { label: "26-29", value: "26_to_29" },
        { label: "8-25", value: "8_to_25" },
        { label: "Less than 8", value: "less_than_8" },
      ],
    },
    {
      key: "pulseRate",
      label: "Pulse rate",
      options: [
        { label: "Irregular more than 150", value: "irregular_more_than_150" },
        { label: "Regular more than 130", value: "regular_more_than_130" },
        { label: "121-130", value: "121_to_130" },
        { label: "111-120", value: "111_to_120" },
        { label: "50-110", value: "50_to_110" },
        { label: "40-49", value: "40_to_49" },
        { label: "Less than 40", value: "less_than_40" },
      ],
    },
    {
      key: "systolicBloodPressure",
      label: "Systolic blood pressure",
      options: [
        { label: "Less than 90 mmHg", value: "less_than_90" },
        { label: "More than 90 mmHg", value: "more_than_90" },
      ],
    },
    {
      key: "consciousness",
      label: "Consciousness",
      options: [
        { label: "Alert and conscious", value: "alert_conscious" },
        { label: "Disoriented", value: "disoriented" },
        { label: "Unconscious", value: "unconscious" },
      ],
    },
    {
      key: "ongoingSeizures",
      label: "Ongoing seizures",
      options: PRESENT_ABSENT_OPTIONS,
    },
    {
      key: "glasgowComaScale",
      label: "Glasgow Coma Scale",
      inputType: "numeric",
    },
    {
      key: "temperature",
      label: "Temperature",
      options: [
        { label: "More than 41 C", value: "more_than_41" },
        { label: "38.6-40.9 C", value: "38_6_to_40_9" },
        { label: "35-38.5 C", value: "35_to_38_5" },
        { label: "Less than 35 C", value: "less_than_35" },
      ],
    },
    {
      key: "restrictedEmergencyCareNeed",
      label:
        "Restricted emergency care need suitable for another care level?",
      options: YES_NO_OPTIONS,
    },
    {
      key: "finalTriage",
      label: "Final triage",
      options: METTS_TRIAGE_OPTIONS,
    },
  ],
};

const TRIAGE_STAGE_OPTIONS = [
  "Primary Triage",
  "Secondary Triage",
  "Tertiary Triage",
] as const;

type TriageStageOption = (typeof TRIAGE_STAGE_OPTIONS)[number];
type IncidentTriageMode = "assisted" | "unassisted" | "both";
type TriageAssistanceMode =
  | "assisted"
  | "unassisted";

function getIncidentTriageMode(
  incident:
    | Pick<Incident, "triage_mode">
    | { triage_mode?: IncidentTriageMode }
    | null
    | undefined,
): IncidentTriageMode {
  if (incident?.triage_mode === "both") {
    return "both";
  }

  return incident?.triage_mode === "unassisted" ? "unassisted" : "assisted";
}

const TRIAGE_STAGE_OPTIONS_BY_ROLE: Record<string, TriageStageOption[]> = {
  field_responder: ["Primary Triage"],
  responder: ["Primary Triage", "Secondary Triage"],
  sa_responder: ["Secondary Triage"],
  minor_incident_documenter: ["Secondary Triage"],
  medical_personnel: ["Tertiary Triage"],
  documenter: ["Tertiary Triage"],
};

const TRIAGE_STAGE_OPTIONS_BY_REPORTING_CONTEXT: Record<
  ReportingContext,
  TriageStageOption[]
> = {
  scene: ["Primary Triage"],
  transport: ["Secondary Triage"],
  receiving_facility_ed: ["Tertiary Triage"],
  hospital_ward: ["Tertiary Triage"],
  evacuation_center: ["Secondary Triage"],
  command_admin: [...TRIAGE_STAGE_OPTIONS],
};

const TRANSPORT_REQUIRED_OPTIONS = [
  "Yes",
  "No",
  "Unknown",
] as const;

const TRANSPORT_MODE_OPTIONS = [
  "EMS",
  "Private Vehicle",
  "Independent",
  "Walk-in",
  "Other",
  "Unknown",
] as const;

const EMS_UNIT_TYPE_OPTIONS = [
  "BLS",
  "ALS",
  "Other",
  "Unknown",
] as const;

const TREATMENT_STRATEGY_OPTIONS = [
  "Scoop and Run/Load and Go",
  "Scooter",
  "Stay and Play",
  "Unknown",
] as const;

const TRANSFERRED_OUT_OPTIONS = ["Yes", "No", "Unknown"] as const;
const ED_CARE_OPTIONS = ["Yes", "No", "Unknown"] as const;
const DEATH_STAGE_OPTIONS = [
  "Impact",
  "Pre-hospital",
  "In-hospital",
] as const;
const FINAL_DISPOSITION_OPTIONS = [
  "Alive",
  "Deceased",
  "Transferred",
  "Discharged",
  "Unknown",
] as const;

const FACILITY_LEVEL_OPTIONS = [
  "Primary",
  "Secondary",
  "Tertiary",
  "Specialized",
  "Unknown",
] as const;

const REFERENCE_MANAGER_ROLES = [
  "super_admin",
  "admin",
  "administrator",
  "encoder",
] as const;

type StepName = (typeof ALL_STEPS)[number];

type AddCasualtyStep = StepName;

const STEP_PROGRESS_LABELS: Record<StepName, string> = {
  Safety: "SAFE",
  Intro: "INTRO",
  Info: "INFO",
  "General Information": "GENERAL",
  "Patient Information": "PATIENT",
  Personal: "INFO",
  Address: "ADDR",
  Incident: "INC",
  Triage: "TRIAGE",
  Status: "STATUS",
  Treatment: "CARE",
  Management: "MGMT",
  Disposition: "DISPO",
  Transport: "TRANS",
  "Hospital Care": "CARE",
  Remarks: "NOTES",
};

const STEP_DISPLAY_LABELS: Partial<Record<StepName, string>> = {
  Treatment: "On-site stabilization",
};

type ChoiceSheetName =
  | "sex"
  | "witnessPresent"
  | "witnessResponse"
  | "cprType"
  | "newborn"
  | "pregnant"
  | "fillPatientCareReport"
  | "fieldResponderVictimCode"
  | "patientIdentified"
  | "patientFor"
  | "conditionBeforeRelease"
  | "releaseMedicalContact"
  | "conditionBeforeTransfer"
  | "transferMedicalContact"
  | "usedEmsVehicle"
  | "emsVehicleType"
  | "transferPrecaution"
  | "releaseLiabilityAccepted"
  | "preTransportTriageCategory"
  | "dispositionUponHospitalArrival"
  | "resuscitationRoomUsed"
  | "surgicalInterventionRequired"
  | "operatingRoomUsed"
  | "admittedToUnit"
  | "currentlyAdmittedInIcu"
  | "transferredToWard"
  | "inActiveCare"
  | "incident"
  | "evacuationCenter"
  | "healthcareFacility"
  | "disasterType"
  | "facilityLevel"
  | "triageSystem"
  | "triageStage"
  | "transportRequired"
  | "transportMode"
  | "emsUnitType"
  | "treatmentStrategy"
  | "transferredOutOfHospital"
  | "soughtEdCare"
  | "admittedAfterEd"
  | "dischargedAfterEd"
  | "xrayRequired"
  | "ultrasoundRequired"
  | "ctRequired"
  | "mechanicalVentilationRequired"
  | "alternativeIcuUsed"
  | "died"
  | "deathStage"
  | "reachedHospital"
  | "medicalContactBeforeDeath"
  | "finalDisposition"
  | "casualtyStatus"
  | "severity";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

type FormState = {
  responderSafetyStatus: string;
  responderArrivalTime: string;
  responderArrivalTimeLocked: boolean;
  ppeUseTime: string;
  victimCodeMarked: string;

  witnessPresent: string;
  witnessOther: string;
  witnessResponse: string;
  cprType: string;

  victimCode: string;
  userCode: string;
  patientIdentified: string;
  idNumber: string;
  age: string;
  firstName: string;
  middleName: string;
  lastName: string;
  sex: string;
  dateOfBirth: string;
  newborn: string;
  pregnant: string;
  religion: string;
  contactNumber: string;

  houseStreet: string;
  barangay: string;
  municipality: string;
  province: string;
  region: string;

  incidentId: string;
  incidentName: string;
  currentLocation: string;
  evacuationCenterId: string;
  evacuationCenter: string;
  latitude: string;
  longitude: string;

  triageSystem: string;
  triageCategory: string;
  triageStage: string;
  triageTime: string;
  triageLocation: string;
  triageNotes: string;
  triageSystemOther: string;
  triageAssessmentAnswers: Record<string, string>;
  triageAssistanceMode: TriageAssistanceMode;
  triageAssistanceLocked: boolean;

  transportRequired: string;
  patientFor: string;
  conditionBeforeRelease: string;
  releaseMedicalContact: string;
  conditionBeforeTransfer: string;
  transferMedicalContact: string;
  usedEmsVehicle: string;
  emsVehicleType: string;
  transferPrecaution: string;
  receivingFacilityText: string;
  vehicleMakeModelPlate: string;
  patientReceivedByPhysician: string;
  patientReceivedByNurse: string;
  releaseLiabilityAccepted: string;
  transportMode: string;
  emsUnitType: string;
  arrivedSceneTime: string;
  departedSceneTime: string;
  arrivedFacilityTime: string;
  preTransportTriageCategory: string;
  transportNotes: string;

  treatmentStrategy: string;
  fillPatientCareReport: string;
  disasterPlanActivationTime: string;
  dispositionUponHospitalArrival: string;
  resuscitationRoomUsed: string;
  surgicalInterventionRequired: string;
  operatingRoomUsed: string;
  numberOfOperatingRooms: string;
  admittedToUnit: string;
  otherAdmittedUnit: string;
  unitAdmissionTime: string;
  currentlyAdmittedInIcu: string;
  transferredToWard: string;
  inActiveCare: string;
  treatmentAreaName: string;
  stabilizationStartedTime: string;
  stabilizedTime: string;
  treatmentNotes: string;
  transferredOutOfHospital: string;
  soughtEdCare: string;
  admittedAfterEd: string;
  dischargedAfterEd: string;
  edAdmissionTime: string;
  edTransferOutTime: string;
  edResuscitationTime: string;
  hospitalAdmissionTime: string;
  hospitalDischargeTime: string;
  surgicalInterventionStartTime: string;
  surgicalInterventionEndTime: string;
  operatingRoomTime: string;
  xrayRequired: string;
  xrayTime: string;
  ultrasoundRequired: string;
  ultrasoundTime: string;
  ctRequired: string;
  ctTime: string;
  icuAdmissionTime: string;
  icuTransferOutTime: string;
  mechanicalVentilationRequired: string;
  ventilationStartTime: string;
  ventilationEndTime: string;
  alternativeIcuUsed: string;
  died: string;
  deathStage: string;
  deathTime: string;
  reachedHospital: string;
  medicalContactBeforeDeath: string;
  finalDisposition: string;

  casualtyStatus: string;
  severity: string;
  healthcareFacilityId: string;
  healthcareFacility: string;
  hospitalName: string;
  visibleInjury: string;
  medicalCondition: string;
  assistanceNeeded: string;
  assistanceProvided: string;

  remarks: string;
};

type SelectedPhoto = {
  uri: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  base64Data?: string;
};

type PhotoPreview = {
  uri: string;
  fileName: string;
};

type PhotoTarget = "casualty" | "pcr";

type EvacuationCenterLabelSource = Pick<
  EvacuationCenter,
  "center_name" | "barangay" | "municipality"
>;

type HealthcareFacilityLabelSource = Pick<
  HealthcareFacility,
  "facility_name" | "facility_level" | "municipality"
>;

const initialForm: FormState = {
  responderSafetyStatus: "",
  responderArrivalTime: "",
  responderArrivalTimeLocked: false,
  ppeUseTime: "",
  victimCodeMarked: "",

  witnessPresent: "",
  witnessOther: "",
  witnessResponse: "",
  cprType: "",

  victimCode: "",
  userCode: "",
  patientIdentified: "",
  idNumber: "",
  age: "",
  firstName: "",
  middleName: "",
  lastName: "",
  sex: "",
  dateOfBirth: "",
  newborn: "",
  pregnant: "",
  religion: "",
  contactNumber: "",

  houseStreet: "",
  barangay: "",
  municipality: "",
  province: "",
  region: "",

  incidentId: "",
  incidentName: "",
  currentLocation: "",
  evacuationCenterId: "",
  evacuationCenter: "",
  latitude: "",
  longitude: "",

  triageSystem: "",
  triageCategory: "",
  triageStage: "",
  triageTime: "",
  triageLocation: "",
  triageNotes: "",
  triageSystemOther: "",
  triageAssessmentAnswers: {},
  triageAssistanceMode: "assisted",
  triageAssistanceLocked: false,

  transportRequired: "",
  patientFor: "",
  conditionBeforeRelease: "",
  releaseMedicalContact: "",
  conditionBeforeTransfer: "",
  transferMedicalContact: "",
  usedEmsVehicle: "",
  emsVehicleType: "",
  transferPrecaution: "",
  receivingFacilityText: "",
  vehicleMakeModelPlate: "",
  patientReceivedByPhysician: "",
  patientReceivedByNurse: "",
  releaseLiabilityAccepted: "",
  transportMode: "",
  emsUnitType: "",
  arrivedSceneTime: "",
  departedSceneTime: "",
  arrivedFacilityTime: "",
  preTransportTriageCategory: "",
  transportNotes: "",

  treatmentStrategy: "",
  fillPatientCareReport: "",
  disasterPlanActivationTime: "",
  dispositionUponHospitalArrival: "",
  resuscitationRoomUsed: "",
  surgicalInterventionRequired: "",
  operatingRoomUsed: "",
  numberOfOperatingRooms: "",
  admittedToUnit: "",
  otherAdmittedUnit: "",
  unitAdmissionTime: "",
  currentlyAdmittedInIcu: "",
  transferredToWard: "",
  inActiveCare: "",
  treatmentAreaName: "",
  stabilizationStartedTime: "",
  stabilizedTime: "",
  treatmentNotes: "",
  transferredOutOfHospital: "",
  soughtEdCare: "",
  admittedAfterEd: "",
  dischargedAfterEd: "",
  edAdmissionTime: "",
  edTransferOutTime: "",
  edResuscitationTime: "",
  hospitalAdmissionTime: "",
  hospitalDischargeTime: "",
  surgicalInterventionStartTime: "",
  surgicalInterventionEndTime: "",
  operatingRoomTime: "",
  xrayRequired: "",
  xrayTime: "",
  ultrasoundRequired: "",
  ultrasoundTime: "",
  ctRequired: "",
  ctTime: "",
  icuAdmissionTime: "",
  icuTransferOutTime: "",
  mechanicalVentilationRequired: "",
  ventilationStartTime: "",
  ventilationEndTime: "",
  alternativeIcuUsed: "",
  died: "",
  deathStage: "",
  deathTime: "",
  reachedHospital: "",
  medicalContactBeforeDeath: "",
  finalDisposition: "",

  casualtyStatus: "",
  severity: "",
  healthcareFacilityId: "",
  healthcareFacility: "",
  hospitalName: "",
  visibleInjury: "",
  medicalCondition: "",
  assistanceNeeded: "",
  assistanceProvided: "",

  remarks: "",
};

type CasualtyStatus =
  CreateCasualtyPayload["incidentDetails"]["currentStatus"];

type CasualtySeverity =
  NonNullable<CreateCasualtyPayload["incidentDetails"]["severity"]>;

type TriageAssessment =
  NonNullable<CreateCasualtyPayload["triageAssessment"]>;

type TriageSystem = TriageAssessment["triageSystem"];
type TriageCategory = TriageAssessment["triageCategory"];
type TriageStage = NonNullable<TriageAssessment["triageStage"]>;
type TransportRecord =
  NonNullable<CreateCasualtyPayload["transportRecord"]>;
type TransportRequired = TransportRecord["transportRequired"];
type TransportMode = NonNullable<TransportRecord["transportMode"]>;
type EmsUnitType = NonNullable<TransportRecord["emsUnitType"]>;
type TreatmentRecord =
  NonNullable<CreateCasualtyPayload["treatmentRecord"]>;
type TreatmentStrategy = TreatmentRecord["treatmentStrategy"];
type CasualtyOutcome =
  NonNullable<CreateCasualtyPayload["casualtyOutcome"]>;
type DeathStage = NonNullable<CasualtyOutcome["deathStage"]>;
type FinalDisposition =
  NonNullable<CasualtyOutcome["finalDisposition"]>;

type SubmissionFeedback = {
  title: string;
  message: string;
  tone?: "success" | "error";
  onCloseRoute?: string;
  goBackOnClose?: boolean;
  resetOnClose?: boolean;
};

function valueOrEmpty(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value);
}

function titleCase(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatTriageCategoryLabel(
  category: string | null | undefined,
): string {
  switch (category?.trim().toLowerCase()) {
    case "minimal":
    case "minor":
      return "Minor";
    default:
      return titleCase(category);
  }
}

function parseMultiSelectValue(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatMultiSelectValue(values: string[]): string {
  return values.join(", ");
}

function generateUserCodeFromName(
  fullName: string | null | undefined,
): string {
  const normalizedName = fullName?.trim();

  if (!normalizedName) {
    return "";
  }

  return normalizedName
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function calculateAgeFromDateOfBirth(value: string): string {
  const dateOfBirth = getValidDateInput(value);

  if (!dateOfBirth) {
    return "";
  }

  const today = new Date();
  let age = today.getFullYear() - dateOfBirth.getFullYear();
  const birthdayHasPassed =
    today.getMonth() > dateOfBirth.getMonth() ||
    (
      today.getMonth() === dateOfBirth.getMonth() &&
      today.getDate() >= dateOfBirth.getDate()
    );

  if (!birthdayHasPassed) {
    age -= 1;
  }

  return age >= 0 ? String(age) : "";
}

function extractVictimCodeFromTriageNotes(
  notes: string | null | undefined,
): string {
  const match = /Victim code:\s*([^\r\n]+)/i.exec(notes ?? "");

  return match?.[1]?.trim() ?? "";
}

function extractFieldResponderVictimCode(
  record: CasualtyRecord,
): string {
  const notes =
    record.latest_triage_assessment?.notes ?? "";

  if (
    !notes
      .toLowerCase()
      .includes("[field responder codes]")
  ) {
    return "";
  }

  return extractVictimCodeFromTriageNotes(notes);
}

function extractSaResponderVictimCode(
  record: CasualtyRecord,
): string {
  const remarks = record.remarks ?? "";
  const normalizedRemarks = remarks.toLowerCase();

  const hasAmpResponderDetails =
    normalizedRemarks.includes(
      "[advanced medical responder details]",
    );

  const hasLegacySaResponderDetails =
    normalizedRemarks.includes(
      "[sa responder details]",
    );

  if (
    !hasAmpResponderDetails &&
    !hasLegacySaResponderDetails
  ) {
    return "";
  }

  return extractVictimCodeFromTriageNotes(remarks);
}

function extractLatestTransportSectionValue(
  text: string | null | undefined,
  label: string,
): string {
  if (!text) {
    return "";
  }

  const targetLabel = `${label}:`.toLowerCase();
  let insideTransportSection = false;
  let value = "";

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
      value = line.slice(label.length + 1).trim();
    }
  }

  return value;
}

function extractRecordBaseText(text: string | null | undefined): string {
  if (!text) {
    return "";
  }

  const baseLines: string[] = [];

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line.startsWith("[") && line.endsWith("]")) {
      break;
    }

    if (line) {
      baseLines.push(line);
    }
  }

  return baseLines.join("\n").trim();
}

function formatLinkedCasualtyLabel(
  record: CasualtyRecord,
  victimCode: string,
): string {
  const fullName = [
    record.casualty.first_name,
    record.casualty.middle_name,
    record.casualty.last_name,
  ]
    .filter(
      (part): part is string =>
        typeof part === "string" && part.trim().length > 0,
    )
    .join(" ");
  const context =
    fullName || record.casualty.id_number || record.client_record_id;

  return context ? `${victimCode} - ${context}` : victimCode;
}

function formatEvacuationCenterLabel(
  center: EvacuationCenterLabelSource,
): string {
  const location = [center.barangay, center.municipality]
    .filter(
      (part): part is string =>
        typeof part === "string" && part.trim().length > 0,
    )
    .join(", ");

  return location
    ? `${center.center_name} - ${location}`
    : center.center_name;
}

function formatHealthcareFacilityLabel(
  facility: HealthcareFacilityLabelSource,
): string {
  const details = [titleCase(facility.facility_level), facility.municipality]
    .filter(
      (part): part is string =>
        typeof part === "string" && part.trim().length > 0,
    )
    .join(", ");

  return details
    ? `${facility.facility_name} - ${details}`
    : facility.facility_name;
}

function normalizeEnumValue(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "_");
}

function normalizeStatus(value: string): CasualtyStatus {
  const normalized = normalizeEnumValue(value);
  const allowed: CasualtyStatus[] = [
    "safe",
    "displaced",
    "evacuated",
    "rescued",
    "missing",
    "injured",
    "hospitalized",
    "deceased",
    "unknown",
  ];

  return allowed.includes(normalized as CasualtyStatus)
    ? (normalized as CasualtyStatus)
    : "unknown";
}

function normalizeSeverity(value: string): CasualtySeverity {
  const normalized = normalizeEnumValue(value);
  const allowed: CasualtySeverity[] = [
    "none",
    "minor",
    "moderate",
    "severe",
    "critical",
  ];

  return allowed.includes(normalized as CasualtySeverity)
    ? (normalized as CasualtySeverity)
    : "none";
}

function normalizeTriageSystem(value: string): TriageSystem {
  switch (value.trim().toLowerCase()) {
    case "urgent/non-urgent":
    case "urgent / non-urgent":
      return "urgent_non_urgent";
    case "stieve":
      return "stieve";
    case "nato":
      return "nato";
    case "mstart":
    case "m start":
      return "mstart";
    case "jumpstart":
    case "jump start":
      return "jumpstart";
    case "sieve":
      return "sieve";
    case "save":
      return "save";
    case "sort":
      return "sort";
    case "meta":
      return "meta";
    case "swift":
      return "swift";
    case "sieve/sort":
    case "sieve / sort":
      return "sieve_sort";
    case "smart":
      return "smart";
    case "rts":
      return "rts";
    case "care flight":
      return "care_flight";
    case "mass":
      return "mass";
    case "esi":
      return "esi";
    case "metts":
      return "metts";
    case "salt":
      return "salt";
    case "ptt":
      return "ptt";
    case "mitt":
      return "mitt";
    case "homebush":
      return "homebush";
    case "mptt":
      return "mptt";
    case "stm":
      return "stm";
    case "ed triage":
      return "ed_triage";
    case "other":
      return "other";
    case "start":
    default:
      return "start";
  }
}

function normalizeTriageStage(value: string): TriageStage {
  switch (value.trim().toLowerCase()) {
    case "tertiary triage":
    case "tertiary":
    case "facility arrival":
      return "facility_arrival";
    case "secondary triage":
    case "secondary":
    case "reassessment":
      return "reassessment";
    case "primary triage":
    case "primary":
    case "on-site":
    default:
      return "on_site";
  }
}

function triageColorToCategory(
  value: string | undefined,
): TriageCategory {
  switch (value) {
    case "red":
    case "orange":
      return "immediate";
    case "yellow":
      return "delayed";
    case "green":
    case "blue":
    case "white":
      return "minimal";
    case "black":
      return "expectant";
    default:
      return "unknown";
  }
}

function triageFinalAnswerToCategory(
  system: string,
  value: string | undefined,
): TriageCategory {
  const normalizedSystem = normalizeTriageSystem(system);

  if (normalizedSystem === "esi") {
    return "unknown";
  }

  return triageColorToCategory(value);
}

function isManualOnlyTriageSystem(system: string): boolean {
  switch (normalizeTriageSystem(system)) {
    case "swift":
    case "smart":
    case "other":
      return true;
    default:
      return false;
  }
}

function readAssessmentString(
  answers: Record<string, unknown>,
  key: string,
): string | null {
  const value = answers[key];

  return typeof value === "string" ? value : null;
}

function readAssessmentBoolean(
  answers: Record<string, unknown>,
  key: string,
): boolean | null {
  const value = answers[key];

  return typeof value === "boolean" ? value : null;
}

function readAssessmentNumber(
  answers: Record<string, unknown>,
  key: string,
): number | null {
  const value = answers[key];

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function readGcsComponent(
  answers: Record<string, unknown>,
  key: string,
): number | null {
  const value = readAssessmentNumber(answers, key);

  return value !== null && value > 0 ? value : null;
}

function scoreSortValue(
  value: string | null,
  scores: Record<string, number>,
): number | null {
  return value ? scores[value] ?? null : null;
}

function calculateStartLikeTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "minimal";
  }

  if (
    readAssessmentBoolean(answers, "spontaneousBreathing") === false ||
    readAssessmentString(answers, "respirations") === "absent"
  ) {
    return readAssessmentBoolean(
      answers,
      "breathingAfterAirwayManagement",
    ) === true
      ? "immediate"
      : "expectant";
  }

  const respirations = readAssessmentString(answers, "respirations");

  if (!respirations) {
    return "unknown";
  }

  if (respirations === "more_than_30") {
    return "immediate";
  }

  if (
    readAssessmentString(answers, "capillaryRefill") ===
      "more_than_2_seconds" ||
    readAssessmentString(answers, "radialPulse") === "absent" ||
    readAssessmentBoolean(answers, "followsSimpleCommands") === false
  ) {
    return "immediate";
  }

  return readAssessmentBoolean(answers, "followsSimpleCommands") === true
    ? "delayed"
    : "unknown";
}

function calculateStieveTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (
    readAssessmentBoolean(answers, "specialPopulation") === true
  ) {
    return "immediate";
  }

  if (
    readAssessmentBoolean(answers, "canWalkOrNoVisibleInjuries") ===
      true
  ) {
    return "minimal";
  }

  if (
    readAssessmentBoolean(answers, "catastrophicHemorrhage") === true ||
    readAssessmentBoolean(answers, "suckingChestWound") === true
  ) {
    return "immediate";
  }

  if (readAssessmentString(answers, "respirations") === "absent") {
    const breathingAfterAirway = readAssessmentBoolean(
      answers,
      "breathingAfterAirwayManagement",
    );

    if (breathingAfterAirway === true) {
      return "immediate";
    }

    return breathingAfterAirway === false ? "expectant" : "unknown";
  }

  if (
    readAssessmentString(answers, "respirations") === "less_than_10" ||
    readAssessmentString(answers, "respirations") === "more_than_30"
  ) {
    return "immediate";
  }

  if (readAssessmentString(answers, "respirations") !== "10_to_29") {
    return "unknown";
  }

  if (
    readAssessmentString(answers, "pulse") === "absent" ||
    readAssessmentString(answers, "pulse") === "weak" ||
    readAssessmentString(answers, "capillaryRefill") ===
      "more_than_2_seconds" ||
    readAssessmentBoolean(answers, "followsSimpleCommands") === false
  ) {
    return "immediate";
  }

  const hasAdequatePerfusion =
    readAssessmentString(answers, "pulse") === "strong" ||
    readAssessmentString(answers, "capillaryRefill") ===
      "less_than_or_equal_to_2_seconds";

  if (!hasAdequatePerfusion) {
    return "unknown";
  }

  return readAssessmentBoolean(answers, "followsSimpleCommands") === true
    ? "delayed"
    : "unknown";
}

function calculateMstartTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "delayed";
  }

  if (
    readAssessmentBoolean(answers, "spontaneousBreathing") === false ||
    readAssessmentString(answers, "respirations") === "absent"
  ) {
    return readAssessmentBoolean(
      answers,
      "breathingAfterAirwayManagement",
    ) === true
      ? "immediate"
      : "expectant";
  }

  if (readAssessmentString(answers, "respirations") === "more_than_30") {
    return "immediate";
  }

  if (
    readAssessmentString(answers, "radialPulse") === "absent" ||
    readAssessmentBoolean(answers, "followsSimpleCommands") === false
  ) {
    return "immediate";
  }

  return readAssessmentString(answers, "respirations")
    ? "delayed"
    : "unknown";
}

function calculateJumpstartTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "minimal";
  }

  if (
    readAssessmentBoolean(answers, "spontaneousBreathing") === false ||
    readAssessmentString(answers, "respirations") === "absent"
  ) {
    if (
      readAssessmentBoolean(
        answers,
        "breathingAfterAirwayManagement",
      ) === true
    ) {
      return "immediate";
    }

    if (
      readAssessmentBoolean(
        answers,
        "palpablePulseAfterAirwayManagement",
      ) === false
    ) {
      return "expectant";
    }

    return readAssessmentBoolean(
      answers,
      "breathingAfterRescueBreaths",
    ) === true
      ? "immediate"
      : "expectant";
  }

  const respirations = readAssessmentString(answers, "respirations");

  if (
    respirations === "less_than_15" ||
    respirations === "more_than_45" ||
    readAssessmentString(answers, "radialPulse") === "absent" ||
    readAssessmentString(answers, "mentalStatus") === "painful" ||
    readAssessmentString(answers, "mentalStatus") === "unresponsive"
  ) {
    return "immediate";
  }

  return respirations ? "delayed" : "unknown";
}

function calculateSieveTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  // SIEVE has no injury branch; walking patients are green before vital checks.
  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "minimal";
  }

  const respirations = readAssessmentString(answers, "respirations");

  if (respirations === "absent") {
    const breathingAfterAirway = readAssessmentBoolean(
      answers,
      "breathingAfterAirwayManagement",
    );

    if (breathingAfterAirway === true) {
      return "immediate";
    }

    if (breathingAfterAirway === false) {
      return "expectant";
    }

    return "unknown";
  }

  if (
    respirations === "less_than_10" ||
    respirations === "less_than_or_equal_to_10" ||
    respirations === "less_than_or_equal_to_9" ||
    respirations === "more_than_29" ||
    respirations === "more_than_30" ||
    respirations === "more_than_or_equal_to_30"
  ) {
    return "immediate";
  }

  const pulseRate =
    readAssessmentString(answers, "pulseRate") ||
    readAssessmentString(answers, "heartRate");
  const capillaryRefill = readAssessmentString(
    answers,
    "capillaryRefill",
  );

  if (
    pulseRate === "more_than_120" ||
    pulseRate === "more_than_or_equal_to_121" ||
    capillaryRefill === "more_than_2_seconds"
  ) {
    return "immediate";
  }

  return pulseRate || capillaryRefill ? "delayed" : "unknown";
}

function calculateSortTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  const gcsEye = readGcsComponent(answers, "gcsEye");
  const gcsVerbal = readGcsComponent(answers, "gcsVerbal");
  const gcsMotor = readGcsComponent(answers, "gcsMotor");
  const calculatedGcs =
    gcsEye !== null && gcsVerbal !== null && gcsMotor !== null
      ? gcsEye + gcsVerbal + gcsMotor
      : null;
  const legacyGcsScore = scoreSortValue(readAssessmentString(answers, "gcs"), {
    "13_to_15": 4,
    "9_to_12": 3,
    "6_to_8": 2,
    "4_to_5": 1,
    "3": 0,
  });
  const gcsScore =
    calculatedGcs !== null
      ? calculatedGcs >= 13
        ? 4
        : calculatedGcs >= 9
          ? 3
          : calculatedGcs >= 6
            ? 2
            : calculatedGcs >= 4
              ? 1
              : 0
      : legacyGcsScore;
  const respiratoryRateScore = scoreSortValue(
    readAssessmentString(answers, "respiratoryRate"),
    {
      "10_to_29": 4,
      "more_than_29": 3,
      "more_than_or_equal_to_30": 3,
      "6_to_9": 2,
      "1_to_5": 1,
      "0": 0,
    },
  );
  const systolicBpScore = scoreSortValue(
    readAssessmentString(answers, "systolicBp"),
    {
      "more_than_80": 4,
      "more_than_89": 4,
      "more_than_or_equal_to_90": 4,
      "76_to_80": 3,
      "76_to_89": 3,
      "50_to_75": 2,
      "1_to_49": 1,
      "0": 0,
    },
  );

  if (
    gcsScore === null ||
    respiratoryRateScore === null ||
    systolicBpScore === null
  ) {
    return "unknown";
  }

  const totalScore = gcsScore + respiratoryRateScore + systolicBpScore;

  if (totalScore === 0) {
    return "expectant";
  }

  if (totalScore <= 10) {
    return "immediate";
  }

  if (totalScore === 11) {
    return "delayed";
  }

  return "minimal";
}

function calculateSaveTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  switch (readAssessmentString(answers, "saveCategory")) {
    case "immediate_intervention_to_live":
      return "immediate";
    case "brief_delay_tolerated":
      return "delayed";
    case "no_life_or_limb_intervention_needed":
      return "minimal";
    case "dead_unsalvageable":
      return "expectant";
    default:
      return "unknown";
  }
}

function calculateMetaTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (
    readAssessmentBoolean(answers, "airwayRisk") === true ||
    readAssessmentBoolean(answers, "breathingRisk") === true ||
    readAssessmentBoolean(answers, "circulationRisk") === true
  ) {
    return "immediate";
  }

  if (
    readAssessmentBoolean(answers, "disabilityRisk") === true ||
    readAssessmentBoolean(answers, "exposureRisk") === true
  ) {
    return "delayed";
  }

  const answeredKeys = [
    "airwayRisk",
    "breathingRisk",
    "circulationRisk",
    "disabilityRisk",
    "exposureRisk",
  ];
  const allAnswered = answeredKeys.every(
    (key) => readAssessmentBoolean(answers, key) !== null,
  );

  return allAnswered ? "minimal" : "unknown";
}

function calculateCareFlightTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "minimal";
  }

  const canObeyCommands = readAssessmentBoolean(
    answers,
    "canObeyCommands",
  );

  if (canObeyCommands === true) {
    return readAssessmentString(answers, "palpableRadialPulse") ===
      "present"
      ? "delayed"
      : readAssessmentString(answers, "palpableRadialPulse") ===
          "absent"
        ? "immediate"
        : "unknown";
  }

  if (
    canObeyCommands === false &&
    readAssessmentBoolean(answers, "breathingWithOpenAirway") === false
  ) {
    return "expectant";
  }

  if (canObeyCommands === false) {
    return "immediate";
  }

  return "unknown";
}

function calculateSaltTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (
    readAssessmentBoolean(answers, "breathing") === false ||
    readAssessmentString(answers, "respirations") === "absent"
  ) {
    return readAssessmentBoolean(
      answers,
      "breathingAfterAirwayManagement",
    ) === true
      ? "immediate"
      : "expectant";
  }

  const stable =
    readAssessmentBoolean(answers, "breathing") === true &&
    readAssessmentBoolean(
      answers,
      "obeysCommandsOrPurposefulMovement",
    ) === true &&
    readAssessmentBoolean(answers, "hasPeripheralPulse") === true &&
    readAssessmentBoolean(answers, "respiratoryDistress") === false &&
    readAssessmentBoolean(answers, "majorHemorrhageControlled") === true;

  if (
    !stable &&
    readAssessmentBoolean(answers, "likelyToSurviveGivenResources") ===
      false
  ) {
    return "expectant";
  }

  if (!stable) {
    return readAssessmentBoolean(
      answers,
      "likelyToSurviveGivenResources",
    ) === true
      ? "immediate"
      : "unknown";
  }

  if (readAssessmentBoolean(answers, "minorInjuriesOnly") === true) {
    return "minimal";
  }

  if (readAssessmentBoolean(answers, "minorInjuriesOnly") === false) {
    return "delayed";
  }

  return "unknown";
}

function getPttNormalRanges(
  height: string | null,
): {
  minRespiratoryRate: number;
  maxRespiratoryRate: number;
  minPulseRate: number;
  maxPulseRate: number;
} | null {
  switch (height) {
    case "40_to_80_cm":
      return {
        minRespiratoryRate: 20,
        maxRespiratoryRate: 50,
        minPulseRate: 90,
        maxPulseRate: 180,
      };
    case "80_to_100_cm":
      return {
        minRespiratoryRate: 15,
        maxRespiratoryRate: 40,
        minPulseRate: 80,
        maxPulseRate: 160,
      };
    case "100_to_140_cm":
      return {
        minRespiratoryRate: 10,
        maxRespiratoryRate: 30,
        minPulseRate: 70,
        maxPulseRate: 140,
      };
    default:
      return null;
  }
}

function calculatePttTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (
    readAssessmentBoolean(answers, "alertAndMovingAllLimbs") === true
  ) {
    return "delayed";
  }

  if (
    readAssessmentBoolean(answers, "spontaneousBreathing") === false &&
    readAssessmentBoolean(answers, "breathingAfterAirwayManagement") !==
      true
  ) {
    return "expectant";
  }

  if (
    readAssessmentBoolean(
      answers,
      "breathingAfterAirwayManagement",
    ) === true
  ) {
    return "immediate";
  }

  const ranges = getPttNormalRanges(
    readAssessmentString(answers, "height"),
  );
  const respiratoryRate = readAssessmentNumber(
    answers,
    "pttRespiratoryRate",
  );
  const pulseRate = readAssessmentNumber(answers, "pttPulseRate");

  if (!ranges || respiratoryRate === null || pulseRate === null) {
    return "unknown";
  }

  if (
    respiratoryRate < ranges.minRespiratoryRate ||
    respiratoryRate > ranges.maxRespiratoryRate
  ) {
    return "immediate";
  }

  if (
    readAssessmentString(answers, "capillaryRefill") ===
    "less_than_or_equal_to_2_seconds"
  ) {
    return "delayed";
  }

  if (
    pulseRate < ranges.minPulseRate ||
    pulseRate > ranges.maxPulseRate
  ) {
    return "immediate";
  }

  return "delayed";
}

function calculateMittTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (
    readAssessmentBoolean(answers, "catastrophicHemorrhage") === true
  ) {
    return "immediate";
  }

  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "minimal";
  }

  if (
    readAssessmentBoolean(answers, "spontaneousBreathing") === false ||
    readAssessmentString(answers, "respirations") === "absent"
  ) {
    return "expectant";
  }

  if (readAssessmentBoolean(answers, "agedOverTwoYears") === false) {
    return "immediate";
  }

  if (
    readAssessmentBoolean(answers, "respondsToVoice") === false ||
    readAssessmentString(answers, "respirations") === "less_than_12" ||
    readAssessmentString(answers, "respirations") === "more_than_23" ||
    readAssessmentString(answers, "heartRate") === "absent" ||
    readAssessmentString(answers, "heartRate") === "more_than_100" ||
    readAssessmentString(answers, "heartRate") === "100"
  ) {
    return "immediate";
  }

  return readAssessmentString(answers, "respirations")
    ? "delayed"
    : "unknown";
}

function calculateHomebushTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (readAssessmentBoolean(answers, "canWalk") === true) {
    return "minimal";
  }

  if (
    readAssessmentBoolean(answers, "spontaneousBreathing") === false ||
    readAssessmentString(answers, "respirations") === "absent"
  ) {
    return "expectant";
  }

  if (
    readAssessmentString(answers, "respirations") === "more_than_30" ||
    readAssessmentString(answers, "radialPulse") === "absent" ||
    readAssessmentBoolean(answers, "followsSimpleCommands") === false
  ) {
    return "immediate";
  }

  return readAssessmentString(answers, "respirations")
    ? "delayed"
    : "unknown";
}

function calculateMassTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  const canWalk = readAssessmentBoolean(answers, "canWalk");
  const canWave = readAssessmentBoolean(answers, "canWave");

  if (canWalk === true) {
    return "minimal";
  }

  if (canWalk !== false) {
    return "unknown";
  }

  if (canWave === true) {
    return "delayed";
  }

  if (canWave !== false) {
    return "unknown";
  }

  const lifeSavingInterventionPerformed = readAssessmentBoolean(
    answers,
    "lifeSavingInterventionPerformed",
  );
  const breathing = readAssessmentBoolean(answers, "breathing");
  const likelyToSurvive = readAssessmentBoolean(
    answers,
    "likelyToSurviveGivenResources",
  );

  if (
    lifeSavingInterventionPerformed === true ||
    breathing === false
  ) {
    if (breathing === false) {
      return "expectant";
    }

    if (breathing === true) {
      if (likelyToSurvive === true) {
        return "immediate";
      }

      if (likelyToSurvive === false) {
        return "expectant";
      }
    }

    return "unknown";
  }

  if (lifeSavingInterventionPerformed !== false) {
    return "unknown";
  }

  const stable =
    breathing === true &&
    readAssessmentBoolean(answers, "obeysCommands") === true &&
    readAssessmentBoolean(answers, "breathingNormally") === true &&
    readAssessmentBoolean(answers, "purposefulMovements") === true &&
    readAssessmentBoolean(answers, "majorBleedingControlled") === true &&
    readAssessmentString(answers, "radialPulse") === "present";

  if (!stable) {
    if (likelyToSurvive === true) {
      return "immediate";
    }

    if (likelyToSurvive === false) {
      return "expectant";
    }

    return "unknown";
  }

  if (readAssessmentBoolean(answers, "minorInjuriesOnly") === true) {
    return "minimal";
  }

  if (readAssessmentBoolean(answers, "minorInjuriesOnly") === false) {
    return "delayed";
  }

  return "unknown";
}

function calculateUrgentNonUrgentTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  const urgent = readAssessmentBoolean(answers, "urgent");

  if (urgent === true) {
    return "immediate";
  }

  if (urgent === false) {
    return "minimal";
  }

  return "unknown";
}

function calculateSmartTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (readAssessmentBoolean(answers, "walking") === true) {
    return "minimal";
  }

  const breathing = readAssessmentBoolean(answers, "breathing");

  if (breathing === false) {
    return "expectant";
  }

  if (
    readAssessmentBoolean(
      answers,
      "obeysCommandsOrPurposefulMovement",
    ) === false ||
    readAssessmentBoolean(answers, "hasPeripheralPulse") === false
  ) {
    return "immediate";
  }

  return breathing === true ? "delayed" : "unknown";
}

function calculateEsiFinalTriage(
  answers: Record<string, unknown>,
): string {
  const immediateLifeSaving = readAssessmentBoolean(
    answers,
    "requiresImmediateLifeSavingIntervention",
  );

  /*
   * ESI decision point A:
   * Immediate life-saving intervention required
   */
  if (immediateLifeSaving === true) {
    return "esi_1";
  }

  /*
   * Do not continue until the first question is answered.
   */
  if (immediateLifeSaving === null) {
    return "";
  }

  const highRisk = readAssessmentBoolean(
    answers,
    "highRiskSituation",
  );

  const painScore = readAssessmentNumber(
    answers,
    "painScore",
  );

  /*
   * ESI decision point B:
   * High-risk / should not wait.
   *
   * Severe pain is also treated here as an ESI 2 indicator.
   */
  if (
    highRisk === true ||
    (painScore !== null && painScore >= 7)
  ) {
    return "esi_2";
  }

  /*
   * We need the high-risk question answered before
   * proceeding to resources.
   */
  if (highRisk === null) {
    return "";
  }

  const resourcesNeeded = readAssessmentString(
    answers,
    "resourcesNeeded",
  );

  /*
   * ESI decision point C
   */
  if (resourcesNeeded === "none") {
    return "esi_5";
  }

  if (resourcesNeeded === "one") {
    return "esi_4";
  }

  if (resourcesNeeded === "multiple") {
    const dangerZoneVitals = readAssessmentBoolean(
      answers,
      "dangerZoneVitals",
    );

    if (dangerZoneVitals === true) {
      return "esi_2";
    }

    if (dangerZoneVitals === false) {
      return "esi_3";
    }

    return "";
  }

  return "";
}

function calculateMettsFinalTriage(
  answers: Record<string, unknown>,
): string {
  const airway = readAssessmentString(answers, "airway");
  const stridor = readAssessmentString(answers, "stridor");
  const oxygenSaturation = readAssessmentString(
    answers,
    "oxygenSaturation",
  );
  const oxygenSupport = readAssessmentString(
    answers,
    "oxygenSupport",
  );
  const respirations = readAssessmentString(answers, "respirations");
  const pulseRate = readAssessmentString(answers, "pulseRate");
  const systolicBloodPressure = readAssessmentString(
    answers,
    "systolicBloodPressure",
  );
  const consciousness = readAssessmentString(
    answers,
    "consciousness",
  );
  const ongoingSeizures = readAssessmentString(
    answers,
    "ongoingSeizures",
  );
  const glasgowComaScale = readAssessmentNumber(
    answers,
    "glasgowComaScale",
  );
  const temperature = readAssessmentString(answers, "temperature");
  const restrictedEmergencyCareNeed = readAssessmentBoolean(
    answers,
    "restrictedEmergencyCareNeed",
  );

  if (
    airway === "obstructed" ||
    stridor === "present" ||
    (oxygenSaturation === "less_than_90" &&
      oxygenSupport === "present") ||
    respirations === "more_than_30" ||
    respirations === "less_than_8" ||
    pulseRate === "irregular_more_than_150" ||
    pulseRate === "regular_more_than_130" ||
    systolicBloodPressure === "less_than_90" ||
    consciousness === "unconscious" ||
    ongoingSeizures === "present"
  ) {
    return "red";
  }

  if (
    (oxygenSaturation === "less_than_90" &&
      oxygenSupport === "absent") ||
    respirations === "26_to_29" ||
    pulseRate === "121_to_130" ||
    pulseRate === "less_than_40" ||
    (glasgowComaScale !== null &&
      glasgowComaScale >= 8 &&
      glasgowComaScale <= 12) ||
    temperature === "more_than_41" ||
    temperature === "less_than_35"
  ) {
    return "orange";
  }

  if (
    oxygenSaturation === "90_to_95" ||
    pulseRate === "111_to_120" ||
    pulseRate === "40_to_49" ||
    consciousness === "disoriented" ||
    temperature === "38_6_to_40_9"
  ) {
    return "yellow";
  }

  if (restrictedEmergencyCareNeed === true) {
    return "blue";
  }

  if (
    airway === "unobstructed" &&
    stridor === "absent" &&
    oxygenSaturation === "more_than_95" &&
    oxygenSupport === "absent" &&
    respirations === "8_to_25" &&
    pulseRate === "50_to_110" &&
    systolicBloodPressure === "more_than_90" &&
    consciousness === "alert_conscious" &&
    ongoingSeizures === "absent" &&
    temperature === "35_to_38_5"
  ) {
    return "green";
  }

  return "";
}

function calculateMobileTriageCategory(
  triageSystem: string,
  assessmentAnswers: Record<string, unknown> | undefined,
): TriageCategory {
  if (!assessmentAnswers) {
    return "unknown";
  }

  const { finalTriage: _ignoredFinalTriage, ...algorithmAnswers } =
    assessmentAnswers;

  switch (normalizeTriageSystem(triageSystem)) {
    case "start":
      return calculateStartLikeTriage(algorithmAnswers);
    case "stieve":
      return calculateStieveTriage(algorithmAnswers);
    case "mstart":
      return calculateMstartTriage(algorithmAnswers);
    case "jumpstart":
      return calculateJumpstartTriage(algorithmAnswers);
    case "nato":
      return calculateNatoTriage(algorithmAnswers);
    case "sieve":
    case "sieve_sort":
      return calculateSieveTriage(algorithmAnswers);
    case "care_flight":
      return calculateCareFlightTriage(algorithmAnswers);
    case "salt":
      return calculateSaltTriage(algorithmAnswers);
    case "ptt":
      return calculatePttTriage(algorithmAnswers);
    case "mitt":
    case "mptt":
      return calculateMittTriage(algorithmAnswers);
    case "homebush":
      return calculateHomebushTriage(algorithmAnswers);
    case "sort":
    case "rts":
      return calculateSortTriage(algorithmAnswers);
    case "save":
      return calculateSaveTriage(algorithmAnswers);
    case "meta":
      return calculateMetaTriage(algorithmAnswers);
    case "mass":
      return calculateMassTriage(algorithmAnswers);
    case "urgent_non_urgent":
      return calculateUrgentNonUrgentTriage(algorithmAnswers);
    case "smart":
      return triageColorToCategory(
        typeof assessmentAnswers.finalTriage === "string"
          ? assessmentAnswers.finalTriage
          : undefined,
      );
    case "esi":
    case "ed_triage":
    case "stm":
      return "unknown";
    case "swift":
    case "other":
      return triageColorToCategory(
        typeof assessmentAnswers.finalTriage === "string"
          ? assessmentAnswers.finalTriage
          : undefined,
      );
    case "metts":
      return triageColorToCategory(
        calculateMettsFinalTriage(algorithmAnswers),
      );
    default:
      return "unknown";
  }
}

function calculateNatoTriage(
  answers: Record<string, unknown>,
): TriageCategory {
  if (
    readAssessmentBoolean(answers, "canWalk") === true ||
    readAssessmentBoolean(answers, "minorSelfCare") === true
  ) {
    return "minimal";
  }

  if (
    readAssessmentBoolean(
      answers,
      "lifeSavingSurgeryHighSurvival",
    ) === true
  ) {
    return "immediate";
  }

  if (
    readAssessmentBoolean(answers, "delayedSurgeryPermitted") === true
  ) {
    return "delayed";
  }

  if (
    readAssessmentBoolean(
      answers,
      "lowSurvivalComplexTreatment",
    ) === true
  ) {
    return "expectant";
  }

  return "unknown";
}

function triageCategoryToFinalAnswer(
  category: TriageCategory,
): string {
  switch (category) {
    case "immediate":
      return "red";
    case "delayed":
      return "yellow";
    case "minimal":
      return "green";
    case "expectant":
      return "black";
    default:
      return "";
  }
}

function getCalculatedFinalTriageAnswer(
  triageSystem: string,
  assessmentAnswers: Record<string, unknown> | undefined,
): string {
  if (!assessmentAnswers) {
    return "";
  }

  const normalizedSystem = normalizeTriageSystem(
    triageSystem,
  );

  /*
   * ESI does not use the normal
   * red/yellow/green/black result.
   */
  if (normalizedSystem === "esi") {
    return calculateEsiFinalTriage(
      assessmentAnswers,
    );
  }

  if (normalizedSystem === "metts") {
    return calculateMettsFinalTriage(
      assessmentAnswers,
    );
  }

  return triageCategoryToFinalAnswer(
    calculateMobileTriageCategory(
      triageSystem,
      assessmentAnswers,
    ),
  );
}

function formatTriageSystem(value: string | null | undefined): string {
  switch (value) {
    case "urgent_non_urgent":
      return "Urgent/Non-urgent";
    case "stieve":
      return "STIEVE";
    case "nato":
      return "NATO";
    case "start":
      return "START";
    case "mstart":
      return "mSTART";
    case "jumpstart":
      return "JumpSTART";
    case "sieve":
      return "SIEVE";
    case "save":
      return "SAVE";
    case "sort":
      return "SORT";
    case "meta":
      return "META";
    case "swift":
      return "SwiFT";
    case "sieve_sort":
      return "SIEVE/SORT";
    case "smart":
      return "SMART";
    case "rts":
      return "RTS";
    case "care_flight":
      return "Care Flight";
    case "mass":
      return "MASS";
    case "esi":
      return "ESI";
    case "metts":
      return "METTS";
    case "salt":
      return "SALT";
    case "ptt":
      return "PTT";
    case "mitt":
      return "MITT";
    case "homebush":
      return "Homebush";
    case "mptt":
      return "MPTT";
    case "stm":
      return "STM";
    case "ed_triage":
      return "ED Triage";
    case "other":
      return "Other";
    default:
      return "";
  }
}

function formatTriageStage(value: string | null | undefined): string {
  switch (value) {
    case "facility_arrival":
      return "Tertiary Triage";
    case "reassessment":
      return "Secondary Triage";
    case "on_site":
      return "Primary Triage";
    default:
      return "";
  }
}

function getTriageStageOptionsForRole(
  role: string | null,
  reportingContext: ReportingContext | null,
): TriageStageOption[] {
  const isAdminOverride =
    role !== null &&
    REFERENCE_MANAGER_ROLES.includes(
      role as (typeof REFERENCE_MANAGER_ROLES)[number],
    );

  if (isAdminOverride) {
    return [...TRIAGE_STAGE_OPTIONS];
  }

  if (role === "field_responder") {
    return ["Primary Triage"];
  }

  if (role === "sa_responder") {
    return ["Secondary Triage"];
  }

  if (role === "minor_incident_documenter") {
    return ["Secondary Triage"];
  }


  const roleOptions = role
    ? TRIAGE_STAGE_OPTIONS_BY_ROLE[role]
    : undefined;
  const contextOptions = reportingContext
    ? TRIAGE_STAGE_OPTIONS_BY_REPORTING_CONTEXT[reportingContext]
    : undefined;

  if (roleOptions && contextOptions) {
    const matchedOptions = contextOptions.filter((stage) =>
      roleOptions.includes(stage),
    );

    return matchedOptions.length > 0
      ? [...matchedOptions]
      : [...roleOptions];
  }

  if (roleOptions) {
    return [...roleOptions];
  }

  if (contextOptions) {
    return [...contextOptions];
  }

  return [...TRIAGE_STAGE_OPTIONS];
}

function isFieldResponderCaptureFlow(role: string | null): boolean {
  return role === "field_responder";
}

function isSaResponderCaptureFlow(role: string | null): boolean {
  return role === "sa_responder";
}

function isMinorIncidentDocumenterCaptureFlow(
  role: string | null,
): boolean {
  return role === "minor_incident_documenter";
}

function isHealthcareDocumenterCaptureFlow(role: string | null): boolean {
  return role === "documenter" || role === "medical_personnel";
}

function getTriageSystemOptionsForStage(
  triageStage: string,
): TriageSystemOption[] {
  switch (normalizeTriageStage(triageStage)) {
    case "on_site":
      return [...PRIMARY_TRIAGE_SYSTEM_OPTIONS];
    case "reassessment":
      return [...SECONDARY_TRIAGE_SYSTEM_OPTIONS];
    case "facility_arrival":
      return [...TERTIARY_TRIAGE_SYSTEM_OPTIONS];
    default:
      return [...TRIAGE_SYSTEM_OPTIONS];
  }
}

function normalizeTransportRequired(value: string): TransportRequired {
  const normalized = normalizeEnumValue(value);
  const allowed: TransportRequired[] = ["yes", "no", "unknown"];

  return allowed.includes(normalized as TransportRequired)
    ? (normalized as TransportRequired)
    : "unknown";
}

function normalizeTransportMode(value: string): TransportMode {
  switch (value.trim().toLowerCase()) {
    case "ems":
      return "ems";
    case "private vehicle":
      return "private_vehicle";
    case "independent":
      return "independent";
    case "walk-in":
    case "walk in":
      return "walk_in";
    case "other":
      return "other";
    case "unknown":
    default:
      return "unknown";
  }
}

function normalizeEmsUnitType(value: string): EmsUnitType {
  switch (value.trim().toLowerCase()) {
    case "bls":
      return "bls";
    case "als":
      return "als";
    case "other":
      return "other";
    case "unknown":
    default:
      return "unknown";
  }
}

function normalizeTreatmentStrategy(
  value: string,
): TreatmentStrategy {
  switch (value.trim().toLowerCase()) {
    case "no (scoop and run)":
    case "no (scoop and run/load and go)":
    case "scoop and run":
    case "scoop and run/load and go":
    case "load and go":
      return "scoop_and_run";
    case "no (scooter)":
    case "scooter":
      return "scooter";
    case "yes (stay and play)":
    case "stay and play":
      return "stay_and_play";
    case "partly (play and run)":
    case "play and run":
      return "scooter";
    case "unknown":
    default:
      return "unknown";
  }
}

function normalizeTransferredOut(
  value: string,
): boolean | null {
  switch (value.trim().toLowerCase()) {
    case "yes":
      return true;
    case "no":
      return false;
    case "unknown":
    default:
      return null;
  }
}

function normalizeYesNoUnknown(value: string): boolean | null {
  return normalizeTransferredOut(value);
}

function normalizeDeathStage(value: string): DeathStage | null {
  switch (value.trim().toLowerCase()) {
    case "impact":
      return "impact";
    case "pre-hospital":
    case "prehospital":
      return "prehospital";
    case "in-hospital":
    case "in hospital":
      return "in_hospital";
    default:
      return null;
  }
}

function normalizeFinalDisposition(
  value: string,
): FinalDisposition | null {
  const normalized = normalizeEnumValue(value);
  const allowed: FinalDisposition[] = [
    "alive",
    "deceased",
    "transferred",
    "discharged",
    "unknown",
  ];

  return allowed.includes(normalized as FinalDisposition)
    ? (normalized as FinalDisposition)
    : null;
}

function formatTransportRequired(
  value: string | null | undefined,
): string {
  switch (value) {
    case "yes":
      return "Yes";
    case "no":
      return "No";
    case "unknown":
      return "Unknown";
    default:
      return "";
  }
}

function formatTransportMode(value: string | null | undefined): string {
  switch (value) {
    case "ems":
      return "EMS";
    case "private_vehicle":
      return "Private Vehicle";
    case "independent":
      return "Independent";
    case "walk_in":
      return "Walk-in";
    case "other":
      return "Other";
    case "unknown":
      return "Unknown";
    default:
      return "";
  }
}

function formatEmsUnitType(value: string | null | undefined): string {
  switch (value) {
    case "bls":
      return "BLS";
    case "als":
      return "ALS";
    case "other":
      return "Other";
    case "unknown":
      return "Unknown";
    default:
      return "";
  }
}

function formatTreatmentStrategy(
  value: string | null | undefined,
): string {
  switch (value) {
    case "scoop_and_run":
      return "Scoop and Run/Load and Go";
    case "scooter":
      return "Scooter";
    case "stay_and_play":
      return "Stay and Play";
    case "unknown":
      return "Unknown";
    default:
      return "";
  }
}

function parseOptionalInteger(value: string): number | undefined {
  const trimmed = value.trim();

  if (!trimmed) {
    return undefined;
  }

  const parsed = Number.parseInt(trimmed, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function parseOptionalNumber(value: string): number | undefined {
  const trimmed = value.trim();

  if (!trimmed) {
    return undefined;
  }

  const parsed = Number.parseFloat(trimmed);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function normalizeDate(value: string): string | undefined {
  const trimmed = value.trim();

  if (!trimmed) {
    return undefined;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);

  if (!match) {
    return trimmed;
  }

  const [, month, day, year] = match;

  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function formatDateForInput(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();

  return `${month}/${day}/${year}`;
}

function formatTodayForInput(): string {
  return formatDateForInput(new Date());
}

function formatDateTimeForInput(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  const hour24 = date.getHours();
  const hour12 = hour24 % 12 || 12;
  const hour = String(hour12).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const period = hour24 >= 12 ? "PM" : "AM";

  return `${month}/${day}/${year} ${hour}:${minute} ${period}`;
}

function parseDateTimeInput(value: string): string | undefined {
  const trimmed = value.trim();

  if (!trimmed) {
    return undefined;
  }

  const isoDate = new Date(trimmed);

  if (!Number.isNaN(isoDate.getTime())) {
    return isoDate.toISOString();
  }

  const match =
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?:\s*([AaPp][Mm]))?$/.exec(
      trimmed,
    );

  if (!match) {
    return trimmed;
  }

  const [, month, day, year, hour, minute, period] = match;
  let normalizedHour = Number(hour);

  if (period) {
    const upperPeriod = period.toUpperCase();

    if (normalizedHour < 1 || normalizedHour > 12) {
      return trimmed;
    }

    if (upperPeriod === "AM") {
      normalizedHour = normalizedHour === 12 ? 0 : normalizedHour;
    } else {
      normalizedHour = normalizedHour === 12 ? 12 : normalizedHour + 12;
    }
  }

  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    normalizedHour,
    Number(minute),
  );

  return Number.isNaN(date.getTime()) ? trimmed : date.toISOString();
}

function getValidDateTimeInput(value: string): Date | null {
  const parsed = parseDateTimeInput(value);

  if (!parsed) {
    return null;
  }

  const date = new Date(parsed);

  return Number.isNaN(date.getTime()) ? null : date;
}

function formatResponderSafetyStatusForForm(
  value: string | null | undefined,
): string {
  if (value === "yes") {
    return "Yes";
  }

  if (value === "no") {
    return "No";
  }

  return "";
}

function normalizeResponderSafetyStatusForApi(value: string): "yes" | "no" {
  return value.toLowerCase() === "yes" ? "yes" : "no";
}

function getTriageFormSignature(form: FormState): string {
  if (!form.triageSystem.trim()) {
    return "";
  }

  return JSON.stringify({
    system: normalizeTriageSystem(form.triageSystem),
    stage: normalizeTriageStage(form.triageStage),
    time: parseDateTimeInput(form.triageTime) ?? "",
    location: form.triageLocation.trim(),
    notes: form.triageNotes.trim(),
    assessmentAnswers: buildTriageAssessmentAnswers(form) ?? {},
  });
}

function getAppendixQuestionsForSystem(
  system: string,
): AppendixQuestion[] {
  const normalizedSystem = normalizeTriageSystem(system);
  const appendixKey =
    normalizedSystem === "sieve_sort" ? "sieve" : normalizedSystem;

  return APPENDIX_TRIAGE_FIELDS[appendixKey] ?? [];
}

function coerceAppendixAnswer(
  key: string,
  value: string,
): string | number | boolean {
  if (
    key === "gcsEye" ||
    key === "gcsVerbal" ||
    key === "gcsMotor" ||
    key === "pttRespiratoryRate" ||
    key === "pttPulseRate" ||
    key === "painScore" ||
    key === "glasgowComaScale"
  ) {
    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : value;
  }

  if (value === "yes") {
    return true;
  }

  if (value === "no") {
    return false;
  }

  if (key === "palpableRadialPulse") {
    return value;
  }

  if (key === "breathingWithOpenAirway") {
    return value === "present";
  }

  return value;
}

function buildTriageAssessmentAnswers(
  form: FormState,
): Record<string, unknown> | undefined {
  // Assisted:
  // use the existing automatic calculation.
  if (form.triageAssistanceMode === "assisted") {
    if (isManualOnlyTriageSystem(form.triageSystem)) {
      const finalTriage =
        form.triageAssessmentAnswers.finalTriage;

      return {
        ...(finalTriage ? { finalTriage } : {}),
        triageAssistanceMode: "assisted",
      };
    }

    const answers =
      buildTriageAssessmentAnswersFromRaw(
        form.triageSystem,
        form.triageAssessmentAnswers,
      );

    if (!answers) {
      return {
        triageAssistanceMode: "assisted",
      };
    }

    return {
      ...answers,
      triageAssistanceMode: "assisted",
    };
  }

  // Unassisted:
  // preserve the responder's answers and
  // manually selected Final Triage.
  const questions =
    getAppendixQuestionsForSystem(
      form.triageSystem,
    );

  if (questions.length === 0) {
    return {
      triageAssistanceMode: "unassisted",
    };
  }

  const answers =
    questions.reduce<Record<string, unknown>>(
      (currentAnswers, question) => {
        const answer =
          form.triageAssessmentAnswers[
            question.key
          ];

        if (answer) {
          currentAnswers[question.key] =
            coerceAppendixAnswer(
              question.key,
              answer,
            );
        }

        return currentAnswers;
      },
      {},
    );

  if (Object.keys(answers).length === 0) {
    return {
      triageAssistanceMode: "unassisted",
    };
  }

  return {
    ...answers,
    triageAssistanceMode: "unassisted",
  };
}

function buildTriageAssessmentAnswersFromRaw(
  triageSystem: string,
  rawAnswers: Record<string, string>,
): Record<string, unknown> | undefined {
  const questions = getAppendixQuestionsForSystem(triageSystem);

  if (questions.length === 0) {
    return undefined;
  }

  const answers = questions.reduce<Record<string, unknown>>(
    (currentAnswers, question) => {
      if (question.key === "finalTriage") {
        return currentAnswers;
      }

      const answer = rawAnswers[question.key];

      if (answer) {
        currentAnswers[question.key] = coerceAppendixAnswer(
          question.key,
          answer,
        );
      }

      return currentAnswers;
    },
    {},
  );

  if (Object.keys(answers).length === 0) {
    return undefined;
  }

  const calculatedFinalTriage = getCalculatedFinalTriageAnswer(
    triageSystem,
    answers,
  );

  if (calculatedFinalTriage) {
    answers.finalTriage = calculatedFinalTriage;
  }

  return answers;
}

function syncCalculatedFinalTriageAnswer(
  triageSystem: string,
  rawAnswers: Record<string, string>,
): Record<string, string> {
  const nextAnswers = { ...rawAnswers };
  delete nextAnswers.finalTriage;

  const calculatedAnswers = buildTriageAssessmentAnswersFromRaw(
    triageSystem,
    nextAnswers,
  );
  const calculatedFinalTriage =
    typeof calculatedAnswers?.finalTriage === "string"
      ? calculatedAnswers.finalTriage
      : "";

  if (calculatedFinalTriage) {
    nextAnswers.finalTriage = calculatedFinalTriage;
  }

  return nextAnswers;
}

function getTransportFormSignature(form: FormState): string {
  if (!form.transportRequired.trim() && !form.patientFor.trim()) {
    return "";
  }

  return JSON.stringify({
    required: normalizeTransportRequired(form.transportRequired),
    patientFor: form.patientFor.trim(),
    conditionBeforeRelease: form.conditionBeforeRelease.trim(),
    releaseMedicalContact: form.releaseMedicalContact.trim(),
    conditionBeforeTransfer: form.conditionBeforeTransfer.trim(),
    transferMedicalContact: form.transferMedicalContact.trim(),
    transferPrecaution: form.transferPrecaution.trim(),
    receivingFacilityText: form.receivingFacilityText.trim(),
    usedEmsVehicle: form.usedEmsVehicle.trim(),
    emsVehicleType: form.emsVehicleType.trim(),
    vehicleMakeModelPlate: form.vehicleMakeModelPlate.trim(),
    patientReceivedByPhysician:
      form.patientReceivedByPhysician.trim(),
    patientReceivedByNurse: form.patientReceivedByNurse.trim(),
    releaseLiabilityAccepted:
      form.releaseLiabilityAccepted.trim(),
    mode: normalizeTransportMode(form.transportMode),
    emsUnitType: normalizeEmsUnitType(form.emsUnitType),
    arrivedScene: parseDateTimeInput(form.arrivedSceneTime) ?? "",
    departed: parseDateTimeInput(form.departedSceneTime) ?? "",
    arrived: parseDateTimeInput(form.arrivedFacilityTime) ?? "",
    receivingFacilityId: form.healthcareFacilityId.trim(),
    notes: form.transportNotes.trim(),
  });
}

function getTreatmentFormSignature(form: FormState): string {
  return JSON.stringify({
    strategy: normalizeTreatmentStrategy(form.treatmentStrategy),
    disasterPlanActivationTime:
      parseDateTimeInput(form.disasterPlanActivationTime) ?? "",
    dispositionUponHospitalArrival:
      form.dispositionUponHospitalArrival.trim(),
    resuscitationRoomUsed: normalizeYesNoUnknown(
      form.resuscitationRoomUsed,
    ),
    surgicalInterventionRequired: normalizeYesNoUnknown(
      form.surgicalInterventionRequired,
    ),
    operatingRoomUsed: normalizeYesNoUnknown(form.operatingRoomUsed),
    numberOfOperatingRooms:
      parseOptionalInteger(form.numberOfOperatingRooms) ?? "",
    admittedToUnit: form.admittedToUnit.trim(),
    otherAdmittedUnit: form.otherAdmittedUnit.trim(),
    unitAdmissionTime:
      parseDateTimeInput(form.unitAdmissionTime) ?? "",
    currentlyAdmittedInIcu: normalizeYesNoUnknown(
      form.currentlyAdmittedInIcu,
    ),
    transferredToWard: normalizeYesNoUnknown(form.transferredToWard),
    inActiveCare: normalizeYesNoUnknown(form.inActiveCare),
    treatmentAreaName: form.treatmentAreaName.trim(),
    stabilizationStarted:
      parseDateTimeInput(form.stabilizationStartedTime) ?? "",
    stabilized: parseDateTimeInput(form.stabilizedTime) ?? "",
    notes: form.treatmentNotes.trim(),
    transferredOut:
      normalizeTransferredOut(form.transferredOutOfHospital),
    soughtEdCare: normalizeYesNoUnknown(form.soughtEdCare),
    admittedAfterEd: normalizeYesNoUnknown(form.admittedAfterEd),
    dischargedAfterEd: normalizeYesNoUnknown(form.dischargedAfterEd),
    edAdmissionTime: parseDateTimeInput(form.edAdmissionTime) ?? "",
    edTransferOutTime:
      parseDateTimeInput(form.edTransferOutTime) ?? "",
    edResuscitationTime:
      parseDateTimeInput(form.edResuscitationTime) ?? "",
    hospitalAdmissionTime:
      parseDateTimeInput(form.hospitalAdmissionTime) ?? "",
    hospitalDischargeTime:
      parseDateTimeInput(form.hospitalDischargeTime) ?? "",
    surgicalInterventionStart:
      parseDateTimeInput(form.surgicalInterventionStartTime) ?? "",
    surgicalInterventionEnd:
      parseDateTimeInput(form.surgicalInterventionEndTime) ?? "",
    operatingRoomTime: parseDateTimeInput(form.operatingRoomTime) ?? "",
    xrayRequired: normalizeYesNoUnknown(form.xrayRequired),
    xrayTime: parseDateTimeInput(form.xrayTime) ?? "",
    ultrasoundRequired: normalizeYesNoUnknown(form.ultrasoundRequired),
    ultrasoundTime: parseDateTimeInput(form.ultrasoundTime) ?? "",
    ctRequired: normalizeYesNoUnknown(form.ctRequired),
    ctTime: parseDateTimeInput(form.ctTime) ?? "",
    icuAdmissionTime: parseDateTimeInput(form.icuAdmissionTime) ?? "",
    icuTransferOutTime:
      parseDateTimeInput(form.icuTransferOutTime) ?? "",
    mechanicalVentilationRequired: normalizeYesNoUnknown(
      form.mechanicalVentilationRequired,
    ),
    ventilationStartTime:
      parseDateTimeInput(form.ventilationStartTime) ?? "",
    ventilationEndTime: parseDateTimeInput(form.ventilationEndTime) ?? "",
    alternativeIcuUsed: normalizeYesNoUnknown(form.alternativeIcuUsed),
    died: normalizeYesNoUnknown(form.died),
    deathStage: normalizeDeathStage(form.deathStage),
    deathTime: parseDateTimeInput(form.deathTime) ?? "",
    reachedHospital: normalizeYesNoUnknown(form.reachedHospital),
    medicalContactBeforeDeath: normalizeYesNoUnknown(
      form.medicalContactBeforeDeath,
    ),
    finalDisposition: normalizeFinalDisposition(form.finalDisposition),
  });
}

function getFacilityEncounterFormSignature(form: FormState): string {
  return JSON.stringify({
    facilityId: form.healthcareFacilityId.trim(),
    arrivedAt: parseDateTimeInput(form.arrivedFacilityTime) ?? "",
    preTransportTriageCategory: form.preTransportTriageCategory.trim(),
    transferredOut: normalizeTransferredOut(form.transferredOutOfHospital),
    soughtEdCare: normalizeYesNoUnknown(form.soughtEdCare),
    admittedAfterEd: normalizeYesNoUnknown(form.admittedAfterEd),
    dischargedAfterEd: normalizeYesNoUnknown(form.dischargedAfterEd),
    edAdmissionTime: parseDateTimeInput(form.edAdmissionTime) ?? "",
    edTransferOutTime: parseDateTimeInput(form.edTransferOutTime) ?? "",
    edResuscitationTime:
      parseDateTimeInput(form.edResuscitationTime) ?? "",
    resuscitationRoomUsed: normalizeYesNoUnknown(
      form.resuscitationRoomUsed,
    ),
    surgicalInterventionRequired: normalizeYesNoUnknown(
      form.surgicalInterventionRequired,
    ),
    surgicalInterventionStartTime:
      parseDateTimeInput(form.surgicalInterventionStartTime) ?? "",
    surgicalInterventionEndTime:
      parseDateTimeInput(form.surgicalInterventionEndTime) ?? "",
    operatingRoomUsed: normalizeYesNoUnknown(form.operatingRoomUsed),
    operatingRoomTime: parseDateTimeInput(form.operatingRoomTime) ?? "",
    xrayRequired: normalizeYesNoUnknown(form.xrayRequired),
    xrayTime: parseDateTimeInput(form.xrayTime) ?? "",
    ultrasoundRequired: normalizeYesNoUnknown(form.ultrasoundRequired),
    ultrasoundTime: parseDateTimeInput(form.ultrasoundTime) ?? "",
    ctRequired: normalizeYesNoUnknown(form.ctRequired),
    ctTime: parseDateTimeInput(form.ctTime) ?? "",
    admittedToUnit: form.admittedToUnit.trim(),
    dispositionUponHospitalArrival:
      form.dispositionUponHospitalArrival.trim(),
    inActiveCare: normalizeYesNoUnknown(form.inActiveCare),
    unitAdmissionTime: parseDateTimeInput(form.unitAdmissionTime) ?? "",
    currentlyAdmittedInIcu: normalizeYesNoUnknown(
      form.currentlyAdmittedInIcu,
    ),
    transferredToWard: normalizeYesNoUnknown(form.transferredToWard),
    hospitalAdmissionTime:
      parseDateTimeInput(form.hospitalAdmissionTime) ?? "",
    hospitalDischargeTime:
      parseDateTimeInput(form.hospitalDischargeTime) ?? "",
    mechanicalVentilationRequired: normalizeYesNoUnknown(
      form.mechanicalVentilationRequired,
    ),
    ventilationStartTime:
      parseDateTimeInput(form.ventilationStartTime) ?? "",
    ventilationEndTime:
      parseDateTimeInput(form.ventilationEndTime) ?? "",
    alternativeIcuUsed: normalizeYesNoUnknown(form.alternativeIcuUsed),
  });
}

function parseDateInput(value: string): Date {
  const normalized = normalizeDate(value);

  if (!normalized) {
    return new Date();
  }

  const date = new Date(`${normalized}T00:00:00`);

  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function getValidDateInput(value: string): Date | null {
  const trimmed = value.trim();

  if (!trimmed) {
    return null;
  }

  const normalized = normalizeDate(trimmed);

  if (!normalized || !/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return null;
  }

  const date = new Date(`${normalized}T00:00:00`);

  return Number.isNaN(date.getTime()) ? null : date;
}

function isInRange(
  value: string,
  min: number,
  max: number,
): boolean {
  const parsed = parseOptionalNumber(value);

  return parsed === undefined || (parsed >= min && parsed <= max);
}

function formatCasualtyIdDate(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);

  return `${month}${day}${year}`;
}

function normalizeCasualtyUserCode(userCode: string): string {
  return userCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || "USR";
}

function formatCasualtySequence(sequence: number): string {
  return String(Math.max(1, sequence)).padStart(3, "0");
}

function generateCasualtyIdNumber(
  userCode: string,
  sequence: number,
  date = new Date(),
): string {
  return `CAS:${formatCasualtyIdDate(date)}:${normalizeCasualtyUserCode(
    userCode,
  )}${formatCasualtySequence(sequence)}`;
}

function generateVictimCode(
  userCode: string,
  sequence: number,
): string {
  return `${normalizeCasualtyUserCode(userCode)}${Math.max(
    1,
    sequence,
  )}`;
}

function isGeneratedCasualtyIdNumber(
  idNumber: string | null | undefined,
): boolean {
  return (
    !idNumber ||
    /^CAS:\d{6}:[A-Z0-9]+?\d{3,}$/i.test(idNumber) ||
    /^CAS-\d{8}-/i.test(idNumber) ||
    /^CAS-SYNC-/i.test(idNumber)
  );
}

function buildUnitCode(
  municipality?: string | null,
  barangay?: string | null,
): string {
  const source = [municipality, barangay]
    .filter(
      (value): value is string =>
        typeof value === "string" && value.trim().length > 0,
    )
    .join(" ");
  const normalized = source
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 8);

  return normalized || "UNIT";
}

function generateCasualtyUnitIdNumber(
  municipality?: string | null,
  barangay?: string | null,
): string {
  const unitCode = buildUnitCode(municipality, barangay);
  const sequence = String(Math.floor(Math.random() * 999) + 1).padStart(
    3,
    "0",
  );

  return `CAS-${unitCode}-${sequence}`;
}

function generateUuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
    /[xy]/g,
    (character) => {
      const random = Math.floor(Math.random() * 16);
      const value =
        character === "x" ? random : (random & 0x3) | 0x8;

      return value.toString(16);
    },
  );
}

function getIncidentCacheKey(userId: string): string {
  return `${incidentCacheKey}.${userId}`;
}

async function cacheIncidents(
  userId: string,
  incidents: Incident[],
): Promise<void> {
  await AsyncStorage.setItem(
    getIncidentCacheKey(userId),
    JSON.stringify({
      cachedAt: new Date().toISOString(),
      incidents,
    }),
  );
}

async function readCachedIncidents(
  userId: string,
): Promise<Incident[]> {
  const stored = await AsyncStorage.getItem(
    getIncidentCacheKey(userId),
  );

  if (!stored) {
    return [];
  }

  try {
    const parsed = JSON.parse(stored) as {
      incidents?: Incident[];
    };

    return Array.isArray(parsed.incidents)
      ? parsed.incidents.filter(
          (incident): incident is Incident =>
            Boolean(incident?.id && incident?.incident_name),
        )
      : [];
  } catch {
    return [];
  }
}

function mapRecordToForm(
  record: CasualtyRecord,
  latestTriage?: CasualtyTriageHistoryItem,
  latestTransport?: CasualtyTransportHistoryItem,
): FormState {
  const normalizedTriageSystem = normalizeTriageSystem(
    latestTriage?.triage_system ?? "",
  );
  const assessmentAnswers = Object.fromEntries(
    Object.entries(latestTriage?.assessment_answers ?? {})
      .filter(([key]) => key !== "triageAssistanceMode")
      .map(([key, value]) => [
        normalizedTriageSystem === "sieve" && key === "heartRate"
          ? "pulseRate"
          : key,
        typeof value === "boolean" ? (value ? "yes" : "no") : String(value),
      ]),
  );
  const savedTransportNotes = valueOrEmpty(latestTransport?.notes);
  const savedReceivingFacility =
    latestTransport?.receiving_facility?.facility_name ??
    extractLatestTransportSectionValue(
      savedTransportNotes,
      "Receiving facility",
    );

  return {
    responderSafetyStatus: "",
    responderArrivalTime: "",
    responderArrivalTimeLocked: false,
    ppeUseTime: "",
    victimCodeMarked: "",

    witnessPresent: "",
    witnessOther: "",
    witnessResponse: "",
    cprType: "",

    victimCode: "",
    userCode: "",
    patientIdentified:
      record.casualty.identification_status === "unidentified"
        ? "No"
        : record.casualty.first_name || record.casualty.last_name
          ? "Yes"
          : "",
    idNumber: valueOrEmpty(record.casualty.id_number),
    age: valueOrEmpty(record.casualty.estimated_age),
    firstName: valueOrEmpty(record.casualty.first_name),
    middleName: valueOrEmpty(record.casualty.middle_name),
    lastName: valueOrEmpty(record.casualty.last_name),
    sex: valueOrEmpty(record.casualty.sex),
    dateOfBirth: valueOrEmpty(record.casualty.date_of_birth),
    newborn: "",
    pregnant: "",
    religion: "",
    contactNumber: valueOrEmpty(record.casualty.contact_number),

    houseStreet: valueOrEmpty(record.casualty.house_street),
    barangay: valueOrEmpty(record.casualty.barangay),
    municipality: valueOrEmpty(record.casualty.municipality),
    province: valueOrEmpty(record.casualty.province),
    region: valueOrEmpty(record.casualty.region),

    incidentId: record.incident.id,
    incidentName: record.incident.incident_name,
    currentLocation: valueOrEmpty(record.current_location),
    evacuationCenterId: valueOrEmpty(record.evacuation_center_id),
    evacuationCenter: valueOrEmpty(
      record.evacuation_center
        ? formatEvacuationCenterLabel(record.evacuation_center)
        : record.evacuation_center_id,
    ),
    latitude: valueOrEmpty(record.latitude),
    longitude: valueOrEmpty(record.longitude),

    triageSystem: formatTriageSystem(latestTriage?.triage_system),
    triageCategory: titleCase(latestTriage?.triage_category),
    triageStage: formatTriageStage(latestTriage?.triage_stage),
    triageTime: latestTriage?.triaged_at
      ? formatDateTimeForInput(new Date(latestTriage.triaged_at))
      : "",
    triageLocation: valueOrEmpty(latestTriage?.location),
    triageNotes: valueOrEmpty(latestTriage?.notes),
    triageSystemOther: "",

    triageAssessmentAnswers: assessmentAnswers,

    triageAssistanceMode:
      record.incident.triage_mode === "unassisted" ||
      latestTriage?.assessment_answers?.triageAssistanceMode === "unassisted"
        ? "unassisted"
        : "assisted",

    triageAssistanceLocked: true,

    transportRequired: formatTransportRequired(
      latestTransport?.transport_required,
    ),
    patientFor:
      latestTransport?.transport_required === "yes"
        ? "Referral or Transfer to Health Facility"
        : latestTransport?.transport_required === "no"
          ? "Release"
          : "",
    conditionBeforeRelease: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Condition before release",
    ),
    releaseMedicalContact: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Medical contact if dead",
    ),
    conditionBeforeTransfer: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Condition before transfer",
    ),
    transferMedicalContact: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Medical contact if dead before transfer",
    ),
    usedEmsVehicle: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Used EMS vehicle",
    ),
    emsVehicleType: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Type of EMS vehicle",
    ),
    transferPrecaution: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Precaution",
    ),
    receivingFacilityText: savedReceivingFacility,
    vehicleMakeModelPlate: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Vehicle make/model/plate",
    ),
    patientReceivedByPhysician: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Patient received by physician",
    ),
    patientReceivedByNurse: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Patient received by nurse",
    ),
    releaseLiabilityAccepted: extractLatestTransportSectionValue(
      savedTransportNotes,
      "Release of liability accepted",
    ),
    transportMode: formatTransportMode(latestTransport?.transport_mode),
    emsUnitType: formatEmsUnitType(latestTransport?.ems_unit_type),
    arrivedSceneTime: latestTransport?.arrived_scene_at
      ? formatDateTimeForInput(new Date(latestTransport.arrived_scene_at))
      : "",
    departedSceneTime: latestTransport?.departed_scene_at
      ? formatDateTimeForInput(
          new Date(latestTransport.departed_scene_at),
        )
      : "",
    arrivedFacilityTime: latestTransport?.arrived_facility_at
      ? formatDateTimeForInput(
          new Date(latestTransport.arrived_facility_at),
        )
      : "",
    preTransportTriageCategory: valueOrEmpty(
      record.latest_facility_encounter?.pre_transport_triage_category,
    ),
    transportNotes: extractRecordBaseText(savedTransportNotes),

    treatmentStrategy: "",
    fillPatientCareReport: "",
    disasterPlanActivationTime: "",
    dispositionUponHospitalArrival: "",
    resuscitationRoomUsed: "",
    surgicalInterventionRequired: "",
    operatingRoomUsed: "",
    numberOfOperatingRooms: "",
    admittedToUnit: "",
    otherAdmittedUnit: "",
    unitAdmissionTime: "",
    currentlyAdmittedInIcu: "",
    transferredToWard: "",
    inActiveCare: "",
    treatmentAreaName: "",
    stabilizationStartedTime: "",
    stabilizedTime: "",
    treatmentNotes: "",
    transferredOutOfHospital: "",
    soughtEdCare: "",
    admittedAfterEd: "",
    dischargedAfterEd: "",
    edAdmissionTime: "",
    edTransferOutTime: "",
    edResuscitationTime: "",
    hospitalAdmissionTime: "",
    hospitalDischargeTime: "",
    surgicalInterventionStartTime: "",
    surgicalInterventionEndTime: "",
    operatingRoomTime: "",
    xrayRequired: "",
    xrayTime: "",
    ultrasoundRequired: "",
    ultrasoundTime: "",
    ctRequired: "",
    ctTime: "",
    icuAdmissionTime: "",
    icuTransferOutTime: "",
    mechanicalVentilationRequired: "",
    ventilationStartTime: "",
    ventilationEndTime: "",
    alternativeIcuUsed: "",
    died: record.current_status === "deceased" ? "Yes" : "Unknown",
    deathStage: "",
    deathTime: "",
    reachedHospital: "Unknown",
    medicalContactBeforeDeath: "Unknown",
    finalDisposition:
      record.current_status === "deceased" ? "Deceased" : "Unknown",

    casualtyStatus: titleCase(record.current_status),
    severity: titleCase(record.severity),
    healthcareFacilityId: valueOrEmpty(
      latestTransport?.receiving_facility_id ??
        record.healthcare_facility_id,
    ),
    healthcareFacility: valueOrEmpty(
      latestTransport?.receiving_facility
        ? formatHealthcareFacilityLabel(
            latestTransport.receiving_facility,
          )
        : record.healthcare_facility
          ? formatHealthcareFacilityLabel(record.healthcare_facility)
          : record.healthcare_facility_id,
    ),
    hospitalName: valueOrEmpty(record.hospital_name),
    visibleInjury: valueOrEmpty(record.visible_injury),
    medicalCondition: valueOrEmpty(record.medical_condition),
    assistanceNeeded: valueOrEmpty(record.assistance_needed),
    assistanceProvided: valueOrEmpty(record.assistance_provided),

    remarks: valueOrEmpty(record.remarks),
  };
}

type FieldProps = {
  label: string;
  value: string;
  placeholder: string;
  onChangeText: (value: string) => void;
  keyboardType?: "default" | "numeric" | "phone-pad";
  multiline?: boolean;
  editable?: boolean;
};

function FormField({
  label,
  value,
  placeholder,
  onChangeText,
  keyboardType = "default",
  multiline = false,
  editable = true,
}: FieldProps) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>{label}</Text>

      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        keyboardType={keyboardType}
        multiline={multiline}
        editable={editable}
        textAlignVertical={multiline ? "top" : "center"}
        style={[
          styles.input,
          !editable && styles.inputDisabled,
          multiline && styles.multilineInput,
        ]}
      />
    </View>
  );
}

function appendSectionNote(
  baseValue: string,
  title: string,
  rows: Array<[string, string | undefined]>,
): string {
  const filledRows = rows.filter(
    ([, value]) => typeof value === "string" && value.trim().length > 0,
  );

  if (filledRows.length === 0) {
    return baseValue;
  }

  const section = [
    `[${title}]`,
    ...filledRows.map(([label, value]) => `${label}: ${value?.trim()}`),
  ].join("\n");

  return [baseValue.trim(), section].filter(Boolean).join("\n\n");
}

function buildSaResponderRemarks(
  form: FormState,
  responderLabel = AMP_RESPONDER_FULL_LABEL,
): string {
  return appendSectionNote(
    buildResponderSafetyRemarks(form),
    `${responderLabel} Details`,
    [
    ["Victim code", form.victimCode],
    ["Patient identified", form.patientIdentified],
    ["Witness present", form.witnessPresent],
    ["Witness other", form.witnessOther],
    ["Witness response", form.witnessResponse],
    ["CPR type", form.cprType],
    ["Newborn", form.newborn],
    ["Pregnant", form.pregnant],
    ["Religion", form.religion],
  ]);
}

function buildResponderSafetyRemarks(form: FormState): string {
  return appendSectionNote(form.remarks, "Responder Safety", [
    ["Are you safe", form.responderSafetyStatus],
    ["Time of PPE Use", form.ppeUseTime],
  ]);
}

function buildFieldResponderTriageNotes(form: FormState): string {
  return appendSectionNote(form.triageNotes, "Field Responder Codes", [
    ["Victim code", form.victimCode],
    ["User code", form.userCode],
  ]);
}

function buildSaResponderTreatmentNotes(form: FormState): string {
  return appendSectionNote(form.treatmentNotes, "Patient Care Report", [
    ["Patient Care Report (PCR) photo attached", form.fillPatientCareReport],
    ["Stabilized time", form.stabilizedTime],
  ]);
}

function buildSaResponderTransportNotes(
  form: FormState,
  responderLabel = AMP_RESPONDER_FULL_LABEL,
): string {
  const releaseText =
    form.patientFor === "Release" &&
    form.releaseLiabilityAccepted === "Yes"
      ? RELEASE_OF_LIABILITY_TEXT
      : "";

  return appendSectionNote(
    form.transportNotes,
    `${responderLabel} Transport / Release`,
    [
    ["Patient for", form.patientFor],
    ["Condition before release", form.conditionBeforeRelease],
    ["Medical contact if dead", form.releaseMedicalContact],
    ["Condition before transfer", form.conditionBeforeTransfer],
    ["Medical contact if dead before transfer", form.transferMedicalContact],
    ["Precaution", form.transferPrecaution],
    ["Receiving facility", form.receivingFacilityText],
    ["Used EMS vehicle", form.usedEmsVehicle],
    ["Type of EMS vehicle", form.emsVehicleType],
    ["Vehicle make/model/plate", form.vehicleMakeModelPlate],
    ["Patient received by physician", form.patientReceivedByPhysician],
    ["Patient received by nurse", form.patientReceivedByNurse],
    ["Release of liability accepted", form.releaseLiabilityAccepted],
    ["Release of liability text", releaseText],
  ]);
}

function buildHealthcareDocumenterRemarks(form: FormState): string {
  return appendSectionNote(form.remarks, "Healthcare Facility Documenter", [
    ["Disaster plan activation time", form.disasterPlanActivationTime],
    ["Disposition upon hospital arrival", form.dispositionUponHospitalArrival],
    ["Other triage system", form.triageSystemOther],
  ]);
}

function buildHealthcareDocumenterTriageNotes(form: FormState): string {
  return appendSectionNote(form.triageNotes, "Healthcare Facility Triage", [
    ["Other triage system", form.triageSystemOther],
  ]);
}

function buildHealthcareDocumenterTreatmentDetails(
  form: FormState,
): Record<string, unknown> {
  const disasterPlanActivationTime =
    parseDateTimeInput(form.disasterPlanActivationTime) ??
    (form.disasterPlanActivationTime.trim() || null);

  return {
    disasterPlanActivationTime,
    dispositionUponHospitalArrival:
      form.dispositionUponHospitalArrival || null,
    resuscitationRoomUsed: normalizeYesNoUnknown(
      form.resuscitationRoomUsed,
    ),
    surgicalInterventionRequired: normalizeYesNoUnknown(
      form.surgicalInterventionRequired,
    ),
    operatingRoomUsed: normalizeYesNoUnknown(form.operatingRoomUsed),
    numberOfOperatingRooms:
      parseOptionalInteger(form.numberOfOperatingRooms) ?? null,
    admittedToUnit: form.admittedToUnit || null,

    otherAdmittedUnit:
      form.admittedToUnit === "Other Unit"
        ? form.otherAdmittedUnit.trim() || null
        : null,

    unitAdmissionTime:
      form.admittedToUnit === "Ward" ||
      form.admittedToUnit === "Other Unit"
        ? parseDateTimeInput(form.unitAdmissionTime) ??
          (form.unitAdmissionTime.trim() || null)
        : null,

    currentlyAdmittedInIcu: normalizeYesNoUnknown(
      form.currentlyAdmittedInIcu,
    ),
    transferredToWard: normalizeYesNoUnknown(form.transferredToWard),
    inActiveCare: normalizeYesNoUnknown(form.inActiveCare),
  };
}

function buildHealthcareDocumenterTreatmentNotes(form: FormState): string {
  return appendSectionNote(form.treatmentNotes, "Management", [
    ["Resuscitation room used", form.resuscitationRoomUsed],
    ["Surgical intervention", form.surgicalInterventionRequired],
    ["Operating room used", form.operatingRoomUsed],
    ["Number of operating rooms", form.numberOfOperatingRooms],
    ["Admitted to unit", form.admittedToUnit],
    [
      "Other admitted unit",
      form.admittedToUnit === "Other Unit"
        ? form.otherAdmittedUnit
        : "",
    ],
    [
      "Unit admission time",
      form.admittedToUnit === "Ward" ||
      form.admittedToUnit === "Other Unit"
        ? form.unitAdmissionTime
        : "",
    ],
    ["Currently admitted in ICU", form.currentlyAdmittedInIcu],
    ["Transferred to ward", form.transferredToWard],
    ["Admitted to ED", form.inActiveCare],
  ]);
}

type CurrentTimeFieldProps = FieldProps & {
  buttonLabel: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onUseCurrent: () => void;
  disabled?: boolean;
};

function CurrentTimeField({
  buttonLabel,
  icon = "time-outline",
  onUseCurrent,
  disabled = false,
  ...fieldProps
}: CurrentTimeFieldProps) {
  return (
    <View style={styles.currentTimeRow}>
      <View style={styles.currentTimeField}>
        <FormField {...fieldProps} editable={!disabled && fieldProps.editable !== false} />
      </View>

      <Pressable
        onPress={onUseCurrent}
        disabled={disabled}
        style={({ pressed }) => [
          styles.locationButton,
          styles.currentTimeButton,
          disabled && styles.disabledButton,
          pressed && styles.pressed,
        ]}
      >
        <Ionicons
          name={icon}
          size={16}
          color={COLORS.text}
        />
        <Text
          style={[
            styles.locationButtonText,
            styles.currentTimeButtonText,
          ]}
        >
          {buttonLabel}
        </Text>
      </Pressable>
    </View>
  );
}

type SelectFieldProps = {
  label: string;
  value: string;
  placeholder: string;
  helperText?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  inputStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  iconColor?: string;
  onPress: () => void;
};

function SelectField({
  label,
  value,
  placeholder,
  helperText,
  icon = "chevron-down-outline",
  inputStyle,
  textStyle,
  iconColor = COLORS.secondaryText,
  onPress,
}: SelectFieldProps) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>{label}</Text>

      {helperText ? (
        <Text style={styles.fieldHint}>{helperText}</Text>
      ) : null}

      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.selectInput,
          inputStyle,
          pressed && styles.pressed,
        ]}
      >
        <Text
          style={[
            styles.selectText,
            textStyle,
            !value && styles.placeholderText,
          ]}
        >
          {value || placeholder}
        </Text>

        <Ionicons
          name={icon}
          size={18}
          color={iconColor}
        />
      </Pressable>
    </View>
  );
}

function SectionLabel({ title }: { title: string }) {
  return (
    <View style={styles.sectionLabelRow}>
      <View style={styles.sectionLabelRule} />
      <Text style={styles.sectionLabelText}>{title}</Text>
      <View style={styles.sectionLabelRule} />
    </View>
  );
}

function getTriageColorButtonStyle(value: string) {
  switch (value) {
    case "green":
      return styles.finalTriageGreen;
    case "yellow":
      return styles.finalTriageYellow;
    case "orange":
      return styles.finalTriageOrange;
    case "red":
      return styles.finalTriageRed;
    case "black":
      return styles.finalTriageBlack;
    case "blue":
      return styles.finalTriageBlue;
    case "white":
      return styles.finalTriageWhite;
    default:
      return null;
  }
}

function getTriageColorInactiveStyle(value: string) {
  switch (value) {
    case "green":
      return styles.finalTriageGreenInactive;
    case "yellow":
      return styles.finalTriageYellowInactive;
    case "orange":
      return styles.finalTriageOrangeInactive;
    case "red":
      return styles.finalTriageRedInactive;
    case "black":
      return styles.finalTriageBlackInactive;
    case "blue":
      return styles.finalTriageBlueInactive;
    case "white":
      return styles.finalTriageWhiteInactive;
    default:
      return null;
  }
}

function getTriageColorTextStyle(value: string) {
  return value === "yellow" || value === "orange" || value === "white"
    ? styles.finalTriageYellowText
    : styles.finalTriageLightText;
}

function getTriageAssessmentIconColor(value: string) {
  return value === "yellow" || value === "orange" || value === "white"
    ? "#2B2100"
    : COLORS.white;
}

type ChoiceOption = {
  key?: string;
  label: string;
  selected: boolean;
  onSelect: () => void;
  keepOpen?: boolean;
};

type ChoiceSheetProps = {
  visible: boolean;
  title: string;
  options: ChoiceOption[];
  searchQuery: string;
  searchable?: boolean;
  onSearchChange: (value: string) => void;
  onClose: () => void;
};

function ChoiceSheet({
  visible,
  title,
  options,
  searchQuery,
  searchable = false,
  onSearchChange,
  onClose,
}: ChoiceSheetProps) {
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredOptions =
    searchable && normalizedSearch.length > 0
      ? options.filter((option) =>
          option.label.toLowerCase().includes(normalizedSearch),
        )
      : options;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable style={styles.choiceSheet}>
          <View style={styles.sheetHandle} />

          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{title}</Text>

            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.sheetCloseButton,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Close options"
            >
              <Ionicons
                name="close"
                size={20}
                color={COLORS.secondaryText}
              />
            </Pressable>
          </View>

          {searchable ? (
            <View style={styles.sheetSearchBar}>
              <Ionicons
                name="search-outline"
                size={18}
                color={COLORS.secondaryText}
              />

              <TextInput
                value={searchQuery}
                onChangeText={onSearchChange}
                style={styles.sheetSearchInput}
                placeholder="Search options..."
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          ) : null}

          <ScrollView
            contentContainerStyle={styles.choiceList}
            showsVerticalScrollIndicator={false}
          >
            {filteredOptions.length === 0 ? (
              <View style={styles.choiceEmptyState}>
                <Text style={styles.choiceEmptyTitle}>
                  No options found
                </Text>
                <Text style={styles.choiceEmptyText}>
                  {title.toLowerCase().includes("incident")
                    ? "Refer to your incident commander first for the official incident name."
                    : "Create a new option first, then it will appear here."}
                </Text>
              </View>
            ) : null}

            {filteredOptions.map((option) => (
              <Pressable
                key={option.key ?? option.label}
                onPress={() => {
                  option.onSelect();
                  if (!option.keepOpen) {
                    onClose();
                  }
                }}
                style={({ pressed }) => [
                  styles.choiceOption,
                  option.selected && styles.choiceOptionSelected,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.choiceOptionText,
                    option.selected &&
                      styles.choiceOptionTextSelected,
                  ]}
                >
                  {option.label}
                </Text>

                {option.selected ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={20}
                    color={COLORS.text}
                  />
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

type DatePickerSheetProps = {
  visible: boolean;
  value: string;
  onSelect: (value: string) => void;
  onClose: () => void;
};

function DatePickerSheet({
  visible,
  value,
  onSelect,
  onClose,
}: DatePickerSheetProps) {
  const [dateParts, setDateParts] = useState(() => {
    const normalized = normalizeDate(value);
    const [year = "", month = "", day = ""] = normalized?.split("-") ?? [];

    return {
      month: month ? String(Number(month)) : "",
      day: day ? String(Number(day)) : "",
      year,
    };
  });
  const [visibleMonth, setVisibleMonth] = useState(() =>
    parseDateInput(value),
  );
  const [pickerMode, setPickerMode] = useState<"calendar" | "year">(
    "calendar",
  );
  const [yearPageStart, setYearPageStart] = useState(() => {
    const selectedYear = parseDateInput(value).getFullYear();

    return selectedYear - (selectedYear % 12);
  });

  useEffect(() => {
    if (visible) {
      const selectedDate = parseDateInput(value);

      setVisibleMonth(selectedDate);
      setPickerMode("calendar");
      const normalized = normalizeDate(value);
      const [selectedYear = "", selectedMonth = "", selectedDay = ""] =
        normalized?.split("-") ?? [];

      setDateParts({
        month: selectedMonth ? String(Number(selectedMonth)) : "",
        day: selectedDay ? String(Number(selectedDay)) : "",
        year: selectedYear,
      });
      setYearPageStart(
        selectedDate.getFullYear() - (selectedDate.getFullYear() % 12),
      );
    }
  }, [value, visible]);

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay();
  const selectedDate = parseDateInput(value);
  const yearOptions = Array.from(
    { length: 12 },
    (_, index) => yearPageStart + index,
  );

  const dayCells = [
    ...Array.from({ length: firstDay }, (_, index) => ({
      key: `empty-${index}`,
      day: null,
    })),
    ...Array.from({ length: daysInMonth }, (_, index) => ({
      key: `day-${index + 1}`,
      day: index + 1,
    })),
  ];

  function moveMonth(offset: number) {
    setVisibleMonth((current) => {
      const next = new Date(current);
      next.setMonth(current.getMonth() + offset);
      return next;
    });
  }

  function updateDatePart(
    part: keyof typeof dateParts,
    rawValue: string,
    maxLength: number,
  ) {
    setDateParts((current) => ({
      ...current,
      [part]: rawValue.replace(/\D/g, "").slice(0, maxLength),
    }));
  }

  function applyTypedDate() {
    const monthNumber = Number(dateParts.month);
    const dayNumber = Number(dateParts.day);
    const yearNumber = Number(dateParts.year);
    const candidate = new Date(yearNumber, monthNumber - 1, dayNumber);
    const isValid =
      dateParts.month.length > 0 &&
      dateParts.day.length > 0 &&
      dateParts.year.length === 4 &&
      monthNumber >= 1 &&
      monthNumber <= 12 &&
      dayNumber >= 1 &&
      candidate.getFullYear() === yearNumber &&
      candidate.getMonth() === monthNumber - 1 &&
      candidate.getDate() === dayNumber;

    if (!isValid) {
      Alert.alert(
        "Invalid date",
        "Enter a valid date using MM / DD / YYYY.",
      );
      return;
    }

    if (candidate > new Date()) {
      Alert.alert(
        "Invalid date",
        "Date of birth cannot be in the future.",
      );
      return;
    }

    onSelect(formatDateForInput(candidate));
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.sheetBackdrop} onPress={onClose}>
        <Pressable style={styles.dateSheet}>
          <View style={styles.sheetHandle} />

          <View style={styles.dateHeader}>
            <Pressable
              onPress={() => {
                if (pickerMode === "year") {
                  setYearPageStart((current) => current - 12);
                  return;
                }

                moveMonth(-1);
              }}
              style={styles.dateArrowButton}
            >
              <Ionicons
                name="chevron-back"
                size={20}
                color={COLORS.text}
              />
            </Pressable>

            <Pressable
              onPress={() =>
                setPickerMode((current) =>
                  current === "year" ? "calendar" : "year",
                )
              }
              style={({ pressed }) => [
                styles.dateTitleButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.dateTitle}>
                {pickerMode === "year"
                  ? `${yearPageStart} - ${yearPageStart + 11}`
                  : `${MONTH_NAMES[month]} ${year}`}
              </Text>
              <Text style={styles.dateTitleHint}>
                {pickerMode === "year"
                  ? "Select birth year"
                  : "Tap to change year"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                if (pickerMode === "year") {
                  setYearPageStart((current) => current + 12);
                  return;
                }

                moveMonth(1);
              }}
              style={styles.dateArrowButton}
            >
              <Ionicons
                name="chevron-forward"
                size={20}
                color={COLORS.text}
              />
            </Pressable>
          </View>

          <View style={styles.directDateEntry}>
            <Text style={styles.directDateEntryLabel}>
              Quick entry
            </Text>
            <View style={styles.datePartRow}>
              <TextInput
                value={dateParts.month}
                onChangeText={(nextValue) =>
                  updateDatePart("month", nextValue, 2)
                }
                placeholder="MM"
                placeholderTextColor={COLORS.muted}
                keyboardType="number-pad"
                maxLength={2}
                selectTextOnFocus
                style={styles.datePartInput}
              />
              <Text style={styles.datePartSeparator}>/</Text>
              <TextInput
                value={dateParts.day}
                onChangeText={(nextValue) =>
                  updateDatePart("day", nextValue, 2)
                }
                placeholder="DD"
                placeholderTextColor={COLORS.muted}
                keyboardType="number-pad"
                maxLength={2}
                selectTextOnFocus
                style={styles.datePartInput}
              />
              <Text style={styles.datePartSeparator}>/</Text>
              <TextInput
                value={dateParts.year}
                onChangeText={(nextValue) =>
                  updateDatePart("year", nextValue, 4)
                }
                placeholder="YYYY"
                placeholderTextColor={COLORS.muted}
                keyboardType="number-pad"
                maxLength={4}
                selectTextOnFocus
                style={[styles.datePartInput, styles.dateYearInput]}
              />
              <Pressable
                onPress={applyTypedDate}
                style={({ pressed }) => [
                  styles.applyDateButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.applyDateButtonText}>Use date</Text>
              </Pressable>
            </View>
          </View>

          {pickerMode === "year" ? (
            <View style={styles.yearGrid}>
              {yearOptions.map((yearOption) => {
                const selected = yearOption === year;

                return (
                  <Pressable
                    key={yearOption}
                    onPress={() => {
                      setVisibleMonth(
                        new Date(yearOption, month, 1),
                      );
                      setPickerMode("calendar");
                    }}
                    style={({ pressed }) => [
                      styles.yearCell,
                      selected && styles.yearCellSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.yearText,
                        selected && styles.yearTextSelected,
                      ]}
                    >
                      {yearOption}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <>
              <View style={styles.weekRow}>
                {["S", "M", "T", "W", "T", "F", "S"].map(
                  (day, index) => (
                    <Text
                      key={`${day}-${index}`}
                      style={styles.weekLabel}
                    >
                      {day}
                    </Text>
                  ),
                )}
              </View>

              <View style={styles.dayGrid}>
                {dayCells.map((cell) => {
                  const isSelected =
                    cell.day !== null &&
                    selectedDate.getFullYear() === year &&
                    selectedDate.getMonth() === month &&
                    selectedDate.getDate() === cell.day;

                  return (
                    <Pressable
                      key={cell.key}
                      disabled={cell.day === null}
                      onPress={() => {
                        if (cell.day === null) {
                          return;
                        }

                        onSelect(
                          formatDateForInput(
                            new Date(year, month, cell.day),
                          ),
                        );
                        onClose();
                      }}
                      style={[
                        styles.dayCell,
                        isSelected && styles.dayCellSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayText,
                          isSelected && styles.dayTextSelected,
                        ]}
                      >
                        {cell.day ?? ""}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

        </Pressable>
      </Pressable>
    </Modal>
  );
}

function useVictimTerminology(value: string): string {
  return value
    .replace(/\bCasualties\b/g, "Victims")
    .replace(/\bcasualties\b/g, "victims")
    .replace(/\bCasualty\b/g, "Victim")
    .replace(/\bcasualty\b/g, "victim");
}

export default function AddCasualtyScreen() {
  const { colors, isDark } = useThemeMode();
  const headerBackground = isDark ? colors.background : "#F2F2F2";
  const headerText = isDark ? colors.text : "#3A3A3A";
  const headerMutedText = isDark ? colors.textSecondary : "#6B6B6B";

  const {
    editId,
    incidentId,
    incidentName,
    focusStep,
    draftId,
    returnToDetail,
  } =
    useLocalSearchParams<{
    editId?: string;
    incidentId?: string;
    incidentName?: string;
    focusStep?: string;
    draftId?: string;
    returnToDetail?: string;
  }>();

  const casualtyId = Array.isArray(editId) ? editId[0] : editId;
  const draftIdParam = Array.isArray(draftId) ? draftId[0] : draftId;
  const requestedFocusStep = Array.isArray(focusStep)
    ? focusStep[0]
    : focusStep;
  const shouldReturnToExistingDetail =
    (Array.isArray(returnToDetail)
      ? returnToDetail[0]
      : returnToDetail) === "true";
  const presetIncidentId = Array.isArray(incidentId)
    ? incidentId[0]
    : incidentId;
  const presetIncidentName = Array.isArray(incidentName)
    ? incidentName[0]
    : incidentName;
  const isEditing = Boolean(casualtyId);
  const [currentStep, setCurrentStep] = useState(0);
  const [form, setForm] = useState<FormState>(() => ({
    ...initialForm,
    idNumber: "",
    incidentId: isEditing ? "" : presetIncidentId ?? "",
    incidentName: isEditing ? "" : presetIncidentName ?? "",
    triageSystem: isEditing ? "" : "START",
    triageStage: isEditing ? "" : "Primary Triage",
    triageTime: "",
    transportRequired: isEditing ? "" : "Unknown",
    transportMode: isEditing ? "" : "Unknown",
    emsUnitType: isEditing ? "" : "Unknown",
    treatmentStrategy: isEditing ? "" : "Unknown",
    transferredOutOfHospital: isEditing ? "" : "Unknown",
    soughtEdCare: isEditing ? "" : "Unknown",
    admittedAfterEd: isEditing ? "" : "Unknown",
    dischargedAfterEd: isEditing ? "" : "Unknown",
    xrayRequired: isEditing ? "" : "Unknown",
    ultrasoundRequired: isEditing ? "" : "Unknown",
    ctRequired: isEditing ? "" : "Unknown",
    mechanicalVentilationRequired: isEditing ? "" : "Unknown",
    alternativeIcuUsed: isEditing ? "" : "Unknown",
    died: isEditing ? "" : "Unknown",
    reachedHospital: isEditing ? "" : "Unknown",
    medicalContactBeforeDeath: isEditing ? "" : "Unknown",
    finalDisposition: isEditing ? "" : "Unknown",
  }));
  const [isLoadingRecord, setIsLoadingRecord] =
    useState(isEditing);
  const [initialTriageSignature, setInitialTriageSignature] =
    useState("");
  const [initialTransportSignature, setInitialTransportSignature] =
    useState("");
  const [initialTreatmentSignature, setInitialTreatmentSignature] =
    useState("");
  const [
    initialFacilityEncounterSignature,
    setInitialFacilityEncounterSignature,
  ] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionInFlightRef = useRef(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [loadedDraftId, setLoadedDraftId] = useState<string | null>(
    null,
  );
  const draftLoadAttemptedRef = useRef<string | null>(null);
  const [hasAppliedFocusStep, setHasAppliedFocusStep] =
    useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeChoiceSheet, setActiveChoiceSheet] =
    useState<ChoiceSheetName | null>(null);
  const [choiceSearchQuery, setChoiceSearchQuery] = useState("");
  const [
    isTriageAssessmentVisible,
    setIsTriageAssessmentVisible,
  ] = useState(false);
  const [isDatePickerVisible, setIsDatePickerVisible] =
    useState(false);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [isLoadingIncidents, setIsLoadingIncidents] =
    useState(false);
  const [incidentError, setIncidentError] =
    useState<string | null>(null);
  const [isUsingCachedIncidents, setIsUsingCachedIncidents] =
    useState(false);
  const [fieldResponderRecords, setFieldResponderRecords] = useState<
    CasualtyRecord[]
  >([]);
  const [ownResponderRecords, setOwnResponderRecords] = useState<
  CasualtyRecord[]
  >([]);

const [
  isLoadingOwnResponderRecords,
  setIsLoadingOwnResponderRecords,
] = useState(false);
  const [
    selectedFieldResponderRecordId,
    setSelectedFieldResponderRecordId,
  ] = useState<string | null>(null);
  const [
    isLoadingFieldResponderRecords,
    setIsLoadingFieldResponderRecords,
  ] = useState(false);
  const [
    fieldResponderRecordsError,
    setFieldResponderRecordsError,
  ] = useState<string | null>(null);
  const [newIncidentName, setNewIncidentName] = useState("");
  const [newIncidentType, setNewIncidentType] = useState("");
  const [isCreatingIncident, setIsCreatingIncident] =
    useState(false);
  const [isIncidentQuickCreateExpanded, setIsIncidentQuickCreateExpanded] =
    useState(false);
  const [evacuationCenters, setEvacuationCenters] = useState<
    EvacuationCenter[]
  >([]);
  const [isLoadingEvacuationCenters, setIsLoadingEvacuationCenters] =
    useState(false);
  const [evacuationCenterError, setEvacuationCenterError] =
    useState<string | null>(null);
  const [newEvacuationCenterName, setNewEvacuationCenterName] =
    useState("");
  const [newEvacuationCenterAddress, setNewEvacuationCenterAddress] =
    useState("");
  const [
    newEvacuationCenterCapacity,
    setNewEvacuationCenterCapacity,
  ] = useState("");
  const [isCreatingEvacuationCenter, setIsCreatingEvacuationCenter] =
    useState(false);
  const [
    isEvacuationQuickCreateExpanded,
    setIsEvacuationQuickCreateExpanded,
  ] = useState(false);
  const [healthcareFacilities, setHealthcareFacilities] = useState<
    HealthcareFacility[]
  >([]);
  const [isLoadingHealthcareFacilities, setIsLoadingHealthcareFacilities] =
    useState(false);
  const [healthcareFacilityError, setHealthcareFacilityError] =
    useState<string | null>(null);
  const [newHealthcareFacilityName, setNewHealthcareFacilityName] =
    useState("");
  const [newHealthcareFacilityLevel, setNewHealthcareFacilityLevel] =
    useState("");
  const [
    newHealthcareFacilityAddress,
    setNewHealthcareFacilityAddress,
  ] = useState("");
  const [
    isCreatingHealthcareFacility,
    setIsCreatingHealthcareFacility,
  ] = useState(false);
  const [
    isHealthcareQuickCreateExpanded,
    setIsHealthcareQuickCreateExpanded,
  ] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(
    null,
  );
  const [currentUserFullName, setCurrentUserFullName] =
    useState<string | null>(null);
  const [currentUserCode, setCurrentUserCode] =
    useState<string | null>(null);
  const [currentUserRole, setCurrentUserRole] = useState<
    UserRole | null
  >(null);
  const [currentReportingContext, setCurrentReportingContext] =
    useState<ReportingContext | null>(null);
  const [
    currentAssignedMunicipality,
    setCurrentAssignedMunicipality,
  ] = useState<string | null>(null);
  const [currentAssignedBarangay, setCurrentAssignedBarangay] =
    useState<string | null>(null);
  const [
    responderSafetyResponse,
    setResponderSafetyResponse,
  ] = useState<ResponderSafetyResponseRecord | null>(null);
  const [
    isLoadingResponderSafetyResponse,
    setIsLoadingResponderSafetyResponse,
  ] = useState(false);
  const [
    responderSafetyResponseError,
    setResponderSafetyResponseError,
  ] = useState<string | null>(null);
  const [nextCasualtySequence, setNextCasualtySequence] =
    useState(1);
  const [isLoadingUserContext, setIsLoadingUserContext] =
    useState(true);
  const [selectedPhoto, setSelectedPhoto] =
    useState<SelectedPhoto | null>(null);
  const [selectedVictimPhotos, setSelectedVictimPhotos] = useState<
    SelectedPhoto[]
  >([]);
  const [selectedPcrPhotos, setSelectedPcrPhotos] = useState<
    SelectedPhoto[]
  >([]);
  const [existingAttachments, setExistingAttachments] = useState<
    Attachment[]
  >([]);
  const [isLoadingExistingAttachments, setIsLoadingExistingAttachments] =
    useState(false);
  const [existingAttachmentsError, setExistingAttachmentsError] =
    useState<string | null>(null);
  const [
    isExistingAttachmentsVisible,
    setIsExistingAttachmentsVisible,
  ] = useState(false);
  const [photoPreview, setPhotoPreview] =
    useState<PhotoPreview | null>(null);

  const [photoTarget, setPhotoTarget] =
  useState<PhotoTarget>("casualty");
  const [
    isPhotoSourceSheetVisible,
    setIsPhotoSourceSheetVisible,
  ] = useState(false);
  const [isCapturingLocation, setIsCapturingLocation] =
    useState(false);
  const [submissionFeedback, setSubmissionFeedback] =
    useState<SubmissionFeedback | null>(null);

  const [validationWarning, setValidationWarning] =
  useState<string | null>(null);

  const [isExitConfirmVisible, setIsExitConfirmVisible,] = useState(false);

  const isFieldResponderFlow = isFieldResponderCaptureFlow(
    currentUserRole,
  );
  const isMinorIncidentDocumenterFlow =
    isMinorIncidentDocumenterCaptureFlow(currentUserRole);
  const isShortAmpResponderFlow =
    isSaResponderCaptureFlow(currentUserRole);
  const isSaResponderFlow =
    isShortAmpResponderFlow ||
    isMinorIncidentDocumenterFlow;
  const isHealthcareDocumenterFlow =
    isHealthcareDocumenterCaptureFlow(currentUserRole);
  const isResponderEditFlow =
    isEditing && (isFieldResponderFlow || isSaResponderFlow);
  const activeSteps: AddCasualtyStep[] = isFieldResponderFlow
    ? isEditing
      ? ["Triage", "Status", "Transport"]
      : [...FIELD_RESPONDER_STEPS]
    : isShortAmpResponderFlow
      ? [...SA_RESPONDER_STEPS]
    : isMinorIncidentDocumenterFlow
      ? [...MINOR_INCIDENT_DOCUMENTER_STEPS]
      : isHealthcareDocumenterFlow
        ? [...HEALTHCARE_DOCUMENTER_STEPS]
        : [...DEFAULT_STEPS];
  const stepName: AddCasualtyStep =
    activeSteps[currentStep] ?? activeSteps[0];
  const stepDisplayName = STEP_DISPLAY_LABELS[stepName] ?? stepName;
  const isResponderEditLockedStep =
    isResponderEditFlow && stepName !== "Transport";
  const isHealthcareDocumenterEditLockedStep =
    isEditing &&
    isHealthcareDocumenterFlow &&
    (
      stepName === "General Information" ||
      stepName === "Patient Information" ||
      stepName === "Triage"
    );
  const isResponderTransportFocusedEdit =
    isResponderEditFlow &&
    requestedFocusStep?.toLowerCase() === "transport";
  const screenTitle = isEditing ? "Edit Victim" : "Add Victim";
  const finalActionLabel = isEditing
    ? "Save Changes"
    : "Submit Victim";
  const hasGpsCoordinates =
    form.latitude.trim().length > 0 &&
    form.longitude.trim().length > 0;
  const locationActionLabel = hasGpsCoordinates
    ? "Update current GPS location"
    : "Use current GPS location";
  const canManageReferenceData =
    currentUserRole !== null &&
    REFERENCE_MANAGER_ROLES.includes(
      currentUserRole as (typeof REFERENCE_MANAGER_ROLES)[number],
    );
  const responderFunctionLabel = isFieldResponderFlow
    ? "Field Responder"
    : isMinorIncidentDocumenterFlow
      ? MINOR_INCIDENT_DOCUMENTER_LABEL
    : isSaResponderFlow
      ? AMP_RESPONDER_FULL_LABEL
      : null;
  const showVictimNumberStickyHeader =
  (
    isSaResponderFlow &&
    stepName === "Triage"
  ) ||
  (
    isFieldResponderFlow &&
    (stepName === "Triage" || stepName === "Status")
  );
  const stickyVictimNumber =
    form.victimCode.trim() ||
    (isFieldResponderFlow
      ? generateVictimCode(
          generateUserCodeFromName(currentUserFullName),
          nextCasualtySequence,
        )
      : "No victim code entered");
  const healthcareDocumenterPatientName =
    [form.firstName, form.middleName, form.lastName]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(" ") ||
    (form.patientIdentified === "No"
      ? "Unidentified patient"
      : "No patient name entered");
  const showHealthcareDocumenterStickyHeader =
    isHealthcareDocumenterFlow;
  const generatedUserCode =
    currentUserCode?.trim() || generateUserCodeFromName(currentUserFullName);
  const hasSavedResponderSafetyResponse =
    responderSafetyResponse !== null &&
    responderSafetyResponse.incident_id === form.incidentId;
  const canSaveWithOfflineIncidentPlaceholder =
    !isEditing &&
    Boolean(currentUserId) &&
    !form.incidentId &&
    incidents.length === 0 &&
    Boolean(incidentError);

  useEffect(() => {
    if (!draftIdParam) {
      draftLoadAttemptedRef.current = null;
      return;
    }

    if (
      !draftIdParam ||
      isEditing ||
      isLoadingUserContext ||
      loadedDraftId ||
      draftLoadAttemptedRef.current === draftIdParam
    ) {
      return;
    }

    draftLoadAttemptedRef.current = draftIdParam;
    let isMounted = true;

    async function loadDraft() {
      try {
        const draft = await getLocalFormDraft(draftIdParam);

        if (!isMounted || !draft) {
          return;
        }

        const payload = draft.payload as {
          form?: Partial<FormState>;
          selectedPhoto?: SelectedPhoto | null;
          selectedVictimPhotos?: SelectedPhoto[];
          selectedPcrPhoto?: SelectedPhoto | null;
          selectedPcrPhotos?: SelectedPhoto[];
          currentStep?: number;
        };
        const draftForm =
          payload.form && typeof payload.form === "object"
            ? payload.form
            : (draft.payload as Partial<FormState>);
        const savedStep =
          typeof payload.currentStep === "number"
            ? payload.currentStep
            : 0;

        setForm((current) => ({
          ...current,
          ...draftForm,
        }));
        setSelectedPhoto(payload.selectedPhoto ?? null);
        setSelectedVictimPhotos(
          Array.isArray(payload.selectedVictimPhotos)
            ? payload.selectedVictimPhotos
            : payload.selectedPhoto
              ? [payload.selectedPhoto]
              : [],
        );
        setSelectedPcrPhotos(
          Array.isArray(payload.selectedPcrPhotos)
            ? payload.selectedPcrPhotos
            : payload.selectedPcrPhoto
              ? [payload.selectedPcrPhoto]
              : [],
        );
        setCurrentStep(
          Math.min(
            Math.max(savedStep, 0),
            Math.max(activeSteps.length - 1, 0),
          ),
        );
        setLoadedDraftId(draft.id);
      } catch (error) {
        console.error("Failed to load victim draft:", error);
        Alert.alert(
          "Unable to load draft",
          "The saved draft could not be opened. Please try again from Drafts.",
        );
      }
    }

    void loadDraft();

    return () => {
      isMounted = false;
    };
  }, [
    activeSteps.length,
    draftIdParam,
    isEditing,
    isLoadingUserContext,
    loadedDraftId,
  ]);

  function getAllowedTriageSystemOptions(
    triageStage: string,
  ): TriageSystemOption[] {
    const normalizedStage = normalizeTriageStage(triageStage);

    if (isFieldResponderFlow && normalizedStage === "on_site") {
      return [...FIELD_RESPONDER_TRIAGE_SYSTEM_OPTIONS];
    }

    if (isSaResponderFlow && normalizedStage === "reassessment") {
      return [...SA_RESPONDER_TRIAGE_SYSTEM_OPTIONS];
    }

    if (isHealthcareDocumenterFlow && normalizedStage === "facility_arrival") {
      return [...HCFD_TERTIARY_TRIAGE_SYSTEM_OPTIONS];
    }

    return getTriageSystemOptionsForStage(triageStage);
  }

  const normalizedVictimCode =
  form.victimCode.trim().toLowerCase();

const victimCodeAlreadyExists = useMemo(() => {
  if (
    isEditing ||
    !normalizedVictimCode ||
    !form.incidentId ||
    (!isFieldResponderFlow && !isSaResponderFlow)
  ) {
    return false;
  }

  return ownResponderRecords.some((record) => {
    const existingVictimCode = isFieldResponderFlow
      ? extractFieldResponderVictimCode(record)
      : extractSaResponderVictimCode(record);

    return (
      existingVictimCode.trim().toLowerCase() ===
      normalizedVictimCode
    );
  });
}, [
  form.incidentId,
  isEditing,
  isFieldResponderFlow,
  isSaResponderFlow,
  normalizedVictimCode,
  ownResponderRecords,
]);

  const fieldResponderVictimCodeOptions = useMemo(() => {
    return fieldResponderRecords
      .map((record) => {
        const victimCode =
          extractVictimCodeFromTriageNotes(
            record.latest_triage_assessment?.notes,
          ) || extractVictimCodeFromTriageNotes(record.remarks);

        if (!victimCode) {
          return null;
        }

        return {
          record,
          victimCode,
          label: formatLinkedCasualtyLabel(record, victimCode),
        };
      })
      .filter(
        (
          option,
        ): option is {
          record: CasualtyRecord;
          victimCode: string;
          label: string;
        } => option !== null,
      );
  }, [fieldResponderRecords]);

  const personPayload = useMemo<CreateCasualtyPayload["person"]>(
    () => ({
      idNumber: form.idNumber,
      identificationStatus:
        form.patientIdentified === "No"
          ? "unidentified"
          : form.patientIdentified === "Yes" ||
              form.firstName.trim() ||
              form.lastName.trim()
          ? "identified"
          : "unidentified",
      firstName: form.firstName,
      middleName: form.middleName,
      lastName: form.lastName,
      dateOfBirth: normalizeDate(form.dateOfBirth),
      estimatedAge: parseOptionalInteger(form.age),
      sex: form.sex,
      contactNumber: form.contactNumber,
      houseStreet: form.houseStreet,
      barangay: form.barangay,
      municipality: form.municipality,
      province: form.province,
      region: form.region,
    }),
    [form],
  );

  const incidentDetailsPayload = useMemo<
    CreateCasualtyPayload["incidentDetails"]
  >(
    () => ({
      currentStatus: normalizeStatus(form.casualtyStatus),
      severity: normalizeSeverity(form.severity),
      evacuationCenterId:
        form.evacuationCenterId || undefined,
      healthcareFacilityId:
        form.healthcareFacilityId || undefined,
      currentLocation: form.currentLocation,
      hospitalName: form.hospitalName,
      visibleInjury: form.visibleInjury,
      medicalCondition: form.medicalCondition,
      assistanceNeeded: form.assistanceNeeded,
      assistanceProvided: form.assistanceProvided,
      remarks: isSaResponderFlow
        ? buildSaResponderRemarks(
            form,
            isMinorIncidentDocumenterFlow
              ? MINOR_INCIDENT_DOCUMENTER_LABEL
              : AMP_RESPONDER_FULL_LABEL,
          )
        : isHealthcareDocumenterFlow
          ? buildHealthcareDocumenterRemarks(form)
          : isFieldResponderFlow
            ? buildResponderSafetyRemarks(form)
            : form.remarks,
      latitude: parseOptionalNumber(form.latitude),
      longitude: parseOptionalNumber(form.longitude),
    }),
    [
      form,
      isFieldResponderFlow,
      isHealthcareDocumenterFlow,
      isSaResponderFlow,
    ],
  );

  const triageAssessmentPayload = useMemo<
    CreateCasualtyPayload["triageAssessment"]
  >(() => {
    if (!form.triageSystem.trim()) {
      return undefined;
    }

    if (
      isEditing &&
      getTriageFormSignature(form) === initialTriageSignature
    ) {
      return undefined;
    }

    const assessmentAnswers = buildTriageAssessmentAnswers(form);

    return {
  triageSystem: normalizeTriageSystem(form.triageSystem),

  triageCategory:
    form.triageAssistanceMode === "assisted" &&
    !isManualOnlyTriageSystem(form.triageSystem)
      ? calculateMobileTriageCategory(
          form.triageSystem,
          assessmentAnswers,
        )
      : triageFinalAnswerToCategory(
          form.triageSystem,
          form.triageAssessmentAnswers.finalTriage,
        ),

  triageStage: normalizeTriageStage(form.triageStage),
      triagedAt: parseDateTimeInput(form.triageTime),
      location: form.triageLocation || form.currentLocation,
      notes: isHealthcareDocumenterFlow
        ? buildHealthcareDocumenterTriageNotes(form)
        : isFieldResponderFlow
          ? buildFieldResponderTriageNotes(form)
          : form.triageNotes,
      assessmentAnswers,
    };
  }, [
    form,
    initialTriageSignature,
    isEditing,
    isFieldResponderFlow,
    isHealthcareDocumenterFlow,
  ]);

  const transportRecordPayload = useMemo<
    CreateCasualtyPayload["transportRecord"]
  >(() => {
    if (!form.transportRequired.trim() && !form.patientFor.trim()) {
      return undefined;
    }

    if (
      isEditing &&
      getTransportFormSignature(form) === initialTransportSignature
    ) {
      return undefined;
    }

    return {
      transportRequired: isSaResponderFlow
        ? form.patientFor === "Referral or Transfer to Health Facility"
          ? "yes"
          : form.patientFor === "Release"
            ? "no"
            : "unknown"
        : normalizeTransportRequired(form.transportRequired),
      transportMode:
        isSaResponderFlow && form.usedEmsVehicle === "Yes"
          ? "ems"
          : isShortAmpResponderFlow && form.usedEmsVehicle === "No"
            ? "independent"
            : normalizeTransportMode(form.transportMode),
      emsUnitType:
        isSaResponderFlow && form.usedEmsVehicle === "Yes"
          ? normalizeEmsUnitType(form.emsVehicleType)
          : normalizeEmsUnitType(form.emsUnitType),
      arrivedSceneAt: isSaResponderFlow
        ? undefined
        : parseDateTimeInput(form.arrivedSceneTime),
      departedSceneAt: parseDateTimeInput(form.departedSceneTime),
      arrivedFacilityAt: parseDateTimeInput(form.arrivedFacilityTime),
      receivingFacilityId: form.healthcareFacilityId || undefined,
      notes: isSaResponderFlow
        ? buildSaResponderTransportNotes(
            form,
            isMinorIncidentDocumenterFlow
              ? MINOR_INCIDENT_DOCUMENTER_LABEL
              : AMP_RESPONDER_FULL_LABEL,
          )
        : form.transportNotes,
    };
  }, [
    form,
    initialTransportSignature,
    isEditing,
    isSaResponderFlow,
    isShortAmpResponderFlow,
  ]);

  const treatmentRecordPayload = useMemo<
    CreateCasualtyPayload["treatmentRecord"]
  >(() => {
    if (!form.treatmentStrategy.trim() && !isHealthcareDocumenterFlow) {
      return undefined;
    }

    if (
      isEditing &&
      getTreatmentFormSignature(form) === initialTreatmentSignature
    ) {
      return undefined;
    }

    return {
      treatmentStrategy: normalizeTreatmentStrategy(
        form.treatmentStrategy,
      ),
      treatmentAreaName: isSaResponderFlow
        ? undefined
        : form.treatmentAreaName || undefined,
      stabilizationStartedAt: isFieldResponderFlow || isSaResponderFlow
        ? undefined
        : parseDateTimeInput(form.stabilizationStartedTime),
      stabilizedAt: isFieldResponderFlow
        ? undefined
        : parseDateTimeInput(form.stabilizedTime),
      treatmentDetails: isHealthcareDocumenterFlow
        ? buildHealthcareDocumenterTreatmentDetails(form)
        : undefined,
      notes: isSaResponderFlow
        ? buildSaResponderTreatmentNotes(form)
        : isHealthcareDocumenterFlow
          ? buildHealthcareDocumenterTreatmentNotes(form)
        : form.treatmentNotes,
    };
  }, [
    form,
    initialTreatmentSignature,
    isEditing,
    isFieldResponderFlow,
    isHealthcareDocumenterFlow,
    isSaResponderFlow,
  ]);

  const facilityEncounterPayload = useMemo<
    CreateCasualtyPayload["facilityEncounter"]
  >(() => {
    if (!form.healthcareFacilityId) {
      return undefined;
    }

    if (
      isEditing &&
      getFacilityEncounterFormSignature(form) ===
        initialFacilityEncounterSignature
    ) {
      return undefined;
    }

    const referredOrTransferred = normalizeTransferredOut(
      form.transferredOutOfHospital,
    );
    const soughtEdCare = normalizeYesNoUnknown(form.soughtEdCare);
    const admittedToHospital = normalizeYesNoUnknown(
      form.admittedAfterEd,
    );
    const dischargedHome = normalizeYesNoUnknown(
      form.dischargedAfterEd,
    );
    const resuscitationRoomUsed = normalizeYesNoUnknown(
      form.resuscitationRoomUsed,
    );
    const surgicalInterventionRequired = normalizeYesNoUnknown(
      form.surgicalInterventionRequired,
    );
    const operatingRoomUsed = normalizeYesNoUnknown(
      form.operatingRoomUsed,
    );
    const xrayRequired = normalizeYesNoUnknown(form.xrayRequired);
    const ultrasoundRequired = normalizeYesNoUnknown(
      form.ultrasoundRequired,
    );
    const ctRequired = normalizeYesNoUnknown(form.ctRequired);
    const isIcuAdmission = form.admittedToUnit === "ICU";
    const isHospitalUnitAdmission =
      isIcuAdmission ||
      form.admittedToUnit === "Ward" ||
      form.admittedToUnit === "Other Unit";
    const mechanicalVentilationRequired = normalizeYesNoUnknown(
      form.mechanicalVentilationRequired,
    );
    const transferredToWard = normalizeYesNoUnknown(
      form.transferredToWard,
    );
    const inActiveCare = normalizeYesNoUnknown(form.inActiveCare);
    const hasFacilityCare =
      Boolean(form.healthcareFacilityId) ||
      Boolean(form.arrivedFacilityTime.trim());

    return {
      facilityId: form.healthcareFacilityId,
      arrivedAt: parseDateTimeInput(form.arrivedFacilityTime),
      preTransportTriageCategory:
        (form.preTransportTriageCategory.trim() as
          | "immediate"
          | "delayed"
          | "minimal"
          | "expectant") || undefined,
      referredOrTransferred,
      soughtEdCare: soughtEdCare ?? (hasFacilityCare ? true : null),
      admittedToHospital: isHospitalUnitAdmission
        ? true
        : admittedToHospital,
      dischargedHome,
      edAdmittedAt: parseDateTimeInput(form.edAdmissionTime),
      edDepartedAt: parseDateTimeInput(form.edTransferOutTime),
      edResuscitationStartedAt:
        resuscitationRoomUsed === true
          ? parseDateTimeInput(form.edResuscitationTime)
          : undefined,
      hospitalAdmittedAt: parseDateTimeInput(
        form.hospitalAdmissionTime,
      ) ?? (isHospitalUnitAdmission
        ? parseDateTimeInput(form.unitAdmissionTime)
        : undefined),
      hospitalDischargedAt: parseDateTimeInput(
        form.hospitalDischargeTime,
      ),
      surgicalInterventionStartedAt:
        surgicalInterventionRequired === true
          ? parseDateTimeInput(form.surgicalInterventionStartTime)
          : undefined,
      surgicalInterventionEndedAt:
        surgicalInterventionRequired === true
          ? parseDateTimeInput(form.surgicalInterventionEndTime)
          : undefined,
      operatingRoomStartedAt:
        surgicalInterventionRequired === true &&
        operatingRoomUsed === true
          ? parseDateTimeInput(form.operatingRoomTime)
          : undefined,
      xrayRequired,
      xrayPerformedAt:
        xrayRequired === true
          ? parseDateTimeInput(form.xrayTime)
          : undefined,
      ultrasoundRequired,
      ultrasoundPerformedAt:
        ultrasoundRequired === true
          ? parseDateTimeInput(form.ultrasoundTime)
          : undefined,
      ctRequired,
      ctPerformedAt:
        ctRequired === true
          ? parseDateTimeInput(form.ctTime)
          : undefined,
      icuAdmittedAt: isIcuAdmission
        ? parseDateTimeInput(form.icuAdmissionTime)
        : undefined,
      icuDischargedAt:
        isIcuAdmission && transferredToWard === true
          ? parseDateTimeInput(form.icuTransferOutTime)
          : undefined,
      mechanicalVentilationRequired: isIcuAdmission
        ? mechanicalVentilationRequired
        : null,
      ventilationStartedAt:
        isIcuAdmission && mechanicalVentilationRequired === true
          ? parseDateTimeInput(form.ventilationStartTime)
          : undefined,
      ventilationEndedAt:
        isIcuAdmission && mechanicalVentilationRequired === true
          ? parseDateTimeInput(form.ventilationEndTime)
          : undefined,
      alternativeIcuUsed: isIcuAdmission
        ? normalizeYesNoUnknown(form.alternativeIcuUsed)
        : null,
      disposition:
        form.dispositionUponHospitalArrival === "Transferred"
          ? "transferred"
          : form.dispositionUponHospitalArrival === "Deceased"
            ? "deceased"
            : dischargedHome === true
              ? "discharged_home"
              : admittedToHospital === true
                ? "hospital_admission"
                : inActiveCare === true ||
                    form.dispositionUponHospitalArrival === "Active Care" ||
                    form.dispositionUponHospitalArrival === "Admitted to ED"
                  ? "active_care"
                  : "unknown",
    };
  }, [form, initialFacilityEncounterSignature, isEditing]);

  const casualtyOutcomePayload = useMemo<
    CreateCasualtyPayload["casualtyOutcome"]
  >(() => {
    if (
      isSaResponderFlow &&
      form.patientFor === "Referral or Transfer to Health Facility" &&
      form.conditionBeforeTransfer
    ) {
      const diedBeforeTransfer = form.conditionBeforeTransfer === "Dead";

      return {
        died: diedBeforeTransfer,
        deathStage: diedBeforeTransfer ? "prehospital" : null,
        medicalContactBeforeDeath: diedBeforeTransfer
          ? form.transferMedicalContact
            ? form.transferMedicalContact === "With medical contact"
            : null
          : null,
        finalDisposition: diedBeforeTransfer ? "deceased" : "transferred",
      };
    }

    if (
      isSaResponderFlow &&
      form.patientFor === "Release" &&
      form.conditionBeforeRelease
    ) {
      const diedOnRelease = form.conditionBeforeRelease === "Dead";

      return {
        died: diedOnRelease,
        deathStage: diedOnRelease ? "prehospital" : null,
        medicalContactBeforeDeath: diedOnRelease
          ? form.releaseMedicalContact
            ? form.releaseMedicalContact === "With medical contact"
            : null
          : null,
        finalDisposition: diedOnRelease ? "deceased" : "alive",
      };
    }

    const died = normalizeYesNoUnknown(form.died);

    if (died !== true) {
      return died === null ? undefined : { died };
    }

    const deathStage = normalizeDeathStage(form.deathStage);
    const selectedFinalDisposition = normalizeFinalDisposition(
      form.finalDisposition,
    );
    const finalDisposition =
      selectedFinalDisposition &&
      selectedFinalDisposition !== "unknown"
        ? selectedFinalDisposition
        : "deceased";
    const reachedHospital = normalizeYesNoUnknown(
      form.reachedHospital,
    );
    const medicalContactBeforeDeath = normalizeYesNoUnknown(
      form.medicalContactBeforeDeath,
    );
    const deathAt = parseDateTimeInput(form.deathTime);
    const hasOutcome =
      died === true ||
      deathStage !== null ||
      finalDisposition !== null ||
      reachedHospital !== null ||
      medicalContactBeforeDeath !== null ||
      Boolean(deathAt);

    if (!hasOutcome) {
      return undefined;
    }

    return {
      died,
      deathStage,
      deathAt,
      reachedHospital,
      medicalContactBeforeDeath,
      finalDisposition,
    };
  }, [form, isSaResponderFlow]);

  const updatePayload = useMemo<UpdateCasualtyPayload>(
    () => {
      if (isResponderTransportFocusedEdit) {
        return {
          transportRecord: transportRecordPayload,
        };
      }

      if (isEditing && isHealthcareDocumenterFlow) {
        return {
          treatmentRecord: treatmentRecordPayload,
          facilityEncounter: facilityEncounterPayload,
          casualtyOutcome: casualtyOutcomePayload,
        };
      }

      return {
        incidentId: form.incidentId || undefined,
        person: personPayload,
        incidentDetails: incidentDetailsPayload,
        triageAssessment: triageAssessmentPayload,
        transportRecord: transportRecordPayload,
        treatmentRecord: treatmentRecordPayload,
        facilityEncounter: facilityEncounterPayload,
        casualtyOutcome: casualtyOutcomePayload,
      };
    },
    [
      casualtyOutcomePayload,
      facilityEncounterPayload,
      form.incidentId,
      incidentDetailsPayload,
      isEditing,
      isHealthcareDocumenterFlow,
      isResponderTransportFocusedEdit,
      personPayload,
      treatmentRecordPayload,
      triageAssessmentPayload,
      transportRecordPayload,
    ],
  );

  useFocusEffect(
    useCallback(() => {
    let isMounted = true;

    async function loadCurrentUser() {
      setIsLoadingUserContext(true);
      const cachedUser = await getCurrentUser();
      let user = cachedUser;

      if (cachedUser?.id) {
        try {
          const profile = await getProfile(cachedUser.id);
          user = profile.user;
          await saveCurrentUser(profile.user);
        } catch (error) {
          console.warn(
            "Unable to refresh user profile before add victim:",
            error,
          );
        }
      }

      if (isMounted) {
        if (!user) {
          router.replace("/login");
        }

        setCurrentUserId(user?.id ?? null);
        setCurrentUserFullName(user?.full_name ?? null);
        setCurrentUserCode(user?.user_code ?? null);
        setCurrentUserRole(user?.role ?? null);
        setCurrentReportingContext(user?.reporting_context ?? null);
        setCurrentAssignedMunicipality(
          user?.assigned_municipality ?? null,
        );
        setCurrentAssignedBarangay(user?.assigned_barangay ?? null);
        setIsLoadingUserContext(false);
      }
    }

    void loadCurrentUser();

    return () => {
      isMounted = false;
    };
    }, []),
  );

  useEffect(() => {
    setCurrentStep((step) =>
      Math.min(step, Math.max(activeSteps.length - 1, 0)),
    );
  }, [activeSteps.length]);

  useEffect(() => {
    if (
      !isEditing ||
      hasAppliedFocusStep ||
      isLoadingRecord ||
      isLoadingUserContext ||
      !requestedFocusStep
    ) {
      return;
    }

    const focusStepIndex = activeSteps.findIndex(
      (step) =>
        step.toLowerCase() === requestedFocusStep.toLowerCase(),
    );

    if (focusStepIndex >= 0) {
      setCurrentStep(focusStepIndex);
    }

    setHasAppliedFocusStep(true);
  }, [
    activeSteps,
    hasAppliedFocusStep,
    isEditing,
    isLoadingRecord,
    isLoadingUserContext,
    requestedFocusStep,
  ]);

  useEffect(() => {
    if (isEditing || !isHealthcareDocumenterFlow) {
      return;
    }

    setForm((current) => ({
      ...current,
      triageStage: "Tertiary Triage",
      triageSystem:
        TERTIARY_TRIAGE_SYSTEM_OPTIONS.includes(
          current.triageSystem as (typeof TERTIARY_TRIAGE_SYSTEM_OPTIONS)[number],
        )
          ? current.triageSystem
          : "ESI",
      admittedAfterEd:
        current.admittedAfterEd === "Unknown" ? "" : current.admittedAfterEd,
      dischargedAfterEd:
        current.dischargedAfterEd === "Unknown"
          ? ""
          : current.dischargedAfterEd,
      xrayRequired:
        current.xrayRequired === "Unknown" ? "" : current.xrayRequired,
      ultrasoundRequired:
        current.ultrasoundRequired === "Unknown"
          ? ""
          : current.ultrasoundRequired,
      ctRequired: current.ctRequired === "Unknown" ? "" : current.ctRequired,
      mechanicalVentilationRequired:
        current.mechanicalVentilationRequired === "Unknown"
          ? ""
          : current.mechanicalVentilationRequired,
      alternativeIcuUsed:
        current.alternativeIcuUsed === "Unknown"
          ? ""
          : current.alternativeIcuUsed,
    }));
  }, [isEditing, isHealthcareDocumenterFlow]);

  useEffect(() => {
    if (!isHealthcareDocumenterFlow) {
      return;
    }

    setForm((current) =>
      current.triageStage === "Tertiary Triage"
        ? current
        : { ...current, triageStage: "Tertiary Triage" },
    );
  }, [isHealthcareDocumenterFlow]);

  useEffect(() => {
  if (isEditing || isSaResponderFlow) {
    return;
  }

  let isMounted = true;

  // Field Responder codes are shown as the victim code, but the database
  // requires them to be unique across all records.
  if (isFieldResponderFlow) {
    if (
      !currentUserId ||
      !form.incidentId ||
      isLoadingOwnResponderRecords
    ) {
      return;
    }

    const userCode = normalizeCasualtyUserCode(generatedUserCode);

    async function loadNextFieldResponderSequence() {
      try {
        const serverNextSequence =
          await getNextCasualtyIdSequence(
            userCode,
            "",
            { format: "victim" },
          );

        if (isMounted) {
          setNextCasualtySequence(serverNextSequence);
        }
        return;
      } catch (error) {
        console.warn(
          "Unable to count globally used victim codes:",
          error,
        );
      }

      const highestSequence = ownResponderRecords.reduce(
        (highest, record) => {
          const existingVictimCode =
            extractFieldResponderVictimCode(record)
              .trim()
              .toUpperCase();

          if (!existingVictimCode.startsWith(userCode)) {
            return highest;
          }

          const sequenceText =
            existingVictimCode.slice(userCode.length);

          if (!/^\d+$/.test(sequenceText)) {
            return highest;
          }

          const sequence = Number(sequenceText);

          return Number.isFinite(sequence)
            ? Math.max(highest, sequence)
            : highest;
        },
        0,
      );

      if (isMounted) {
        setNextCasualtySequence(highestSequence + 1);
      }
    }

    void loadNextFieldResponderSequence();

    return () => {
      isMounted = false;
    };
  }

  async function loadNextCasualtySequence() {
    const dateCode = formatCasualtyIdDate();
    const userCode =
      normalizeCasualtyUserCode(generatedUserCode);

    let nextSequence = 1;

    if (currentUserId) {
      try {
        const serverNextSequence =
          await getNextCasualtyIdSequence(
            userCode,
            dateCode,
            {
              incidentId:
                form.incidentId || undefined,
            },
          );

        nextSequence = serverNextSequence;
      } catch (error) {
        console.warn(
          "Unable to count synced victim IDs:",
          error,
        );
      }
    }

    if (isMounted) {
      setNextCasualtySequence(nextSequence);
    }
  }

  void loadNextCasualtySequence();

  return () => {
    isMounted = false;
  };
}, [
  currentUserId,
  form.incidentId,
  generatedUserCode,
  isEditing,
  isFieldResponderFlow,
  isSaResponderFlow,
  isLoadingOwnResponderRecords,
  ownResponderRecords,
]);

  useEffect(() => {
    if (isEditing) {
      return;
    }

    setForm((current) => ({
      ...current,
      userCode:
        current.userCode || generatedUserCode,
      victimCode:
        isFieldResponderFlow
          ? generateVictimCode(generatedUserCode, nextCasualtySequence)
          : current.victimCode,
      idNumber:
        isFieldResponderFlow
          ? generateVictimCode(generatedUserCode, nextCasualtySequence)
          : current.idNumber &&
              !isGeneratedCasualtyIdNumber(current.idNumber) &&
              !(isSaResponderFlow && current.idNumber.startsWith("CAS-UNIT-"))
            ? current.idNumber
            : isSaResponderFlow
              ? generateCasualtyUnitIdNumber(
                  currentAssignedMunicipality,
                  currentAssignedBarangay,
                )
              : generateCasualtyIdNumber(
                  generatedUserCode,
                  nextCasualtySequence,
                ),
    }));
  }, [
    currentAssignedBarangay,
    currentAssignedMunicipality,
    generatedUserCode,
    isEditing,
    isFieldResponderFlow,
    isSaResponderFlow,
    nextCasualtySequence,
  ]);

  useEffect(() => {
    if (isEditing) {
      return;
    }

    const allowedStages =
      getTriageStageOptionsForRole(
        currentUserRole,
        currentReportingContext,
      );

    setForm((current) => {
      const triageStage = allowedStages.includes(
        current.triageStage as TriageStageOption,
      )
        ? current.triageStage
        : allowedStages[0] ?? "Primary Triage";
      const allowedSystems = getAllowedTriageSystemOptions(triageStage);
      const currentSystemIsAllowed = allowedSystems.includes(
        current.triageSystem as TriageSystemOption,
      );
      const defaultTriageSystem =
        getDefaultTriageSystemForCurrentFlow();
      // Replace the old START initializer when a role has an explicit default.
      const shouldApplyRoleDefault =
        current.triageSystem === "START" &&
        (isFieldResponderFlow || isShortAmpResponderFlow);
      const nextTriageSystem = shouldApplyRoleDefault
        ? defaultTriageSystem
        : currentSystemIsAllowed
        ? current.triageSystem
        : allowedSystems.includes(
              defaultTriageSystem as TriageSystemOption,
            )
          ? defaultTriageSystem
          : allowedSystems[0] ?? "";
      if (
        triageStage === current.triageStage &&
        currentSystemIsAllowed &&
        !shouldApplyRoleDefault
      ) {
        return current;
      }

      return {
        ...current,
        triageStage,
        triageSystem: nextTriageSystem,
        triageAssessmentAnswers: currentSystemIsAllowed
          ? current.triageAssessmentAnswers
          : {},
        treatmentStrategy: current.treatmentStrategy,
      };
    });
  }, [
    currentReportingContext,
    currentUserRole,
    isFieldResponderFlow,
    isEditing,
    isShortAmpResponderFlow,
  ]);

  useEffect(() => {
    if (isEditing || !presetIncidentId || form.incidentName.trim()) {
      return;
    }

    const matchedIncident = incidents.find(
      (incident) => incident.id === presetIncidentId,
    );

    if (!matchedIncident) {
      return;
    }

    setForm((current) => ({
      ...current,
      incidentId: matchedIncident.id,
      incidentName: matchedIncident.incident_name,
    }));
  }, [form.incidentName, incidents, isEditing, presetIncidentId]);

  useEffect(() => {
    if (isEditing || !form.incidentId) {
      return;
    }

    const selectedIncident = incidents.find(
      (incident) => incident.id === form.incidentId,
    );

    if (!selectedIncident) {
      return;
    }

    const incidentMode = getIncidentTriageMode(selectedIncident);

    setForm((current) => {
      const isManualOnly = isManualOnlyTriageSystem(current.triageSystem);
      const nextMode: TriageAssistanceMode =
        incidentMode === "unassisted" ||
        (incidentMode === "both" && isManualOnly)
          ? "unassisted"
          : "assisted";
      const nextLocked = incidentMode !== "both" || isManualOnly;

      if (
        current.triageAssistanceLocked === nextLocked &&
        current.triageAssistanceMode === nextMode
      ) {
        return current;
      }

      return {
        ...current,
        triageAssistanceMode: nextMode,
        triageAssistanceLocked: nextLocked,
        triageAssessmentAnswers:
          current.triageAssistanceMode === nextMode
            ? current.triageAssessmentAnswers
            : {},
      };
    });
  }, [form.incidentId, incidents, isEditing]);

  useEffect(() => {
    if (
      isEditing ||
      !isFieldResponderFlow ||
      form.incidentId ||
      incidents.length !== 1
    ) {
      return;
    }

    const [onlyIncident] = incidents;

    setForm((current) => ({
      ...current,
      incidentId: onlyIncident.id,
      incidentName: onlyIncident.incident_name,
    }));
  }, [form.incidentId, incidents, isEditing, isFieldResponderFlow]);

  useEffect(() => {
    let isMounted = true;

    async function loadIncidentOptions() {
      const user = await getCurrentUser();

      if (!user) {
        if (isMounted) {
          setIncidents([]);
          setIncidentError(null);
          setIsUsingCachedIncidents(false);
          setIsLoadingIncidents(false);
        }
        return;
      }

      try {
        setIsLoadingIncidents(true);
        setIncidentError(null);

        const data = await getIncidents();

        if (isMounted) {
          setIncidents(data);
          setIsUsingCachedIncidents(false);
        }

        await cacheIncidents(user.id, data);
      } catch (error) {
        console.error("Failed to load incidents:", error);

        const cachedIncidents = await readCachedIncidents(user.id);

        if (isMounted) {
          if (cachedIncidents.length > 0) {
            setIncidents(cachedIncidents);
            setIsUsingCachedIncidents(true);
            setIncidentError(
              "You are offline. Showing the last saved incident list.",
            );
          } else {
            setIncidents([]);
            setIsUsingCachedIncidents(false);
            setIncidentError(
              "Unable to load disaster incidents. Connect to the internet once so the app can save the active incident list for offline use.",
            );
          }
        }
      } finally {
        if (isMounted) {
          setIsLoadingIncidents(false);
        }
      }
    }

    void loadIncidentOptions();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadResponderSafetyResponse() {
      if (
        isEditing ||
        (!isFieldResponderFlow && !isSaResponderFlow) ||
        !currentUserId ||
        !form.incidentId
      ) {
        if (isMounted) {
          setResponderSafetyResponse(null);
          setResponderSafetyResponseError(null);
          setIsLoadingResponderSafetyResponse(false);
        }
        return;
      }

      try {
        setIsLoadingResponderSafetyResponse(true);
        setResponderSafetyResponseError(null);

        const response = await getResponderSafetyResponse(form.incidentId);

        if (isMounted) {
          setResponderSafetyResponse(response);

          if (response) {
  setForm((current) => ({
    ...current,

    responderSafetyStatus:
      formatResponderSafetyStatusForForm(
        response.safety_status,
      ),

    responderArrivalTime:
      response.responder_arrived_at
        ? formatDateTimeForInput(
            new Date(response.responder_arrived_at),
          )
        : current.responderArrivalTime,

    responderArrivalTimeLocked:
      Boolean(response.responder_arrived_at),

    ppeUseTime: response.ppe_used_at
      ? formatDateTimeForInput(
          new Date(response.ppe_used_at),
        )
      : current.ppeUseTime,
  }));
          } else {
            setForm((current) => ({
            ...current,
            responderSafetyStatus: "",
            responderArrivalTime: "",
            responderArrivalTimeLocked: false,
            ppeUseTime: "",
          }));
          }
        }
      } catch (error) {
        console.error("Failed to load responder safety response:", error);

        if (isMounted) {
          setResponderSafetyResponse(null);
          setResponderSafetyResponseError(
            error instanceof Error
              ? error.message
              : "Unable to load responder safety response.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingResponderSafetyResponse(false);
        }
      }
    }

    void loadResponderSafetyResponse();

    return () => {
      isMounted = false;
    };
  }, [
    currentUserId,
    form.incidentId,
    isEditing,
    isFieldResponderFlow,
    isSaResponderFlow,
  ]);

  useEffect(() => {
    let isMounted = true;

    async function loadEvacuationCenterOptions() {
      const user = await getCurrentUser();

      if (!user || !form.incidentId) {
        setEvacuationCenters([]);
        setEvacuationCenterError(null);
        return;
      }

      try {
        setIsLoadingEvacuationCenters(true);
        setEvacuationCenterError(null);

        const data = await getEvacuationCenters(form.incidentId);

        if (isMounted) {
          setEvacuationCenters(data);
        }
      } catch (error) {
        console.error("Failed to load evacuation centers:", error);

        if (isMounted) {
          setEvacuationCenterError(
            error instanceof Error
              ? error.message
              : "Unable to load evacuation centers.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingEvacuationCenters(false);
        }
      }
    }

    void loadEvacuationCenterOptions();

    return () => {
      isMounted = false;
    };
  }, [form.incidentId]);

  useEffect(() => {
    let isMounted = true;

    async function loadFieldResponderRecordOptions() {
      if (
        isEditing ||
        (!isFieldResponderFlow && !isSaResponderFlow) ||
        !currentUserId ||
        !form.incidentId
      ) {
        if (isMounted) {
          setFieldResponderRecords([]);
          setFieldResponderRecordsError(null);
          setIsLoadingFieldResponderRecords(false);
        }
        return;
      }

      try {
        setIsLoadingFieldResponderRecords(true);
        setFieldResponderRecordsError(null);

        const data = await getCasualties({
          incidentId: form.incidentId,
          fieldResponderLinks: true,
        });

        if (isMounted) {
          setFieldResponderRecords(data);
        }
      } catch (error) {
        console.error("Failed to load Field Responder records:", error);

        if (isMounted) {
          setFieldResponderRecordsError(
            error instanceof Error
              ? error.message
              : "Unable to load Field Responder victim codes.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingFieldResponderRecords(false);
        }
      }
    }

    void loadFieldResponderRecordOptions();

    return () => {
      isMounted = false;
    };
  }, [
    currentUserId,
    form.incidentId,
    isEditing,
    isFieldResponderFlow,
    isSaResponderFlow,
  ]);

  useEffect(() => {
    let isMounted = true;

    async function loadHealthcareFacilityOptions() {
      const user = await getCurrentUser();

      if (!user) {
        if (isMounted) {
          setHealthcareFacilities([]);
          setHealthcareFacilityError(null);
          setIsLoadingHealthcareFacilities(false);
        }
        return;
      }

      try {
        setIsLoadingHealthcareFacilities(true);
        setHealthcareFacilityError(null);

        const data = await getHealthcareFacilities();

        if (isMounted) {
          setHealthcareFacilities(data);
        }
      } catch (error) {
        console.error("Failed to load healthcare facilities:", error);

        if (isMounted) {
          setHealthcareFacilityError(
            error instanceof Error
              ? error.message
              : "Unable to load healthcare facilities.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingHealthcareFacilities(false);
        }
      }
    }

    void loadHealthcareFacilityOptions();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
  let isMounted = true;

  async function loadOwnResponderRecords() {
    if (
      isEditing ||
      (!isFieldResponderFlow && !isSaResponderFlow) ||
      !currentUserId ||
      !form.incidentId
    ) {
      if (isMounted) {
        setOwnResponderRecords([]);
        setIsLoadingOwnResponderRecords(false);
      }

      return;
    }

    try {
      setIsLoadingOwnResponderRecords(true);
      setOwnResponderRecords([]);

      const data = await getCasualties({
        incidentId: form.incidentId,
      });

      if (isMounted) {
        setOwnResponderRecords(data);
      }
    } catch (error) {
      console.error(
        "Failed to load own responder records:",
        error,
      );

      if (isMounted) {
        setOwnResponderRecords([]);
      }
    } finally {
      if (isMounted) {
        setIsLoadingOwnResponderRecords(false);
      }
    }
  }

  void loadOwnResponderRecords();

  return () => {
    isMounted = false;
  };
}, [
  currentUserId,
  form.incidentId,
  isEditing,
  isFieldResponderFlow,
  isSaResponderFlow,
]);

  useEffect(() => {
    let isMounted = true;

    async function loadEditableRecord() {
      if (!casualtyId) {
        setExistingAttachments([]);
        setExistingAttachmentsError(null);
        setIsExistingAttachmentsVisible(false);
        setIsLoadingRecord(false);
        return;
      }

      try {
        setIsLoadingRecord(true);
        setLoadError(null);

        const [record, triageHistory, transportHistory] =
          await Promise.all([
            getCasualty(casualtyId),
            getCasualtyTriageHistory(casualtyId),
            getCasualtyTransportHistory(casualtyId),
          ]);

        let attachmentData: Attachment[] = [];
        try {
          attachmentData = await getAttachments(casualtyId);
        } catch (error) {
          console.error("Failed to load previously attached photos:", error);
          if (isMounted) {
            setExistingAttachmentsError(
              error instanceof Error
                ? error.message
                : "Unable to load previously attached photos.",
            );
          }
        }

        if (isMounted) {
          const mappedForm = mapRecordToForm(
            record,
            triageHistory[0],
            transportHistory[0],
          );
          setForm(mappedForm);
          setInitialTriageSignature(
            getTriageFormSignature(mappedForm),
          );
          setInitialTransportSignature(
            getTransportFormSignature(mappedForm),
          );
          setInitialTreatmentSignature(
            getTreatmentFormSignature(mappedForm),
          );
           setInitialFacilityEncounterSignature(
             getFacilityEncounterFormSignature(mappedForm),
           );
          setExistingAttachments(attachmentData);
          setExistingAttachmentsError(null);
        }
      } catch (error) {
        console.error("Failed to load victim for editing:", error);

        if (isMounted) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Unable to load victim for editing.",
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingRecord(false);
        }
      }
    }

    void loadEditableRecord();

    return () => {
      isMounted = false;
    };
  }, [casualtyId]);

  function updateResponderArrivalTime(value: string) {
  setForm((current) => {
    if (current.responderArrivalTimeLocked) {
      return current;
    }

    const isValidArrivalTime =
      getValidDateTimeInput(value) !== null;

    return {
      ...current,
      responderArrivalTime: value,
      responderArrivalTimeLocked:
        isValidArrivalTime
          ? true
          : current.responderArrivalTimeLocked,
    };
  });
}

  function updateField<K extends keyof FormState>(
    key: K,
    value: FormState[K],
  ) {
    setForm((current) => {
      if (isResponderEditLockedStep) {
        const currentValue = current[key];

        if (
          typeof currentValue === "string" &&
          currentValue.trim().length > 0
        ) {
          return current;
        }
      }

      if (key === "triageSystem") {
        const nextSystem = String(value);
        const manualOnly = isManualOnlyTriageSystem(nextSystem);
        const nextTriageMode = current.triageAssistanceLocked
          ? current.triageAssistanceMode
          : manualOnly
            ? "unassisted"
            : "assisted";

        return {
          ...current,
          [key]: value,
          triageSystemOther:
            value === "Other" ? current.triageSystemOther : "",
          triageAssessmentAnswers: {},
          triageAssistanceMode: nextTriageMode,
          triageAssistanceLocked: current.triageAssistanceLocked,
          treatmentStrategy: current.treatmentStrategy,
        };
      }

      if (key === "triageStage") {
        const nextStage = String(value);
        const allowedSystems = getAllowedTriageSystemOptions(nextStage);
        const currentSystemIsAllowed = allowedSystems.includes(
          current.triageSystem as TriageSystemOption,
        );

        return {
          ...current,
          [key]: value,
          triageSystem: currentSystemIsAllowed
            ? current.triageSystem
            : allowedSystems[0] ?? "",
          triageSystemOther:
            currentSystemIsAllowed && current.triageSystem === "Other"
              ? current.triageSystemOther
              : "",
          triageAssessmentAnswers: {},
          triageAssistanceMode: current.triageAssistanceLocked
            ? current.triageAssistanceMode
            : "assisted",
          triageAssistanceLocked: current.triageAssistanceLocked,
          treatmentStrategy: current.treatmentStrategy,
        };
      }

      if (key === "dateOfBirth") {
        const calculatedAge = calculateAgeFromDateOfBirth(String(value));

        return {
          ...current,
          [key]: value,
          age: calculatedAge || current.age,
        };
      }

      if (key === "patientIdentified" && value === "No") {
        return {
          ...current,
          [key]: value,
          age: "",
          firstName: "",
          middleName: "",
          lastName: "",
          sex: isHealthcareDocumenterFlow ? current.sex : "",
          dateOfBirth: "",
          newborn: "",
          pregnant: "",
          religion: "",
          contactNumber: "",
        };
      }

      if (key === "patientFor") {
        const nextPatientFor = String(value);

        return {
          ...current,
          [key]: value,
          conditionBeforeRelease:
            nextPatientFor === "Release"
              ? current.conditionBeforeRelease
              : "",
          releaseMedicalContact:
            nextPatientFor === "Release" ? current.releaseMedicalContact : "",
          releaseLiabilityAccepted:
            nextPatientFor === "Release"
              ? current.releaseLiabilityAccepted
              : "",
          conditionBeforeTransfer:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.conditionBeforeTransfer
              : "",
          transferMedicalContact:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.transferMedicalContact
              : "",
          transferPrecaution:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.transferPrecaution
              : "",
          receivingFacilityText:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.receivingFacilityText
              : "",
          usedEmsVehicle:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.usedEmsVehicle
              : "",
          emsVehicleType:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.emsVehicleType
              : "",
          vehicleMakeModelPlate:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.vehicleMakeModelPlate
              : "",
          patientReceivedByPhysician:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.patientReceivedByPhysician
              : "",
          patientReceivedByNurse:
            nextPatientFor === "Referral or Transfer to Health Facility"
              ? current.patientReceivedByNurse
              : "",
        };
      }

      if (key === "conditionBeforeRelease" && value !== "Dead") {
        return {
          ...current,
          [key]: value,
          releaseMedicalContact: "",
        };
      }

      if (key === "conditionBeforeTransfer" && value !== "Dead") {
        return {
          ...current,
          [key]: value,
          transferMedicalContact: "",
        };
      }

      if (key === "usedEmsVehicle" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          emsVehicleType: "",
        };
      }

      if (key === "admittedAfterEd" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          hospitalAdmissionTime: "",
          admittedToUnit: "",
          icuAdmissionTime: "",
          mechanicalVentilationRequired: "",
          ventilationStartTime: "",
          ventilationEndTime: "",
          alternativeIcuUsed: "",
          currentlyAdmittedInIcu: "",
          transferredToWard: "",
          icuTransferOutTime: "",
        };
      }

      if (key === "dischargedAfterEd" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          hospitalDischargeTime: "",
        };
      }

      if (key === "resuscitationRoomUsed" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          edResuscitationTime: "",
        };
      }

      if (key === "surgicalInterventionRequired" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          surgicalInterventionStartTime: "",
          surgicalInterventionEndTime: "",
          operatingRoomUsed: "",
          operatingRoomTime: "",
        };
      }

      if (key === "operatingRoomUsed" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          operatingRoomTime: "",
        };
      }

      if (key === "xrayRequired" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          xrayTime: "",
        };
      }

      if (key === "ultrasoundRequired" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          ultrasoundTime: "",
        };
      }

      if (key === "ctRequired" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          ctTime: "",
        };
      }

      if (key === "admittedToUnit") {
        const nextUnit = String(value);
        const unitChanged =
          current.admittedToUnit !== nextUnit;

        const usesGeneralUnitAdmission =
          nextUnit === "Ward" ||
          nextUnit === "Other Unit";

        return {
          ...current,
          [key]: value,

          otherAdmittedUnit:
            nextUnit === "Other Unit" && !unitChanged
              ? current.otherAdmittedUnit
              : "",

          unitAdmissionTime:
            usesGeneralUnitAdmission && !unitChanged
              ? current.unitAdmissionTime
              : "",

          icuAdmissionTime:
            nextUnit === "ICU" && !unitChanged
              ? current.icuAdmissionTime
              : "",

          mechanicalVentilationRequired:
            nextUnit === "ICU" && !unitChanged
              ? current.mechanicalVentilationRequired
              : "",

          ventilationStartTime:
            nextUnit === "ICU" && !unitChanged
              ? current.ventilationStartTime
              : "",

          ventilationEndTime:
            nextUnit === "ICU" && !unitChanged
              ? current.ventilationEndTime
              : "",

          alternativeIcuUsed:
            nextUnit === "ICU" && !unitChanged
              ? current.alternativeIcuUsed
              : "",

          currentlyAdmittedInIcu:
            nextUnit === "ICU" && !unitChanged
              ? current.currentlyAdmittedInIcu
              : "",

          transferredToWard:
            nextUnit === "ICU" && !unitChanged
              ? current.transferredToWard
              : "",

          icuTransferOutTime:
            nextUnit === "ICU" && !unitChanged
              ? current.icuTransferOutTime
              : "",
        };
      }

      if (key === "mechanicalVentilationRequired" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          ventilationStartTime: "",
          ventilationEndTime: "",
        };
      }

      if (key === "transferredToWard" && value !== "Yes") {
        return {
          ...current,
          [key]: value,
          icuTransferOutTime: "",
        };
      }

      return {
        ...current,
        [key]: value,
      };
    });
  }

  function changeTriageAssistanceMode(
    nextMode: TriageAssistanceMode,
  ) {
    if (form.triageAssistanceLocked) {
      return;
    }

    if (
      nextMode === "assisted" &&
      isManualOnlyTriageSystem(form.triageSystem)
    ) {
      Alert.alert(
        "Manual triage only",
        "No assisted assessment is available for this triage system. Select the final triage manually.",
      );
      return;
    }

  if (nextMode === form.triageAssistanceMode) {
    return;
  }

  const hasExistingAnswers = Object.values(
    form.triageAssessmentAnswers,
  ).some(Boolean);

    if (
      form.triageAssistanceMode === "unassisted" &&
      nextMode === "assisted" &&
      hasExistingAnswers
    ) {
      if (Platform.OS === "web") {
        const confirmed = window.confirm(
          "Switch to Assisted Triage?\n\n" +
            "Your current assessment answers will be cleared before switching to Assisted mode.",
        );

        if (!confirmed) {
          return;
        }

        setForm((current) => ({
          ...current,
          triageAssistanceMode: "assisted",
          triageAssistanceLocked: false,
          triageAssessmentAnswers: {},
        }));

        return;
      }

      Alert.alert(
        "Switch to Assisted Triage?",
        "Your current assessment answers will be cleared before switching to Assisted mode.",
        [
          {
            text: "Cancel",
            style: "cancel",
          },
          {
            text: "Switch & Reset",
            style: "destructive",
            onPress: () => {
              setForm((current) => ({
                ...current,
                triageAssistanceMode: "assisted",
                triageAssistanceLocked: false,
                triageAssessmentAnswers: {},
              }));
            },
          },
        ],
      );

      return;
    }

    setForm((current) => {
      const nextAnswers = {
        ...current.triageAssessmentAnswers,
      };

      if (nextMode === "unassisted") {
        delete nextAnswers.finalTriage;
      }

      return {
        ...current,
        triageAssistanceMode: nextMode,
        triageAssistanceLocked: current.triageAssistanceLocked,
        triageAssessmentAnswers: nextAnswers,
      };
    });
  }

function handleTriageAssessmentDone() {
  if (
    (form.triageAssistanceMode === "unassisted" ||
      isManualOnlyTriageSystem(form.triageSystem)) &&
    !form.triageAssessmentAnswers.finalTriage
  ) {
    const message =
      "Select a Final Triage before completing this manual assessment.";

    if (Platform.OS === "web") {
      window.alert(
        `Final triage required\n\n${message}`,
      );
    } else {
      Alert.alert(
        "Final triage required",
        message,
      );
    }

    return;
  }

  setIsTriageAssessmentVisible(false);
}

  function updateTriageAssessmentAnswer(
  key: string,
  value: string,
) {
  setForm((current) => {
    // Assisted mode must not allow the user
    // to manually select Final Triage.
    if (
      key === "finalTriage" &&
      current.triageAssistanceMode === "assisted" &&
      !isManualOnlyTriageSystem(current.triageSystem)
    ) {
      return current;
    }

    const nextAnswers = {
      ...current.triageAssessmentAnswers,
    };

    if (value) {
      nextAnswers[key] = value;
    } else {
      delete nextAnswers[key];
    }

    // Assisted:
    // automatically calculate Final Triage.
    if (
      current.triageAssistanceMode === "assisted" &&
      !isManualOnlyTriageSystem(current.triageSystem)
    ) {
  return {
    ...current,

    triageAssistanceLocked:
      current.triageAssistanceLocked ||
      Boolean(value),

    triageAssessmentAnswers:
      syncCalculatedFinalTriageAnswer(
        current.triageSystem,
        nextAnswers,
      ),
  };
}

    // Unassisted:
    // keep exactly what the user selected.
    return {
      ...current,
      triageAssessmentAnswers: nextAnswers,
    };
  });
}

  function getDefaultTriageStageForCurrentFlow(): TriageStageOption {
    if (isHealthcareDocumenterFlow) {
      return "Tertiary Triage";
    }

    if (isSaResponderFlow) {
      return "Secondary Triage";
    }

    return "Primary Triage";
  }

  function getDefaultTriageSystemForCurrentFlow(): string {
    if (isFieldResponderFlow) {
      return "SIEVE";
    }

    if (isShortAmpResponderFlow) {
      return "SORT";
    }

    const defaultStage = getDefaultTriageStageForCurrentFlow();
    return getAllowedTriageSystemOptions(defaultStage)[0] ?? "START";
  }

  function buildFreshCreateForm(
    current: FormState,
    sequence = nextCasualtySequence,
  ): FormState {
    return {
  ...initialForm,

  responderSafetyStatus:
    hasSavedResponderSafetyResponse
      ? formatResponderSafetyStatusForForm(
          responderSafetyResponse.safety_status,
        )
      : "",

  responderArrivalTime:
    hasSavedResponderSafetyResponse &&
    responderSafetyResponse.responder_arrived_at
      ? formatDateTimeForInput(
          new Date(
            responderSafetyResponse.responder_arrived_at,
          ),
        )
      : "",

  responderArrivalTimeLocked:
    hasSavedResponderSafetyResponse &&
    Boolean(
      responderSafetyResponse.responder_arrived_at,
    ),

  ppeUseTime:
    hasSavedResponderSafetyResponse &&
    responderSafetyResponse.ppe_used_at
      ? formatDateTimeForInput(
          new Date(responderSafetyResponse.ppe_used_at),
        )
      : "",
      idNumber: isFieldResponderFlow
        ? generateVictimCode(generatedUserCode, sequence)
        : isSaResponderFlow
        ? generateCasualtyUnitIdNumber(
            currentAssignedMunicipality,
            currentAssignedBarangay,
          )
        : generateCasualtyIdNumber(generatedUserCode, sequence),
      userCode: generatedUserCode,
      incidentId: (current.incidentId || presetIncidentId) ?? "",
      incidentName: (current.incidentName || presetIncidentName) ?? "",
      triageStage: getDefaultTriageStageForCurrentFlow(),
      triageSystem: getDefaultTriageSystemForCurrentFlow(),
      triageAssistanceMode: current.triageAssistanceMode,
      triageAssistanceLocked: current.triageAssistanceLocked,
      triageTime: "",
      transportRequired: "Unknown",
      transportMode: "Unknown",
      emsUnitType: "Unknown",
      treatmentStrategy: "Unknown",
      transferredOutOfHospital: "Unknown",
      soughtEdCare: "Unknown",
      admittedAfterEd: isHealthcareDocumenterFlow ? "" : "Unknown",
      dischargedAfterEd: isHealthcareDocumenterFlow ? "" : "Unknown",
      xrayRequired: isHealthcareDocumenterFlow ? "" : "Unknown",
      ultrasoundRequired: isHealthcareDocumenterFlow ? "" : "Unknown",
      ctRequired: isHealthcareDocumenterFlow ? "" : "Unknown",
      mechanicalVentilationRequired: isHealthcareDocumenterFlow
        ? ""
        : "Unknown",
      alternativeIcuUsed: isHealthcareDocumenterFlow ? "" : "Unknown",
      died: "Unknown",
      reachedHospital: "Unknown",
      medicalContactBeforeDeath: "Unknown",
      finalDisposition: "Unknown",
    };
  }

  function resetForNextCasualty() {
    const nextSequence = nextCasualtySequence + 1;
    setNextCasualtySequence(nextSequence);
    setCurrentStep(0);

    setSelectedPhoto(null);
    setSelectedVictimPhotos([]);
    setSelectedPcrPhotos([]);

    setSelectedFieldResponderRecordId(null);
    setActiveChoiceSheet(null);
    setChoiceSearchQuery("");
    setIsTriageAssessmentVisible(false);
    setIsDatePickerVisible(false);

    setForm((current) => buildFreshCreateForm(current, nextSequence));
  }

  function closeSubmissionFeedback() {
    const feedback = submissionFeedback;

    setSubmissionFeedback(null);

    if (feedback?.goBackOnClose) {
      resetForNextCasualty();
      router.setParams({
        editId: undefined,
        focusStep: undefined,
        returnToDetail: undefined,
      });
      router.back();
      return;
    }

    if (feedback?.onCloseRoute) {
      router.replace(feedback.onCloseRoute as never);
      return;
    }

    if (feedback?.resetOnClose !== false) {
      resetForNextCasualty();
    }
  }

  function showSubmissionError(
    title: string,
    error: unknown,
    fallbackMessage: string,
  ) {
    const message =
      error instanceof Error && error.message.trim()
        ? error.message
        : fallbackMessage;

    setValidationWarning(message);
    setSubmissionFeedback({
      title,
      message,
      tone: "error",
      resetOnClose: false,
    });
  }

  function getCasualtyDraftTitle(): string {
    const roleLabel = isFieldResponderFlow
      ? "Field Responder"
        : isMinorIncidentDocumenterFlow
          ? MINOR_INCIDENT_DOCUMENTER_LABEL
        : isSaResponderFlow
          ? AMP_RESPONDER_SHORT_LABEL
        : isHealthcareDocumenterFlow
          ? "HCFD"
          : "Victim";
    const recordLabel =
      form.victimCode.trim() ||
      form.idNumber.trim() ||
      form.incidentName.trim() ||
      "Untitled";

    return `${roleLabel} victim - ${recordLabel}`;
  }

  async function clearLoadedDraftAfterSave() {
    if (!loadedDraftId) {
      return;
    }

    try {
      await deleteLocalFormDraft(loadedDraftId);
      setLoadedDraftId(null);
    } catch (error) {
      console.warn("Unable to remove submitted draft:", error);
    }
  }

  function clearDraftResumeState() {
    if (!draftIdParam) {
      return;
    }

    // Keep the saved draft available in Drafts, but stop this screen from
    // rehydrating it after the form has been reset for a new victim.
    draftLoadAttemptedRef.current = draftIdParam;
    setLoadedDraftId(null);
    router.setParams({ draftId: undefined });
  }

  async function handleSaveDraft() {
    try {
      setIsSavingDraft(true);

      await saveLocalFormDraft({
        id: loadedDraftId,
        formType: "casualty",
        title: getCasualtyDraftTitle(),
        payload: {
          form,
          selectedPhoto,
          selectedVictimPhotos,
          selectedPcrPhotos,
          currentStep,
        },
      });

      clearDraftResumeState();
      resetForNextCasualty();
      setSubmissionFeedback({
        title: "Saved as draft",
        message:
          "This victim form was saved on this device. Open Drafts to continue it later.",
        resetOnClose: false,
      });
    } catch (error) {
      console.error("Failed to save victim draft:", error);
      Alert.alert(
        "Unable to save draft",
        error instanceof Error
          ? error.message
          : "Please try saving the draft again.",
      );
    } finally {
      setIsSavingDraft(false);
    }
  }

  function openChoiceSheet(sheetName: ChoiceSheetName) {
    setChoiceSearchQuery("");
    setActiveChoiceSheet(sheetName);
  }

  function applyFieldResponderRecord(
    record: CasualtyRecord,
    victimCode: string,
  ) {
    const mappedForm = mapRecordToForm(record);
    const secondarySystems =
      getAllowedTriageSystemOptions("Secondary Triage");
    const currentTriageSystemIsSecondary = secondarySystems.includes(
      form.triageSystem as TriageSystemOption,
    );

    setSelectedFieldResponderRecordId(record.id);
    setForm((current) => ({
      ...current,
      victimCode,
      patientIdentified:
        current.patientIdentified || mappedForm.patientIdentified,
      idNumber: mappedForm.idNumber,
      age: mappedForm.age,
      firstName: mappedForm.firstName,
      middleName: mappedForm.middleName,
      lastName: mappedForm.lastName,
      sex: mappedForm.sex,
      dateOfBirth: mappedForm.dateOfBirth,
      contactNumber: mappedForm.contactNumber,
      houseStreet: mappedForm.houseStreet,
      barangay: mappedForm.barangay,
      municipality: mappedForm.municipality,
      province: mappedForm.province,
      region: mappedForm.region,
      incidentId: mappedForm.incidentId,
      incidentName: mappedForm.incidentName,
      currentLocation:
        current.currentLocation || mappedForm.currentLocation,
      evacuationCenterId: mappedForm.evacuationCenterId,
      evacuationCenter: mappedForm.evacuationCenter,
      latitude: current.latitude || mappedForm.latitude,
      longitude: current.longitude || mappedForm.longitude,
      casualtyStatus:
        current.casualtyStatus || mappedForm.casualtyStatus,
      severity: current.severity || mappedForm.severity,
      healthcareFacilityId:
        current.healthcareFacilityId || mappedForm.healthcareFacilityId,
      healthcareFacility:
        current.healthcareFacility || mappedForm.healthcareFacility,
      hospitalName: current.hospitalName || mappedForm.hospitalName,
      visibleInjury:
        current.visibleInjury || mappedForm.visibleInjury,
      medicalCondition:
        current.medicalCondition || mappedForm.medicalCondition,
      assistanceNeeded:
        current.assistanceNeeded || mappedForm.assistanceNeeded,
      assistanceProvided:
        current.assistanceProvided || mappedForm.assistanceProvided,
      remarks: mappedForm.remarks,
      triageStage: "Secondary Triage",
      triageSystem: currentTriageSystemIsSecondary
        ? current.triageSystem
        : secondarySystems[0] ?? "",
      triageAssessmentAnswers: currentTriageSystemIsSecondary
        ? current.triageAssessmentAnswers
      : {},
      triageAssistanceMode: mappedForm.triageAssistanceMode,
      triageAssistanceLocked: true,
    }));
  }

  function resolveSelectedFieldResponderRecordId(): string | null {
    if (
      selectedFieldResponderRecordId &&
      fieldResponderRecords.some(
        (record) => record.id === selectedFieldResponderRecordId,
      )
    ) {
      return selectedFieldResponderRecordId;
    }

    const selectedVictimCode = form.victimCode.trim().toLowerCase();

    if (!selectedVictimCode) {
      return null;
    }

    const matchingOptions = fieldResponderVictimCodeOptions.filter(
      (option) =>
        option.victimCode.trim().toLowerCase() === selectedVictimCode,
    );

    return matchingOptions.length === 1
      ? matchingOptions[0].record.id
      : null;
  }

  function openTriageAssessment() {
    if (!form.triageSystem.trim()) {
      Alert.alert(
        "Triage system required",
        "Select a triage system before opening the assessment.",
      );
      return;
    }

    if (getAppendixQuestionsForSystem(form.triageSystem).length === 0) {
      Alert.alert(
        "Assessment unavailable",
        "No assessment questions are configured for this triage system yet.",
      );
      return;
    }

    setIsTriageAssessmentVisible(true);
  }

  function isActiveChoiceSheetSearchable(): boolean {
    return (
      activeChoiceSheet === "incident" ||
      activeChoiceSheet === "fieldResponderVictimCode" ||
      activeChoiceSheet === "evacuationCenter" ||
      activeChoiceSheet === "healthcareFacility" ||
      activeChoiceSheet === "disasterType"
    );
  }

  function failValidation(
  title: string,
  message: string,
): false {
  setValidationWarning(message);

  Alert.alert(
    title,
    message,
  );

  return false;
}

  function validateOptionalDateTime(
    value: string,
    title: string,
    label: string,
  ): boolean {
    if (!value.trim()) {
      return true;
    }

    if (getValidDateTimeInput(value)) {
      return true;
    }

    Alert.alert(title, `Enter ${label} using mm/dd/yyyy hh:mm.`);
    return false;
  }

  function hasTriageAssessmentAnswer(): boolean {
    if (isManualOnlyTriageSystem(form.triageSystem)) {
      return Boolean(form.triageAssessmentAnswers.finalTriage);
    }

    return getAppendixQuestionsForSystem(form.triageSystem).some(
      (question) =>
        question.key !== "finalTriage" &&
        Boolean(form.triageAssessmentAnswers[question.key]),
    );
  }

  function validateMinimumTriageAssessmentAnswer(): boolean {
    const questions = getAppendixQuestionsForSystem(form.triageSystem);

    if (questions.length === 0) {
      return true;
    }

    if (!hasTriageAssessmentAnswer()) {
  Alert.alert(
    isManualOnlyTriageSystem(form.triageSystem)
      ? "Final triage required"
      : "Assessment answer required",
    isManualOnlyTriageSystem(form.triageSystem)
      ? "Select a Final Triage before continuing."
      : "Answer at least one triage assessment item before continuing.",
  );

  return false;
}

if (
  form.triageAssistanceMode === "unassisted" &&
  !form.triageAssessmentAnswers.finalTriage
) {
  Alert.alert(
    "Final triage required",
    "Select a Final Triage before continuing with an unassisted assessment.",
  );

  return false;
}

return true;
  }

  function validatePartialCurrentStep(): boolean {
    switch (stepName) {
      case "Safety":
        if (
          (isFieldResponderFlow || isSaResponderFlow) &&
          !form.incidentId &&
          currentUserId &&
          !canSaveWithOfflineIncidentPlaceholder
        ) {
          Alert.alert(
            "Incident required",
            "Select the active incident before submitting this victim.",
          );
          openChoiceSheet("incident");
          return false;
        }

        if (hasSavedResponderSafetyResponse) {
          return true;
        }

        if (isLoadingResponderSafetyResponse) {
          Alert.alert(
            "Responder safety loading",
            "Please wait while the app checks if you already answered responder safety for this incident.",
          );
          return false;
        }

        if (!form.responderSafetyStatus.trim()) {
          Alert.alert(
            "Safety response required",
            "Answer Are you safe? before continuing.",
          );
          return false;
        }

        if (!form.responderArrivalTime.trim()) {
  Alert.alert(
    "Responder arrival time required",
    "Enter the Time of Arrival of Responder on Scene before continuing.",
  );
  return false;
}

if (
  !validateOptionalDateTime(
    form.responderArrivalTime,
    "Invalid responder arrival time",
    "Time of Arrival of Responder on Scene",
  )
) {
  return false;
}

        if (!form.ppeUseTime.trim()) {
          Alert.alert(
            "PPE time required",
            "Enter the Time of PPE Use before continuing.",
          );
          return false;
        }

        return validateOptionalDateTime(
          form.ppeUseTime,
          "Invalid PPE time",
          "Time of PPE Use",
        );

      case "Intro":
      case "General Information":
      case "Incident":
        if (
          !form.incidentId &&
          currentUserId &&
          !canSaveWithOfflineIncidentPlaceholder
        ) {
          Alert.alert(
            "Incident required",
            "Select the incident before submitting this victim.",
          );
          return false;
        }

        if (!isInRange(form.latitude, -90, 90)) {
          Alert.alert(
            "Invalid latitude",
            "Latitude must be from -90 to 90.",
          );
          return false;
        }

        if (!isInRange(form.longitude, -180, 180)) {
          Alert.alert(
            "Invalid longitude",
            "Longitude must be from -180 to 180.",
          );
          return false;
        }

        return (
          validateOptionalDateTime(
            form.arrivedFacilityTime,
            "Invalid arrival time",
            "arrival time",
          ) &&
          validateOptionalDateTime(
            form.disasterPlanActivationTime,
            "Invalid activation time",
            "disaster plan activation time",
          )
        );

      case "Info":
      case "Patient Information":
      case "Personal":
        if (isSaResponderFlow && !form.victimCode.trim()) {
          Alert.alert(
            "Victim code required",
            "Enter the victim code before continuing.",
          );
          return false;
        }

        if (
  isSaResponderFlow &&
  isLoadingOwnResponderRecords
) {
  Alert.alert(
    "Checking victim code",
    "Please wait while the app checks this victim code.",
  );
  return false;
}

if (
  isSaResponderFlow &&
  victimCodeAlreadyExists
) {
  Alert.alert(
    "Victim code already exists",
      `Victim code ${form.victimCode.trim()} already exists for this incident under ${isMinorIncidentDocumenterFlow ? MINOR_INCIDENT_DOCUMENTER_LABEL : AMP_RESPONDER_FULL_LABEL}. Please use a different victim code.`,
  );
  return false;
}

        if (form.dateOfBirth.trim()) {
          const dateOfBirth = getValidDateInput(form.dateOfBirth);

          if (!dateOfBirth) {
            Alert.alert(
              "Invalid date of birth",
              "Enter a valid date using mm/dd/yyyy.",
            );
            return false;
          }

          if (dateOfBirth > new Date()) {
            Alert.alert(
              "Invalid date of birth",
              "Date of birth cannot be in the future.",
            );
            return false;
          }
        }

        return true;

      case "Triage":

      if (
  isFieldResponderFlow &&
  isLoadingOwnResponderRecords
) {
  Alert.alert(
    "Checking victim code",
    "Please wait while the app checks this victim code.",
  );
  return false;
}

if (
  isFieldResponderFlow &&
  victimCodeAlreadyExists
) {
  Alert.alert(
    "Victim code already exists",
    `Victim code ${form.victimCode.trim()} already exists for this incident under Field Responder. Please use a different victim code.`,
  );
  return false;
}
        return (
          validateMinimumTriageAssessmentAnswer() &&
          validateOptionalDateTime(
            form.triageTime,
            "Invalid triage time",
            "triage time",
          ) &&
          (!isShortAmpResponderFlow ||
            validateOptionalDateTime(
              form.stabilizedTime,
              "Invalid stabilized time",
              "stabilized time",
            ))
        );

      case "Management": {
        if (
          form.numberOfOperatingRooms.trim() &&
          parseOptionalInteger(form.numberOfOperatingRooms) === undefined
        ) {
          Alert.alert(
            "Invalid operating room count",
            "Enter the number of operating rooms as a whole number.",
          );
          return false;
        }

        const dateFields: Array<[string, string, string]> = [
          [
            form.edResuscitationTime,
            "Invalid resuscitation time",
            "resuscitation room use time",
          ],
          [
            form.surgicalInterventionStartTime,
            "Invalid surgery time",
            "surgical intervention time",
          ],
          [
            form.operatingRoomTime,
            "Invalid operating room time",
            "operating room use time",
          ],
          [form.xrayTime, "Invalid X-ray time", "X-ray use time"],
          [
            form.ultrasoundTime,
            "Invalid ultrasound time",
            "ultrasound use time",
          ],
          [form.ctTime, "Invalid CT scan time", "CT scan use time"],
          [
            form.unitAdmissionTime,
            "Invalid unit admission time",
            "unit admission time",
          ],
          [
            form.icuAdmissionTime,
            "Invalid ICU admission time",
            "ICU admission time",
          ],
          [
            form.ventilationStartTime,
            "Invalid ventilation time",
            "mechanical ventilation use time",
          ],
          [
            form.ventilationEndTime,
            "Invalid ventilation time",
            "mechanical ventilation discontinuation time",
          ],
        ];

        if (
          form.admittedToUnit === "Other Unit" &&
          !form.otherAdmittedUnit.trim()
        ) {
          Alert.alert(
            "Other unit required",
            "Enter the unit where the patient was admitted.",
          );
          return false;
        }

        if (
          (form.admittedToUnit === "Ward" ||
            form.admittedToUnit === "Other Unit") &&
          !form.unitAdmissionTime.trim()
        ) {
          Alert.alert(
            "Admission time required",
            form.admittedToUnit === "Ward"
              ? "Enter the Ward Admission Time."
              : "Enter the Other Unit Admission Time.",
          );
          return false;
        }

        return dateFields.every(([value, title, label]) =>
          validateOptionalDateTime(value, title, label),
        );
      }

      case "Disposition": {
      if (
        !form.dischargedAfterEd.trim()
      ) {
        Alert.alert(
          "Discharge status required",
          "Select whether the patient was discharged from hospital.",
        );
        return false;
      }

      if (
        form.dischargedAfterEd === "Yes" &&
        !form.hospitalDischargeTime.trim()
      ) {
        Alert.alert(
          "Discharge time required",
          "Enter the time of hospital discharge.",
        );
        return false;
      }

      if (
        form.hospitalDischargeTime.trim() &&
        !getValidDateTimeInput(
          form.hospitalDischargeTime,
        )
      ) {
        Alert.alert(
          "Invalid discharge time",
          "Enter discharge time using mm/dd/yyyy hh:mm.",
        );
        return false;
      }

      return true;
    }

      case "Transport": {
        if (
          isSaResponderFlow &&
          !form.patientFor.trim()
        ) {
          Alert.alert(
            "Patient disposition required",
            "Select Pending Departure, Release, or Referral/Transfer to Health Facility.",
          );
          return false;
        }

        if (
          isSaResponderFlow &&
          form.conditionBeforeTransfer === "Dead" &&
          !form.transferMedicalContact.trim()
        ) {
          Alert.alert(
            "Medical contact required",
            "Select whether the dead patient had medical contact.",
          );
          return false;
        }

        if (
          isSaResponderFlow &&
          form.conditionBeforeRelease === "Dead" &&
          !form.releaseMedicalContact.trim()
        ) {
          Alert.alert(
            "Medical contact required",
            "Select whether the dead patient had medical contact.",
          );
          return false;
        }

        if (
          isSaResponderFlow &&
          !isShortAmpResponderFlow &&
          form.usedEmsVehicle === "Yes" &&
          !form.emsVehicleType.trim()
        ) {
          Alert.alert(
            "EMS vehicle type required",
            "Select BLS or ALS for the EMS vehicle.",
          );
          return false;
        }

        const arrivedSceneAt = form.arrivedSceneTime.trim()
          ? getValidDateTimeInput(form.arrivedSceneTime)
          : null;
        const departedSceneAt = form.departedSceneTime.trim()
          ? getValidDateTimeInput(form.departedSceneTime)
          : null;
        const arrivedFacilityAt = form.arrivedFacilityTime.trim()
          ? getValidDateTimeInput(form.arrivedFacilityTime)
          : null;

        if (form.arrivedSceneTime.trim() && !arrivedSceneAt) {
          Alert.alert(
            "Invalid EMS scene arrival time",
            "Enter EMS scene arrival time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (form.departedSceneTime.trim() && !departedSceneAt) {
          Alert.alert(
            "Invalid departed time",
            "Enter departed scene time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (form.arrivedFacilityTime.trim() && !arrivedFacilityAt) {
          Alert.alert(
            "Invalid arrival time",
            "Enter arrived facility time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (
          arrivedSceneAt &&
          departedSceneAt &&
          departedSceneAt < arrivedSceneAt
        ) {
          Alert.alert(
            "Invalid transport times",
            "Departed scene time cannot be before EMS scene arrival time.",
          );
          return false;
        }

        if (
          departedSceneAt &&
          arrivedFacilityAt &&
          arrivedFacilityAt < departedSceneAt
        ) {
          Alert.alert(
            "Invalid transport times",
            "Arrived facility time cannot be before departed scene time.",
          );
          return false;
        }

        return true;
      }

      case "Treatment": {
        if (isFieldResponderFlow) {
          if (!form.treatmentStrategy.trim()) {
            Alert.alert(
              "On-site action required",
              "Select the on-site action performed for this victim.",
            );
            return false;
          }

          return true;
        }

        if (!form.treatmentStrategy.trim()) {
          Alert.alert(
            "On-site stabilization required",
            "Select the on-site stabilization type.",
          );
          return false;
        }

        if (
          !validateOptionalDateTime(
            form.stabilizedTime,
            "Invalid stabilized time",
            "stabilized time",
          )
        ) {
          return false;
        }

        if (!form.fillPatientCareReport.trim()) {
          Alert.alert(
            "Patient Care Report selection required",
            "Select whether you want to add a photo of the currently used Patient Care Report (PCR).",
          );
          return false;
        }

        if (
          form.fillPatientCareReport === "Yes" &&
          selectedPcrPhotos.length === 0
        ) {
          Alert.alert(
            "Patient Care Report photo required",
            "Attach or capture a photo of the currently used Patient Care Report before continuing.",
          );
          return false;
        }

        return true;
      }

      case "Status": {
        if (
          !isEditing &&
          isFieldResponderFlow &&
          form.victimCodeMarked !== "Yes"
        ) {
          return failValidation(
            "Victim marking required",
            'Confirm "Did you mark your victims?" before submitting.',
          );
        }

        if (isFieldResponderFlow) {
          return true;
        }

        return (
          validateOptionalDateTime(
            form.stabilizationStartedTime,
            "Invalid care start time",
            "stabilization start time",
          ) &&
          validateOptionalDateTime(
            form.stabilizedTime,
            "Invalid stabilized time",
            "stabilized time",
          )
        );
      }

        case "Hospital Care":
          return validateHospitalCareDatesOnly();

        case "Remarks":
          return true;

        case "Address":
        default:
          return true;
      }
    }

  function validateHospitalCareDatesOnly(): boolean {
    const dateFields: Array<[string, string, string]> = [
      [
        form.stabilizationStartedTime,
        "Invalid care start time",
        "stabilization start time",
      ],
      [form.stabilizedTime, "Invalid stabilized time", "stabilized time"],
      [
        form.arrivedFacilityTime,
        "Invalid arrival time",
        "facility arrival time",
      ],
      [
        form.edResuscitationTime,
        "Invalid resuscitation time",
        "ED resuscitation room time",
      ],
      [
        form.edAdmissionTime,
        "Invalid ED admission time",
        "ED admission time",
      ],
      [
        form.edTransferOutTime,
        "Invalid ED transfer out time",
        "ED transfer out time",
      ],
      [
        form.hospitalAdmissionTime,
        "Invalid hospital admission time",
        "hospital admission time",
      ],
      [
        form.hospitalDischargeTime,
        "Invalid hospital discharge time",
        "hospital discharge time",
      ],
      [
        form.surgicalInterventionStartTime,
        "Invalid surgery start time",
        "surgery start time",
      ],
      [
        form.surgicalInterventionEndTime,
        "Invalid surgery end time",
        "surgery end time",
      ],
      [
        form.operatingRoomTime,
        "Invalid operating room time",
        "operating room time",
      ],
      [form.xrayTime, "Invalid X-ray time", "X-ray time"],
      [
        form.ultrasoundTime,
        "Invalid ultrasound time",
        "ultrasound time",
      ],
      [form.ctTime, "Invalid CT scan time", "CT scan time"],
      [
        form.icuAdmissionTime,
        "Invalid ICU admission time",
        "ICU admission time",
      ],
      [
        form.icuTransferOutTime,
        "Invalid ICU transfer out time",
        "ICU transfer out time",
      ],
      [
        form.ventilationStartTime,
        "Invalid ventilation start time",
        "ventilation start time",
      ],
      [
        form.ventilationEndTime,
        "Invalid ventilation end time",
        "ventilation end time",
      ],
      [form.deathTime, "Invalid death time", "death time"],
    ];

    return dateFields.every(([value, title, label]) =>
      validateOptionalDateTime(value, title, label),
    );
  }

  function validateCurrentStep(): boolean {
    if (
      isFieldResponderFlow ||
      isSaResponderFlow ||
      isHealthcareDocumenterFlow
    ) {
      return validatePartialCurrentStep();
    }

    switch (stepName) {
      case "Safety":
        if (!form.responderSafetyStatus.trim()) {
          Alert.alert(
            "Safety response required",
            "Answer Are you safe? before continuing.",
          );
          return false;
        }

        if (!form.ppeUseTime.trim()) {
          Alert.alert(
            "PPE time required",
            "Enter the Time of PPE Use before continuing.",
          );
          return false;
        }

        if (!getValidDateTimeInput(form.ppeUseTime)) {
          Alert.alert(
            "Invalid PPE time",
            "Enter Time of PPE Use using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        return true;

      case "Intro":
        if (
          !form.incidentId &&
          currentUserId &&
          !canSaveWithOfflineIncidentPlaceholder
        ) {
          Alert.alert(
            "Incident required",
            "Select the incident before encoding victim details.",
          );
          return false;
        }

        if (!form.incidentName.trim()) {
          Alert.alert(
            "Incident name required",
            "Select or enter the incident name before continuing.",
          );
          return false;
        }

        if (!form.witnessPresent.trim()) {
          Alert.alert(
            "Witness required",
            "Select who was present as witness.",
          );
          return false;
        }

        if (
          parseMultiSelectValue(form.witnessPresent).includes("Others") &&
          !form.witnessOther.trim()
        ) {
          Alert.alert(
            "Witness details required",
            "Enter the other witness type.",
          );
          return false;
        }

        if (!form.witnessResponse.trim()) {
          Alert.alert(
            "Witness response required",
            "Select the witness response.",
          );
          return false;
        }

        if (form.witnessResponse === "CPR" && !form.cprType.trim()) {
          Alert.alert(
            "CPR type required",
            "Select compression only or compression with ventilation.",
          );
          return false;
        }

        return true;

      case "Info":
        if (isSaResponderFlow && !form.victimCode.trim()) {
          Alert.alert(
            "Victim code required",
            "Enter the victim code before continuing.",
          );
          return false;
        }

        if (isSaResponderFlow && form.patientIdentified === "No") {
          return true;
        }

        if (!form.firstName.trim() && !form.lastName.trim()) {
          Alert.alert(
            "Name required",
            "Enter at least a first name or last name before continuing.",
          );
          return false;
        }

        if (!form.sex.trim()) {
          Alert.alert(
            "Sex required",
            "Select the victim sex before continuing.",
          );
          return false;
        }

        return true;

      case "General Information":
        if (
          !form.incidentId &&
          currentUserId &&
          !canSaveWithOfflineIncidentPlaceholder
        ) {
          Alert.alert(
            "Incident required",
            "Select the active incident before documenting hospital care.",
          );
          return false;
        }

        if (!form.healthcareFacilityId) {
          Alert.alert(
            "Receiving facility required",
            "Select the receiving facility name.",
          );
          return false;
        }

        if (!form.arrivedFacilityTime.trim()) {
          Alert.alert(
            "Arrival time required",
            "Enter the patient's hospital arrival time.",
          );
          return false;
        }

        if (!getValidDateTimeInput(form.arrivedFacilityTime)) {
          Alert.alert(
            "Invalid arrival time",
            "Enter arrival time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (!form.preTransportTriageCategory.trim()) {
          Alert.alert(
            "Pre-transport triage required",
            "Select the triage category before transport to the healthcare facility.",
          );
          return false;
        }

        if (
          form.disasterPlanActivationTime.trim() &&
          !getValidDateTimeInput(form.disasterPlanActivationTime)
        ) {
          Alert.alert(
            "Invalid activation time",
            "Enter disaster plan activation time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (!form.dispositionUponHospitalArrival.trim()) {
          Alert.alert(
            "Arrival disposition required",
            "Select the disposition upon hospital arrival.",
          );
          return false;
        }

        return true;

      case "Patient Information":
        if (!form.firstName.trim() && !form.lastName.trim()) {
          Alert.alert(
            "Name required",
            "Enter at least a first name or last name before continuing.",
          );
          return false;
        }

        if (!form.sex.trim()) {
          Alert.alert(
            "Sex required",
            "Select the patient sex before continuing.",
          );
          return false;
        }

        if (form.dateOfBirth.trim()) {
          const dateOfBirth = getValidDateInput(form.dateOfBirth);

          if (!dateOfBirth) {
            Alert.alert(
              "Invalid date of birth",
              "Enter a valid date using mm/dd/yyyy.",
            );
            return false;
          }

          if (dateOfBirth > new Date()) {
            Alert.alert(
              "Invalid date of birth",
              "Date of birth cannot be in the future.",
            );
            return false;
          }
        }

        return true;

      case "Personal":
        if (!form.firstName.trim() && !form.lastName.trim()) {
          Alert.alert(
            "Name required",
            "Enter at least a first name or last name before continuing.",
          );
          return false;
        }

        if (!form.sex.trim()) {
          Alert.alert(
            "Sex required",
            "Select the victim sex before continuing.",
          );
          return false;
        }

        if (form.dateOfBirth.trim()) {
          const dateOfBirth = getValidDateInput(form.dateOfBirth);

          if (!dateOfBirth) {
            Alert.alert(
              "Invalid date of birth",
              "Enter a valid date using mm/dd/yyyy.",
            );
            return false;
          }

          if (dateOfBirth > new Date()) {
            Alert.alert(
              "Invalid date of birth",
              "Date of birth cannot be in the future.",
            );
            return false;
          }
        }

        return true;

      case "Address":
        if (!form.barangay.trim() || !form.municipality.trim()) {
          Alert.alert(
            "Address required",
            "Enter the barangay and municipality or city before continuing.",
          );
          return false;
        }

        return true;

      case "Incident":
        if (
          !form.incidentId &&
          (currentUserId || isEditing) &&
          !canSaveWithOfflineIncidentPlaceholder
        ) {
          Alert.alert(
            "Incident required",
            "Choose or create a disaster incident before continuing.",
          );
          return false;
        }

        if (!form.currentLocation.trim()) {
          Alert.alert(
            "Current location required",
            "Enter where the victim was found before continuing.",
          );
          return false;
        }

        if (!isInRange(form.latitude, -90, 90)) {
          Alert.alert(
            "Invalid latitude",
            "Latitude must be from -90 to 90.",
          );
          return false;
        }

        if (!isInRange(form.longitude, -180, 180)) {
          Alert.alert(
            "Invalid longitude",
            "Longitude must be from -180 to 180.",
          );
          return false;
        }

        return true;

      case "Triage":
        if (isShortAmpResponderFlow && !form.victimCode.trim()) {
          Alert.alert(
            "Victim code required",
            "Enter the victim code before continuing.",
          );
          return false;
        }

        if (isShortAmpResponderFlow && !form.idNumber.trim()) {
          Alert.alert(
            "ID number required",
            "The victim ID number is required before continuing.",
          );
          return false;
        }

        if (!form.triageSystem.trim()) {
          Alert.alert(
            "Triage system required",
            "Select the triage system used for this victim.",
          );
          return false;
        }

        if (
          form.triageSystem === "Other" &&
          !form.triageSystemOther.trim()
        ) {
          Alert.alert(
            "Other triage system required",
            "Specify the triage system used.",
          );
          return false;
        }

        if (!isShortAmpResponderFlow && !form.triageStage.trim()) {
          Alert.alert(
            "Triage stage required",
            "Select whether this triage was on-site, facility arrival, or reassessment.",
          );
          return false;
        }

        if (!isFieldResponderFlow && !form.triageTime.trim()) {
          Alert.alert(
            "Triage time required",
            "Enter the time this triage assessment was performed.",
          );
          return false;
        }

        if (
          !isFieldResponderFlow &&
          !getValidDateTimeInput(form.triageTime)
        ) {
          Alert.alert(
            "Invalid triage time",
            "Enter triage time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (!validateMinimumTriageAssessmentAnswer()) {
          return false;
        }

        return true;

      case "Management": {
        const dateFields: Array<[string, string]> = [
          [form.edResuscitationTime, "resuscitation room use time"],
          [
            form.surgicalInterventionStartTime,
            "surgical intervention time",
          ],
          [form.operatingRoomTime, "operating room use time"],
          [form.xrayTime, "X-ray use time"],
          [form.ultrasoundTime, "ultrasound use time"],
          [form.ctTime, "CT scan use time"],
          [form.icuAdmissionTime, "ICU admission time"],
          [form.ventilationStartTime, "mechanical ventilation use time"],
          [
            form.ventilationEndTime,
            "mechanical ventilation discontinuation time",
          ],
        ];

        if (!form.resuscitationRoomUsed.trim()) {
          Alert.alert(
            "Resuscitation room use required",
            "Select whether a resuscitation room was used.",
          );
          return false;
        }

        if (
          form.resuscitationRoomUsed === "Yes" &&
          !form.edResuscitationTime.trim()
        ) {
          Alert.alert(
            "Resuscitation time required",
            "Enter the time of resuscitation room use.",
          );
          return false;
        }

        if (!form.surgicalInterventionRequired.trim()) {
          Alert.alert(
            "Surgical intervention required",
            "Select whether surgical intervention was performed.",
          );
          return false;
        }

        if (form.surgicalInterventionRequired === "Yes") {
          if (!form.surgicalInterventionStartTime.trim()) {
            Alert.alert(
              "Surgery time required",
              "Enter the time of surgical intervention.",
            );
            return false;
          }

          if (!form.operatingRoomUsed.trim()) {
            Alert.alert(
              "Operating room status required",
              "Select whether an operating room was used.",
            );
            return false;
          }

          if (
            form.operatingRoomUsed === "Yes" &&
            !form.operatingRoomTime.trim()
          ) {
            Alert.alert(
              "Operating room time required",
              "Enter the time of operating room use.",
            );
            return false;
          }
        }

        if (
          form.numberOfOperatingRooms.trim() &&
          parseOptionalInteger(form.numberOfOperatingRooms) === undefined
        ) {
          Alert.alert(
            "Invalid operating room count",
            "Enter the number of operating rooms as a whole number.",
          );
          return false;
        }

        for (const sheetName of [
          "xrayRequired",
          "ultrasoundRequired",
          "ctRequired",
        ] as const) {
          if (!form[sheetName].trim()) {
            Alert.alert(
              "Imaging status required",
              "Select Yes or No for all imaging use questions.",
            );
            return false;
          }
        }

        if (form.xrayRequired === "Yes" && !form.xrayTime.trim()) {
          Alert.alert(
            "X-ray time required",
            "Enter the time of X-ray use.",
          );
          return false;
        }

        if (
          form.ultrasoundRequired === "Yes" &&
          !form.ultrasoundTime.trim()
        ) {
          Alert.alert(
            "Ultrasound time required",
            "Enter the time of ultrasound use.",
          );
          return false;
        }

        if (form.ctRequired === "Yes" && !form.ctTime.trim()) {
          Alert.alert(
            "CT scan time required",
            "Enter the time of CT scan use.",
          );
          return false;
        }

        if (!form.admittedToUnit.trim()) {
          Alert.alert(
            "Admitted unit required",
            "Select where the patient was admitted.",
          );
          return false;
        }

        if (form.admittedToUnit === "ICU") {
          if (!form.icuAdmissionTime.trim()) {
            Alert.alert(
              "ICU admission time required",
              "Enter the ICU admission time.",
            );
            return false;
          }

          if (!form.mechanicalVentilationRequired.trim()) {
            Alert.alert(
              "Ventilation status required",
              "Select whether mechanical ventilation was used.",
            );
            return false;
          }

          if (
            form.mechanicalVentilationRequired === "Yes" &&
            !form.ventilationStartTime.trim()
          ) {
            Alert.alert(
              "Ventilation time required",
              "Enter the time of mechanical ventilation use.",
            );
            return false;
          }

          if (!form.alternativeIcuUsed.trim()) {
            Alert.alert(
              "Alternative ICU status required",
              "Select whether alternative ICU admission was used.",
            );
            return false;
          }
        }

        for (const [value, label] of dateFields) {
          if (value.trim() && !getValidDateTimeInput(value)) {
            Alert.alert(
              "Invalid time",
              `Enter ${label} using mm/dd/yyyy hh:mm.`,
            );
            return false;
          }
        }

        return true;
      }

      case "Disposition":
        if (!form.dischargedAfterEd.trim()) {
          Alert.alert(
            "Discharge status required",
            "Select whether the patient was discharged from hospital.",
          );
          return false;
        }

        if (
          form.dischargedAfterEd === "Yes" &&
          !form.hospitalDischargeTime.trim()
        ) {
          Alert.alert(
            "Discharge time required",
            "Enter the time of hospital discharge.",
          );
          return false;
        }

        if (
          form.hospitalDischargeTime.trim() &&
          !getValidDateTimeInput(form.hospitalDischargeTime)
        ) {
          Alert.alert(
            "Invalid discharge time",
            "Enter discharge time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        return true;

      case "Transport": {
        if (isSaResponderFlow) {
          if (!form.patientFor.trim()) {
            Alert.alert(
              "Patient disposition required",
              "Select Pending Departure, Release, or Referral/Transfer to Health Facility.",
            );
            return false;
          }

          if (
            form.patientFor === "Referral or Transfer to Health Facility"
          ) {
            if (!form.conditionBeforeTransfer.trim()) {
              Alert.alert(
                "Condition required",
                "Select whether the patient was alive or dead before transfer.",
              );
              return false;
            }

            if (
              form.conditionBeforeTransfer === "Dead" &&
              !form.transferMedicalContact.trim()
            ) {
              Alert.alert(
                "Medical contact required",
                "Select whether the dead patient had medical contact.",
              );
              return false;
            }

            if (
              !isShortAmpResponderFlow &&
              !form.transferPrecaution.trim()
            ) {
              Alert.alert(
                "Precaution required",
                "Select the transfer precaution.",
              );
              return false;
            }

            if (!form.receivingFacilityText.trim()) {
              Alert.alert(
                "Receiving facility required",
                "Enter the receiving facility.",
              );
              return false;
            }

            if (
              isShortAmpResponderFlow &&
              !form.usedEmsVehicle.trim()
            ) {
              Alert.alert(
                "EMS vehicle selection required",
                "Select Yes or No for the EMS vehicle used.",
              );
              return false;
            }

            if (
              !isShortAmpResponderFlow &&
              form.usedEmsVehicle === "Yes" &&
              !form.emsVehicleType.trim()
            ) {
              Alert.alert(
                "EMS vehicle type required",
                "Select BLS or ALS for the EMS vehicle.",
              );
              return false;
            }
          }

          if (form.patientFor === "Release") {
            if (!form.conditionBeforeRelease.trim()) {
              Alert.alert(
                "Condition before release required",
                "Select whether the patient was alive or dead before release.",
              );
              return false;
            }

            if (
              form.conditionBeforeRelease === "Dead" &&
              !form.releaseMedicalContact.trim()
            ) {
              Alert.alert(
                "Medical contact required",
                "Select whether the dead patient had medical contact.",
              );
              return false;
            }

            if (form.releaseLiabilityAccepted !== "Yes") {
            Alert.alert(
              "Release of liability required",
              "Confirm release of liability before submitting a released patient.",
            );
            return false;
            }
          }

          if (
            !validateOptionalDateTime(
              form.departedSceneTime,
              "Invalid departure time",
              "departed scene time",
            )
          ) {
            return false;
          }

          if (
            form.patientFor === "Referral or Transfer to Health Facility" &&
            !validateOptionalDateTime(
              form.arrivedFacilityTime,
              "Invalid facility arrival time",
              "arrived facility time",
            )
          ) {
            return false;
          }

          return true;
        }

        if (!form.transportRequired.trim()) {
          Alert.alert(
            "Transport status required",
            "Select whether this victim requires transport.",
          );
          return false;
        }

        const transportRequired = normalizeTransportRequired(
          form.transportRequired,
        );
        const transportMode = normalizeTransportMode(form.transportMode);

        if (
          transportRequired === "yes" &&
          transportMode === "unknown"
        ) {
          Alert.alert(
            "Transport mode required",
            "Select EMS, private vehicle, independent, walk-in, or other.",
          );
          return false;
        }

        if (
          transportRequired === "yes" &&
          !form.healthcareFacilityId
        ) {
          Alert.alert(
            "Receiving facility required",
            "Select or create the receiving healthcare facility before continuing.",
          );
          return false;
        }

        if (
          transportMode === "ems" &&
          !form.emsUnitType.trim()
        ) {
          Alert.alert(
            "EMS unit type required",
            "Select BLS, ALS, other, or unknown for EMS transport.",
          );
          return false;
        }

        if (
          transportMode === "ems" &&
          !form.arrivedSceneTime.trim()
        ) {
          Alert.alert(
            "EMS scene arrival required",
            "Enter the time the EMS vehicle arrived on scene.",
          );
          return false;
        }

        const arrivedSceneAt = form.arrivedSceneTime.trim()
          ? getValidDateTimeInput(form.arrivedSceneTime)
          : null;
        const departedSceneAt = form.departedSceneTime.trim()
          ? getValidDateTimeInput(form.departedSceneTime)
          : null;
        const arrivedFacilityAt = form.arrivedFacilityTime.trim()
          ? getValidDateTimeInput(form.arrivedFacilityTime)
          : null;

        if (form.arrivedSceneTime.trim() && !arrivedSceneAt) {
          Alert.alert(
            "Invalid EMS scene arrival time",
            "Enter EMS scene arrival time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (form.departedSceneTime.trim() && !departedSceneAt) {
          Alert.alert(
            "Invalid departed time",
            "Enter departed scene time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (form.arrivedFacilityTime.trim() && !arrivedFacilityAt) {
          Alert.alert(
            "Invalid arrival time",
            "Enter arrived facility time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (
          arrivedSceneAt &&
          departedSceneAt &&
          departedSceneAt < arrivedSceneAt
        ) {
          Alert.alert(
            "Invalid transport times",
            "Departed scene time cannot be before EMS scene arrival time.",
          );
          return false;
        }

        if (
          departedSceneAt &&
          arrivedFacilityAt &&
          arrivedFacilityAt < departedSceneAt
        ) {
          Alert.alert(
            "Invalid transport times",
            "Arrived facility time cannot be before departed scene time.",
          );
          return false;
        }

        return true;
      }

      case "Treatment": {
        if (!form.treatmentStrategy.trim()) {
          Alert.alert(
            "On-site stabilization required",
            "Select the on-site stabilization type.",
          );
          return false;
        }

        const statusStabilizedAt = form.stabilizedTime.trim()
          ? getValidDateTimeInput(form.stabilizedTime)
          : null;

        if (form.stabilizedTime.trim() && !statusStabilizedAt) {
          Alert.alert(
            "Invalid stabilized time",
            "Enter stabilized time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (!form.fillPatientCareReport.trim()) {
          Alert.alert(
            "Patient Care Report selection required",
            "Select whether you want to add a photo of the currently used Patient Care Report (PCR).",
          );
          return false;
        }

        if (
          form.fillPatientCareReport === "Yes" &&
          selectedPcrPhotos.length === 0
        ) {
          Alert.alert(
            "Patient Care Report photo required",
            "Attach or capture a photo of the currently used Patient Care Report before continuing.",
          );
          return false;
        }

        return true;
      }

      case "Status": {
        if (!form.casualtyStatus.trim()) {
          Alert.alert(
            "Victim status required",
            "Select the victim status before continuing.",
          );
          return false;
        }

        if (!form.treatmentStrategy.trim()) {
          Alert.alert(
            "On-site care required",
            "Select the on-site stabilization or treatment type.",
          );
          return false;
        }

        const statusTreatmentStrategy = normalizeTreatmentStrategy(
          form.treatmentStrategy,
        );
        const statusStabilizationStartedAt =
          form.stabilizationStartedTime.trim()
            ? getValidDateTimeInput(form.stabilizationStartedTime)
            : null;
        const statusStabilizedAt = form.stabilizedTime.trim()
          ? getValidDateTimeInput(form.stabilizedTime)
          : null;

        if (
          form.stabilizationStartedTime.trim() &&
          !statusStabilizationStartedAt
        ) {
          Alert.alert(
            "Invalid care start time",
            "Enter stabilization start time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (form.stabilizedTime.trim() && !statusStabilizedAt) {
          Alert.alert(
            "Invalid stabilized time",
            "Enter stabilized time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (
          ["stay_and_play"].includes(
            statusTreatmentStrategy,
          ) &&
          !statusStabilizedAt
        ) {
          Alert.alert(
            "Stabilized time required",
            "Enter the time this victim was stabilized in the on-site stabilization area.",
          );
          return false;
        }

        if (
          statusStabilizationStartedAt &&
          statusStabilizedAt &&
          statusStabilizedAt < statusStabilizationStartedAt
        ) {
          Alert.alert(
            "Invalid care times",
            "Stabilized time cannot be before the stabilization start time.",
          );
          return false;
        }

        return true;
      }

      case "Hospital Care": {
        if (
          form.healthcareFacilityId &&
          !form.transferredOutOfHospital.trim()
        ) {
          Alert.alert(
            "Transfer status required",
            "Select whether this victim was transferred out of the hospital, or choose Unknown.",
          );
          return false;
        }

        const hasEdDetails =
          normalizeYesNoUnknown(form.soughtEdCare) === true ||
          normalizeYesNoUnknown(form.admittedAfterEd) === true ||
          normalizeYesNoUnknown(form.dischargedAfterEd) === true ||
          form.edAdmissionTime.trim() ||
          form.edTransferOutTime.trim() ||
          form.edResuscitationTime.trim();
        const hasHospitalResourceDetails =
          form.hospitalAdmissionTime.trim() ||
          form.hospitalDischargeTime.trim() ||
          form.surgicalInterventionStartTime.trim() ||
          form.surgicalInterventionEndTime.trim() ||
          form.operatingRoomTime.trim() ||
          normalizeYesNoUnknown(form.xrayRequired) === true ||
          form.xrayTime.trim() ||
          normalizeYesNoUnknown(form.ultrasoundRequired) === true ||
          form.ultrasoundTime.trim() ||
          normalizeYesNoUnknown(form.ctRequired) === true ||
          form.ctTime.trim() ||
          form.icuAdmissionTime.trim() ||
          form.icuTransferOutTime.trim() ||
          normalizeYesNoUnknown(form.mechanicalVentilationRequired) ===
            true ||
          form.ventilationStartTime.trim() ||
          form.ventilationEndTime.trim() ||
          normalizeYesNoUnknown(form.alternativeIcuUsed) === true;

        if (
          (hasEdDetails || hasHospitalResourceDetails) &&
          !form.healthcareFacilityId
        ) {
          Alert.alert(
            "Healthcare facility required",
            "Select the receiving healthcare facility before recording ED or hospital resource use.",
          );
          return false;
        }

        const treatmentStrategy = normalizeTreatmentStrategy(
          form.treatmentStrategy,
        );
        const stabilizationStartedAt =
          form.stabilizationStartedTime.trim()
            ? getValidDateTimeInput(form.stabilizationStartedTime)
            : null;
        const stabilizedAt = form.stabilizedTime.trim()
          ? getValidDateTimeInput(form.stabilizedTime)
          : null;
        const arrivedFacilityAt = form.arrivedFacilityTime.trim()
          ? getValidDateTimeInput(form.arrivedFacilityTime)
          : null;
        const edResuscitationAt = form.edResuscitationTime.trim()
          ? getValidDateTimeInput(form.edResuscitationTime)
          : null;
        const edAdmissionAt = form.edAdmissionTime.trim()
          ? getValidDateTimeInput(form.edAdmissionTime)
          : null;
        const edTransferOutAt = form.edTransferOutTime.trim()
          ? getValidDateTimeInput(form.edTransferOutTime)
          : null;
        const hospitalAdmissionAt = form.hospitalAdmissionTime.trim()
          ? getValidDateTimeInput(form.hospitalAdmissionTime)
          : null;
        const hospitalDischargeAt = form.hospitalDischargeTime.trim()
          ? getValidDateTimeInput(form.hospitalDischargeTime)
          : null;
        const surgicalStartAt =
          form.surgicalInterventionStartTime.trim()
            ? getValidDateTimeInput(
                form.surgicalInterventionStartTime,
              )
            : null;
        const surgicalEndAt = form.surgicalInterventionEndTime.trim()
          ? getValidDateTimeInput(form.surgicalInterventionEndTime)
          : null;
        const operatingRoomAt = form.operatingRoomTime.trim()
          ? getValidDateTimeInput(form.operatingRoomTime)
          : null;
        const xrayAt = form.xrayTime.trim()
          ? getValidDateTimeInput(form.xrayTime)
          : null;
        const ultrasoundAt = form.ultrasoundTime.trim()
          ? getValidDateTimeInput(form.ultrasoundTime)
          : null;
        const ctAt = form.ctTime.trim()
          ? getValidDateTimeInput(form.ctTime)
          : null;
        const icuAdmissionAt = form.icuAdmissionTime.trim()
          ? getValidDateTimeInput(form.icuAdmissionTime)
          : null;
        const icuTransferOutAt = form.icuTransferOutTime.trim()
          ? getValidDateTimeInput(form.icuTransferOutTime)
          : null;
        const ventilationStartAt = form.ventilationStartTime.trim()
          ? getValidDateTimeInput(form.ventilationStartTime)
          : null;
        const ventilationEndAt = form.ventilationEndTime.trim()
          ? getValidDateTimeInput(form.ventilationEndTime)
          : null;
        const isDiedYes = normalizeYesNoUnknown(form.died) === true;
        const deathAt = form.deathTime.trim()
          ? getValidDateTimeInput(form.deathTime)
          : null;

        if (
          normalizeStatus(form.casualtyStatus) === "deceased" &&
          !isDiedYes
        ) {
          Alert.alert(
            "Death status required",
            "Set Died to Yes when the victim status is Deceased.",
          );
          return false;
        }

        if (
          form.stabilizationStartedTime.trim() &&
          !stabilizationStartedAt
        ) {
          Alert.alert(
            "Invalid care start time",
            "Enter stabilization start time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (form.stabilizedTime.trim() && !stabilizedAt) {
          Alert.alert(
            "Invalid stabilized time",
            "Enter stabilized time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        if (
          form.edResuscitationTime.trim() &&
          !edResuscitationAt
        ) {
          Alert.alert(
            "Invalid resuscitation time",
            "Enter ED resuscitation room time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        const hospitalDateChecks: Array<[string, Date | null, string]> = [
          [
            form.edAdmissionTime,
            edAdmissionAt,
            "Invalid ED admission time",
          ],
          [
            form.edTransferOutTime,
            edTransferOutAt,
            "Invalid ED transfer out time",
          ],
          [
            form.hospitalAdmissionTime,
            hospitalAdmissionAt,
            "Invalid hospital admission time",
          ],
          [
            form.hospitalDischargeTime,
            hospitalDischargeAt,
            "Invalid hospital discharge time",
          ],
          [
            form.surgicalInterventionStartTime,
            surgicalStartAt,
            "Invalid surgery start time",
          ],
          [
            form.surgicalInterventionEndTime,
            surgicalEndAt,
            "Invalid surgery end time",
          ],
          [
            form.operatingRoomTime,
            operatingRoomAt,
            "Invalid operating room time",
          ],
          [form.xrayTime, xrayAt, "Invalid X-ray time"],
          [form.ultrasoundTime, ultrasoundAt, "Invalid ultrasound time"],
          [form.ctTime, ctAt, "Invalid CT scan time"],
          [
            form.icuAdmissionTime,
            icuAdmissionAt,
            "Invalid ICU admission time",
          ],
          [
            form.icuTransferOutTime,
            icuTransferOutAt,
            "Invalid ICU transfer out time",
          ],
          [
            form.ventilationStartTime,
            ventilationStartAt,
            "Invalid ventilation start time",
          ],
          [
            form.ventilationEndTime,
            ventilationEndAt,
            "Invalid ventilation end time",
          ],
        ];

        for (const [rawValue, parsedValue, title] of hospitalDateChecks) {
          if (rawValue.trim() && !parsedValue) {
            Alert.alert(
              title,
              "Enter the time using mm/dd/yyyy hh:mm.",
            );
            return false;
          }
        }

        if (
          ["stay_and_play"].includes(
            treatmentStrategy,
          ) &&
          !stabilizedAt
        ) {
          Alert.alert(
            "Stabilized time required",
            "Enter the time this victim was stabilized in the on-site stabilization area.",
          );
          return false;
        }

        if (
          stabilizationStartedAt &&
          stabilizedAt &&
          stabilizedAt < stabilizationStartedAt
        ) {
          Alert.alert(
            "Invalid care times",
            "Stabilized time cannot be before the stabilization start time.",
          );
          return false;
        }

        if (
          arrivedFacilityAt &&
          edAdmissionAt &&
          edAdmissionAt < arrivedFacilityAt
        ) {
          Alert.alert(
            "Invalid ED time",
            "ED admission time cannot be before facility arrival time.",
          );
          return false;
        }

        if (
          arrivedFacilityAt &&
          edTransferOutAt &&
          edTransferOutAt < arrivedFacilityAt
        ) {
          Alert.alert(
            "Invalid ED time",
            "ED transfer out time cannot be before facility arrival time.",
          );
          return false;
        }

        if (
          edAdmissionAt &&
          edTransferOutAt &&
          edTransferOutAt < edAdmissionAt
        ) {
          Alert.alert(
            "Invalid ED stay",
            "ED transfer out time cannot be before ED admission time.",
          );
          return false;
        }

        if (
          arrivedFacilityAt &&
          edResuscitationAt &&
          edResuscitationAt < arrivedFacilityAt
        ) {
          Alert.alert(
            "Invalid ED time",
            "ED resuscitation room time cannot be before facility arrival time.",
          );
          return false;
        }

        if (surgicalStartAt && surgicalEndAt && surgicalEndAt < surgicalStartAt) {
          Alert.alert(
            "Invalid surgery times",
            "Surgery end time cannot be before surgery start time.",
          );
          return false;
        }

        if (
          hospitalAdmissionAt &&
          hospitalDischargeAt &&
          hospitalDischargeAt < hospitalAdmissionAt
        ) {
          Alert.alert(
            "Invalid hospital stay",
            "Hospital discharge time cannot be before hospital admission time.",
          );
          return false;
        }

        if (
          icuAdmissionAt &&
          icuTransferOutAt &&
          icuTransferOutAt < icuAdmissionAt
        ) {
          Alert.alert(
            "Invalid ICU stay",
            "ICU transfer out time cannot be before ICU admission time.",
          );
          return false;
        }

        if (
          ventilationStartAt &&
          ventilationEndAt &&
          ventilationEndAt < ventilationStartAt
        ) {
          Alert.alert(
            "Invalid ventilation days",
            "Ventilation end time cannot be before ventilation start time.",
          );
          return false;
        }

        if (
          isDiedYes &&
          !normalizeDeathStage(form.deathStage)
        ) {
          Alert.alert(
            "Death stage required",
            "Select Impact, Pre-hospital, or In-hospital for deceased victims.",
          );
          return false;
        }

        if (isDiedYes && form.deathTime.trim() && !deathAt) {
          Alert.alert(
            "Invalid death time",
            "Enter death time using mm/dd/yyyy hh:mm.",
          );
          return false;
        }

        const facilityTimeChecks: Array<[Date | null, string]> = [
          [
            hospitalAdmissionAt,
            "Hospital admission time cannot be before facility arrival time.",
          ],
          [
            surgicalStartAt,
            "Surgery start time cannot be before facility arrival time.",
          ],
          [
            operatingRoomAt,
            "Operating room time cannot be before facility arrival time.",
          ],
          [xrayAt, "X-ray time cannot be before facility arrival time."],
          [
            ultrasoundAt,
            "Ultrasound time cannot be before facility arrival time.",
          ],
          [ctAt, "CT scan time cannot be before facility arrival time."],
          [
            icuAdmissionAt,
            "ICU admission time cannot be before facility arrival time.",
          ],
        ];

        for (const [eventTime, message] of facilityTimeChecks) {
          if (arrivedFacilityAt && eventTime && eventTime < arrivedFacilityAt) {
            Alert.alert("Invalid hospital time", message);
            return false;
          }
        }

        return true;
      }

      case "Remarks":
        return true;
    }
  }

  async function handleCreateIncident() {
    const incidentName = newIncidentName.trim();
    const disasterType = newIncidentType.trim();

    if (!currentUserId) {
      Alert.alert(
        "Unable to create incident",
        "Please log in again before creating an incident.",
      );
      return;
    }

    if (!canManageReferenceData) {
      Alert.alert(
        "Permission required",
        "Your account is not allowed to create disaster incidents.",
      );
      return;
    }

    if (!incidentName || !disasterType) {
      Alert.alert(
        "Complete incident details",
        "Enter both the incident name and hazard type.",
      );
      return;
    }

    try {
      setIsCreatingIncident(true);
      setIncidentError(null);

      const incident = await createIncident({
        incidentName,
        disasterType,
        province: form.province || undefined,
        municipality: form.municipality || undefined,
        barangay: form.barangay || undefined,
      });

      setIncidents((current) => {
        const exists = current.some((item) => item.id === incident.id);

        return exists
          ? current.map((item) =>
              item.id === incident.id ? incident : item,
            )
          : [incident, ...current];
      });

      updateField("incidentId", incident.id);
      updateField("incidentName", incident.incident_name);
      setNewIncidentName("");
      setNewIncidentType("");

      Alert.alert(
        "Incident ready",
        "The disaster incident has been added and selected for this victim.",
      );
    } catch (error) {
      console.error("Failed to create incident:", error);

      Alert.alert(
        "Unable to create incident",
        error instanceof Error
          ? error.message
          : "Please review the incident details and try again.",
      );
    } finally {
      setIsCreatingIncident(false);
    }
  }

  async function handleCreateEvacuationCenter() {
    const centerName = newEvacuationCenterName.trim();

    if (!form.incidentId) {
      Alert.alert(
        "Select an incident first",
        "Choose or create a disaster incident before adding an evacuation center.",
      );
      return;
    }

    if (!currentUserId) {
      Alert.alert(
        "Unable to create evacuation center",
        "Please log in again before creating an evacuation center.",
      );
      return;
    }

    if (!canManageReferenceData) {
      Alert.alert(
        "Permission required",
        "Your account is not allowed to create evacuation centers.",
      );
      return;
    }

    if (!centerName) {
      Alert.alert(
        "Enter center name",
        "Add the evacuation center name before creating it.",
      );
      return;
    }

    try {
      setIsCreatingEvacuationCenter(true);
      setEvacuationCenterError(null);

      const center = await createEvacuationCenter({
        incidentId: form.incidentId,
        centerName,
        address: newEvacuationCenterAddress || undefined,
        barangay: form.barangay || undefined,
        municipality: form.municipality || undefined,
        province: form.province || undefined,
        capacity: parseOptionalInteger(newEvacuationCenterCapacity),
      });

      setEvacuationCenters((current) => {
        const exists = current.some((item) => item.id === center.id);

        return exists
          ? current.map((item) =>
              item.id === center.id ? center : item,
            )
          : [center, ...current];
      });

      updateField("evacuationCenterId", center.id);
      updateField(
        "evacuationCenter",
        formatEvacuationCenterLabel(center),
      );
      setNewEvacuationCenterName("");
      setNewEvacuationCenterAddress("");
      setNewEvacuationCenterCapacity("");

      Alert.alert(
        "Evacuation center ready",
        "The evacuation center has been added and selected for this victim.",
      );
    } catch (error) {
      console.error("Failed to create evacuation center:", error);

      Alert.alert(
        "Unable to create evacuation center",
        error instanceof Error
          ? error.message
          : "Please review the center details and try again.",
      );
    } finally {
      setIsCreatingEvacuationCenter(false);
    }
  }

  async function handleCreateHealthcareFacility() {
    const facilityName = newHealthcareFacilityName.trim();
    const facilityLevel =
      normalizeEnumValue(newHealthcareFacilityLevel) || "unknown";

    if (!currentUserId) {
      Alert.alert(
        "Unable to create healthcare facility",
        "Please log in again before creating a healthcare facility.",
      );
      return;
    }

    if (!canManageReferenceData) {
      Alert.alert(
        "Permission required",
        "Your account is not allowed to create healthcare facilities.",
      );
      return;
    }

    if (!facilityName) {
      Alert.alert(
        "Enter facility name",
        "Add the healthcare facility name before creating it.",
      );
      return;
    }

    try {
      setIsCreatingHealthcareFacility(true);
      setHealthcareFacilityError(null);

      const facility = await createHealthcareFacility({
        facilityName,
        facilityLevel,
        address: newHealthcareFacilityAddress || undefined,
        barangay: form.barangay || undefined,
        municipality: form.municipality || undefined,
        province: form.province || undefined,
      });

      setHealthcareFacilities((current) => {
        const exists = current.some((item) => item.id === facility.id);

        return exists
          ? current.map((item) =>
              item.id === facility.id ? facility : item,
            )
          : [facility, ...current];
      });

      updateField("healthcareFacilityId", facility.id);
      updateField(
        "healthcareFacility",
        formatHealthcareFacilityLabel(facility),
      );
      updateField("hospitalName", facility.facility_name);
      setNewHealthcareFacilityName("");
      setNewHealthcareFacilityLevel("");
      setNewHealthcareFacilityAddress("");

      Alert.alert(
        "Healthcare facility ready",
        "The healthcare facility has been added and selected for this victim.",
      );
    } catch (error) {
      console.error("Failed to create healthcare facility:", error);

      Alert.alert(
        "Unable to create healthcare facility",
        error instanceof Error
          ? error.message
          : "Please review the facility details and try again.",
      );
    } finally {
      setIsCreatingHealthcareFacility(false);
    }
  }

  function saveSelectedPhoto(photo: SelectedPhoto) {
  if (photoTarget === "pcr") {
    setSelectedPcrPhotos((current) =>
      current.some(
        (existing) =>
          existing.uri === photo.uri ||
          existing.fileName === photo.fileName,
      )
        ? current
        : [...current, photo],
    );
    return;
  }

  setSelectedPhoto(photo);
  setSelectedVictimPhotos((current) =>
    current.some(
      (existing) =>
        existing.uri === photo.uri ||
        existing.fileName === photo.fileName,
    )
      ? current
      : [...current, photo],
  );
}

  async function setPhotoFromPickerResult(
  result: ImagePicker.ImagePickerResult,
) {
  if (result.canceled || result.assets.length === 0) {
    return;
  }

  const prefix =
    photoTarget === "pcr"
      ? "pcr"
      : "casualty";

  result.assets.forEach((asset, index) => {
    const fallbackName =
      `${prefix}-photo-${Date.now()}-${index + 1}.jpg`;
    const fileName = asset.fileName
      ? `${prefix}-${asset.fileName}`
      : fallbackName;

    saveSelectedPhoto({
      uri: asset.uri,
      fileName,
      mimeType: asset.mimeType ?? "image/jpeg",
      fileSize: asset.fileSize,
    });
  });
}

  

  async function pickPhotoFromLibrary() {
    const permission =
      await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(
        "Photo permission needed",
        "Allow photo library access to attach a victim photo.",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.72,
      allowsEditing: false,
      allowsMultipleSelection: true,
    });

    await setPhotoFromPickerResult(result);
  }

  async function capturePhotoWithWebCamera() {
    if (
      typeof document === "undefined" ||
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      Alert.alert(
        "Camera unavailable",
        "This browser does not support direct camera capture. Please use Import photo instead.",
      );
      return;
    }

    let stream: MediaStream | null = null;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: {
            ideal: "environment",
          },
        },
        audio: false,
      });

      await new Promise<void>((resolve) => {
        const overlay = document.createElement("div");
        overlay.style.position = "fixed";
        overlay.style.inset = "0";
        overlay.style.zIndex = "2147483647";
        overlay.style.display = "flex";
        overlay.style.flexDirection = "column";
        overlay.style.alignItems = "center";
        overlay.style.justifyContent = "center";
        overlay.style.gap = "14px";
        overlay.style.padding = "18px";
        overlay.style.background = "rgba(15, 23, 42, 0.92)";

        const video = document.createElement("video");
        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        video.style.width = "min(100%, 520px)";
        video.style.maxHeight = "72vh";
        video.style.objectFit = "cover";
        video.style.borderRadius = "18px";
        video.style.background = "#6B6B6B";

        const actionRow = document.createElement("div");
        actionRow.style.display = "flex";
        actionRow.style.gap = "10px";
        actionRow.style.width = "min(100%, 520px)";

        const makeButton = (
          label: string,
          background: string,
          color = "#ffffff",
        ) => {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = label;
          button.style.flex = "1";
          button.style.minHeight = "46px";
          button.style.border = "0";
          button.style.borderRadius = "12px";
          button.style.background = background;
          button.style.color = color;
          button.style.fontWeight = "800";
          button.style.fontFamily = "system-ui, sans-serif";
          return button;
        };

        const cancelButton = makeButton("Cancel", "#ffffff", "#242424");
        const captureButton = makeButton("Capture photo", "#242424");

        function cleanup() {
          stream?.getTracks().forEach((track) => track.stop());
          overlay.remove();
          resolve();
        }

        cancelButton.onclick = cleanup;

        captureButton.onclick = () => {
          const canvas = document.createElement("canvas");
          canvas.width = video.videoWidth || 1280;
          canvas.height = video.videoHeight || 720;

          const context = canvas.getContext("2d");

          if (!context) {
            cleanup();
            Alert.alert(
              "Unable to capture photo",
              "The camera preview could not be captured. Please try again.",
            );
            return;
          }

          context.drawImage(video, 0, 0, canvas.width, canvas.height);

          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
          const base64Data = dataUrl.split(",")[1] ?? "";
          const prefix =
            photoTarget === "pcr"
              ? "pcr"
              : "casualty";

          const fallbackName =
            `${prefix}-photo-${Date.now()}.jpg`;

          saveSelectedPhoto({
            uri: dataUrl,
            fileName: fallbackName,
            mimeType: "image/jpeg",
            fileSize: Math.round((base64Data.length * 3) / 4),
            base64Data,
          });

          cleanup();
        };

        actionRow.append(cancelButton, captureButton);
        overlay.append(video, actionRow);
        document.body.appendChild(overlay);

        void video.play().catch(() => {
          cleanup();
          Alert.alert(
            "Unable to start camera",
            "Please allow camera access and try again.",
          );
        });
      });
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());

      Alert.alert(
        "Camera permission needed",
        error instanceof Error
          ? error.message
          : "Allow camera access to capture a victim photo.",
      );
    }
  }

  async function takePhotoWithCamera() {
    if (Platform.OS === "web") {
      await capturePhotoWithWebCamera();
      return;
    }

    const permission = await ImagePicker.requestCameraPermissionsAsync();

    if (!permission.granted) {
      Alert.alert(
        "Camera permission needed",
        "Allow camera access to capture a victim photo.",
      );
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.72,
      allowsEditing: false,
    });

    await setPhotoFromPickerResult(result);
  }

  function handlePickPhoto(
    target: PhotoTarget = "casualty",
  ) {
    setPhotoTarget(target);
    setIsPhotoSourceSheetVisible(true);
  }

  async function handleUseCurrentLocation() {
    try {
      setIsCapturingLocation(true);

      const permission =
        await Location.requestForegroundPermissionsAsync();

      if (permission.status !== "granted") {
        Alert.alert(
          "Location permission needed",
          "Allow location access to capture the current GPS coordinates.",
        );
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      updateField(
        "latitude",
        position.coords.latitude.toFixed(7),
      );
      updateField(
        "longitude",
        position.coords.longitude.toFixed(7),
      );

      if (!form.currentLocation.trim()) {
        updateField(
          "currentLocation",
          `${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)}`,
        );
      }
    } catch (error) {
      console.error("Failed to capture location:", error);

      Alert.alert(
        "Unable to capture location",
        error instanceof Error
          ? error.message
          : "Please try again or enter the coordinates manually.",
      );
    } finally {
      setIsCapturingLocation(false);
    }
  }
  
  async function getPhotoBase64(
  photo: SelectedPhoto,
): Promise<string> {
  if (photo.base64Data) {
    return photo.base64Data;
  }

  // Web camera already produces a data URL.
  if (photo.uri.startsWith("data:")) {
    return photo.uri.split(",")[1] ?? "";
  }

  // PWA / browser photo
  if (Platform.OS === "web") {
    const response = await fetch(photo.uri);

    if (!response.ok) {
      throw new Error("Unable to read the selected victim photo.");
    }

    const blob = await response.blob();

    const dataUrl = await new Promise<string>(
      (resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => {
          if (typeof reader.result === "string") {
            resolve(reader.result);
            return;
          }

          reject(
            new Error(
              "Unable to convert the selected victim photo.",
            ),
          );
        };

        reader.onerror = () => {
          reject(
            new Error(
              "Unable to read the selected victim photo.",
            ),
          );
        };

        reader.readAsDataURL(blob);
      },
    );

    return dataUrl.split(",")[1] ?? "";
  }

  // Android / iOS
  return FileSystem.readAsStringAsync(
    photo.uri,
    {
      encoding: FileSystem.EncodingType.Base64,
    },
  );
}
  
  async function uploadSelectedPhotos(
  casualtyIncidentId: string,
): Promise<string | null> {
  const photos: Array<{
    label: string;
    photo: SelectedPhoto;
  }> = [];

  const victimPhotos = selectedVictimPhotos.length
    ? selectedVictimPhotos
    : selectedPhoto
      ? [selectedPhoto]
      : [];

  victimPhotos.forEach((photo, index) => {
    photos.push({
      label: `victim photo ${index + 1}`,
      photo,
    });
  });

  selectedPcrPhotos.forEach((photo, index) => {
    photos.push({
      label: `Patient Care Report photo ${index + 1}`,
      photo,
    });
  });

  if (photos.length === 0) {
    return null;
  }

  const errors: string[] = [];

  for (const { label, photo } of photos) {
    try {
      const base64Data =
        await getPhotoBase64(photo);

      await uploadAttachment({
        casualtyIncidentId,
        fileName: photo.fileName,
        fileType: "photo",
        mimeType: photo.mimeType,
        base64Data,
        fileSizeBytes: photo.fileSize,
      });
    } catch (error) {
      console.error(
        `Failed to upload ${label}:`,
        error,
      );

      errors.push(
        `${label}: ${
          error instanceof Error
            ? error.message
            : "upload failed"
        }`,
      );
    }
  }

  return errors.length > 0
    ? errors.join("; ")
    : null;
}

  async function getQueuedPhotoAttachments(): Promise<
  QueuedCasualtyAttachment[]
> {
  const attachments: QueuedCasualtyAttachment[] = [];

  const photos = [
    ...(selectedVictimPhotos.length
      ? selectedVictimPhotos
      : selectedPhoto
        ? [selectedPhoto]
        : []),
    ...selectedPcrPhotos,
  ];

  for (const photo of photos) {
    const base64Data =
      await getPhotoBase64(photo);

    attachments.push({
      id: generateUuid(),
      fileName: photo.fileName,
      fileType: "photo",
      mimeType: photo.mimeType,
      base64Data,
      fileSizeBytes: photo.fileSize,
    });
  }

  return attachments;
}

  function getChoiceSheetTitle(): string {
    switch (activeChoiceSheet) {
      case "sex":
        return "Select Sex";
      case "witnessPresent":
        return "Witness Present";
      case "witnessResponse":
        return "Witness Response";
      case "cprType":
        return "CPR Type";
      case "newborn":
        return "Newborn?";
      case "pregnant":
        return "Pregnant?";
      case "fillPatientCareReport":
        return "Patient Care Report";
      case "fieldResponderVictimCode":
        return "Select Victim Code";
      case "patientIdentified":
        return "Patient Identified?";
      case "patientFor":
        return "Patient For";
      case "conditionBeforeRelease":
        return "Condition Before Release";
      case "releaseMedicalContact":
        return "Medical Contact";
      case "conditionBeforeTransfer":
        return "Condition Before Transfer";
      case "transferMedicalContact":
        return "Medical Contact";
      case "usedEmsVehicle":
        return "Used EMS Vehicle?";
      case "emsVehicleType":
        return "Type of EMS Vehicle";
      case "transferPrecaution":
        return "Transfer Precaution";
      case "releaseLiabilityAccepted":
        return "Release of Liability";
      case "preTransportTriageCategory":
        return "Triage Before Transport to Healthcare Facility";
      case "dispositionUponHospitalArrival":
        return "Disposition Upon Hospital Arrival";
      case "resuscitationRoomUsed":
        return "Resuscitation Room Used";
      case "surgicalInterventionRequired":
        return "Surgical Intervention";
      case "operatingRoomUsed":
        return "Operating Room Used";
      case "admittedToUnit":
        return "Admitted to Unit";
      case "currentlyAdmittedInIcu":
        return "Currently Admitted in ICU";
      case "transferredToWard":
        return "Transferred to Ward";
      case "inActiveCare":
        return "Admitted to ED?";
      case "incident":
        return "Select Incident Name";
      case "evacuationCenter":
        return "Select Evacuation Center";
      case "healthcareFacility":
        return "Select Healthcare Facility";
      case "disasterType":
        return "Select Type of Hazard";
      case "facilityLevel":
        return "Select Facility Level";
      case "triageSystem":
        return "Select Triage System";
      case "triageStage":
        return "Select Triage Stage";
      case "transportRequired":
        return "Select Transport Status";
      case "transportMode":
        return "Select Transport Mode";
      case "emsUnitType":
        return "Select EMS Unit Type";
      case "treatmentStrategy":
        return "Select On-site stabilization";
      case "transferredOutOfHospital":
        return "Transferred Out of Hospital";
      case "soughtEdCare":
        return "ED / Similar Facility Care";
      case "admittedAfterEd":
        return "Admitted to Hospital?";
      case "dischargedAfterEd":
        return "Discharged from Hospital?";
      case "xrayRequired":
        return "Plain X-ray Required";
      case "ultrasoundRequired":
        return "Ultrasound Required";
      case "ctRequired":
        return "CT Scan Required";
      case "mechanicalVentilationRequired":
        return "Mechanical Ventilation";
      case "alternativeIcuUsed":
        return "Alternative ICU Use";
      case "died":
        return "Death Status";
      case "deathStage":
        return "Death Stage";
      case "reachedHospital":
        return "Reached Hospital";
      case "medicalContactBeforeDeath":
        return "Medical Contact Before Death";
      case "finalDisposition":
        return "Final Disposition";
      case "casualtyStatus":
        return "Select Victim Status";
      case "severity":
        return "Select Severity";
      default:
        return "";
    }
  }

  function getChoiceOptions(): ChoiceOption[] {
    switch (activeChoiceSheet) {
      case "sex":
        return SEX_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.sex.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("sex", option),
        }));

      case "witnessPresent":
        return WITNESS_PRESENT_OPTIONS.map((option) => {
          const selectedWitnesses = parseMultiSelectValue(
            form.witnessPresent,
          );
          const selected = selectedWitnesses.includes(option);

          return {
            label: option,
            selected,
            keepOpen: true,
            onSelect: () => {
              const nextWitnesses = selected
                ? selectedWitnesses.filter(
                    (witness) => witness !== option,
                  )
                : [...selectedWitnesses, option];

              updateField(
                "witnessPresent",
                formatMultiSelectValue(nextWitnesses),
              );
            },
          };
        });

      case "witnessResponse":
        return WITNESS_RESPONSE_OPTIONS.map((option) => ({
          label: option,
          selected: form.witnessResponse === option,
          onSelect: () => updateField("witnessResponse", option),
        }));

      case "cprType":
        return CPR_TYPE_OPTIONS.map((option) => ({
          label: option,
          selected: form.cprType === option,
          onSelect: () => updateField("cprType", option),
        }));

      case "newborn":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.newborn === option,
          onSelect: () => updateField("newborn", option),
        }));

      case "pregnant":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.pregnant === option,
          onSelect: () => updateField("pregnant", option),
        }));

      case "fillPatientCareReport":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.fillPatientCareReport === option,
          onSelect: () => {
            updateField("fillPatientCareReport", option);

            if (option === "No") {
              setSelectedPcrPhotos([]);
            }
          },
        }));

      case "fieldResponderVictimCode":
        return fieldResponderVictimCodeOptions.map((option) => ({
          key: option.record.id,
          label: option.label,
          selected: selectedFieldResponderRecordId === option.record.id,
          onSelect: () =>
            applyFieldResponderRecord(option.record, option.victimCode),
        }));

      case "patientIdentified":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.patientIdentified === option,
          onSelect: () => updateField("patientIdentified", option),
        }));

      case "patientFor":
        return PATIENT_FOR_OPTIONS.map((option) => ({
          label: option,
          selected: form.patientFor === option,
          onSelect: () => updateField("patientFor", option),
        }));

      case "conditionBeforeRelease":
        return RELEASE_CONDITION_OPTIONS.map((option) => ({
          label: option,
          selected: form.conditionBeforeRelease === option,
          onSelect: () => updateField("conditionBeforeRelease", option),
        }));

      case "releaseMedicalContact":
        return RELEASE_MEDICAL_CONTACT_OPTIONS.map((option) => ({
          label: option,
          selected: form.releaseMedicalContact === option,
          onSelect: () => updateField("releaseMedicalContact", option),
        }));

      case "conditionBeforeTransfer":
        return RELEASE_CONDITION_OPTIONS.map((option) => ({
          label: option,
          selected: form.conditionBeforeTransfer === option,
          onSelect: () => updateField("conditionBeforeTransfer", option),
        }));

      case "transferMedicalContact":
        return RELEASE_MEDICAL_CONTACT_OPTIONS.map((option) => ({
          label: option,
          selected: form.transferMedicalContact === option,
          onSelect: () => updateField("transferMedicalContact", option),
        }));

      case "usedEmsVehicle":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.usedEmsVehicle === option,
          onSelect: () => updateField("usedEmsVehicle", option),
        }));

      case "emsVehicleType":
        return EMS_VEHICLE_TYPE_OPTIONS.map((option) => ({
          label: option,
          selected: form.emsVehicleType === option,
          onSelect: () => updateField("emsVehicleType", option),
        }));

      case "transferPrecaution":
        return PRECAUTION_OPTIONS.map((option) => ({
          label: option,
          selected: form.transferPrecaution === option,
          onSelect: () => updateField("transferPrecaution", option),
        }));

      case "releaseLiabilityAccepted":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.releaseLiabilityAccepted === option,
          onSelect: () =>
            updateField("releaseLiabilityAccepted", option),
        }));

      case "preTransportTriageCategory":
        return HCFD_PRE_TRANSPORT_TRIAGE_OPTIONS.map((option) => ({
          label: option.label,
          selected: form.preTransportTriageCategory === option.value,
          onSelect: () =>
            updateField("preTransportTriageCategory", option.value),
        }));

      case "dispositionUponHospitalArrival":
        return HOSPITAL_ARRIVAL_DISPOSITION_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.dispositionUponHospitalArrival === option ||
            (option === "Admitted to ED" &&
              form.dispositionUponHospitalArrival === "Active Care"),
          onSelect: () =>
            updateField("dispositionUponHospitalArrival", option),
        }));

      case "resuscitationRoomUsed":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.resuscitationRoomUsed === option,
          onSelect: () => updateField("resuscitationRoomUsed", option),
        }));

      case "surgicalInterventionRequired":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.surgicalInterventionRequired === option,
          onSelect: () =>
            updateField("surgicalInterventionRequired", option),
        }));

      case "operatingRoomUsed":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.operatingRoomUsed === option,
          onSelect: () => updateField("operatingRoomUsed", option),
        }));

      case "admittedToUnit":
        return ADMITTED_UNIT_OPTIONS.map((option) => ({
          label: option,
          selected: form.admittedToUnit === option,
          onSelect: () => updateField("admittedToUnit", option),
        }));

      case "currentlyAdmittedInIcu":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.currentlyAdmittedInIcu === option,
          onSelect: () =>
            updateField("currentlyAdmittedInIcu", option),
        }));

      case "transferredToWard":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.transferredToWard === option,
          onSelect: () => updateField("transferredToWard", option),
        }));

      case "inActiveCare":
        return YES_NO_OPTIONS_TEXT.map((option) => ({
          label: option,
          selected: form.inActiveCare === option,
          onSelect: () => updateField("inActiveCare", option),
        }));

      case "incident": {
        const incidentOptions =
          incidents.length > 0
            ? incidents
            : form.incidentId && form.incidentName
              ? [
                  {
                    id: form.incidentId,
                    incident_name: form.incidentName,
                    incident_code: "",
                    disaster_type: "",
                    description: null,
                    province: null,
                    municipality: null,
                    barangay: null,
                    started_at: "",
                    ended_at: null,
                    status: "active" as const,
                  },
                ]
              : [];

        return incidentOptions.map((incident) => ({
          key: incident.id,
          label: incident.incident_name,
          selected: form.incidentId === incident.id,
          onSelect: () => {
            if (form.incidentId === incident.id) {
              return;
            }

            setSelectedFieldResponderRecordId(null);
            setResponderSafetyResponse(null);
            updateField("incidentId", incident.id);
            updateField("incidentName", incident.incident_name);
            updateField("responderSafetyStatus", "");
            updateField("ppeUseTime", "");
            updateField("victimCode", "");
            updateField("patientIdentified", "");
            updateField("evacuationCenterId", "");
            updateField("evacuationCenter", "");
          },
        }));
      }

      case "evacuationCenter": {
        const evacuationOptions =
          evacuationCenters.length > 0
            ? evacuationCenters
            : form.evacuationCenterId && form.evacuationCenter
              ? [
                  {
                    id: form.evacuationCenterId,
                    incident_id: form.incidentId,
                    center_name: form.evacuationCenter,
                    address: null,
                    barangay: null,
                    municipality: null,
                    province: null,
                    capacity: null,
                    contact_person: null,
                    contact_number: null,
                    latitude: null,
                    longitude: null,
                    is_active: true,
                    created_at: "",
                    updated_at: "",
                  },
                ]
              : [];

        return evacuationOptions.map((center) => ({
          key: center.id,
          label: formatEvacuationCenterLabel(center),
          selected: form.evacuationCenterId === center.id,
          onSelect: () => {
            updateField("evacuationCenterId", center.id);
            updateField(
              "evacuationCenter",
              formatEvacuationCenterLabel(center),
            );
          },
        }));
      }

      case "healthcareFacility": {
        const activeHealthcareFacilities =
          healthcareFacilities.filter(
            (facility) => facility.is_active,
          );

        const facilityOptions =
          activeHealthcareFacilities.length > 0
            ? activeHealthcareFacilities
            : form.healthcareFacilityId && form.healthcareFacility
              ? [
                  {
                    id: form.healthcareFacilityId,
                    facility_name: form.healthcareFacility,
                    facility_level: "unknown",
                    address: null,
                    barangay: null,
                    municipality: null,
                    province: null,
                    contact_person: null,
                    contact_number: null,
                    latitude: null,
                    longitude: null,
                    is_active: true,
                    created_at: "",
                    updated_at: "",
                  },
                ]
              : [];

        return facilityOptions.map((facility) => ({
          key: facility.id,
          label: formatHealthcareFacilityLabel(facility),
          selected: form.healthcareFacilityId === facility.id,
          onSelect: () => {
            updateField(
              "healthcareFacilityId",
              facility.id,
            );

            updateField(
              "healthcareFacility",
              formatHealthcareFacilityLabel(facility),
            );

            updateField(
              "hospitalName",
              facility.facility_name,
            );

            updateField(
              "receivingFacilityText",
              facility.facility_name,
            );
          },
        }));
      }

      case "disasterType":
        return HAZARD_TYPE_OPTIONS.map((option) => ({
          label: option,
          selected:
            newIncidentType.toLowerCase() === option.toLowerCase(),
          onSelect: () => setNewIncidentType(option),
        }));

      case "facilityLevel":
        return FACILITY_LEVEL_OPTIONS.map((option) => ({
          label: option,
          selected:
            newHealthcareFacilityLevel.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => setNewHealthcareFacilityLevel(option),
        }));

      case "triageSystem":
        return getAllowedTriageSystemOptions(form.triageStage).map((option) => ({
          label: option,
          selected:
            form.triageSystem.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => {
            updateField("triageSystem", option);

            if (getAppendixQuestionsForSystem(option).length > 0) {
              setTimeout(() => {
                setIsTriageAssessmentVisible(true);
              }, 180);
            }
          },
        }));

      case "triageStage":
        return getTriageStageOptionsForRole(
          currentUserRole,
          currentReportingContext,
        ).map((option) => ({
          label: option,
          selected:
            form.triageStage.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("triageStage", option),
        }));

      case "transportRequired":
        return TRANSPORT_REQUIRED_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.transportRequired.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("transportRequired", option),
        }));

      case "transportMode":
        return TRANSPORT_MODE_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.transportMode.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("transportMode", option),
        }));

      case "emsUnitType":
        return EMS_UNIT_TYPE_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.emsUnitType.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("emsUnitType", option),
        }));

      case "treatmentStrategy":
        return TREATMENT_STRATEGY_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.treatmentStrategy.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("treatmentStrategy", option),
        }));

      case "transferredOutOfHospital":
        return TRANSFERRED_OUT_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.transferredOutOfHospital.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () =>
            updateField("transferredOutOfHospital", option),
        }));

      case "soughtEdCare":
        return ED_CARE_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.soughtEdCare.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("soughtEdCare", option),
        }));

      case "admittedAfterEd":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.admittedAfterEd.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("admittedAfterEd", option),
        }));

      case "dischargedAfterEd":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.dischargedAfterEd.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("dischargedAfterEd", option),
        }));

      case "xrayRequired":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.xrayRequired.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("xrayRequired", option),
        }));

      case "ultrasoundRequired":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.ultrasoundRequired.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("ultrasoundRequired", option),
        }));

      case "ctRequired":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.ctRequired.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("ctRequired", option),
        }));

      case "mechanicalVentilationRequired":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.mechanicalVentilationRequired.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () =>
            updateField("mechanicalVentilationRequired", option),
        }));

      case "alternativeIcuUsed":
        return (isHealthcareDocumenterFlow
          ? YES_NO_OPTIONS_TEXT
          : ED_CARE_OPTIONS
        ).map((option) => ({
          label: option,
          selected:
            form.alternativeIcuUsed.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("alternativeIcuUsed", option),
        }));

      case "died":
        return ED_CARE_OPTIONS.map((option) => ({
          label: option,
          selected: form.died.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("died", option),
        }));

      case "deathStage":
        return DEATH_STAGE_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.deathStage.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("deathStage", option),
        }));

      case "reachedHospital":
        return ED_CARE_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.reachedHospital.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("reachedHospital", option),
        }));

      case "medicalContactBeforeDeath":
        return ED_CARE_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.medicalContactBeforeDeath.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () =>
            updateField("medicalContactBeforeDeath", option),
        }));

      case "finalDisposition":
        return FINAL_DISPOSITION_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.finalDisposition.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("finalDisposition", option),
        }));

      case "casualtyStatus":
        return STATUS_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.casualtyStatus.toLowerCase() ===
            option.toLowerCase(),
          onSelect: () => updateField("casualtyStatus", option),
        }));

      case "severity":
        return SEVERITY_OPTIONS.map((option) => ({
          label: option,
          selected:
            form.severity.toLowerCase() === option.toLowerCase(),
          onSelect: () => updateField("severity", option),
        }));

      default:
        return [];
    }
  }

async function ensureResponderSafetyResponseSaved() {
  if (
    isEditing ||
    (!isFieldResponderFlow && !isSaResponderFlow)
  ) {
    return;
  }

  if (!currentUserId || !form.incidentId) {
    return;
  }

  // If this responder already has a saved arrival time
  // for this incident, there is nothing more to save.
  if (
    hasSavedResponderSafetyResponse &&
    responderSafetyResponse?.responder_arrived_at
  ) {
    return;
  }

  const responderArrivalAt =
    parseDateTimeInput(
      form.responderArrivalTime,
    );

  if (!responderArrivalAt) {
    throw new Error(
      "Time of Arrival of Responder on Scene is required.",
    );
  }

  const ppeUsedAt =
    parseDateTimeInput(form.ppeUseTime);

  if (!ppeUsedAt) {
    throw new Error(
      "Time of PPE Use is required.",
    );
  }

  const response =
    await saveResponderSafetyResponse(
      form.incidentId,
      {
        safetyStatus:
          normalizeResponderSafetyStatusForApi(
            form.responderSafetyStatus,
          ),

        responderArrivalAt,
        ppeUsedAt,

        responderFunction: isFieldResponderFlow
          ? "field_responder"
          : isSaResponderFlow
            ? "sa_responder"
            : null,
      },
    );

  setResponderSafetyResponse(response);

  setForm((current) => ({
    ...current,
    responderArrivalTimeLocked: true,
  }));
}

  async function handleSubmit() {
    if (submissionInFlightRef.current) {
      return;
    }

    submissionInFlightRef.current = true;

    try {
      await submitVictimRecord();
    } finally {
      submissionInFlightRef.current = false;
    }
  }

  async function submitVictimRecord() {
    const shouldResetPendingDepartureForm =
      !isEditing &&
      isSaResponderFlow &&
      form.patientFor === "Pending Departure";

    if (
      !isEditing &&
      isFieldResponderFlow &&
      form.victimCodeMarked !== "Yes"
    ) {
      Alert.alert(
        "Victim code marking required",
        "Confirm that you marked the victim with the victim code and your user code before submitting.",
      );
      const statusStepIndex = activeSteps.indexOf("Status");
      setCurrentStep(statusStepIndex >= 0 ? statusStepIndex : 0);
      return;
    }

    if (!isEditing || !casualtyId) {
      const clientRecordId = generateUuid();
      const queuedPayload: QueuedCasualtyPayload = {
        clientRecordId,
        incidentId: form.incidentId || undefined,
        offlineIncidentName: form.incidentName || undefined,
        person: personPayload,
        incidentDetails: incidentDetailsPayload,
        triageAssessment: triageAssessmentPayload,
        transportRecord: transportRecordPayload,
        treatmentRecord: treatmentRecordPayload,
        facilityEncounter: facilityEncounterPayload,
        casualtyOutcome: casualtyOutcomePayload,
      };
      const queuedResponderSafetyResponse =
        (isFieldResponderFlow || isSaResponderFlow) && form.incidentId
          ? {
              safetyStatus:
                normalizeResponderSafetyStatusForApi(
                  form.responderSafetyStatus,
                ),
              responderArrivalAt:
                parseDateTimeInput(form.responderArrivalTime) ?? "",
              ppeUsedAt: parseDateTimeInput(form.ppeUseTime) ?? "",
              responderFunction: isFieldResponderFlow
                ? "field_responder"
                : "sa_responder",
            }
          : undefined;
      const queueCurrentCasualtySubmission = async () => {
        const attachments = await getQueuedPhotoAttachments();

        await queueCasualtySubmission(queuedPayload, {
          attachments,
          ownerUserId: currentUserId,
          responderSafetyResponse: queuedResponderSafetyResponse,
        });
      };

      if (!currentUserId) {
        try {
          setIsSubmitting(true);

          await queueCurrentCasualtySubmission();
          await clearLoadedDraftAfterSave();

          if (shouldResetPendingDepartureForm) {
            resetForNextCasualty();
          }

          setSubmissionFeedback({
            title: "Submitted offline",
            message:
              "The victim record was submitted offline and queued on this device. Log in from Profile later to sync queued records to SCRIBER.",
            resetOnClose: shouldResetPendingDepartureForm ? false : undefined,
          });
        } catch (error) {
          showSubmissionError(
            "Unable to save offline",
            error,
            "Please try saving the record again.",
          );
        } finally {
          setIsSubmitting(false);
        }

        return;
      }

      if (!form.incidentId) {
        if (canSaveWithOfflineIncidentPlaceholder) {
          try {
            setIsSubmitting(true);

            await queueCurrentCasualtySubmission();
            await clearLoadedDraftAfterSave();

            if (shouldResetPendingDepartureForm) {
              resetForNextCasualty();
            }

            setSubmissionFeedback({
              title: "Saved offline",
              message:
                "This submitted offline record is queued on this device. When internet returns, open Records, assign the queued victim to an active incident, then sync it.",
              resetOnClose: shouldResetPendingDepartureForm
                ? false
                : undefined,
            });
          } catch (error) {
            showSubmissionError(
              "Unable to save offline",
              error,
              "Please try saving the record again.",
            );
          } finally {
            setIsSubmitting(false);
          }

          return;
        }

        Alert.alert(
          "Select a disaster incident",
          "Choose or create a disaster incident before submitting this victim.",
        );
        const incidentStepIndex = activeSteps.indexOf("Incident");
        setCurrentStep(incidentStepIndex >= 0 ? incidentStepIndex : 0);

        if (incidentStepIndex < 0) {
          openChoiceSheet("incident");
        }

        return;
      }

      try {
        setIsSubmitting(true);

        await ensureResponderSafetyResponseSaved();

        const payload: CreateCasualtyPayload = {
          clientRecordId,
          incidentId: form.incidentId,
          person: personPayload,
          incidentDetails: incidentDetailsPayload,
          triageAssessment: triageAssessmentPayload,
          transportRecord: transportRecordPayload,
          treatmentRecord: treatmentRecordPayload,
          facilityEncounter: facilityEncounterPayload,
          casualtyOutcome: casualtyOutcomePayload,
        };

        const response = await createCasualty(payload);

        const createdRecordId =
          response.data.casualtyIncident.id;
        const hasSelectedPhotos =
          selectedVictimPhotos.length > 0 ||
          Boolean(selectedPhoto) ||
          selectedPcrPhotos.length > 0;

        const photoUploadPromise =
          uploadSelectedPhotos(createdRecordId);

        void photoUploadPromise.then((photoUploadError) => {
          if (photoUploadError) {
            setValidationWarning(
              `Victim saved, but photo upload needs attention: ${photoUploadError}`,
            );
          }
        });

        if (
          (isFieldResponderFlow || isSaResponderFlow) &&
          form.incidentId
        ) {
          void getCasualties({ incidentId: form.incidentId })
            .then((refreshedOwnRecords) => {
              setOwnResponderRecords(refreshedOwnRecords);
            })
            .catch((error) => {
              console.warn(
                "Unable to refresh own victim-code records:",
                error,
              );
            });
        }

        await clearLoadedDraftAfterSave();

        if (shouldResetPendingDepartureForm) {
          resetForNextCasualty();
        }

        setSubmissionFeedback({
          title: "Victim submitted",
          message: hasSelectedPhotos
            ? "The victim record has been saved successfully. Photos are uploading in the background."
            : "The victim record has been saved successfully.",
          resetOnClose: shouldResetPendingDepartureForm ? false : undefined,
        });
      } catch (error) {
        console.error("Failed to submit victim:", error);

        if (isNetworkSubmissionError(error)) {
          try {
            await queueCurrentCasualtySubmission();
            await clearLoadedDraftAfterSave();
          } catch (queueError) {
            console.error(
              "Failed to queue victim after network failure:",
              queueError,
            );
            showSubmissionError(
              "Unable to submit victim",
              queueError,
              "The connection failed and the victim could not be saved offline. Please keep this form open and try again.",
            );
            return;
          }

          if (shouldResetPendingDepartureForm) {
            resetForNextCasualty();
          }

          setSubmissionFeedback({
            title: "Saved offline",
            message:
              "The victim record was submitted offline and queued on this device. It will sync when the connection is available.",
            resetOnClose: shouldResetPendingDepartureForm ? false : undefined,
          });
          return;
        }

        if (isAuthenticationTokenError(error)) {
          try {
            await queueCurrentCasualtySubmission();
            await clearLoadedDraftAfterSave();
          } catch (queueError) {
            console.error(
              "Failed to queue victim after authentication failure:",
              queueError,
            );
            showSubmissionError(
              "Unable to save victim",
              queueError,
              "Your session expired and the victim could not be queued offline. Please keep this form open and try again after signing in.",
            );
            return;
          }

          if (shouldResetPendingDepartureForm) {
            resetForNextCasualty();
          }

          setSubmissionFeedback({
            title: "Session expired",
            message:
              "The victim record was submitted offline and queued on this device. Please sign in again, then sync queued records.",
            tone: "error",
            onCloseRoute: "/login",
            resetOnClose: false,
          });
          return;
        }

        showSubmissionError(
          "Unable to submit victim",
          error,
          "Please review the record and try again.",
        );
      } finally {
        setIsSubmitting(false);
      }

      return;
    }

    try {
      setIsSubmitting(true);

      const response = await updateCasualty(casualtyId, updatePayload);
      const photoUploadError = await uploadSelectedPhotos(casualtyId);
      await clearLoadedDraftAfterSave();
      const responseMessage =
        response.message ||
        "The victim record has been saved successfully.";
      const returnedForReview = responseMessage
        .toLowerCase()
        .includes("returned for admin review");

      setSubmissionFeedback({
        title: returnedForReview
          ? "Returned for admin review"
          : "Victim updated",
        message: photoUploadError
          ? `The victim record was saved, but the photo upload failed: ${photoUploadError}`
          : responseMessage,
        onCloseRoute: shouldReturnToExistingDetail
          ? undefined
          : `/casualty/${encodeURIComponent(casualtyId)}`,
        goBackOnClose: shouldReturnToExistingDetail,
        resetOnClose: false,
      });
    } catch (error) {
      console.error("Failed to update victim:", error);

      if (isAuthenticationTokenError(error)) {
        setSubmissionFeedback({
          title: "Session expired",
          message:
            "Please sign in again, then try saving the victim update again.",
          tone: "error",
          onCloseRoute: "/login",
          resetOnClose: false,
        });
        return;
      }

      showSubmissionError(
        "Unable to save changes",
        error,
        "Please review the record and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function getMissingRequiredFieldWarning(): string | null {
  switch (stepName) {
    case "Safety":
      if (
        (isFieldResponderFlow || isSaResponderFlow) &&
        !form.incidentId &&
        currentUserId &&
        !canSaveWithOfflineIncidentPlaceholder
      ) {
        return "Incident Name is required.";
      }

      if (
        !hasSavedResponderSafetyResponse &&
        !form.responderSafetyStatus.trim()
      ) {
        return '"Are you safe?" is required.';
      }

      if (
        !hasSavedResponderSafetyResponse &&
        !form.ppeUseTime.trim()
      ) {
        return "Time of PPE Use is required.";
      }

      return null;

    case "Intro":
    case "General Information":
      if (
        !form.incidentId &&
        currentUserId &&
        !canSaveWithOfflineIncidentPlaceholder
      ) {
        return "Incident Name is required.";
      }

      return null;

    case "Info":
      if (
        isSaResponderFlow &&
        !form.victimCode.trim()
      ) {
        return "Victim Code is required.";
      }

      return null;

    case "Triage":
      if (
        getAppendixQuestionsForSystem(form.triageSystem).length > 0 &&
        !hasTriageAssessmentAnswer()
      ) {
        return "Triage Assessment is required. Answer at least one assessment item.";
      }

      return null;

    case "Treatment":
      if (isFieldResponderFlow) {
        return form.treatmentStrategy.trim()
          ? null
          : "Select the on-site action performed for this victim.";
      }

      if (!form.treatmentStrategy.trim()) {
        return "On-site stabilization type is required.";
      }

      if (!form.fillPatientCareReport.trim()) {
        return "Patient Care Report (PCR) photo selection is required. Select Yes or No.";
      }

      if (
        form.fillPatientCareReport === "Yes" &&
        selectedPcrPhotos.length === 0
      ) {
        return "Patient Care Report (PCR) photo is required because you selected Yes.";
      }

      return null;

    case "Transport":
      if (
        isSaResponderFlow &&
        !form.patientFor.trim()
      ) {
        return "Patient For is required.";
      }

      if (
        isSaResponderFlow &&
        form.conditionBeforeTransfer === "Dead" &&
        !form.transferMedicalContact.trim()
      ) {
        return "Medical Contact before transfer is required.";
      }

      if (
        isSaResponderFlow &&
        form.conditionBeforeRelease === "Dead" &&
        !form.releaseMedicalContact.trim()
      ) {
        return "Medical Contact before release is required.";
      }

      if (
        isSaResponderFlow &&
        !isShortAmpResponderFlow &&
        form.usedEmsVehicle === "Yes" &&
        !form.emsVehicleType.trim()
      ) {
        return "EMS Vehicle Type is required.";
      }

      return null;

    case "Management":
      if (
        form.admittedToUnit === "Other Unit" &&
        !form.otherAdmittedUnit.trim()
      ) {
        return "Other Admitted Unit is required.";
      }

      if (
        (
          form.admittedToUnit === "Ward" ||
          form.admittedToUnit === "Other Unit"
        ) &&
        !form.unitAdmissionTime.trim()
      ) {
        return "Unit Admission Time is required.";
      }

      return null;

    case "Disposition": {
      if (
        !form.dischargedAfterEd.trim()
      ) {
        return "Hospital Discharge Status is required.";
      }

      if (
        form.dischargedAfterEd === "Yes" &&
        !form.hospitalDischargeTime.trim()
      ) {
        return "Hospital Discharge Time is required.";
      }

      return null;
    }
    case "Status":
      if (
        !isEditing &&
        isFieldResponderFlow &&
        form.victimCodeMarked !== "Yes"
      ) {
        return 'The "Did you mark your victims?" confirmation is required.';
      }

      return null;

    case "Remarks":
      return null;

    default:
      return null;
  }
}

  function goNext() {
  if (
    !isResponderEditLockedStep &&
    !isHealthcareDocumenterEditLockedStep
  ) {
    setValidationWarning(null);

    const isValid = validateCurrentStep();

    if (!isValid) {
      const missingField =
        getMissingRequiredFieldWarning();

      setValidationWarning(
        missingField ??
          "Please review the information on this step. One or more values are invalid.",
      );

      return;
    }
  }

  setValidationWarning(null);

  if (currentStep < activeSteps.length - 1) {
    setCurrentStep((step) => step + 1);
    return;
  }

  void handleSubmit();
}


  function goPreviousStep() {
  if (currentStep > 0) {
    setCurrentStep((step) => step - 1);
  }
}

function confirmExitAddCasualty() {
  setIsExitConfirmVisible(true);
}

  function renderResponderSafetyStep() {
    const safetyControlsDisabled =
      hasSavedResponderSafetyResponse ||
      isLoadingResponderSafetyResponse;

    return (
      <>
        {isFieldResponderFlow || isSaResponderFlow ? (
          <>
            <SectionLabel title="Incident" />

            <SelectField
              label="INCIDENT NAME"
              value={form.incidentName || form.incidentId}
              placeholder={
                isLoadingIncidents
                  ? "Loading active incidents..."
                  : isUsingCachedIncidents
                    ? "Select saved incident"
                  : "Select active incident"
              }
              onPress={() => openChoiceSheet("incident")}
            />

            {incidentError ? (
              <View style={styles.inlineWarning}>
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={COLORS.text}
                />
                <Text style={styles.inlineWarningText}>
                  {incidentError}
                </Text>
              </View>
            ) : null}

            {canSaveWithOfflineIncidentPlaceholder ? (
              <FormField
                label="OFFLINE INCIDENT NAME"
                value={form.incidentName}
                placeholder="Optional temporary incident label"
                onChangeText={(value) =>
                  updateField("incidentName", value)
                }
              />
            ) : null}
          </>
        ) : null}

        <SectionLabel title="Responder safety" />

        {hasSavedResponderSafetyResponse ? (
          <View style={styles.inlineSuccess}>
            <Ionicons
              name="checkmark-circle-outline"
              size={18}
              color={COLORS.green}
            />
            <Text style={styles.inlineSuccessText}>
              Responder safety was already recorded for this incident.
              This answer is locked to avoid duplicate entries.
            </Text>
          </View>
        ) : null}

        {responderSafetyResponseError ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="alert-circle-outline"
              size={18}
              color={COLORS.text}
            />
            <Text style={styles.inlineWarningText}>
              {responderSafetyResponseError}
            </Text>
          </View>
        ) : null}

        <View style={styles.safetyPromptCard}>
          <Text style={styles.safetyPromptTitle}>
            Are you safe?
          </Text>

          <View style={styles.safetyOptionsRow}>
            {YES_NO_OPTIONS_TEXT.map((option) => {
              const selected =
                form.responderSafetyStatus === option;

              return (
                <Pressable
                  key={option}
                  disabled={safetyControlsDisabled}
                  onPress={() =>
                    updateField("responderSafetyStatus", option)
                  }
                  style={({ pressed }) => [
                    styles.safetyOption,
                    selected && styles.safetyOptionSelected,
                    safetyControlsDisabled && styles.safetyOptionDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name={
                      option === "Yes"
                        ? "checkmark-circle-outline"
                        : "close-circle-outline"
                    }
                    size={18}
                    color={
                      selected
                        ? COLORS.white
                        : option === "Yes"
                          ? COLORS.green
                          : COLORS.text
                    }
                  />
                  <Text
                    style={[
                      styles.safetyOptionText,
                      selected && styles.safetyOptionTextSelected,
                    ]}
                  >
                    {option}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <CurrentTimeField
          label="TIME OF ARRIVAL OF RESPONDER ON SCENE"
          value={form.responderArrivalTime}
          placeholder="mm/dd/yyyy hh:mm AM/PM"
          buttonLabel="Use current time"
          icon="time-outline"
          disabled={
            isLoadingResponderSafetyResponse ||
            form.responderArrivalTimeLocked
          }
          onChangeText={updateResponderArrivalTime}
          onUseCurrent={() =>
            updateField(
              "responderArrivalTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <CurrentTimeField
          label="TIME OF PPE USE"
          value={form.ppeUseTime}
          placeholder="mm/dd/yyyy hh:mm AM/PM"
          buttonLabel="Use current time"
          icon="time-outline"
          disabled={safetyControlsDisabled}
          onChangeText={(value) => updateField("ppeUseTime", value)}
          onUseCurrent={() =>
            updateField(
              "ppeUseTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />
      </>
    );
  }

  function renderHealthcareDocumenterGeneralStep() {
    return (
      <>
        <SelectField
          label="INCIDENT NAME"
          value={form.incidentName || form.incidentId}
          placeholder={
            isLoadingIncidents
              ? "Loading active incidents..."
              : isUsingCachedIncidents
                ? "Select saved incident"
              : "Select active incident"
          }
          onPress={() => openChoiceSheet("incident")}
        />

        {canSaveWithOfflineIncidentPlaceholder ? (
          <FormField
            label="OFFLINE INCIDENT NAME"
            value={form.incidentName}
            placeholder="Optional temporary incident label"
            onChangeText={(value) =>
              updateField("incidentName", value)
            }
          />
        ) : null}

        <SelectField
          label="RECEIVING FACILITY NAME"
          value={form.healthcareFacility}
          placeholder={
            isLoadingHealthcareFacilities
              ? "Loading healthcare facilities..."
              : "Select receiving facility"
          }
          onPress={() => openChoiceSheet("healthcareFacility")}
        />

        <CurrentTimeField
          label="TIME OF ARRIVAL OF VICTIM"
          value={form.arrivedFacilityTime}
          placeholder="mm/dd/yyyy hh:mm"
          buttonLabel="Use current arrival time"
          onChangeText={(value) =>
            updateField("arrivedFacilityTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "arrivedFacilityTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <SelectField
          label="TRIAGE BEFORE TRANSPORT TO HEALTHCARE FACILITY"
          value={getHcfdPreTransportTriageLabel(
            form.preTransportTriageCategory,
          )}
          placeholder="Select triage category"
          onPress={() =>
            openChoiceSheet("preTransportTriageCategory")
          }
        />

        <SelectField
          label="DISPOSITION UPON HOSPITAL ARRIVAL"
          value={
            form.dispositionUponHospitalArrival === "Active Care"
              ? "Admitted to ED"
              : form.dispositionUponHospitalArrival
          }
          placeholder="Select disposition"
          onPress={() =>
            openChoiceSheet("dispositionUponHospitalArrival")
          }
        />
      </>
    );
  }

  function renderHealthcareDocumenterPatientStep() {
    const showPatientIdentityFields =
      form.patientIdentified === "Yes";
    const showSexOnly =
      form.patientIdentified === "No";

    return (
      <>
        <SelectField
          label="PATIENT IDENTIFIED?"
          value={form.patientIdentified}
          placeholder="Yes or No"
          onPress={() => openChoiceSheet("patientIdentified")}
        />

        {showPatientIdentityFields ? (
          <>
            <FormField
              label="FIRST NAME"
              value={form.firstName}
              placeholder="First name"
              onChangeText={(value) =>
                updateField("firstName", value)
              }
            />

            <FormField
              label="MIDDLE NAME"
              value={form.middleName}
              placeholder="Middle name"
              onChangeText={(value) =>
                updateField("middleName", value)
              }
            />

            <FormField
              label="LAST NAME"
              value={form.lastName}
              placeholder="Last name"
              onChangeText={(value) =>
                updateField("lastName", value)
              }
            />

            <View style={styles.twoColumnRow}>
              <View style={styles.halfColumn}>
                <SelectField
                  label="SEX"
                  value={form.sex}
                  placeholder="Select sex"
                  onPress={() => openChoiceSheet("sex")}
                />
              </View>

              <View style={styles.halfColumn}>
                <SelectField
                  label="DATE OF BIRTH"
                  value={form.dateOfBirth}
                  placeholder="mm/dd/yyyy"
                  icon="calendar-outline"
                  onPress={() => setIsDatePickerVisible(true)}
                />
              </View>
            </View>
          </>
        ) : null}

        {showSexOnly ? (
          <SelectField
            label="SEX"
            value={form.sex}
            placeholder="Select sex"
            onPress={() => openChoiceSheet("sex")}
          />
        ) : null}
      </>
    );
  }

  function renderHealthcareDocumenterManagementStep() {
    const showResuscitationTime = form.resuscitationRoomUsed === "Yes";
    const showSurgeryFields =
      form.surgicalInterventionRequired === "Yes";
    const showOperatingRoomTime =
      showSurgeryFields && form.operatingRoomUsed === "Yes";
    const showXrayTime = form.xrayRequired === "Yes";
    const showUltrasoundTime = form.ultrasoundRequired === "Yes";
    const showCtTime = form.ctRequired === "Yes";
    const showIcuFields = form.admittedToUnit === "ICU";
    const showWardFields = form.admittedToUnit === "Ward";
    const showOtherUnitFields =
      form.admittedToUnit === "Other Unit";

    const showVentilationTimes =
      showIcuFields && form.mechanicalVentilationRequired === "Yes";

    return (
      <>
        <SelectField
          label="RESUSCITATION ROOM USED?"
          value={form.resuscitationRoomUsed}
          placeholder="Yes or No"
          onPress={() => openChoiceSheet("resuscitationRoomUsed")}
        />

        {showResuscitationTime ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="TIME OF RESUSCITATION ROOM USE"
              value={form.edResuscitationTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current resuscitation time"
              onChangeText={(value) =>
                updateField("edResuscitationTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "edResuscitationTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />
          </View>
        ) : null}

        <SelectField
          label="SURGICAL INTERVENTION?"
          value={form.surgicalInterventionRequired}
          placeholder="Yes or No"
          onPress={() =>
            openChoiceSheet("surgicalInterventionRequired")
          }
        />

        {showSurgeryFields ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="TIME OF SURGICAL INTERVENTION"
              value={form.surgicalInterventionStartTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current surgery time"
              onChangeText={(value) =>
                updateField("surgicalInterventionStartTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "surgicalInterventionStartTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />

            <SelectField
              label="OPERATING ROOM USED?"
              value={form.operatingRoomUsed}
              placeholder="Yes or No"
              onPress={() => openChoiceSheet("operatingRoomUsed")}
            />

            {showOperatingRoomTime ? (
              <View style={styles.conditionalGrandchildGroup}>
                <CurrentTimeField
                  label="TIME OF OPERATING ROOM USE"
                  value={form.operatingRoomTime}
                  placeholder="mm/dd/yyyy hh:mm"
                  buttonLabel="Use current OR time"
                  onChangeText={(value) =>
                    updateField("operatingRoomTime", value)
                  }
                  onUseCurrent={() =>
                    updateField(
                      "operatingRoomTime",
                      formatDateTimeForInput(new Date()),
                    )
                  }
                />
              </View>
            ) : null}
          </View>
        ) : null}

        <FormField
          label="NUMBER OF OPERATING ROOMS"
          value={form.numberOfOperatingRooms}
          placeholder="Number used or available"
          keyboardType="numeric"
          onChangeText={(value) =>
            updateField(
              "numberOfOperatingRooms",
              value.replace(/[^0-9]/g, ""),
            )
          }
        />

        <SelectField
          label="X-RAY USED?"
          value={form.xrayRequired}
          placeholder="Yes or No"
          onPress={() => openChoiceSheet("xrayRequired")}
        />

        {showXrayTime ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="TIME OF X-RAY USE"
              value={form.xrayTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current X-ray time"
              onChangeText={(value) => updateField("xrayTime", value)}
              onUseCurrent={() =>
                updateField("xrayTime", formatDateTimeForInput(new Date()))
              }
            />
          </View>
        ) : null}

        <SelectField
          label="ULTRASOUND USED?"
          value={form.ultrasoundRequired}
          placeholder="Yes or No"
          onPress={() => openChoiceSheet("ultrasoundRequired")}
        />

        {showUltrasoundTime ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="TIME OF ULTRASOUND USE"
              value={form.ultrasoundTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current ultrasound time"
              onChangeText={(value) =>
                updateField("ultrasoundTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "ultrasoundTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />
          </View>
        ) : null}

        <SelectField
          label="CT SCAN USED?"
          value={form.ctRequired}
          placeholder="Yes or No"
          onPress={() => openChoiceSheet("ctRequired")}
        />

        {showCtTime ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="TIME OF CT SCAN USE"
              value={form.ctTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current CT time"
              onChangeText={(value) => updateField("ctTime", value)}
              onUseCurrent={() =>
                updateField("ctTime", formatDateTimeForInput(new Date()))
              }
            />
          </View>
        ) : null}

        <SelectField
          label="ADMITTED TO UNIT"
          value={form.admittedToUnit}
          placeholder="Select unit"
          onPress={() => openChoiceSheet("admittedToUnit")}
        />

        {showIcuFields ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="ICU ADMISSION TIME"
              value={form.icuAdmissionTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current ICU time"
              onChangeText={(value) =>
                updateField("icuAdmissionTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "icuAdmissionTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />

            <SelectField
              label="MECHANICAL VENTILATION USED?"
              value={form.mechanicalVentilationRequired}
              placeholder="Yes or No"
              onPress={() =>
                openChoiceSheet("mechanicalVentilationRequired")
              }
            />

            {showVentilationTimes ? (
              <View style={styles.conditionalGrandchildGroup}>
                <CurrentTimeField
                  label="TIME OF MECHANICAL VENTILATION USE"
                  value={form.ventilationStartTime}
                  placeholder="mm/dd/yyyy hh:mm"
                  buttonLabel="Use current ventilation time"
                  onChangeText={(value) =>
                    updateField("ventilationStartTime", value)
                  }
                  onUseCurrent={() =>
                    updateField(
                      "ventilationStartTime",
                      formatDateTimeForInput(new Date()),
                    )
                  }
                />

                <CurrentTimeField
                  label="TIME OF DISCONTINUATION"
                  value={form.ventilationEndTime}
                  placeholder="mm/dd/yyyy hh:mm"
                  buttonLabel="Use current discontinue time"
                  onChangeText={(value) =>
                    updateField("ventilationEndTime", value)
                  }
                  onUseCurrent={() =>
                    updateField(
                      "ventilationEndTime",
                      formatDateTimeForInput(new Date()),
                    )
                  }
                />
              </View>
            ) : null}

            <SelectField
              label="ALTERNATIVE ICU ADMISSION?"
              value={form.alternativeIcuUsed}
              placeholder="Yes or No"
              onPress={() => openChoiceSheet("alternativeIcuUsed")}
            />
          </View>
        ) : null}

                {showWardFields ? (
          <View style={styles.conditionalChildGroup}>
            <CurrentTimeField
              label="WARD ADMISSION TIME"
              value={form.unitAdmissionTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current ward time"
              onChangeText={(value) =>
                updateField("unitAdmissionTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "unitAdmissionTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />
          </View>
        ) : null}

        {showOtherUnitFields ? (
          <View style={styles.conditionalChildGroup}>
            <FormField
              label="OTHER UNIT"
              value={form.otherAdmittedUnit}
              placeholder="Type unit name"
              onChangeText={(value) =>
                updateField("otherAdmittedUnit", value)
              }
            />

            <CurrentTimeField
              label="ADMISSION TIME"
              value={form.unitAdmissionTime}
              placeholder="mm/dd/yyyy hh:mm"
              buttonLabel="Use current admission time"
              onChangeText={(value) =>
                updateField("unitAdmissionTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "unitAdmissionTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />
          </View>
        ) : null}
      </>
    );
  }

  function renderHealthcareDocumenterDispositionStep() {
  const showDischargeTime =
    form.dischargedAfterEd === "Yes";

  return (
    <>
      <SelectField
        label="DISCHARGED FROM HOSPITAL?"
        value={form.dischargedAfterEd}
        placeholder="Yes or No"
        onPress={() =>
          openChoiceSheet("dischargedAfterEd")
        }
      />

      {showDischargeTime ? (
        <View style={styles.conditionalChildGroup}>
          <CurrentTimeField
            label="TIME OF DISCHARGE"
            value={form.hospitalDischargeTime}
            placeholder="mm/dd/yyyy hh:mm"
            buttonLabel="Use current discharge time"
            onChangeText={(value) =>
              updateField(
                "hospitalDischargeTime",
                value,
              )
            }
            onUseCurrent={() =>
              updateField(
                "hospitalDischargeTime",
                formatDateTimeForInput(
                  new Date(),
                ),
              )
            }
          />
        </View>
      ) : null}

      {renderCasualtyPhotoAttachmentCard()}
    </>
  );
}

  function renderSaIntroStep() {
    return (
      <>
        <SelectField
          label="INCIDENT NAME"
          value={form.incidentName || form.incidentId}
          placeholder={
            isLoadingIncidents
              ? "Loading active incidents..."
              : isUsingCachedIncidents
                ? "Select saved incident"
              : "Select active incident"
          }
          onPress={() => openChoiceSheet("incident")}
        />

        <SelectField
          label="WITNESS PRESENT"
          value={form.witnessPresent}
          placeholder="Select witness"
          helperText="Select all that apply."
          onPress={() => openChoiceSheet("witnessPresent")}
        />

        {parseMultiSelectValue(form.witnessPresent).includes("Others") ? (
          <FormField
            label="OTHER WITNESS"
            value={form.witnessOther}
            placeholder="Specify witness"
            onChangeText={(value) =>
              updateField("witnessOther", value)
            }
          />
        ) : null}

        <SelectField
          label="WITNESS RESPONSE"
          value={form.witnessResponse}
          placeholder="Select response"
          onPress={() => openChoiceSheet("witnessResponse")}
        />

        {form.witnessResponse === "CPR" ? (
          <SelectField
            label="CPR TYPE"
            value={form.cprType}
            placeholder="Select CPR type"
            onPress={() => openChoiceSheet("cprType")}
          />
        ) : null}
      </>
    );
  }

  function renderSaInfoStep() {
    const showPersonalDetails =
      form.patientIdentified === "Yes";

    return (
      <>
        <FormField
          label="VICTIM CODE"
          value={form.victimCode}
          placeholder="Enter victim code"
          onChangeText={(value) =>
            updateField("victimCode", value)
          }
        />

        {victimCodeAlreadyExists ? (
  <View style={styles.inlineWarning}>
    <Ionicons
      name="alert-circle-outline"
      size={18}
      color={COLORS.text}
    />
    <Text style={styles.inlineWarningText}>
      Victim code {form.victimCode.trim()} already exists
      for this incident under {isMinorIncidentDocumenterFlow ? MINOR_INCIDENT_DOCUMENTER_LABEL : AMP_RESPONDER_FULL_LABEL}.
      Please use a different victim code.
    </Text>
  </View>
) : null}

        <SelectField
          label="PATIENT IDENTIFIED?"
          value={form.patientIdentified}
          placeholder="Yes or No"
          onPress={() => openChoiceSheet("patientIdentified")}
        />

        <FormField
          label="ID NUMBER"
          value={form.idNumber}
          placeholder="CAS-UNIT-001"
          editable={false}
          onChangeText={(value) =>
            updateField("idNumber", value)
          }
        />

        {showPersonalDetails ? (
          <>
            <FormField
              label="AGE"
              value={form.age}
              placeholder="Age"
              keyboardType="numeric"
              onChangeText={(value) =>
                updateField("age", value)
              }
            />

            <FormField
              label="FIRST NAME"
              value={form.firstName}
              placeholder="First name"
              onChangeText={(value) =>
                updateField("firstName", value)
              }
            />

            <FormField
              label="MIDDLE NAME"
              value={form.middleName}
              placeholder="Middle name"
              onChangeText={(value) =>
                updateField("middleName", value)
              }
            />

            <FormField
              label="LAST NAME"
              value={form.lastName}
              placeholder="Last name"
              onChangeText={(value) =>
                updateField("lastName", value)
              }
            />

            <View style={styles.twoColumnRow}>
              <View style={styles.halfColumn}>
                <SelectField
                  label="SEX"
                  value={form.sex}
                  placeholder="Select sex"
                  onPress={() => openChoiceSheet("sex")}
                />
              </View>

              <View style={styles.halfColumn}>
                <SelectField
                  label="DATE OF BIRTH"
                  value={form.dateOfBirth}
                  placeholder="mm/dd/yyyy"
                  icon="calendar-outline"
                  onPress={() => setIsDatePickerVisible(true)}
                />
              </View>
            </View>

            <View style={styles.twoColumnRow}>
              <View style={styles.halfColumn}>
                <SelectField
                  label="NEWBORN?"
                  value={form.newborn}
                  placeholder="Yes or No"
                  onPress={() => openChoiceSheet("newborn")}
                />
              </View>

              <View style={styles.halfColumn}>
                <SelectField
                  label="PREGNANT?"
                  value={form.pregnant}
                  placeholder="Yes or No"
                  onPress={() => openChoiceSheet("pregnant")}
                />
              </View>
            </View>

            <FormField
              label="RELIGION"
              value={form.religion}
              placeholder="Religion"
              onChangeText={(value) =>
                updateField("religion", value)
              }
            />

            <FormField
              label="CONTACT NUMBER"
              value={form.contactNumber}
              placeholder="Contact number"
              keyboardType="phone-pad"
              onChangeText={(value) =>
                updateField("contactNumber", value)
              }
            />
          </>
        ) : form.patientIdentified === "No" ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="person-outline"
              size={18}
              color={COLORS.text}
            />
            <Text style={styles.inlineWarningText}>
              Personal details are hidden because this patient is marked unidentified.
            </Text>
          </View>
        ) : null}
      </>
    );
  }

  function renderPersonalStep() {
    return (
      <>
        {!isEditing && form.incidentId ? (
          <View style={styles.selectedIncidentBanner}>
            <View style={styles.selectedIncidentIcon}>
              <Ionicons
                name="warning-outline"
                size={18}
                color={COLORS.text}
              />
            </View>
            <View style={styles.selectedIncidentTextGroup}>
              <Text style={styles.selectedIncidentLabel}>
                SELECTED INCIDENT
              </Text>
              <Text
                style={styles.selectedIncidentName}
                numberOfLines={2}
              >
                {form.incidentName || form.incidentId}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.twoColumnRow}>
          <View style={styles.halfColumn}>
            <FormField
              label="ID NUMBER"
              value={form.idNumber}
              placeholder="Auto generated"
              editable={false}
              onChangeText={(value) =>
                updateField("idNumber", value)
              }
            />
          </View>

          <View style={styles.halfColumn}>
            <FormField
              label="AGE"
              value={form.age}
              placeholder="Age"
              keyboardType="numeric"
              onChangeText={(value) =>
                updateField("age", value)
              }
            />
          </View>
        </View>

        <FormField
          label="FIRST NAME"
          value={form.firstName}
          placeholder="First name"
          onChangeText={(value) =>
            updateField("firstName", value)
          }
        />

        <FormField
          label="MIDDLE NAME"
          value={form.middleName}
          placeholder="Middle name"
          onChangeText={(value) =>
            updateField("middleName", value)
          }
        />

        <FormField
          label="LAST NAME"
          value={form.lastName}
          placeholder="Last name"
          onChangeText={(value) =>
            updateField("lastName", value)
          }
        />

        <View style={styles.twoColumnRow}>
          <View style={styles.halfColumn}>
            <SelectField
              label="SEX"
              value={form.sex}
              placeholder="Select sex"
              onPress={() => openChoiceSheet("sex")}
            />
          </View>

          <View style={styles.halfColumn}>
            <SelectField
              label="DATE OF BIRTH"
              value={form.dateOfBirth}
              placeholder="mm/dd/yyyy"
              icon="calendar-outline"
              onPress={() => setIsDatePickerVisible(true)}
            />
          </View>
        </View>
      </>
    );
  }

  function renderAddressStep() {
    return (
      <>
        <FormField
          label="HOUSE / STREET"
          value={form.houseStreet}
          placeholder="House number, street, subdivision"
          onChangeText={(value) =>
            updateField("houseStreet", value)
          }
        />

        <FormField
          label="BARANGAY"
          value={form.barangay}
          placeholder="Barangay"
          onChangeText={(value) =>
            updateField("barangay", value)
          }
        />

        <FormField
          label="MUNICIPALITY / CITY"
          value={form.municipality}
          placeholder="Municipality or city"
          onChangeText={(value) =>
            updateField("municipality", value)
          }
        />

        <FormField
          label="PROVINCE"
          value={form.province}
          placeholder="Province"
          onChangeText={(value) =>
            updateField("province", value)
          }
        />

        <FormField
          label="REGION"
          value={form.region}
          placeholder="Region"
          onChangeText={(value) =>
            updateField("region", value)
          }
        />
      </>
    );
  }

  function renderIncidentStep() {
    return (
      <>
        <SelectField
          label="INCIDENT NAME"
          value={form.incidentName || form.incidentId}
          placeholder={
            !currentUserId && !isEditing
              ? "Optional while offline"
              : isLoadingIncidents
              ? "Loading active incidents..."
              : isUsingCachedIncidents
              ? "Select saved incident"
              : "Select active incident"
          }
          onPress={() => openChoiceSheet("incident")}
        />

        {!currentUserId && !isEditing ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="cloud-offline-outline"
              size={18}
              color={COLORS.text}
            />
            <Text style={styles.inlineWarningText}>
              You are capturing as a guest. This record will stay on this device until you log in and assign it to an active incident.
            </Text>
          </View>
        ) : null}

        {incidentError ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="alert-circle-outline"
              size={18}
              color={COLORS.text}
            />
            <Text style={styles.inlineWarningText}>
              {incidentError}
            </Text>
          </View>
        ) : null}

        {canSaveWithOfflineIncidentPlaceholder ? (
          <FormField
            label="OFFLINE INCIDENT NAME"
            value={form.incidentName}
            placeholder="Optional temporary incident label"
            onChangeText={(value) =>
              updateField("incidentName", value)
            }
          />
        ) : null}

        {canManageReferenceData ? (
          <View style={styles.quickCreateCard}>
            <Pressable
              onPress={() =>
                setIsIncidentQuickCreateExpanded((current) => !current)
              }
              style={({ pressed }) => [
                styles.quickCreateHeader,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Toggle quick create incident"
            >
              <View style={styles.quickCreateHeaderTitle}>
                <Ionicons
                  name="add-circle-outline"
                  size={20}
                  color={COLORS.text}
                />
                <Text style={styles.quickCreateTitle}>
                  Quick create incident
                </Text>
              </View>

              <Ionicons
                name={
                  isIncidentQuickCreateExpanded
                    ? "chevron-up-outline"
                    : "chevron-down-outline"
                }
                size={18}
                color={COLORS.secondaryText}
              />
            </Pressable>

            {isIncidentQuickCreateExpanded ? (
              <View style={styles.quickCreateBody}>
                <FormField
                  label="NEW INCIDENT NAME"
                  value={newIncidentName}
                  placeholder="e.g. Flood in Barangay San Isidro"
                  onChangeText={setNewIncidentName}
                />

                <SelectField
                  label="HAZARD TYPE"
                  value={newIncidentType}
                  placeholder="Select type of hazard"
                  onPress={() => openChoiceSheet("disasterType")}
                />

                <Pressable
                  disabled={isCreatingIncident}
                  onPress={() => {
                    void handleCreateIncident();
                  }}
                  style={({ pressed }) => [
                    styles.createIncidentButton,
                    isCreatingIncident && styles.disabledButton,
                    pressed && styles.primaryButtonPressed,
                  ]}
                >
                  <Text style={styles.createIncidentButtonText}>
                    {isCreatingIncident
                      ? "Creating incident..."
                      : "Create and select incident"}
                  </Text>

                  {isCreatingIncident ? (
                    <ActivityIndicator
                      size="small"
                      color={COLORS.white}
                    />
                  ) : (
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={18}
                      color={COLORS.white}
                    />
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        <FormField
          label="CURRENT LOCATION"
          value={form.currentLocation}
          placeholder="Where the victim was found"
          onChangeText={(value) =>
            updateField("currentLocation", value)
          }
        />

        <SelectField
          label="EVACUATION CENTER"
          value={form.evacuationCenter}
          placeholder={
            !form.incidentId
              ? "Select incident first"
              : isLoadingEvacuationCenters
                ? "Loading evacuation centers..."
                : "Select evacuation center"
          }
          onPress={() =>
            openChoiceSheet("evacuationCenter")
          }
        />

        {evacuationCenterError ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="alert-circle-outline"
              size={18}
              color={COLORS.text}
            />
            <Text style={styles.inlineWarningText}>
              {evacuationCenterError}
            </Text>
          </View>
        ) : null}

        {canManageReferenceData ? (
          <View style={styles.quickCreateCard}>
            <Pressable
              onPress={() =>
                setIsEvacuationQuickCreateExpanded(
                  (current) => !current,
                )
              }
              style={({ pressed }) => [
                styles.quickCreateHeader,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Toggle quick create evacuation center"
            >
              <View style={styles.quickCreateHeaderTitle}>
                <Ionicons
                  name="business-outline"
                  size={20}
                  color={COLORS.text}
                />
                <Text style={styles.quickCreateTitle}>
                  Quick create evacuation center
                </Text>
              </View>

              <Ionicons
                name={
                  isEvacuationQuickCreateExpanded
                    ? "chevron-up-outline"
                    : "chevron-down-outline"
                }
                size={18}
                color={COLORS.secondaryText}
              />
            </Pressable>

            {isEvacuationQuickCreateExpanded ? (
              <View style={styles.quickCreateBody}>
                <FormField
                  label="CENTER NAME"
                  value={newEvacuationCenterName}
                  placeholder="e.g. San Isidro Covered Court"
                  onChangeText={setNewEvacuationCenterName}
                />

                <FormField
                  label="ADDRESS"
                  value={newEvacuationCenterAddress}
                  placeholder="Street, building, or landmark"
                  onChangeText={setNewEvacuationCenterAddress}
                />

                <FormField
                  label="CAPACITY"
                  value={newEvacuationCenterCapacity}
                  placeholder="Estimated capacity"
                  keyboardType="numeric"
                  onChangeText={setNewEvacuationCenterCapacity}
                />

                <Pressable
                  disabled={
                    isCreatingEvacuationCenter || !form.incidentId
                  }
                  onPress={() => {
                    void handleCreateEvacuationCenter();
                  }}
                  style={({ pressed }) => [
                    styles.createIncidentButton,
                    (isCreatingEvacuationCenter || !form.incidentId) &&
                      styles.disabledButton,
                    pressed && styles.primaryButtonPressed,
                  ]}
                >
                  <Text style={styles.createIncidentButtonText}>
                    {isCreatingEvacuationCenter
                      ? "Creating center..."
                      : "Create and select center"}
                  </Text>

                  {isCreatingEvacuationCenter ? (
                    <ActivityIndicator
                      size="small"
                      color={COLORS.white}
                    />
                  ) : (
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={18}
                      color={COLORS.white}
                    />
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.twoColumnRow}>
          <View style={styles.halfColumn}>
            <FormField
              label="LATITUDE"
              value={form.latitude}
              placeholder="14.5995"
              keyboardType="numeric"
              onChangeText={(value) =>
                updateField("latitude", value)
              }
            />
          </View>

          <View style={styles.halfColumn}>
            <FormField
              label="LONGITUDE"
              value={form.longitude}
              placeholder="120.9842"
              keyboardType="numeric"
              onChangeText={(value) =>
                updateField("longitude", value)
              }
            />
          </View>
        </View>

        <Pressable
          disabled={isCapturingLocation}
          onPress={() => {
            void handleUseCurrentLocation();
          }}
          style={[
            styles.locationButton,
            isCapturingLocation && styles.disabledButton,
          ]}
        >
          {isCapturingLocation ? (
            <ActivityIndicator
              size="small"
              color={COLORS.text}
            />
          ) : (
            <Ionicons
              name="locate-outline"
              size={19}
              color={COLORS.text}
            />
          )}
          <Text style={styles.locationButtonText}>
            {isCapturingLocation
              ? "Capturing GPS location..."
              : locationActionLabel}
          </Text>
        </Pressable>
      </>
    );
  }

function renderAppendixQuestion(question: AppendixQuestion) {
  const isFinalTriageQuestion =
    question.key === "finalTriage";
  const isGcsMotorQuestion =
    question.key === "gcsMotor";

  const isAssistedMode =
    form.triageAssistanceMode === "assisted" &&
    !isManualOnlyTriageSystem(form.triageSystem);

  const selectedValue =
    isFinalTriageQuestion && isAssistedMode
      ? getCalculatedFinalTriageAnswer(
          form.triageSystem,
          buildTriageAssessmentAnswers(form),
        )
      : form.triageAssessmentAnswers[question.key] ?? "";

  const finalTriageIsCalculated =
    isFinalTriageQuestion &&
    isAssistedMode &&
    selectedValue.length > 0;
  const gcsTotal = isGcsMotorQuestion
    ? getSelectedGcsTotal()
    : null;

  if (question.inputType === "numeric") {
    return (
      <View
        key={question.key}
        style={styles.appendixQuestion}
      >
        <Text style={styles.appendixQuestionLabel}>
          {question.label}
        </Text>

        <TextInput
          value={selectedValue}
          placeholder="Numbers only"
          placeholderTextColor={COLORS.muted}
          keyboardType="number-pad"
          inputMode="numeric"
          onChangeText={(value) =>
            updateTriageAssessmentAnswer(
              question.key,
              value.replace(/[^0-9]/g, ""),
            )
          }
          style={styles.appendixNumericInput}
        />
      </View>
    );
  }

  return (
    <View
      key={question.key}
      style={styles.appendixQuestion}
    >
      <Text style={styles.appendixQuestionLabel}>
        {question.label}
      </Text>

      {isFinalTriageQuestion ? (
        <Text style={styles.appendixQuestionHint}>
          {isAssistedMode
            ? finalTriageIsCalculated
              ? "Automatically selected from the assessment formula."
              : "Answer assessment items to calculate the final triage."
            : "Select the final triage manually."}
        </Text>
      ) : null}

      <View style={styles.appendixOptionGrid}>
        {(question.options ?? []).map((option) => {
          const selected =
            selectedValue === option.value;

          const finalTriageColorStyle =
            isFinalTriageQuestion
              ? getTriageColorButtonStyle(
                  option.value,
                )
              : null;

          const finalTriageColorInactiveStyle =
            isFinalTriageQuestion &&
            !isAssistedMode &&
            !selected
              ? getTriageColorInactiveStyle(option.value)
              : null;

          const finalTriageDisabled =
            isFinalTriageQuestion &&
            isAssistedMode;

          return (
            <Pressable
              key={option.value}
              disabled={finalTriageDisabled}
              onPress={() =>
                updateTriageAssessmentAnswer(
                  question.key,
                  selected ? "" : option.value,
                )
              }
              style={({ pressed }) => [
                styles.appendixOption,

                isFinalTriageQuestion &&
                  styles.finalTriageOption,

                selected &&
                  styles.appendixOptionSelected,

                finalTriageColorStyle,

                finalTriageColorInactiveStyle,

                finalTriageDisabled &&
                  !selected &&
                  finalTriageColorStyle &&
                  styles.finalTriageOptionInactive,

                isFinalTriageQuestion &&
                  selected &&
                  finalTriageColorStyle &&
                  styles.finalTriageOptionSelected,

                pressed &&
                  !finalTriageDisabled &&
                  styles.pressed,
              ]}
            >
              <Text
                numberOfLines={2}
                style={[
                  styles.appendixOptionText,

                  isFinalTriageQuestion &&
                    selected &&
                    finalTriageColorStyle &&
                    getTriageColorTextStyle(
                      option.value,
                    ),

                  selected &&
                    styles.appendixOptionTextSelected,

                  isFinalTriageQuestion &&
                    selected &&
                    finalTriageColorStyle &&
                    getTriageColorTextStyle(
                      option.value,
                    ),
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {gcsTotal !== null ? (
        <View style={styles.gcsTotalCard}>
          <Text style={styles.gcsTotalText}>
            GCS Total: {gcsTotal} / 15
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function getSelectedGcsTotal(): number | null {
  const keys = ["gcsEye", "gcsVerbal", "gcsMotor"] as const;
  const values = keys.map((key) => {
    const value = Number(form.triageAssessmentAnswers[key]);

    return Number.isFinite(value) && value > 0 ? value : null;
  });

  if (values.some((value) => value === null)) {
    return null;
  }

  return values.reduce<number>(
    (total, value) => total + Number(value),
    0,
  );
}

function getCurrentFinalTriageAnswer(): string {
  if (
    form.triageAssistanceMode === "unassisted" ||
    isManualOnlyTriageSystem(form.triageSystem)
  ) {
    return (
      form.triageAssessmentAnswers.finalTriage ?? ""
    );
  }

  return getCalculatedFinalTriageAnswer(
    form.triageSystem,
    buildTriageAssessmentAnswers(form),
  );
}

  function getTriageAssessmentSummary(): string {
    const questions = getAppendixQuestionsForSystem(form.triageSystem);

    if (questions.length === 0) {
      return "";
    }

    if (isManualOnlyTriageSystem(form.triageSystem)) {
      const selectedFinalTriage =
        form.triageAssessmentAnswers.finalTriage;

      return selectedFinalTriage
        ? formatTriageCategoryLabel(
            triageFinalAnswerToCategory(
              form.triageSystem,
              selectedFinalTriage,
            ),
          )
        : "Select final triage";
    }

    const manualQuestions = questions.filter(
      (question) => question.key !== "finalTriage",
    );
    const answeredCount = manualQuestions.filter(
      (question) => form.triageAssessmentAnswers[question.key],
    ).length;
    const calculatedFinalTriage =
    getCurrentFinalTriageAnswer();
    const isEsiTriage =
      normalizeTriageSystem(form.triageSystem) === "esi";

    const resultSuffix = calculatedFinalTriage
      ? isEsiTriage
        ? ` - ${calculatedFinalTriage
            .replace("esi_", "ESI ")}`
        : ` - ${formatTriageCategoryLabel(
            triageFinalAnswerToCategory(
              form.triageSystem,
              calculatedFinalTriage,
            ),
          )}`
      : "";

    const hasRequiredFinalTriage =
      (form.triageAssistanceMode === "assisted" &&
        !isManualOnlyTriageSystem(form.triageSystem)) ||
      Boolean(form.triageAssessmentAnswers.finalTriage);

if (
  answeredCount === manualQuestions.length &&
  hasRequiredFinalTriage
) {
  return `Complete (${answeredCount}/${manualQuestions.length})${resultSuffix}`;
}

if (
  form.triageAssistanceMode === "unassisted" &&
  answeredCount === manualQuestions.length &&
  !form.triageAssessmentAnswers.finalTriage
) {
  return `Ready (${answeredCount}/${manualQuestions.length} answered) - Select final triage`;
}

    return answeredCount > 0
      ? `Ready (${answeredCount}/${manualQuestions.length} answered)${resultSuffix}`
      : `${answeredCount}/${manualQuestions.length} answered`;
  }

  function renderTriageAssessmentSheet() {
    const questions = getAppendixQuestionsForSystem(form.triageSystem);
    const selectedIncident = incidents.find(
      (incident) => incident.id === form.incidentId,
    );
    const configuredTriageMode = selectedIncident
      ? getIncidentTriageMode(selectedIncident)
      : null;
    const canChooseTriageMode =
      configuredTriageMode === "both" &&
      !form.triageAssistanceLocked &&
      !isManualOnlyTriageSystem(form.triageSystem);

    return (
      <Modal
        visible={isTriageAssessmentVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsTriageAssessmentVisible(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setIsTriageAssessmentVisible(false)}
        >
          <Pressable style={styles.assessmentSheet}>
            <View style={styles.sheetHandle} />

            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>
                  Triage Assessment
                </Text>
                <Text style={styles.assessmentSubtitle}>
                  {form.triageSystem}
                </Text>
              </View>

              <Pressable
                onPress={() => setIsTriageAssessmentVisible(false)}
                style={({ pressed }) => [
                  styles.sheetCloseButton,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Close assessment"
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={COLORS.secondaryText}
                />
              </Pressable>
            </View>

            <View style={styles.triageModeSection}>
              <Text style={styles.triageModeLabel}>
                TRIAGE MODE
              </Text>

              {canChooseTriageMode ? (
                <>
                  <View style={styles.triageModeToggle}>
                    {(["assisted", "unassisted"] as const).map((mode) => (
                      <Pressable
                        key={mode}
                        onPress={() => changeTriageAssistanceMode(mode)}
                        style={({ pressed }) => [
                          styles.triageModeOption,
                          form.triageAssistanceMode === mode &&
                            styles.triageModeOptionSelected,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.triageModeOptionText,
                            form.triageAssistanceMode === mode &&
                              styles.triageModeOptionTextSelected,
                          ]}
                        >
                          {mode === "assisted" ? "Assisted" : "Unassisted"}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={styles.triageModeLockedHint}>
                    You can switch until the first Assisted answer is entered.
                  </Text>
                </>
              ) : (
                <View style={styles.triageModeLockedCard}>
                  <Ionicons
                    name={
                      form.triageAssistanceMode === "assisted"
                        ? "calculator-outline"
                        : "hand-left-outline"
                    }
                    size={18}
                    color={COLORS.primary}
                  />
                  <View style={styles.triageModeLockedTextGroup}>
                    <Text style={styles.triageModeLockedValue}>
                      {form.triageAssistanceMode === "assisted"
                        ? "Assisted"
                        : "Unassisted"}
                    </Text>
                    <Text style={styles.triageModeLockedHint}>
                      {form.triageAssistanceLocked
                        ? "Locked after the first Assisted answer"
                        : form.incidentId
                          ? isManualOnlyTriageSystem(form.triageSystem)
                            ? "Manual triage is available for this system"
                            : "Set by the incident administrator"
                          : "Select an official incident first"}
                    </Text>
                  </View>
                  <Ionicons
                    name="lock-closed-outline"
                    size={16}
                    color={COLORS.secondaryText}
                  />
                </View>
              )}
</View>
            <ScrollView
              contentContainerStyle={styles.assessmentList}
              showsVerticalScrollIndicator={false}
            >
              {questions.map(renderAppendixQuestion)}
            </ScrollView>

            <Pressable
              onPress={handleTriageAssessmentDone}
              style={({ pressed }) => [
                styles.assessmentDoneButton,
                pressed && styles.primaryButtonPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Done with triage assessment"
            >
              <Text style={styles.assessmentDoneButtonText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  function renderTriageStep() {
  const selectedFinalTriage =
  getCurrentFinalTriageAnswer();

  const isEsiTriage =
    normalizeTriageSystem(form.triageSystem) === "esi";

  const triageAssessmentColorStyle = selectedFinalTriage
    ? getTriageColorButtonStyle(selectedFinalTriage)
    : null;

  const triageAssessmentTextStyle = selectedFinalTriage
    ? isEsiTriage
      ? { color: COLORS.text }
      : getTriageColorTextStyle(selectedFinalTriage)
    : null;

  const triageAssessmentIconColor = selectedFinalTriage
    ? isEsiTriage
      ? COLORS.secondaryText
      : getTriageAssessmentIconColor(selectedFinalTriage)
    : COLORS.secondaryText;

    return (
      <>
        {isShortAmpResponderFlow ? (
          <>
            <FormField
              label="VICTIM CODE"
              value={form.victimCode}
              placeholder="Enter victim code"
              onChangeText={(value) =>
                updateField("victimCode", value)
              }
            />

            {victimCodeAlreadyExists ? (
              <View style={styles.inlineWarning}>
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={COLORS.text}
                />
                <Text style={styles.inlineWarningText}>
                  Victim code {form.victimCode.trim()} already exists
                  for this incident under {AMP_RESPONDER_FULL_LABEL}.
                  Please use a different victim code.
                </Text>
              </View>
            ) : null}

            <FormField
              label="ID NUMBER"
              value={form.idNumber}
              placeholder="CAS-UNIT-001"
              editable={false}
              onChangeText={(value) =>
                updateField("idNumber", value)
              }
            />
          </>
        ) : null}

        {isFieldResponderFlow && victimCodeAlreadyExists ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="alert-circle-outline"
              size={18}
              color={COLORS.text}
            />

            <Text style={styles.inlineWarningText}>
              Victim code {form.victimCode.trim()} already exists
              for this incident under Field Responder.
            </Text>
          </View>
        ) : null}

        {!isHealthcareDocumenterFlow &&
        !isFieldResponderFlow &&
        !isShortAmpResponderFlow ? (
          <SelectField
            label="TRIAGE STAGE"
            value={form.triageStage}
            placeholder="Select triage stage"
            onPress={() =>
              openChoiceSheet("triageStage")
            }
          />
        ) : null}

        <SelectField
          label="TRIAGE SYSTEM"
          value={form.triageSystem}
          placeholder="Select triage system"
          onPress={() => openChoiceSheet("triageSystem")}
        />

        {form.triageSystem === "Other" ? (
          <FormField
            label="SPECIFY OTHER"
            value={form.triageSystemOther}
            placeholder="Specify other triage system"
            onChangeText={(value) =>
              updateField("triageSystemOther", value)
            }
          />
        ) : null}

        <SelectField
          label="TRIAGE ASSESSMENT"
          value={
            `${form.triageAssistanceMode === "assisted"
              ? "Assisted"
              : "Unassisted"} · ${getTriageAssessmentSummary()}`
          }
          placeholder="Open assessment"
          icon="clipboard-outline"
          inputStyle={
            triageAssessmentColorStyle
              ? [
                  styles.triageAssessmentColoredSelect,
                  triageAssessmentColorStyle,
                ]
              : undefined
          }
          textStyle={triageAssessmentTextStyle ?? undefined}
          iconColor={triageAssessmentIconColor}
          onPress={openTriageAssessment}
        />

        {isFieldResponderFlow ? (
          <CurrentTimeField
            label="TRIAGE TIME"
            value={form.triageTime}
            placeholder="mm/dd/yyyy hh:mm AM/PM"
            buttonLabel="Use current triage time"
            onChangeText={(value) =>
              updateField("triageTime", value)
            }
            onUseCurrent={() =>
              updateField(
                "triageTime",
                formatDateTimeForInput(new Date()),
              )
            }
          />
        ) : null}

        {!isFieldResponderFlow ? (
          <>
            <CurrentTimeField
              label="TRIAGE TIME"
              value={form.triageTime}
              placeholder="mm/dd/yyyy hh:mm AM/PM"
              buttonLabel="Use current triage time"
              onChangeText={(value) =>
                updateField("triageTime", value)
              }
              onUseCurrent={() =>
                updateField(
                  "triageTime",
                  formatDateTimeForInput(new Date()),
                )
              }
            />

            {isShortAmpResponderFlow ? (
              <CurrentTimeField
                label="STABILIZED TIME"
                value={form.stabilizedTime}
                placeholder="mm/dd/yyyy hh:mm"
                icon="checkmark-circle-outline"
                buttonLabel="Use current stabilized time"
                onChangeText={(value) =>
                  updateField("stabilizedTime", value)
                }
                onUseCurrent={() =>
                  updateField(
                    "stabilizedTime",
                    formatDateTimeForInput(new Date()),
                  )
                }
              />
            ) : null}

            <FormField
              label="TRIAGE NOTES"
              value={form.triageNotes}
              placeholder="Additional triage observations"
              multiline
              onChangeText={(value) =>
                updateField("triageNotes", value)
              }
            />

          </>
        ) : null}
      </>
    );
  }

  function renderTransportStep() {
    if (isSaResponderFlow) {
      const isTransfer =
        form.patientFor === "Referral or Transfer to Health Facility";
      const isRelease = form.patientFor === "Release";

      return (
        <>
          <SelectField
            label="PATIENT FOR"
            value={form.patientFor}
            placeholder="Pending departure, release, or referral/transfer"
            onPress={() => openChoiceSheet("patientFor")}
          />

          {isTransfer ? (
            <>
              <SelectField
                label="CONDITION BEFORE TRANSFER"
                value={form.conditionBeforeTransfer}
                placeholder="Alive or Dead"
                onPress={() =>
                  openChoiceSheet("conditionBeforeTransfer")
                }
              />

              {form.conditionBeforeTransfer === "Dead" ? (
                <View style={styles.conditionalChildGroup}>
                  <SelectField
                    label="MEDICAL CONTACT"
                    value={form.transferMedicalContact}
                    placeholder="With or without medical contact"
                    onPress={() =>
                      openChoiceSheet("transferMedicalContact")
                    }
                  />
                </View>
              ) : null}

              {!isShortAmpResponderFlow ? (
                <SelectField
                  label="PRECAUTION"
                  value={form.transferPrecaution}
                  placeholder="Select precaution"
                  onPress={() => openChoiceSheet("transferPrecaution")}
                />
              ) : null}

              <SelectField
                label="RECEIVING FACILITY"
                value={form.healthcareFacility}
                placeholder={
                  isLoadingHealthcareFacilities
                    ? "Loading hospitals..."
                    : "Select receiving hospital"
                }
                onPress={() =>
                  openChoiceSheet("healthcareFacility")
                }
              />

              {healthcareFacilityError ? (
                <View style={styles.inlineWarning}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={18}
                    color={COLORS.text}
                  />

                  <Text style={styles.inlineWarningText}>
                    {healthcareFacilityError}
                  </Text>
                </View>
              ) : null}

              {!isShortAmpResponderFlow ? (
                <>
                  <SelectField
                    label="USED EMS VEHICLE?"
                    value={form.usedEmsVehicle}
                    placeholder="Yes or No"
                    onPress={() => openChoiceSheet("usedEmsVehicle")}
                  />

                  {form.usedEmsVehicle === "Yes" ? (
                    <View style={styles.conditionalChildGroup}>
                      <SelectField
                        label="TYPE OF EMS VEHICLE"
                        value={form.emsVehicleType}
                        placeholder="BLS or ALS"
                        onPress={() => openChoiceSheet("emsVehicleType")}
                      />
                    </View>
                  ) : null}

                  <FormField
                    label="VEHICLE MAKE, MODEL, AND PLATE NUMBER"
                    value={form.vehicleMakeModelPlate}
                    placeholder="e.g. Toyota Hiace ABC 1234"
                    onChangeText={(value) =>
                      updateField("vehicleMakeModelPlate", value)
                    }
                  />
                </>
              ) : null}

              {isShortAmpResponderFlow ? (
                <SelectField
                  label="USED EMS VEHICLE?"
                  value={form.usedEmsVehicle}
                  placeholder="Yes or No"
                  onPress={() => openChoiceSheet("usedEmsVehicle")}
                />
              ) : null}

              <CurrentTimeField
                label="DEPARTED SCENE TIME"
                value={form.departedSceneTime}
                placeholder="mm/dd/yyyy hh:mm"
                icon="exit-outline"
                buttonLabel="Use current departure time"
                onChangeText={(value) =>
                  updateField("departedSceneTime", value)
                }
                onUseCurrent={() =>
                  updateField(
                    "departedSceneTime",
                    formatDateTimeForInput(new Date()),
                  )
                }
              />

              <CurrentTimeField
                label="ARRIVED FACILITY TIME"
                value={form.arrivedFacilityTime}
                placeholder="mm/dd/yyyy hh:mm"
                icon="enter-outline"
                buttonLabel="Use current arrival time"
                onChangeText={(value) =>
                  updateField("arrivedFacilityTime", value)
                }
                onUseCurrent={() =>
                  updateField(
                    "arrivedFacilityTime",
                    formatDateTimeForInput(new Date()),
                  )
                }
              />
            </>
          ) : null}

          {isRelease ? (
            <>
              <SelectField
                label="CONDITION BEFORE RELEASE"
                value={form.conditionBeforeRelease}
                placeholder="Alive or Dead"
                onPress={() =>
                  openChoiceSheet("conditionBeforeRelease")
                }
              />

              {form.conditionBeforeRelease === "Dead" ? (
                <View style={styles.conditionalChildGroup}>
                  <SelectField
                    label="MEDICAL CONTACT"
                    value={form.releaseMedicalContact}
                    placeholder="With or without medical contact"
                    onPress={() =>
                      openChoiceSheet("releaseMedicalContact")
                    }
                  />
                </View>
              ) : null}

              <CurrentTimeField
                label="DEPARTED SCENE TIME"
                value={form.departedSceneTime}
                placeholder="mm/dd/yyyy hh:mm AM/PM"
                icon="exit-outline"
                buttonLabel="Use current departure time"
                onChangeText={(value) =>
                  updateField("departedSceneTime", value)
                }
                onUseCurrent={() =>
                  updateField(
                    "departedSceneTime",
                    formatDateTimeForInput(new Date()),
                  )
                }
              />

              <View style={styles.releaseTextCard}>
                <Text style={styles.releaseTextTitle}>
                  Release of Liability
                </Text>
                <Text style={styles.releaseTextBody}>
                  {RELEASE_OF_LIABILITY_TEXT}
                </Text>
              </View>

              <SelectField
                label="RELEASE OF LIABILITY ACCEPTED?"
                value={form.releaseLiabilityAccepted}
                placeholder="Yes or No"
                onPress={() =>
                  openChoiceSheet("releaseLiabilityAccepted")
                }
              />
            </>
          ) : null}

          <FormField
            label="TRANSPORT / RELEASE NOTES"
            value={form.transportNotes}
            placeholder="Additional transfer or release notes"
            multiline
            onChangeText={(value) =>
              updateField("transportNotes", value)
            }
          />
        </>
      );
    }

    return (
      <>
        <SelectField
          label="TRANSPORT REQUIRED"
          value={form.transportRequired}
          placeholder="Select transport status"
          onPress={() => openChoiceSheet("transportRequired")}
        />

        <SelectField
          label="TRANSPORT MODE"
          value={form.transportMode}
          placeholder="EMS, private vehicle, or other"
          onPress={() => openChoiceSheet("transportMode")}
        />

        <SelectField
          label="EMS UNIT TYPE"
          value={form.emsUnitType}
          placeholder="BLS, ALS, other, or unknown"
          onPress={() => openChoiceSheet("emsUnitType")}
        />

        <CurrentTimeField
          label="EMS SCENE ARRIVAL TIME"
          value={form.arrivedSceneTime}
          placeholder="mm/dd/yyyy hh:mm"
          icon="car-outline"
          buttonLabel="Use current EMS arrival time"
          onChangeText={(value) =>
            updateField("arrivedSceneTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "arrivedSceneTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <CurrentTimeField
          label="DEPARTED SCENE TIME"
          value={form.departedSceneTime}
          placeholder="mm/dd/yyyy hh:mm"
          icon="exit-outline"
          buttonLabel="Use current departure time"
          onChangeText={(value) =>
            updateField("departedSceneTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "departedSceneTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <CurrentTimeField
          label="ARRIVED FACILITY TIME"
          value={form.arrivedFacilityTime}
          placeholder="mm/dd/yyyy hh:mm"
          icon="enter-outline"
          buttonLabel="Use current arrival time"
          onChangeText={(value) =>
            updateField("arrivedFacilityTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "arrivedFacilityTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <SelectField
          label="RECEIVING FACILITY"
          value={form.healthcareFacility}
          placeholder={
            isLoadingHealthcareFacilities
              ? "Loading healthcare facilities..."
              : "Select receiving facility"
          }
          onPress={() => openChoiceSheet("healthcareFacility")}
        />

        {healthcareFacilityError ? (
          <View style={styles.inlineWarning}>
            <Ionicons
              name="alert-circle-outline"
              size={18}
              color={COLORS.text}
            />
            <Text style={styles.inlineWarningText}>
              {healthcareFacilityError}
            </Text>
          </View>
        ) : null}

        {canManageReferenceData ? (
          <View style={styles.quickCreateCard}>
            <Pressable
              onPress={() =>
                setIsHealthcareQuickCreateExpanded(
                  (current) => !current,
                )
              }
              style={({ pressed }) => [
                styles.quickCreateHeader,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Toggle quick create healthcare facility"
            >
              <View style={styles.quickCreateHeaderTitle}>
                <Ionicons
                  name="medkit-outline"
                  size={20}
                  color={COLORS.text}
                />
                <Text style={styles.quickCreateTitle}>
                  Quick create healthcare facility
                </Text>
              </View>

              <Ionicons
                name={
                  isHealthcareQuickCreateExpanded
                    ? "chevron-up-outline"
                    : "chevron-down-outline"
                }
                size={18}
                color={COLORS.secondaryText}
              />
            </Pressable>

            {isHealthcareQuickCreateExpanded ? (
              <View style={styles.quickCreateBody}>
                <FormField
                  label="FACILITY NAME"
                  value={newHealthcareFacilityName}
                  placeholder="e.g. Philippine General Hospital"
                  onChangeText={setNewHealthcareFacilityName}
                />

                <SelectField
                  label="FACILITY LEVEL"
                  value={newHealthcareFacilityLevel}
                  placeholder="Select facility level"
                  onPress={() => openChoiceSheet("facilityLevel")}
                />

                <FormField
                  label="ADDRESS"
                  value={newHealthcareFacilityAddress}
                  placeholder="Street, building, or landmark"
                  onChangeText={setNewHealthcareFacilityAddress}
                />

                <Pressable
                  disabled={isCreatingHealthcareFacility}
                  onPress={() => {
                    void handleCreateHealthcareFacility();
                  }}
                  style={({ pressed }) => [
                    styles.createIncidentButton,
                    isCreatingHealthcareFacility &&
                      styles.disabledButton,
                    pressed && styles.primaryButtonPressed,
                  ]}
                >
                  <Text style={styles.createIncidentButtonText}>
                    {isCreatingHealthcareFacility
                      ? "Creating facility..."
                      : "Create and select facility"}
                  </Text>

                  {isCreatingHealthcareFacility ? (
                    <ActivityIndicator
                      size="small"
                      color={COLORS.white}
                    />
                  ) : (
                    <Ionicons
                      name="checkmark-circle-outline"
                      size={18}
                      color={COLORS.white}
                    />
                  )}
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        <FormField
          label="TRANSPORT NOTES"
          value={form.transportNotes}
          placeholder="Unit, vehicle, transfer, or transport notes"
          multiline
          onChangeText={(value) =>
            updateField("transportNotes", value)
          }
        />
      </>
    );
  }

  function renderStatusStep() {
    if (isFieldResponderFlow) {
      const selectedOnsiteAction = form.treatmentStrategy.trim()
        ? formatTreatmentStrategy(
            normalizeTreatmentStrategy(form.treatmentStrategy),
          )
        : "Not selected";

      return (
        <>
          <View style={styles.automaticTreatmentCard}>
            <Ionicons
              name="lock-closed-outline"
              size={18}
              color={COLORS.text}
            />
            <View style={styles.automaticTreatmentTextGroup}>
              <Text style={styles.automaticTreatmentLabel}>
                INTERVENTIONS DONE
              </Text>
              <Text style={styles.automaticTreatmentValue}>
                {selectedOnsiteAction}
              </Text>
              <Text style={styles.automaticTreatmentHint}>
                Selected from the On-site Action step.
              </Text>
            </View>
          </View>

          <Pressable
            onPress={() =>
              updateField(
                "victimCodeMarked",
                form.victimCodeMarked === "Yes" ? "" : "Yes",
              )
            }
            style={({ pressed }) => [
              styles.confirmationCheckbox,
              form.victimCodeMarked === "Yes" &&
                styles.confirmationCheckboxSelected,
              pressed && styles.pressed,
            ]}
            accessibilityRole="checkbox"
            accessibilityState={{
              checked: form.victimCodeMarked === "Yes",
            }}
          >
            <Ionicons
              name={
                form.victimCodeMarked === "Yes"
                  ? "checkbox"
                  : "square-outline"
              }
              size={22}
              color={
                form.victimCodeMarked === "Yes"
                  ? COLORS.text
                  : COLORS.secondaryText
              }
            />
            <Text style={styles.confirmationCheckboxText}>
              Did you mark your victims with their victim code including your own user code?
            </Text>
          </Pressable>

          {renderCasualtyPhotoAttachmentCard()}
        </>
      );
    }

    return (
      <>
        <SectionLabel title="Clinical status" />

        <SelectField
          label="VICTIM STATUS"
          value={form.casualtyStatus}
          placeholder="Select status"
          onPress={() =>
            openChoiceSheet("casualtyStatus")
          }
        />

        <SelectField
          label="SEVERITY"
          value={form.severity}
          placeholder="Select severity"
          onPress={() => openChoiceSheet("severity")}
        />

        <SelectField
          label="ON-SITE STABILIZATION"
          value={form.treatmentStrategy}
          placeholder="Select on-site stabilization"
          onPress={() => openChoiceSheet("treatmentStrategy")}
        />

        <SectionLabel title="On-site care" />

        <FormField
          label="ON-SITE STABILIZATION AREA"
          value={form.treatmentAreaName}
          placeholder="On-site stabilization area name"
          onChangeText={(value) =>
            updateField("treatmentAreaName", value)
          }
        />

        <CurrentTimeField
          label="STABILIZATION START TIME"
          value={form.stabilizationStartedTime}
          placeholder="mm/dd/yyyy hh:mm"
          buttonLabel="Use current care start time"
          onChangeText={(value) =>
            updateField("stabilizationStartedTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "stabilizationStartedTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <CurrentTimeField
          label="STABILIZED TIME"
          value={form.stabilizedTime}
          placeholder="mm/dd/yyyy hh:mm"
          icon="checkmark-circle-outline"
          buttonLabel="Use current stabilized time"
          onChangeText={(value) =>
            updateField("stabilizedTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "stabilizedTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <FormField
          label="ON-SITE STABILIZATION NOTES"
          value={form.treatmentNotes}
          placeholder="On-site stabilization details"
          multiline
          onChangeText={(value) =>
            updateField("treatmentNotes", value)
          }
        />

        <SectionLabel title="Clinical notes" />

        <FormField
          label="VISIBLE INJURY"
          value={form.visibleInjury}
          placeholder="Describe visible injuries"
          multiline
          onChangeText={(value) =>
            updateField("visibleInjury", value)
          }
        />

        <FormField
          label="MEDICAL CONDITION"
          value={form.medicalCondition}
          placeholder="Known medical condition"
          multiline
          onChangeText={(value) =>
            updateField("medicalCondition", value)
          }
        />

        <FormField
          label="ASSISTANCE NEEDED"
          value={form.assistanceNeeded}
          placeholder="Required assistance"
          multiline
          onChangeText={(value) =>
            updateField("assistanceNeeded", value)
          }
        />

        <FormField
          label="ASSISTANCE PROVIDED"
          value={form.assistanceProvided}
          placeholder="Assistance already provided"
          multiline
          onChangeText={(value) =>
            updateField("assistanceProvided", value)
          }
        />
      </>
    );
  }

  function renderSaTreatmentStep() {
  const showPcr = form.fillPatientCareReport === "Yes";

  return (
    <>
        <SelectField
          label="ON-SITE STABILIZATION"
        value={form.treatmentStrategy}
          placeholder="Select on-site stabilization"
        onPress={() => openChoiceSheet("treatmentStrategy")}
      />

      <CurrentTimeField
        label="STABILIZED TIME"
        value={form.stabilizedTime}
        placeholder="mm/dd/yyyy hh:mm"
        icon="checkmark-circle-outline"
        buttonLabel="Use current stabilized time"
        onChangeText={(value) =>
          updateField("stabilizedTime", value)
        }
        onUseCurrent={() =>
          updateField(
            "stabilizedTime",
            formatDateTimeForInput(new Date()),
          )
        }
      />

      <SelectField
        label="ADD PHOTO OF YOUR CURRENTLY USED PATIENT CARE REPORT (PCR)?"
        value={form.fillPatientCareReport}
        placeholder="Yes or No"
        onPress={() =>
          openChoiceSheet("fillPatientCareReport")
        }
      />

      {showPcr ? (
        <>
          <SectionLabel title="Patient Care Report (PCR) Attachment" />

          {renderPcrPhotoAttachmentCard()}
        </>
      ) : null}

      <FormField
        label="ON-SITE STABILIZATION NOTES"
        value={form.treatmentNotes}
        placeholder="On-site stabilization observations"
        multiline
        onChangeText={(value) =>
          updateField("treatmentNotes", value)
        }
      />
    </>
  );
}

  function renderFieldResponderTreatmentStep() {
    return (
      <>
        <SectionLabel title="On-site action" />

        <SelectField
          label="ONSITE ACTION"
          value={form.treatmentStrategy}
          placeholder="Select onsite action"
          onPress={() => openChoiceSheet("treatmentStrategy")}
        />

        <FormField
          label="ACTION NOTES"
          value={form.treatmentNotes}
          placeholder="Onsite action observations"
          multiline
          onChangeText={(value) =>
            updateField("treatmentNotes", value)
          }
        />
      </>
    );
  }

  function renderHospitalCareStep() {
    const showDeathDetails = normalizeYesNoUnknown(form.died) === true;

    return (
      <>
        <SectionLabel title="ED and hospital care" />

        <FormField
          label="HOSPITAL / FACILITY"
          value={form.hospitalName}
          placeholder="Hospital or medical facility"
          onChangeText={(value) =>
            updateField("hospitalName", value)
          }
        />

        <SelectField
          label="ED / SIMILAR FACILITY CARE"
          value={form.soughtEdCare}
          placeholder="Select ED care use"
          onPress={() => openChoiceSheet("soughtEdCare")}
        />

        <SelectField
          label="ADMITTED AFTER ED / SIMILAR CARE"
          value={form.admittedAfterEd}
          placeholder="Select admission status"
          onPress={() => openChoiceSheet("admittedAfterEd")}
        />

        <SelectField
          label="DISCHARGED HOME AFTER ED / SIMILAR CARE"
          value={form.dischargedAfterEd}
          placeholder="Select discharge status"
          onPress={() => openChoiceSheet("dischargedAfterEd")}
        />

        <FormField
          label="ED ADMISSION TIME"
          value={form.edAdmissionTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("edAdmissionTime", value)
          }
        />

        <FormField
          label="ED TRANSFER OUT TIME"
          value={form.edTransferOutTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("edTransferOutTime", value)
          }
        />

        <CurrentTimeField
          label="ED RESUSCITATION ROOM TIME"
          value={form.edResuscitationTime}
          placeholder="mm/dd/yyyy hh:mm"
          icon="medical-outline"
          buttonLabel="Use current ED resuscitation time"
          onChangeText={(value) =>
            updateField("edResuscitationTime", value)
          }
          onUseCurrent={() =>
            updateField(
              "edResuscitationTime",
              formatDateTimeForInput(new Date()),
            )
          }
        />

        <FormField
          label="HOSPITAL ADMISSION TIME"
          value={form.hospitalAdmissionTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("hospitalAdmissionTime", value)
          }
        />

        <FormField
          label="HOSPITAL DISCHARGE TIME"
          value={form.hospitalDischargeTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("hospitalDischargeTime", value)
          }
        />

        <SectionLabel title="Surgery and imaging" />

        <FormField
          label="SURGICAL INTERVENTION START TIME"
          value={form.surgicalInterventionStartTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("surgicalInterventionStartTime", value)
          }
        />

        <FormField
          label="SURGICAL INTERVENTION END TIME"
          value={form.surgicalInterventionEndTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("surgicalInterventionEndTime", value)
          }
        />

        <FormField
          label="OPERATING ROOM USE TIME"
          value={form.operatingRoomTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("operatingRoomTime", value)
          }
        />

        <SelectField
          label="PLAIN X-RAY REQUIRED"
          value={form.xrayRequired}
          placeholder="Select X-ray status"
          onPress={() => openChoiceSheet("xrayRequired")}
        />

        <FormField
          label="PLAIN X-RAY TIME"
          value={form.xrayTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) => updateField("xrayTime", value)}
        />

        <SelectField
          label="ULTRASOUND REQUIRED"
          value={form.ultrasoundRequired}
          placeholder="Select ultrasound status"
          onPress={() => openChoiceSheet("ultrasoundRequired")}
        />

        <FormField
          label="ULTRASOUND TIME"
          value={form.ultrasoundTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("ultrasoundTime", value)
          }
        />

        <SelectField
          label="CT SCAN REQUIRED"
          value={form.ctRequired}
          placeholder="Select CT scan status"
          onPress={() => openChoiceSheet("ctRequired")}
        />

        <FormField
          label="CT SCAN TIME"
          value={form.ctTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) => updateField("ctTime", value)}
        />

        <SectionLabel title="ICU and ventilation" />

        <FormField
          label="ICU ADMISSION TIME"
          value={form.icuAdmissionTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("icuAdmissionTime", value)
          }
        />

        <FormField
          label="ICU TRANSFER OUT TIME"
          value={form.icuTransferOutTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("icuTransferOutTime", value)
          }
        />

        <SelectField
          label="MECHANICAL VENTILATION REQUIRED"
          value={form.mechanicalVentilationRequired}
          placeholder="Select ventilation status"
          onPress={() =>
            openChoiceSheet("mechanicalVentilationRequired")
          }
        />

        <FormField
          label="VENTILATION START TIME"
          value={form.ventilationStartTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("ventilationStartTime", value)
          }
        />

        <FormField
          label="VENTILATION END TIME"
          value={form.ventilationEndTime}
          placeholder="mm/dd/yyyy hh:mm"
          onChangeText={(value) =>
            updateField("ventilationEndTime", value)
          }
        />

        <SelectField
          label="ALTERNATIVE ICU USE"
          value={form.alternativeIcuUsed}
          placeholder="Select alternative ICU use"
          onPress={() => openChoiceSheet("alternativeIcuUsed")}
        />

        <SelectField
          label="TRANSFERRED OUT OF HOSPITAL"
          value={form.transferredOutOfHospital}
          placeholder="Select transfer status"
          onPress={() =>
            openChoiceSheet("transferredOutOfHospital")
          }
        />

        <SectionLabel title="Outcome" />

        <SelectField
          label="DIED"
          value={form.died}
          placeholder="Select death status"
          onPress={() => openChoiceSheet("died")}
        />

        {showDeathDetails ? (
          <>
            <SelectField
              label="DEATH STAGE"
              value={form.deathStage}
              placeholder="Select death stage"
              onPress={() => openChoiceSheet("deathStage")}
            />

            <FormField
              label="DEATH TIME"
              value={form.deathTime}
              placeholder="mm/dd/yyyy hh:mm"
              onChangeText={(value) => updateField("deathTime", value)}
            />

            <SelectField
              label="REACHED HOSPITAL"
              value={form.reachedHospital}
              placeholder="Select reached hospital status"
              onPress={() => openChoiceSheet("reachedHospital")}
            />

            <SelectField
              label="MEDICAL CONTACT BEFORE DEATH"
              value={form.medicalContactBeforeDeath}
              placeholder="Select medical contact status"
              onPress={() =>
                openChoiceSheet("medicalContactBeforeDeath")
              }
            />

            <SelectField
              label="FINAL DISPOSITION"
              value={form.finalDisposition}
              placeholder="Select final disposition"
              onPress={() => openChoiceSheet("finalDisposition")}
            />
          </>
        ) : null}

      </>
    );
  }

  function renderRemarksStep() {
    return (
      <>
        <FormField
          label="REMARKS"
          value={form.remarks}
          placeholder="Additional information about the victim"
          multiline
          onChangeText={(value) =>
            updateField("remarks", value)
          }
        />

        {renderCasualtyPhotoAttachmentCard()}

        <View style={styles.reviewCard}>
          <Ionicons
            name="information-circle-outline"
            size={22}
            color={COLORS.text}
          />

          <Text style={styles.reviewText}>
            Review all information before submitting. The record
            will be marked as submitted and may require administrator
            verification.
          </Text>
        </View>
      </>
    );
  }

  async function refreshExistingAttachments() {
    if (!casualtyId) return;

    setIsLoadingExistingAttachments(true);
    setExistingAttachmentsError(null);

    try {
      const attachmentData = await getAttachments(casualtyId);
      setExistingAttachments(attachmentData);
    } catch (error) {
      setExistingAttachmentsError(
        error instanceof Error
          ? error.message
          : "Unable to load previously attached photos.",
      );
    } finally {
      setIsLoadingExistingAttachments(false);
    }
  }

  function renderExistingAttachmentsAction() {
    if (!isEditing) {
      return null;
    }

    return (
      <Pressable
        onPress={() => {
          setIsExistingAttachmentsVisible(true);
          void refreshExistingAttachments();
        }}
        style={({ pressed }) => [
          styles.viewAttachmentsButton,
          pressed && styles.pressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel="View attached photos"
      >
        <Ionicons
          name="images-outline"
          size={18}
          color={COLORS.primary}
        />
        <Text style={styles.viewAttachmentsButtonText}>
          View attached photos ({existingAttachments.length})
        </Text>
        <Ionicons
          name="chevron-forward-outline"
          size={18}
          color={COLORS.secondaryText}
        />
      </Pressable>
    );
  }

  function removePendingPhoto(
    target: PhotoTarget,
    index: number,
  ) {
    if (target === "pcr") {
      setSelectedPcrPhotos((current) =>
        current.filter((_, currentIndex) => currentIndex !== index),
      );
      return;
    }

    setSelectedVictimPhotos((current) => {
      const next = current.filter(
        (_, currentIndex) => currentIndex !== index,
      );
      setSelectedPhoto(next[0] ?? null);
      return next;
    });
  }

  function renderPendingPhotoStrip(
    photos: SelectedPhoto[],
    target: PhotoTarget,
  ) {
    if (photos.length === 0) return null;

    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pendingPhotoStrip}
      >
        {photos.map((photo, index) => (
          <View key={`${photo.uri}-${index}`} style={styles.pendingPhotoTile}>
            <Pressable
              onPress={() =>
                setPhotoPreview({
                  uri: photo.uri,
                  fileName: photo.fileName,
                })
              }
              style={({ pressed }) => [
                styles.pendingPhotoPreviewButton,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Preview photo ${index + 1}`}
            >
              <Image
                source={{ uri: photo.uri }}
                style={styles.pendingPhotoThumb}
                resizeMode="cover"
              />
            </Pressable>
            <Pressable
              onPress={() => removePendingPhoto(target, index)}
              style={({ pressed }) => [
                styles.pendingPhotoRemove,
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Remove photo ${index + 1}`}
            >
              <Ionicons name="close" size={13} color={COLORS.white} />
            </Pressable>
            <Text style={styles.pendingPhotoName} numberOfLines={1}>
              {photo.fileName}
            </Text>
          </View>
        ))}
      </ScrollView>
    );
  }

  function renderCasualtyPhotoAttachmentCard() {
    const victimPhotos = selectedVictimPhotos.length
      ? selectedVictimPhotos
      : selectedPhoto
        ? [selectedPhoto]
        : [];
    const photoCount = victimPhotos.length;

    return (
      <View style={styles.uploadCard}>
        <Pressable
          onPress={() => {
            void handlePickPhoto();
          }}
          style={({ pressed }) => [
            styles.uploadCardMain,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.uploadIcon}>
            <Ionicons
              name="camera-outline"
              size={25}
              color={COLORS.text}
            />
          </View>

          <View style={styles.uploadTextWrapper}>
            <Text style={styles.uploadTitle}>
              {photoCount > 0
                ? `${photoCount} victim photo${photoCount === 1 ? "" : "s"} selected`
                : "Add victim photos (optional)"}
            </Text>
            <Text style={styles.uploadDescription}>
              {photoCount > 0
                ? "Tap a photo to preview it, or tap here to add more photos."
                : "Select or capture one or more photos for this victim."}
            </Text>
          </View>

          <Ionicons
            name="chevron-forward-outline"
            size={20}
            color={COLORS.secondaryText}
          />
        </Pressable>
        {renderPendingPhotoStrip(victimPhotos, "casualty")}
        {renderExistingAttachmentsAction()}
      </View>
    );
  }

  function renderPcrPhotoAttachmentCard() {
    const photoCount = selectedPcrPhotos.length;

    return (
      <View style={styles.uploadCard}>
        <Pressable
          onPress={() => {
            handlePickPhoto("pcr");
          }}
          style={({ pressed }) => [
            styles.uploadCardMain,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.uploadIcon}>
            <Ionicons
              name="document-attach-outline"
              size={25}
              color={COLORS.text}
            />
          </View>

          <View style={styles.uploadTextWrapper}>
            <Text style={styles.uploadTitle}>
              {photoCount > 0
                ? `${photoCount} Patient Care Report photo${photoCount === 1 ? "" : "s"} selected`
                : "Attach Patient Care Report photo(s)"}
            </Text>

            <Text style={styles.uploadDescription}>
              {photoCount > 0
                ? "Tap a photo to preview it, or tap here to add more photos."
                : "Capture or import one or more photos of the currently used Patient Care Report."}
            </Text>
          </View>

          <Ionicons
            name="chevron-forward-outline"
            size={20}
            color={COLORS.secondaryText}
          />
        </Pressable>
        {renderPendingPhotoStrip(selectedPcrPhotos, "pcr")}
        {renderExistingAttachmentsAction()}
      </View>
    );
  }

  function renderExistingAttachmentsModal() {
    return (
      <Modal
        visible={isExistingAttachmentsVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsExistingAttachmentsVisible(false)}
      >
        <View style={styles.attachmentsBackdrop}>
          <View style={styles.attachmentsCard}>
            <View style={styles.attachmentsHeader}>
              <View style={styles.attachmentsHeaderText}>
                <Text style={styles.attachmentsTitle}>
                  Attached photos
                </Text>
                <Text style={styles.attachmentsSubtitle}>
                  Photos already uploaded for this victim record.
                </Text>
              </View>

              <Pressable
                onPress={() => setIsExistingAttachmentsVisible(false)}
                style={({ pressed }) => [
                  styles.sheetCloseButton,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Close attached photos"
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={COLORS.secondaryText}
                />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.attachmentsList}
              showsVerticalScrollIndicator={false}
            >
              {isLoadingExistingAttachments ? (
                <View style={styles.attachmentsEmptyState}>
                  <ActivityIndicator color={COLORS.primary} size="large" />
                  <Text style={styles.attachmentsEmptyTitle}>
                    Loading attached photos
                  </Text>
                </View>
              ) : existingAttachmentsError ? (
                <View style={styles.attachmentsEmptyState}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={34}
                    color={COLORS.secondaryText}
                  />
                  <Text style={styles.attachmentsEmptyTitle}>
                    Unable to load attached photos
                  </Text>
                  <Text style={styles.attachmentsEmptyText}>
                    {existingAttachmentsError}
                  </Text>
                  <Pressable
                    onPress={() => {
                      void refreshExistingAttachments();
                    }}
                    style={({ pressed }) => [
                      styles.attachmentsCloseButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.attachmentsCloseButtonText}>
                      Try again
                    </Text>
                  </Pressable>
                </View>
              ) : existingAttachments.length === 0 ? (
                <View style={styles.attachmentsEmptyState}>
                  <Ionicons
                    name="images-outline"
                    size={34}
                    color={COLORS.secondaryText}
                  />
                  <Text style={styles.attachmentsEmptyTitle}>
                    No attached photos
                  </Text>
                  <Text style={styles.attachmentsEmptyText}>
                    Add a photo from the attachment section to upload it with this record.
                  </Text>
                </View>
              ) : (
                existingAttachments.map((attachment) => {
                  const isImage =
                    attachment.mime_type?.startsWith("image/") ||
                    /\.(gif|jpe?g|png|webp|heic|heif)$/i.test(
                      attachment.file_name,
                    );

                  return (
                    <View
                      key={attachment.id}
                      style={styles.existingAttachmentRow}
                    >
                      {isImage && attachment.signed_url ? (
                        <Pressable
                          onPress={() =>
                            setPhotoPreview({
                              uri: attachment.signed_url as string,
                              fileName: attachment.file_name,
                            })
                          }
                          style={({ pressed }) => [
                            styles.existingAttachmentPreviewButton,
                            pressed && styles.pressed,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Preview ${attachment.file_name}`}
                        >
                          <Image
                            source={{ uri: attachment.signed_url }}
                            style={styles.existingAttachmentImage}
                            resizeMode="cover"
                          />
                        </Pressable>
                      ) : (
                        <View style={styles.existingAttachmentIcon}>
                          <Ionicons
                            name="document-attach-outline"
                            size={24}
                            color={COLORS.primary}
                          />
                        </View>
                      )}

                      <View style={styles.existingAttachmentInfo}>
                        <Text
                          style={styles.existingAttachmentName}
                          numberOfLines={2}
                        >
                          {attachment.file_name}
                        </Text>
                        <Text style={styles.existingAttachmentMeta}>
                          {isImage ? "Photo" : "Attachment"}
                        </Text>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            <Pressable
              onPress={() => setIsExistingAttachmentsVisible(false)}
              style={({ pressed }) => [
                styles.attachmentsCloseButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.attachmentsCloseButtonText}>
                Done
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    );
  }

  function renderPhotoPreviewModal() {
    return (
      <Modal
        visible={photoPreview !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPhotoPreview(null)}
      >
        <View style={styles.photoPreviewBackdrop}>
          <Pressable
            onPress={() => setPhotoPreview(null)}
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Close photo preview"
          />

          <View style={styles.photoPreviewContent}>
            {photoPreview ? (
              <Image
                source={{ uri: photoPreview.uri }}
                style={styles.photoPreviewImage}
                resizeMode="contain"
                accessibilityLabel={photoPreview.fileName}
              />
            ) : null}

            <View style={styles.photoPreviewToolbar}>
              <Text
                style={styles.photoPreviewFileName}
                numberOfLines={1}
              >
                {photoPreview?.fileName}
              </Text>

              <Pressable
                onPress={() => setPhotoPreview(null)}
                style={({ pressed }) => [
                  styles.photoPreviewCloseButton,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Close photo preview"
              >
                <Ionicons
                  name="close"
                  size={22}
                  color={COLORS.white}
                />
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    );
  }

  function renderCurrentStep() {
    switch (stepName) {
      case "Safety":
        return renderResponderSafetyStep();

      case "Intro":
        return renderSaIntroStep();

      case "Info":
        return renderSaInfoStep();

      case "General Information":
        return renderHealthcareDocumenterGeneralStep();

      case "Patient Information":
        return renderHealthcareDocumenterPatientStep();

      case "Personal":
        return renderPersonalStep();

      case "Address":
        return renderAddressStep();

      case "Incident":
        return renderIncidentStep();

      case "Triage":
        return renderTriageStep();

      case "Transport":
        return renderTransportStep();

      case "Status":
        return renderStatusStep();

      case "Treatment":
        return isFieldResponderFlow
          ? renderFieldResponderTreatmentStep()
          : renderSaTreatmentStep();

      case "Management":
        return renderHealthcareDocumenterManagementStep();

      case "Disposition":
        return renderHealthcareDocumenterDispositionStep();

      case "Hospital Care":
        return renderHospitalCareStep();

      case "Remarks":
        return renderRemarksStep();
    }
  }

  if (isLoadingRecord || isLoadingUserContext) {
    return (
      <View style={styles.centerState}>
        <ActivityIndicator
          size="large"
          color={COLORS.text}
        />

        <Text style={styles.centerStateText}>
          {isLoadingRecord
            ? "Loading victim record..."
            : "Loading responder profile..."}
        </Text>
      </View>
    );
  }


  if (loadError) {
    return (
      <View style={styles.centerState}>
        <Ionicons
          name="alert-circle-outline"
          size={42}
          color={COLORS.text}
        />

        <Text style={styles.centerStateTitle}>
          Unable to edit record
        </Text>

        <Text style={styles.centerStateText}>
          {loadError}
        </Text>

        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.centerStateButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.centerStateButtonText}>
            Go Back
          </Text>
        </Pressable>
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
          <View style={styles.headerTopRow}>
            <Pressable
              onPress={confirmExitAddCasualty}
              style={({ pressed }) => [
                styles.backButton,
                {
                  backgroundColor: isDark ? "rgba(255,255,255,0.15)" : "#E6E6E6",
                },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name="chevron-back"
                size={23}
                color={headerText}
              />
            </Pressable>
          </View>

          <View style={styles.headerTitleWrapper}>
            <Text style={[styles.headerTitle, { color: headerText }]}>
              {screenTitle}
            </Text>
            <Text style={[styles.headerSubtitle, { color: headerMutedText }]}>
              Step {currentStep + 1} of {activeSteps.length} -{" "}
              {stepDisplayName}
            </Text>
          </View>

          <View style={styles.progressRow}>
            {activeSteps.map((step, index) => {
              const isActive = index === currentStep;
              const isCompleted = index < currentStep;

              return (
                <View key={step} style={styles.progressItem}>
                  <View
                    style={[
                      styles.progressLine,
                      {
                        backgroundColor: isDark
                          ? "rgba(255,255,255,0.24)"
                          : "#CCCCCC",
                      },
                      (isActive || isCompleted) &&
                        styles.progressLineActive,
                    ]}
                  />

                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.progressLabel,
                      {
                        color: isActive
                          ? colors.primary
                          : isDark
                            ? "rgba(255,255,255,0.42)"
                            : "#999999",
                      },
                      isActive && styles.progressLabelActive,
                    ]}
                  >
                    {STEP_PROGRESS_LABELS[step]}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {responderFunctionLabel ? (
          <View style={styles.responderFunctionStickyHeader}>
            <View style={styles.responderFunctionIcon}>
              <Ionicons
                name="shield-checkmark-outline"
                size={18}
                color={COLORS.text}
              />
            </View>
            <View style={styles.responderFunctionTextGroup}>
              <Text style={styles.responderFunctionLabel}>
                RESPONDER FUNCTION
              </Text>
              <Text style={styles.responderFunctionValue}>
                {responderFunctionLabel}
              </Text>
            </View>
          </View>
        ) : null}

        {showVictimNumberStickyHeader ? (
  <View style={styles.victimNumberStickyHeader}>
    <View style={styles.victimStickyGroup}>
      <Text style={styles.victimNumberStickyLabel}>
        VICTIM CODE
      </Text>

      <Text style={styles.victimNumberStickyValue}>
        {stickyVictimNumber}
      </Text>
    </View>

    <View style={styles.victimUserCodeGroup}>
      <Text style={styles.victimNumberStickyLabel}>
        USER CODE
      </Text>

      <Text style={styles.victimUserCodeValue}>
        {form.userCode.trim() ||
          generatedUserCode ||
          "—"}
      </Text>
    </View>
    {isFieldResponderFlow ? (
      <View style={styles.victimUserCodeGroup}>
        <Text style={styles.victimNumberStickyLabel}>
          TRIAGE STAGE
        </Text>

        <Text style={styles.victimUserCodeValue}>
          {form.triageStage === "Secondary Triage"
            ? "Secondary"
            : "Primary"}
        </Text>
      </View>
    ) : null}
  </View>
) : null}

        {showHealthcareDocumenterStickyHeader ? (
          <View style={styles.victimNumberStickyHeader}>
            <View style={styles.victimStickyGroup}>
              <Text style={styles.victimNumberStickyLabel}>
                PATIENT NAME
              </Text>

              <Text style={styles.victimNumberStickyValue}>
                {healthcareDocumenterPatientName}
              </Text>
            </View>

            <View style={styles.victimUserCodeGroup}>
              <Text style={styles.victimNumberStickyLabel}>
                IDENTIFIED
              </Text>

              <Text style={styles.victimUserCodeValue}>
                {form.patientIdentified || "Not set"}
              </Text>
            </View>

            <View style={styles.victimUserCodeGroup}>
              <Text style={styles.victimNumberStickyLabel}>
                TRIAGE STAGE
              </Text>

              <Text style={styles.victimUserCodeValue}>
                Tertiary Triage
              </Text>
            </View>
          </View>
        ) : null}

        <ScrollView
          contentContainerStyle={styles.formContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {isResponderEditLockedStep ? (
            <View style={styles.inlineWarning}>
              <Ionicons
                name="lock-closed-outline"
                size={18}
                color={COLORS.text}
              />
              <Text style={styles.inlineWarningText}>
                Filled responder fields are locked while editing. Use the Transport section for updates.
              </Text>
            </View>
          ) : null}

          {isHealthcareDocumenterEditLockedStep ? (
            <View style={styles.inlineWarning}>
              <Ionicons
                name="lock-closed-outline"
                size={18}
                color={COLORS.text}
              />
              <Text style={styles.inlineWarningText}>
                This section is locked after submission. Use Management and Disposition for editable HCFD updates.
              </Text>
            </View>
          ) : null}

          <View
            style={
              isResponderEditLockedStep ||
              isHealthcareDocumenterEditLockedStep
                ? styles.lockedStepContent
                : undefined
            }
            pointerEvents={
              isResponderEditLockedStep ||
              isHealthcareDocumenterEditLockedStep
                ? "none"
                : "auto"
            }
          >
            {renderCurrentStep()}
          </View>
        </ScrollView>

        <SafeAreaView
          edges={["bottom"]}
          style={styles.footerSafeArea}
        >
          {validationWarning ? (
            <View style={styles.inlineWarning}>
              <Ionicons
                name="alert-circle-outline"
                size={18}
                color={COLORS.text}
              />

              <Text style={styles.inlineWarningText}>
                {validationWarning}
              </Text>
            </View>
          ) : null}
          <View style={styles.footer}>
            {currentStep > 0 ? (
              <Pressable
                onPress={goPreviousStep}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>
                  Previous
                </Text>
              </Pressable>
            ) : null}

            {!isEditing ? (
              <Pressable
                onPress={() => {
                  void handleSaveDraft();
                }}
                disabled={isSubmitting || isSavingDraft}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  (isSubmitting || isSavingDraft) &&
                    styles.disabledButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>
                  {isSavingDraft ? "Saving..." : "Save Draft"}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={goNext}
              disabled={isSubmitting}
              style={({ pressed }) => [
                styles.primaryButton,
                currentStep === 0 && styles.fullWidthButton,
                isSubmitting && styles.disabledButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {currentStep === activeSteps.length - 1
                  ? finalActionLabel
                  : "Continue"}
              </Text>

              {isSubmitting ? (
                <ActivityIndicator
                  size="small"
                  color={COLORS.white}
                />
              ) : (
                <Ionicons
                  name={
                    currentStep === activeSteps.length - 1
                      ? "checkmark-circle-outline"
                      : "arrow-forward-outline"
                  }
                  size={19}
                  color={COLORS.white}
                />
              )}
            </Pressable>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>

      <Modal
  visible={isExitConfirmVisible}
  transparent
  animationType="fade"
  onRequestClose={() =>
    setIsExitConfirmVisible(false)
  }
>
  <View style={styles.feedbackBackdrop}>
    <View style={styles.feedbackCard}>
      <View style={styles.exitConfirmIcon}>
        <Ionicons
          name="exit-outline"
          size={30}
          color={COLORS.white}
        />
      </View>

      <Text style={styles.feedbackTitle}>
        {isEditing
          ? "Exit Edit Victim?"
          : "Exit Add Victim?"}
      </Text>

      <Text style={styles.feedbackMessage}>
        {isEditing
          ? "Any unsaved changes will be lost. Are you sure you want to exit?"
          : "Any information you entered but have not submitted will be lost. Are you sure you want to exit?"}
      </Text>

      <View style={styles.exitConfirmActions}>
        <Pressable
          onPress={() =>
            setIsExitConfirmVisible(false)
          }
          style={({ pressed }) => [
            styles.exitCancelButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.exitCancelButtonText}>
            Cancel
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setIsExitConfirmVisible(false);
            if (draftIdParam) {
              clearDraftResumeState();
              resetForNextCasualty();
            }
            router.back();
          }}
          style={({ pressed }) => [
            styles.exitButton,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons
            name="exit-outline"
            size={18}
            color={COLORS.white}
          />

          <Text style={styles.exitButtonText}>
            Exit
          </Text>
        </Pressable>
      </View>
    </View>
  </View>
</Modal>

      {renderExistingAttachmentsModal()}
      {renderPhotoPreviewModal()}

      <ChoiceSheet
        visible={activeChoiceSheet !== null}
        title={getChoiceSheetTitle()}
        options={getChoiceOptions()}
        searchQuery={choiceSearchQuery}
        searchable={isActiveChoiceSheetSearchable()}
        onSearchChange={setChoiceSearchQuery}
        onClose={() => setActiveChoiceSheet(null)}
      />

      <ChoiceSheet
        visible={isPhotoSourceSheetVisible}
        title={
          photoTarget === "pcr"
            ? "Add Patient Care Report photo(s)"
            : "Add victim photo"
        }
        options={[
          {
            label: "Capture photo",
            key: "capture-photo",
            selected: false,
            onSelect: () => {
              setIsPhotoSourceSheetVisible(false);
              void takePhotoWithCamera();
            },
          },
          {
            label: "Import photo",
            key: "import-photo",
            selected: false,
            onSelect: () => {
              setIsPhotoSourceSheetVisible(false);
              void pickPhotoFromLibrary();
            },
          },
        ]}
        searchQuery=""
        onSearchChange={() => {}}
        onClose={() => setIsPhotoSourceSheetVisible(false)}
      />

      {renderTriageAssessmentSheet()}

      <DatePickerSheet
        visible={isDatePickerVisible}
        value={form.dateOfBirth}
        onSelect={(value) => updateField("dateOfBirth", value)}
        onClose={() => setIsDatePickerVisible(false)}
      />

      <Modal
        visible={submissionFeedback !== null}
        transparent
        animationType="fade"
        onRequestClose={closeSubmissionFeedback}
      >
        <View style={styles.feedbackBackdrop}>
          <View style={styles.feedbackCard}>
            <View
              style={[
                styles.feedbackIcon,
                submissionFeedback?.tone === "error" &&
                  styles.feedbackErrorIcon,
              ]}
            >
              <Ionicons
                name={
                  submissionFeedback?.tone === "error"
                    ? "alert-circle-outline"
                    : "checkmark-circle-outline"
                }
                size={30}
                color={COLORS.white}
              />
            </View>

            <Text style={styles.feedbackTitle}>
              {submissionFeedback?.title}
            </Text>
            <Text style={styles.feedbackMessage}>
              {submissionFeedback?.message}
            </Text>

            <Pressable
              onPress={closeSubmissionFeedback}
              style={({ pressed }) => [
                styles.feedbackButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.feedbackButtonText}>OKAY</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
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
    paddingHorizontal: 28,
    backgroundColor: COLORS.background,
  },
  centerStateTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: "900",
    marginTop: 14,
  },
  centerStateText: {
    color: COLORS.secondaryText,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 10,
  },
  centerStateButton: {
    minHeight: 43,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
    borderRadius: 12,
    marginTop: 18,
    backgroundColor: COLORS.blackButton,
  },
  centerStateButtonText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },
  keyboardView: {
    flex: 1,
  },

  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(23,33,58,0.38)",
  },
  choiceSheet: {
    maxHeight: "72%",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: COLORS.surface,
  },
  assessmentSheet: {
    maxHeight: "82%",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: COLORS.surface,
  },
  sheetHandle: {
    width: 42,
    height: 4,
    alignSelf: "center",
    borderRadius: 2,
    backgroundColor: "#D7DDE8",
    marginBottom: 14,
  },
  sheetHeader: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  sheetTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: "900",
  },
  assessmentSubtitle: {
    color: COLORS.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    marginTop: 3,
  },
  sheetCloseButton: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.fieldBackground,
  },
  feedbackBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    backgroundColor: "rgba(23,33,58,0.42)",
  },
  feedbackCard: {
    width: "100%",
    maxWidth: 360,
    alignItems: "center",
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
  },
  feedbackIcon: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: COLORS.green,
    marginBottom: 14,
  },
  feedbackErrorIcon: {
    backgroundColor: "#C62828",
  },
  feedbackTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: "900",
    textAlign: "center",
  },
  feedbackMessage: {
    color: COLORS.secondaryText,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 8,
  },
  feedbackButton: {
    width: "100%",
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: COLORS.blackButton,
    marginTop: 20,
  },
  feedbackButtonText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  exitConfirmIcon: {
  width: 56,
  height: 56,
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 18,
  backgroundColor: COLORS.maroon,
  marginBottom: 14,
},

exitConfirmActions: {
  width: "100%",
  flexDirection: "row",
  gap: 10,
  marginTop: 20,
},

exitCancelButton: {
  flex: 1,
  minHeight: 46,
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 12,
  borderWidth: 1,
  borderColor: COLORS.fieldBorder,
  backgroundColor: COLORS.surface,
},

exitCancelButtonText: {
  color: COLORS.text,
  fontSize: 13,
  fontWeight: "900",
},

exitButton: {
  flex: 1,
  minHeight: 46,
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 12,
  backgroundColor: COLORS.maroon,
  gap: 7,
},

exitButtonText: {
  color: COLORS.white,
  fontSize: 13,
  fontWeight: "900",
},
  sheetSearchBar: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    backgroundColor: COLORS.fieldBackground,
    marginBottom: 10,
  },
  sheetSearchInput: {
    flex: 1,
    minHeight: 44,
    color: COLORS.text,
    fontSize: 14,
    paddingLeft: 9,
  },
  choiceList: {
    paddingBottom: 4,
    gap: 8,
  },
  choiceEmptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  choiceEmptyTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "800",
  },
  choiceEmptyText: {
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 6,
  },
  choiceOption: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    backgroundColor: COLORS.fieldBackground,
  },
  choiceOptionSelected: {
    borderColor: COLORS.text,
    backgroundColor: COLORS.warningBackground,
  },
  choiceOptionText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "700",
  },
  choiceOptionTextSelected: {
    color: COLORS.text,
  },

  dateSheet: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: COLORS.surface,
  },
  dateHeader: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  dateArrowButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.warningBackground,
  },
  dateTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: "900",
    textAlign: "center",
  },
  dateTitleButton: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    paddingHorizontal: 8,
  },
  dateTitleHint: {
    color: COLORS.secondaryText,
    fontSize: 10,
    fontWeight: "700",
    marginTop: 2,
  },
  directDateEntry: {
    marginTop: 4,
    padding: 10,
    borderRadius: 14,
    backgroundColor: COLORS.fieldBackground,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
  },
  directDateEntryLabel: {
    color: COLORS.secondaryText,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
    marginBottom: 7,
    textTransform: "uppercase",
  },
  datePartRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  datePartInput: {
    width: 48,
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.surface,
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "800",
    textAlign: "center",
  },
  dateYearInput: {
    width: 66,
  },
  datePartSeparator: {
    color: COLORS.secondaryText,
    fontSize: 16,
    fontWeight: "800",
  },
  applyDateButton: {
    minHeight: 42,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    marginLeft: 3,
    paddingHorizontal: 9,
    backgroundColor: COLORS.blackButton,
  },
  applyDateButtonText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: "900",
  },
  weekRow: {
    flexDirection: "row",
    marginTop: 6,
  },
  weekLabel: {
    width: `${100 / 7}%`,
    color: COLORS.secondaryText,
    fontSize: 11,
    fontWeight: "800",
    textAlign: "center",
  },
  dayGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 8,
  },
  dayCell: {
    width: `${100 / 7}%`,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCellSelected: {
    borderRadius: 12,
    backgroundColor: COLORS.blackButton,
  },
  dayText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "700",
  },
  dayTextSelected: {
    color: COLORS.white,
  },
  yearGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  yearCell: {
    width: "31.5%",
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.fieldBackground,
  },
  yearCellSelected: {
    borderColor: COLORS.text,
    backgroundColor: COLORS.warningBackground,
  },
  yearText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "800",
  },
  yearTextSelected: {
    color: COLORS.text,
  },
  todayButton: {
    minHeight: 45,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    marginTop: 12,
    backgroundColor: COLORS.maroon,
  },
  todayButtonText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },

  headerSafeArea: {
    backgroundColor: COLORS.maroon,
  },
  header: {
    backgroundColor: COLORS.maroon,
    paddingHorizontal: 7,
    paddingTop: 8,
    paddingBottom: 13,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  backButton: {
    width: 37,
    height: 37,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  headerTitleWrapper: {
    marginTop: 10,
  },
  headerTitle: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: "800",
  },
  headerSubtitle: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 12,
    marginTop: 5,
  },

  progressRow: {
    flexDirection: "row",
    marginTop: 17,
    gap: 6,
  },
  progressItem: {
    flex: 1,
    minWidth: 0,
  },
  progressLine: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.24)",
  },
  progressLineActive: {
    backgroundColor: COLORS.primary,
  },
  progressLabel: {
    color: "rgba(255,255,255,0.42)",
    fontSize: 7,
    fontWeight: "700",
    textAlign: "center",
    marginTop: 6,
  },
  progressLabelActive: {
    fontWeight: "800",
  },

  triageAssessmentColoredSelect: {
    borderColor: "rgba(255,255,255,0.72)",
  },

  formContent: {
    paddingHorizontal: 14,
    paddingTop: 23,
    paddingBottom: FLOATING_TAB_BAR_CLEARANCE + 34,
  },
  responderFunctionStickyHeader: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.warningBorder,
    backgroundColor: COLORS.surface,
    gap: 10,
  },
  responderFunctionIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.warningBackground,
  },
  responderFunctionTextGroup: {
    flex: 1,
    minWidth: 0,
  },
  responderFunctionLabel: {
    color: COLORS.secondaryText,
    fontSize: 10,
    fontWeight: "800",
  },
  responderFunctionValue: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 2,
  },
  victimNumberStickyHeader: {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "flex-start",
  borderBottomWidth: 1,
  borderBottomColor: COLORS.fieldBorder,
  backgroundColor: COLORS.surface,
  paddingHorizontal: 14,
  paddingVertical: 9,
  gap: 12,
},
victimStickyGroup: {
  flex: 1,
  minWidth: 0,
},

victimUserCodeGroup: {
  flex: 1,
  alignItems: "flex-start",
  justifyContent: "center",
},

victimUserCodeValue: {
  color: COLORS.text,
  fontSize: 16,
  fontWeight: "900",
  marginTop: 2,
},
  victimNumberStickyLabel: {
    color: COLORS.secondaryText,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  victimNumberStickyValue: {
  color: COLORS.text,
  fontSize: 16,
  fontWeight: "900",
  marginTop: 2,
},
  fieldGroup: {
    marginBottom: 17,
  },
  triageStageToggle: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 14,
    backgroundColor: COLORS.fieldBackground,
    padding: 4,
    gap: 4,
  },
  triageStageOption: {
    flex: 1,
    minHeight: 40,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "transparent",
  },
  triageStageOptionSelected: {
    backgroundColor: COLORS.maroon,
    borderColor: COLORS.text,
  },
  triageStageOptionText: {
    color: COLORS.secondaryText,
    fontSize: 13,
    fontWeight: "800",
  },
  triageStageOptionTextSelected: {
    color: COLORS.white,
  },
  triageStageHint: {
    color: COLORS.secondaryText,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 7,
  },
  selectedIncidentBanner: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 17,
    backgroundColor: COLORS.warningBackground,
    gap: 10,
  },
  selectedIncidentIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  selectedIncidentTextGroup: {
    flex: 1,
    minWidth: 0,
  },
  selectedIncidentLabel: {
    color: COLORS.text,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  selectedIncidentName: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
    marginTop: 3,
  },
  sectionLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 7,
    marginBottom: 15,
  },
  sectionLabelRule: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.fieldBorder,
  },
  sectionLabelText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  label: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.3,
    marginBottom: 8,
  },
  fieldHint: {
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 15,
    marginTop: -3,
    marginBottom: 8,
  },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    backgroundColor: COLORS.fieldBackground,
    color: COLORS.text,
    fontSize: 14,
  },
  inputDisabled: {
    color: COLORS.secondaryText,
    backgroundColor: COLORS.fieldBackground,
  },
  multilineInput: {
    minHeight: 105,
    paddingTop: 14,
  },
  selectInput: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    backgroundColor: COLORS.fieldBackground,
  },
  selectText: {
    color: COLORS.text,
    fontSize: 14,
  },
  placeholderText: {
    color: COLORS.muted,
  },

  twoColumnRow: {
    flexDirection: "row",
    gap: 12,
  },
  halfColumn: {
    flex: 1,
  },
  currentTimeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  currentTimeField: {
    flex: 1,
  },
  currentTimeButton: {
    width: 148,
    minHeight: 50,
    marginTop: 22,
    paddingHorizontal: 8,
    gap: 6,
  },
  currentTimeButtonText: {
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 14,
    textAlign: "center",
  },

  locationButton: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.surface,
    gap: 9,
  },
  locationButtonText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "700",
  },

  appendixBlock: {
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 4,
    marginBottom: 17,
    backgroundColor: COLORS.surface,
  },
  appendixHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
    gap: 7,
  },
  appendixTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "900",
  },
  appendixQuestion: {
    marginBottom: 12,
  },

  triageModeLockedHint: {
  color: COLORS.secondaryText,
  fontSize: 11,
  fontWeight: "700",
  marginTop: 6,
},
triageModeLockedCard: {
  flexDirection: "row",
  alignItems: "center",
  minHeight: 48,
  paddingHorizontal: 12,
  borderRadius: 12,
  borderWidth: 1,
  borderColor: COLORS.primary,
  backgroundColor: COLORS.fieldBackground,
  gap: 9,
},
triageModeLockedTextGroup: {
  flex: 1,
  minWidth: 0,
},
triageModeLockedValue: {
  color: COLORS.text,
  fontSize: 13,
  fontWeight: "900",
},

  automaticTreatmentCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    minHeight: 72,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.fieldBackground,
    gap: 9,
    marginBottom: 18,
  },
  automaticTreatmentTextGroup: {
    flex: 1,
    minWidth: 0,
  },
  automaticTreatmentLabel: {
    color: COLORS.text,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "800",
    letterSpacing: 0.3,
    marginBottom: 3,
  },
  automaticTreatmentValue: {
    color: COLORS.text,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  automaticTreatmentHint: {
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "600",
    marginTop: 4,
  },


  triageModeSection: {
  marginBottom: 12,
},
triageModeOptionDisabled: {
  opacity: 0.4,
},
triageModeLabel: {
  color: COLORS.secondaryText,
  fontSize: 10,
  fontWeight: "800",
  marginBottom: 6,
},

triageModeToggle: {
  flexDirection: "row",
  padding: 4,
  borderRadius: 12,
  borderWidth: 1,
  borderColor: COLORS.fieldBorder,
  backgroundColor: COLORS.fieldBackground,
  gap: 4,
},

triageModeOption: {
  flex: 1,
  minHeight: 38,
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 9,
},

triageModeOptionSelected: {
  backgroundColor: COLORS.maroon,
},

triageModeOptionText: {
  color: COLORS.secondaryText,
  fontSize: 12,
  fontWeight: "800",
},

triageModeOptionTextSelected: {
  color: COLORS.white,
},
  assessmentList: {
    paddingTop: 4,
    paddingBottom: 10,
  },
  assessmentDoneButton: {
    minHeight: 47,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "#000000",
  },
  assessmentDoneButtonText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  appendixQuestionLabel: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: "800",
    marginBottom: 7,
  },
  appendixQuestionHint: {
    color: COLORS.secondaryText,
    fontSize: 11,
    fontWeight: "600",
    marginBottom: 8,
  },
  appendixOptionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  appendixOption: {
    minHeight: 38,
    minWidth: "30%",
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.fieldBackground,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  finalTriageOption: {
    flexBasis: "48%",
    flexGrow: 0,
    minWidth: "48%",
    borderColor: COLORS.fieldBorder,
  },
  finalTriageOptionInactive: {
    opacity: 0.4,
  },
  appendixOptionSelected: {
    borderColor: COLORS.text,
    backgroundColor: COLORS.warningBackground,
  },
  finalTriageOptionSelected: {
    borderWidth: 3,
    borderColor: COLORS.primaryDark,
    shadowColor: COLORS.primaryDark,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.24,
    shadowRadius: 2,
    elevation: 2,
  },
  finalTriageGreenInactive: {
    backgroundColor: "rgba(46, 125, 79, 0.12)",
    borderColor: "rgba(46, 125, 79, 0.48)",
  },
  finalTriageYellowInactive: {
    backgroundColor: "rgba(244, 197, 66, 0.16)",
    borderColor: "rgba(174, 132, 0, 0.48)",
  },
  finalTriageOrangeInactive: {
    backgroundColor: "rgba(243, 156, 18, 0.14)",
    borderColor: "rgba(190, 106, 0, 0.48)",
  },
  finalTriageRedInactive: {
    backgroundColor: "rgba(198, 40, 40, 0.12)",
    borderColor: "rgba(198, 40, 40, 0.48)",
  },
  finalTriageBlackInactive: {
    backgroundColor: "rgba(31, 41, 51, 0.14)",
    borderColor: "rgba(31, 41, 51, 0.52)",
  },
  finalTriageBlueInactive: {
    backgroundColor: "rgba(29, 78, 216, 0.12)",
    borderColor: "rgba(29, 78, 216, 0.48)",
  },
  finalTriageWhiteInactive: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.fieldBorder,
  },
  finalTriageGreen: {
    backgroundColor: "#2E7D4F",
  },
  finalTriageYellow: {
    backgroundColor: "#F4C542",
  },
  finalTriageOrange: {
    backgroundColor: "#F39C12",
  },
  finalTriageRed: {
    backgroundColor: "#C62828",
  },
  finalTriageBlack: {
    backgroundColor: "#1F2933",
  },
  finalTriageBlue: {
    backgroundColor: "#1D4ED8",
  },
  finalTriageWhite: {
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.surface,
  },
  appendixNumericInput: {
    minHeight: 42,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.fieldBackground,
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "800",
    paddingHorizontal: 12,
  },
  appendixOptionText: {
    color: COLORS.text,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "800",
    textAlign: "center",
  },
  appendixOptionTextSelected: {
    color: COLORS.text,
  },
  gcsTotalCard: {
    marginTop: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.text,
    backgroundColor: COLORS.warningBackground,
  },
  gcsTotalText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "900",
  },
  finalTriageLightText: {
    color: COLORS.white,
  },
  finalTriageYellowText: {
    color: "#2B2100",
  },

  safetyPromptCard: {
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    backgroundColor: COLORS.fieldBackground,
    padding: 13,
    marginBottom: 14,
  },

  safetyPromptTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "900",
    marginBottom: 10,
  },

  safetyOptionsRow: {
    flexDirection: "row",
    gap: 10,
  },

  safetyOption: {
    minHeight: 44,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
    gap: 7,
  },

  safetyOptionSelected: {
    borderColor: COLORS.text,
    backgroundColor: COLORS.maroon,
  },

  safetyOptionDisabled: {
    opacity: 0.65,
  },

  safetyOptionText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "900",
  },

  safetyOptionTextSelected: {
    color: COLORS.white,
  },

  inlineWarning: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBackground,
    marginTop: -5,
    marginBottom: 17,
    gap: 8,
  },
  inlineWarningText: {
    flex: 1,
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 16,
  },
  inlineSuccess: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.greenBackground,
    backgroundColor: COLORS.greenBackground,
    marginTop: -5,
    marginBottom: 17,
    gap: 8,
  },
  inlineSuccessText: {
    flex: 1,
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 16,
  },
  confirmationCheckbox: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.fieldBackground,
    marginBottom: 17,
    gap: 10,
  },
  confirmationCheckboxSelected: {
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBackground,
  },
  confirmationCheckboxText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "800",
  },
  lockedStepContent: {
    opacity: 0.55,
  },

  quickCreateCard: {
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 17,
    backgroundColor: COLORS.warningBackground,
  },
  quickCreateHeader: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  quickCreateHeaderTitle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  quickCreateTitle: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "900",
  },
  quickCreateBody: {
    marginTop: 13,
  },
  createIncidentButton: {
    minHeight: 47,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: COLORS.maroon,
    gap: 8,
  },
  createIncidentButtonText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "800",
  },

  uploadCard: {
    minHeight: 82,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: COLORS.fieldBackground,
  },
  uploadCardMain: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
  },
  uploadIcon: {
    width: 45,
    height: 45,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.warningBackground,
    marginRight: 13,
  },
  uploadTextWrapper: {
    flex: 1,
  },
  uploadTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "800",
  },
  uploadDescription: {
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 5,
  },
  pendingPhotoStrip: {
    gap: 9,
    paddingTop: 11,
    paddingBottom: 2,
  },
  pendingPhotoTile: {
    width: 82,
    position: "relative",
  },
  pendingPhotoPreviewButton: {
    borderRadius: 10,
    overflow: "hidden",
  },
  pendingPhotoThumb: {
    width: 82,
    height: 70,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
  },
  pendingPhotoRemove: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: "rgba(23,33,58,0.82)",
  },
  pendingPhotoName: {
    color: COLORS.secondaryText,
    fontSize: 9,
    marginTop: 4,
  },
  viewAttachmentsButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: COLORS.fieldBorder,
    marginTop: 10,
    paddingTop: 10,
    gap: 8,
  },
  viewAttachmentsButtonText: {
    flex: 1,
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: "800",
  },
  attachmentsBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    backgroundColor: "rgba(23,33,58,0.52)",
  },
  attachmentsCard: {
    width: "100%",
    maxWidth: 460,
    maxHeight: "82%",
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    backgroundColor: COLORS.surface,
  },
  attachmentsHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  attachmentsHeaderText: {
    flex: 1,
  },
  attachmentsTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: "900",
  },
  attachmentsSubtitle: {
    color: COLORS.secondaryText,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 4,
  },
  attachmentsList: {
    paddingVertical: 16,
    gap: 10,
  },
  existingAttachmentRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 12,
    padding: 8,
    backgroundColor: COLORS.fieldBackground,
  },
  existingAttachmentImage: {
    width: 60,
    height: 60,
    borderRadius: 9,
    backgroundColor: COLORS.surface,
  },
  existingAttachmentPreviewButton: {
    borderRadius: 9,
    overflow: "hidden",
  },
  existingAttachmentIcon: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: COLORS.surface,
  },
  existingAttachmentInfo: {
    flex: 1,
  },
  existingAttachmentName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "800",
  },
  existingAttachmentMeta: {
    color: COLORS.secondaryText,
    fontSize: 11,
    marginTop: 5,
  },
  attachmentsEmptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 28,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    backgroundColor: COLORS.fieldBackground,
  },
  attachmentsEmptyTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 9,
  },
  attachmentsEmptyText: {
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 5,
    textAlign: "center",
  },
  attachmentsCloseButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: COLORS.primary,
  },
  attachmentsCloseButtonText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: "900",
  },
  photoPreviewBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    backgroundColor: "rgba(0,0,0,0.88)",
  },
  photoPreviewContent: {
    width: "100%",
    height: "86%",
    maxWidth: 720,
    justifyContent: "center",
  },
  photoPreviewImage: {
    width: "100%",
    height: "100%",
  },
  photoPreviewToolbar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.68)",
  },
  photoPreviewFileName: {
    flex: 1,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: "700",
  },
  photoPreviewCloseButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.16)",
  },

  reviewCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 18,
    borderRadius: 13,
    padding: 14,
    backgroundColor: COLORS.warningBackground,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  reviewText: {
    flex: 1,
    color: COLORS.secondaryText,
    fontSize: 11,
    lineHeight: 17,
    marginLeft: 10,
  },
  conditionalChildGroup: {
    borderLeftWidth: 3,
    borderLeftColor: COLORS.warningBorder,
    paddingLeft: 12,
    marginLeft: 6,
    marginBottom: 14,
  },
  conditionalGrandchildGroup: {
    borderLeftWidth: 3,
    borderLeftColor: "#F0C9CD",
    paddingLeft: 12,
    marginLeft: 8,
    marginBottom: 10,
  },
  releaseTextCard: {
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 12,
    backgroundColor: COLORS.warningBackground,
    marginBottom: 14,
  },
  releaseTextTitle: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "900",
    marginBottom: 6,
    textTransform: "uppercase",
  },
  releaseTextBody: {
    color: COLORS.secondaryText,
    fontSize: 12,
    lineHeight: 18,
  },

  footerSafeArea: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: "#E8EBF0",
    paddingBottom: FLOATING_TAB_BAR_CLEARANCE,
  },
  footer: {
    flexDirection: "row",
    paddingHorizontal: 20,
    paddingTop: 11,
    paddingBottom: 7,
    gap: 10,
  },
  footerWarningWrapper: {
  paddingHorizontal: 16,
  paddingTop: 8,
  paddingBottom: 4,
  },
  primaryButton: {
    flex: 1,
    minHeight: 51,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.blackButton,
    gap: 8,
  },
  fullWidthButton: {
    flex: 1,
  },
  primaryButtonPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.99 }],
  },
  disabledButton: {
    opacity: 0.72,
  },
  primaryButtonText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: "800",
  },
  secondaryButton: {
    minWidth: 105,
    minHeight: 51,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    backgroundColor: COLORS.surface,
  },
  secondaryButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: "700",
  },

  pressed: {
    opacity: 0.75,
  },
});
