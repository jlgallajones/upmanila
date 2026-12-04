import { api } from "./client";

export type CasualtyRecord = {
  id: string;
  client_record_id: string;
  evacuation_center_id: string | null;
  healthcare_facility_id: string | null;
  current_status: string;
  severity: string;
  verification_status: string;
  verified_by: string | null;
  verified_at: string | null;
  current_location: string | null;
  hospital_name: string | null;
  visible_injury: string | null;
  medical_condition: string | null;
  assistance_needed: string | null;
  assistance_provided: string | null;
  remarks: string | null;
  reported_at: string;
  created_at: string;
  updated_at: string;
  latitude: number | null;
  longitude: number | null;
  latest_triage_assessment?: {
    id: string;
    casualty_incident_id: string;
    triage_system?: string;
    triage_category: string;
    responder_category: string | null;
    calculated_category: string | null;
    triage_stage: string;
    triaged_at: string;
    location?: string | null;
    notes?: string | null;
    assessment_answers?: Record<string, unknown> | null;
  } | null;
  latest_transport_record?: {
    id: string;
    casualty_incident_id: string;
    transport_required: string;
    transport_mode?: string;
    ems_unit_type?: string;
    arrived_scene_at?: string | null;
    departed_scene_at?: string | null;
    arrived_facility_at?: string | null;
    receiving_facility_id: string | null;
    notes: string | null;
    created_at: string;
    receiving_facility?: {
      id: string;
      facility_name: string;
      facility_level: string;
      address: string | null;
      barangay: string | null;
      municipality: string | null;
      province: string | null;
    } | null;
  } | null;

  latest_facility_encounter?: {
  casualty_incident_id: string;
  facility_id: string;

  arrived_at: string | null;
  pre_transport_triage_category?:
    | "immediate"
    | "delayed"
    | "minimal"
    | "expectant"
    | null;

  ed_admitted_at: string | null;
  ed_departed_at: string | null;
  ed_resuscitation_started_at?: string | null;

  referred_or_transferred?: boolean | null;
  sought_ed_care?: boolean | null;
  admitted_to_hospital: boolean | null;
  discharged_home: boolean | null;

  hospital_admitted_at: string | null;
  hospital_discharged_at: string | null;

  surgical_intervention_started_at?: string | null;
  surgical_intervention_ended_at?: string | null;
  operating_room_started_at?: string | null;

  xray_required?: boolean | null;
  xray_performed_at?: string | null;
  ultrasound_required?: boolean | null;
  ultrasound_performed_at?: string | null;
  ct_required?: boolean | null;
  ct_performed_at?: string | null;

  icu_admitted_at: string | null;
  icu_discharged_at: string | null;
  mechanical_ventilation_required?: boolean | null;
  ventilation_started_at?: string | null;
  ventilation_ended_at?: string | null;
  alternative_icu_used?: boolean | null;

  disposition: string;
  created_at: string;
} | null;

  casualty: {
    id: string;
    id_number: string | null;
    id_type: string | null;
    identification_status: string;
    first_name: string | null;
    middle_name: string | null;
    last_name: string | null;
    suffix: string | null;
    date_of_birth: string | null;
    estimated_age: number | null;
    sex: string | null;
    contact_number: string | null;
    house_street: string | null;
    barangay: string | null;
    municipality: string | null;
    province: string | null;
    region: string | null;
  };

  incident: {
    id: string;
    incident_code: string;
    incident_name: string;
    disaster_type: string;
    status: string;
    triage_mode: "assisted" | "unassisted" | "both";
  };

  evacuation_center: {
    id: string;
    center_name: string;
    address: string | null;
    barangay: string | null;
    municipality: string | null;
    province: string | null;
  } | null;

  healthcare_facility: {
    id: string;
    facility_name: string;
    facility_level: string;
    address: string | null;
    barangay: string | null;
    municipality: string | null;
    province: string | null;
  } | null;

  encoder: {
    id: string;
    full_name: string;
    email: string;
    role: string;
    assigned_municipality: string | null;
    assigned_barangay: string | null;
  };
};

type CasualtyListResponse = {
  success: boolean;
  count: number;
  data: CasualtyRecord[];
};

type NextCasualtyIdSequenceResponse = {
  success: boolean;
  data: {
    dateCode: string;
    userCode: string;
    nextSequence: number;
    formattedSequence: string;
  };
};

export type CasualtyIdSequenceFormat = "canonical" | "victim";

export type CasualtyStatusHistoryItem = {
  id: string;
  casualty_incident_id: string;
  old_status: string | null;
  new_status: string;
  changed_by: string | null;
  change_reason: string | null;
  created_at: string;
  changed_by_user: {
    id: string;
    full_name: string;
    email: string;
    role: string;
  } | null;
};

export type CasualtyTriageHistoryItem = {
  id: string;
  casualty_incident_id: string;
  triage_system: string;
  triage_category: string;
  responder_category: string | null;
  calculated_category: string | null;
  assessment_answers: Record<string, unknown> | null;
  algorithm_version: string | null;
  is_over_triage: boolean | null;
  is_under_triage: boolean | null;
  triage_stage: string;
  triaged_at: string;
  triaged_by: string | null;
  location: string | null;
  notes: string | null;
  created_at: string;
  triaged_by_user: {
    id: string;
    full_name: string;
    email: string;
    role: string;
  } | null;
};

export type CasualtyTransportHistoryItem = {
  id: string;
  casualty_incident_id: string;
  transport_required: string;
  transport_mode: string;
  ems_unit_type: string;
  arrived_scene_at: string | null;
  departed_scene_at: string | null;
  arrived_facility_at: string | null;
  receiving_facility_id: string | null;
  recorded_by: string | null;
  notes: string | null;
  created_at: string;
  recorded_by_user: {
    id: string;
    full_name: string;
    email: string;
    role: string;
  } | null;
  receiving_facility: {
    id: string;
    facility_name: string;
    facility_level: string;
    address: string | null;
    barangay: string | null;
    municipality: string | null;
    province: string | null;
  } | null;
};

export type CasualtyTreatmentHistoryItem = {
  id: string;
  casualty_incident_id: string;
  treatment_strategy: string;
  treatment_area_name: string | null;
  stabilization_started_at: string | null;
  stabilized_at: string | null;
  treatment_details: Record<string, unknown> | null;
  notes: string | null;
  performed_by: string | null;
  performed_by_user: {
    id: string;
    full_name: string;
    email: string;
    role: string;
  } | null;
};

export type CasualtyVerificationHistoryItem = {
  id: string;
  casualty_incident_id: string;
  old_status: string | null;
  new_status: string;
  reviewed_by: string | null;
  review_notes: string | null;
  created_at: string;
  reviewed_by_user: {
    id: string;
    full_name: string;
    email: string;
    role: string;
  } | null;
};

export type CasualtyVerificationActionLogItem = {
  id: string;
  action_type?: "verification" | "casualty_submission";
  casualty_incident_id: string;
  old_status: string | null;
  new_status: string;
  reviewed_by: string | null;
  review_notes: string | null;
  created_at: string;
  result: string;
  reviewed_by_user: {
    id: string;
    full_name: string;
    email: string;
    role: string;
    assigned_municipality: string | null;
    assigned_barangay: string | null;
  } | null;
  casualty_record: CasualtyRecord | null;
};

type CasualtyResponse = {
  success: boolean;
  message?: string;
  data: CasualtyRecord;
};

type CasualtyStatusHistoryResponse = {
  success: boolean;
  count: number;
  data: CasualtyStatusHistoryItem[];
};

type CasualtyTriageHistoryResponse = {
  success: boolean;
  count: number;
  data: CasualtyTriageHistoryItem[];
};

type CasualtyTransportHistoryResponse = {
  success: boolean;
  count: number;
  data: CasualtyTransportHistoryItem[];
};

type CasualtyTreatmentHistoryResponse = {
  success: boolean;
  count: number;
  data: CasualtyTreatmentHistoryItem[];
};

type CasualtyVerificationHistoryResponse = {
  success: boolean;
  count: number;
  data: CasualtyVerificationHistoryItem[];
};

type CasualtyVerificationActionLogsResponse = {
  success: boolean;
  count: number;
  data: CasualtyVerificationActionLogItem[];
};

export type UpdateCasualtyVerificationPayload = {
  status: "submitted" | "under_review" | "verified" | "rejected";
  notes?: string;
};

export type CasualtyTriageAssessmentPayload = {
  triageSystem:
    | "stieve"
    | "urgent_non_urgent"
    | "nato"
    | "start"
    | "mstart"
    | "jumpstart"
    | "sieve"
    | "sieve_sort"
    | "save"
    | "sort"
    | "meta"
    | "swift"
    | "smart"
    | "rts"
    | "care_flight"
    | "mass"
    | "esi"
    | "metts"
    | "salt"
    | "ptt"
    | "mitt"
    | "homebush"
    | "mptt"
    | "stm"
    | "ed_triage"
    | "other";
  triageCategory:
    | "immediate"
    | "delayed"
    | "minimal"
    | "expectant"
    | "unknown";
  triageStage?:
    | "on_site"
    | "facility_arrival"
    | "reassessment";
  triagedAt?: string;
  location?: string;
  notes?: string;
  assessmentAnswers?: Record<string, unknown>;
};

export type CasualtyTransportRecordPayload = {
  transportRequired: "yes" | "no" | "unknown";
  transportMode?:
    | "ems"
    | "private_vehicle"
    | "independent"
    | "walk_in"
    | "other"
    | "unknown";
  emsUnitType?: "bls" | "als" | "other" | "unknown";
  arrivedSceneAt?: string;
  departedSceneAt?: string;
  arrivedFacilityAt?: string;
  receivingFacilityId?: string;
  notes?: string;
};

export type CasualtyTreatmentRecordPayload = {
  treatmentStrategy:
    | "scoop_and_run"
    | "scooter"
    | "stay_and_play"
    | "unknown";
  treatmentAreaName?: string;
  stabilizationStartedAt?: string;
  stabilizedAt?: string;
  treatmentDetails?: Record<string, unknown>;
  notes?: string;
};

export type FacilityEncounterPayload = {
  facilityId?: string;
  arrivedAt?: string;
  preTransportTriageCategory?:
    | "immediate"
    | "delayed"
    | "minimal"
    | "expectant"
    | null;
  referredOrTransferred?: boolean | null;
  soughtEdCare?: boolean | null;
  admittedToHospital?: boolean | null;
  dischargedHome?: boolean | null;
  edAdmittedAt?: string;
  edDepartedAt?: string;
  edResuscitationStartedAt?: string;
  hospitalAdmittedAt?: string;
  hospitalDischargedAt?: string;
  surgicalInterventionStartedAt?: string;
  surgicalInterventionEndedAt?: string;
  operatingRoomStartedAt?: string;
  xrayRequired?: boolean | null;
  xrayPerformedAt?: string;
  ultrasoundRequired?: boolean | null;
  ultrasoundPerformedAt?: string;
  ctRequired?: boolean | null;
  ctPerformedAt?: string;
  icuAdmittedAt?: string;
  icuDischargedAt?: string;
  mechanicalVentilationRequired?: boolean | null;
  ventilationStartedAt?: string;
  ventilationEndedAt?: string;
  alternativeIcuUsed?: boolean | null;
  disposition?:
    | "active_care"
    | "hospital_admission"
    | "discharged_home"
    | "transferred"
    | "deceased"
    | "left_without_treatment"
    | "unknown";
};

export type CasualtyOutcomePayload = {
  died?: boolean | null;
  deathStage?: "impact" | "prehospital" | "in_hospital" | null;
  deathAt?: string;
  reachedHospital?: boolean | null;
  medicalContactBeforeDeath?: boolean | null;
  finalDisposition?:
    | "alive"
    | "deceased"
    | "transferred"
    | "discharged"
    | "unknown"
    | null;
};

export type GetCasualtiesOptions = {
  incidentId?: string;
  fieldResponderLinks?: boolean;
};

export async function getCasualties(
  options: GetCasualtiesOptions = {},
): Promise<CasualtyRecord[]> {
  const response =
    await api.get<CasualtyListResponse>("/casualties", {
      params: {
        incidentId: options.incidentId,
        fieldResponderLinks: options.fieldResponderLinks
          ? "true"
          : undefined,
      },
    });

  return response.data.data;
}

export async function getNextCasualtyIdSequence(
  userCode: string,
  dateCode: string,
  options: {
    incidentId?: string;
    format?: CasualtyIdSequenceFormat;
  } = {},
): Promise<number> {
  const response = await api.get<NextCasualtyIdSequenceResponse>(
    "/casualties/next-id-sequence",
    {
      params: {
        userCode,
        dateCode,
        incidentId: options.incidentId,
        format: options.format,
      },
    },
  );

  return response.data.data.nextSequence;
}

export async function getCasualty(
  id: string,
): Promise<CasualtyRecord> {
  const response = await api.get<CasualtyResponse>(
    `/casualties/${encodeURIComponent(id)}`,
  );

  return response.data.data;
}

export async function getCasualtyStatusHistory(
  id: string,
): Promise<CasualtyStatusHistoryItem[]> {
  const response = await api.get<CasualtyStatusHistoryResponse>(
    `/casualties/${encodeURIComponent(id)}/status-history`,
  );

  return response.data.data;
}

export async function getCasualtyTriageHistory(
  id: string,
): Promise<CasualtyTriageHistoryItem[]> {
  const response = await api.get<CasualtyTriageHistoryResponse>(
    `/casualties/${encodeURIComponent(id)}/triage-history`,
  );

  return response.data.data;
}

export async function getCasualtyTransportHistory(
  id: string,
): Promise<CasualtyTransportHistoryItem[]> {
  const response = await api.get<CasualtyTransportHistoryResponse>(
    `/casualties/${encodeURIComponent(id)}/transport-history`,
  );

  return response.data.data;
}

export async function getCasualtyTreatmentHistory(
  id: string,
): Promise<CasualtyTreatmentHistoryItem[]> {
  const response = await api.get<CasualtyTreatmentHistoryResponse>(
    `/casualties/${encodeURIComponent(id)}/treatment-history`,
  );

  return response.data.data;
}

export async function getCasualtyVerificationHistory(
  id: string,
): Promise<CasualtyVerificationHistoryItem[]> {
  const response =
    await api.get<CasualtyVerificationHistoryResponse>(
      `/casualties/${encodeURIComponent(id)}/verification-history`,
    );

  return response.data.data;
}

export async function getCasualtyVerificationActionLogs(): Promise<
  CasualtyVerificationActionLogItem[]
> {
  const response =
    await api.get<CasualtyVerificationActionLogsResponse>(
      "/casualties/verification-action-logs",
    );

  return response.data.data;
}

export async function updateCasualtyVerification(
  id: string,
  payload: UpdateCasualtyVerificationPayload,
): Promise<CasualtyRecord> {
  const response = await api.patch<CasualtyResponse>(
    `/casualties/${encodeURIComponent(id)}/verification`,
    payload,
  );

  return response.data.data;
}

export type CreateCasualtyPayload = {
  clientRecordId: string;
  incidentId: string;

  person: {
    idNumber?: string;
    idType?: string;
    identificationStatus:
      | "identified"
      | "partially_identified"
      | "unidentified";

    firstName?: string;
    middleName?: string;
    lastName?: string;
    suffix?: string;

    dateOfBirth?: string;
    estimatedAge?: number;

    sex?: string;
    civilStatus?: string;
    nationality?: string;
    contactNumber?: string;

    houseStreet?: string;
    barangay?: string;
    municipality?: string;
    province?: string;
    region?: string;
  };

  incidentDetails: {
    currentStatus:
      | "safe"
      | "displaced"
      | "evacuated"
      | "rescued"
      | "missing"
      | "injured"
      | "hospitalized"
      | "deceased"
      | "unknown";

    severity?:
      | "none"
      | "minor"
      | "moderate"
      | "severe"
      | "critical";

    evacuationCenterId?: string;
    healthcareFacilityId?: string;
    currentLocation?: string;
    hospitalName?: string;
    visibleInjury?: string;
    medicalCondition?: string;
    assistanceNeeded?: string;
    assistanceProvided?: string;
    remarks?: string;

    latitude?: number;
    longitude?: number;
    reportedAt?: string;
  };

  triageAssessment?: CasualtyTriageAssessmentPayload;
  transportRecord?: CasualtyTransportRecordPayload;
  treatmentRecord?: CasualtyTreatmentRecordPayload;
  facilityEncounter?: FacilityEncounterPayload;
  casualtyOutcome?: CasualtyOutcomePayload;
};

type CreateCasualtyResponse = {
  success: boolean;
  message: string;
  data: {
    casualty: unknown;
    casualtyIncident: {
      id: string;
    };
    incident: unknown;
    encoder: unknown;
  };
};

const casualtySubmissionRetryDelaysMs = [750, 1500];

function isRetryableCasualtySubmissionError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message.toLowerCase() : "";

  return (
    message.includes("network") ||
    message.includes("timeout") ||
    message.includes("connection") ||
    message.includes("internet") ||
    message.includes("failed to fetch")
  );
}

function waitForCasualtySubmissionRetry(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export async function createCasualty(
  payload: CreateCasualtyPayload,
): Promise<CreateCasualtyResponse> {
  for (
    let attempt = 0;
    attempt <= casualtySubmissionRetryDelaysMs.length;
    attempt += 1
  ) {
    try {
      const response =
        await api.post<CreateCasualtyResponse>(
          "/casualties",
          payload,
        );

      return response.data;
    } catch (error) {
      const retryDelay = casualtySubmissionRetryDelaysMs[attempt];

      if (
        retryDelay === undefined ||
        !isRetryableCasualtySubmissionError(error)
      ) {
        throw error;
      }

      await waitForCasualtySubmissionRetry(retryDelay);
    }
  }

  throw new Error("Unable to submit victim record.");
}

export type UpdateCasualtyPayload = {
  incidentId?: string;
  person?: Partial<CreateCasualtyPayload["person"]>;
  incidentDetails?: Partial<
    CreateCasualtyPayload["incidentDetails"]
  >;
  triageAssessment?: CasualtyTriageAssessmentPayload;
  transportRecord?: CasualtyTransportRecordPayload;
  treatmentRecord?: CasualtyTreatmentRecordPayload;
  facilityEncounter?: FacilityEncounterPayload;
  casualtyOutcome?: CasualtyOutcomePayload;
};

export async function updateCasualty(
  id: string,
  payload: UpdateCasualtyPayload,
  options: { responderFunction?: "sa_responder" } = {},
): Promise<CasualtyResponse> {
  const response = await api.put<CasualtyResponse>(
    `/casualties/${encodeURIComponent(id)}`,
    payload,
    {
      headers: options.responderFunction
        ? {
            "X-DCMS-Responder-Function":
              options.responderFunction,
          }
        : undefined,
    },
  );

  return response.data;
}
