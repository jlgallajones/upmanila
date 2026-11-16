import type { NextFunction, Request, Response } from "express";

import { supabase, supabaseAuth } from "../config/supabase.js";
import { recordAuditLog } from "../services/audit-log.service.js";

type LoginRequest = {
  email: string;
  password: string;
};

type RefreshSessionRequest = {
  refreshToken: string;
};

type ForgotPasswordRequest = {
  email: string;
  redirectTo?: string;
};

type RecoverPasswordRequest = {
  accessToken: string;
  password: string;
};

type RegisterAdminRequest = {
  fullName: string;
  email: string;
  password: string;
  role: "administrator" | "super_admin";
  phoneNumber?: string;
  officeOrganization?: string;
  assignedMunicipality?: string;
  assignedBarangay?: string;
};

type RegisterUnitUserRequest = {
  fullName: string;
  email: string;
  password: string;
  role: UnitUserRole;
  userCode: string;
  phoneNumber?: string;
  assignedMunicipality?: string;
  assignedBarangay?: string;
};

type UpdateUnitUserRequest = {
  fullName?: string;
  email?: string;
  password?: string;
  role?: UnitUserRole;
  phoneNumber?: string;
  assignedMunicipality?: string;
  assignedBarangay?: string;
  isActive?: boolean;
};

type UpdateAdminAccountRequest = {
  fullName?: string;
  email?: string;
  password?: string;
  role?: "administrator" | "admin";
  phoneNumber?: string;
  officeOrganization?: string;
  assignedMunicipality?: string;
  assignedBarangay?: string;
  isActive?: boolean;
};

type UpdateCurrentUserRequest = {
  fullName?: string;
  email?: string;
  password?: string;
  phoneNumber?: string;
  assignedMunicipality?: string;
  assignedBarangay?: string;
};

type ResetOperationalDataRequest = {
  confirmation?: string;
  currentPassword?: string;
  incidentIds?: string[];
  adminId?: string;
};

type OperationalBackup = {
  format: "SCRIBER_OPERATIONAL_BACKUP";
  version: 1;
  createdAt: string;
  scope: {
    type: "incident" | "admin";
    ownerId: string | null;
    incidentIds: string[];
    includeAdminOwnedData?: boolean;
  };
  fileName?: string;
  datasets: Record<string, unknown[]>;
  attachments: Array<{
    row: Record<string, unknown>;
    dataBase64: string;
  }>;
};

type OperationalBackupRequest = {
  confirmation?: string;
  currentPassword?: string;
  backup?: OperationalBackup;
  incidentIds?: string[];
  adminId?: string;
};

type OperationalScopeSelection = {
  incidentIds?: string[];
  adminId?: string;
};

type BulkRegisterAdminRequest = {
  rows?: RegisterAdminRequest[];
};

type BulkRegisterUnitUserRequest = {
  rows?: RegisterUnitUserRequest[];
};

type UnitUserRole =
  | "responder"
  | "field_responder"
  | "sa_responder"
  | "minor_incident_documenter"
  | "documenter"
  | "medical_personnel"
  | "responsible_officer";

const unitUserRoles: UnitUserRole[] = [
  "responder",
  "field_responder",
  "sa_responder",
  "minor_incident_documenter",
  "documenter",
  "medical_personnel",
  "responsible_officer",
];

function isUnitUserRole(role: string | null | undefined): role is UnitUserRole {
  return unitUserRoles.includes(role as UnitUserRole);
}

function normalizeUserCode(value: unknown): string {
  return String(value ?? "").trim().toUpperCase();
}

function isValidUserCode(value: string): boolean {
  return /^[A-Z]+$/.test(value);
}

async function isUserCodeTaken(
  createdBy: string,
  userCode: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("users")
    .select("id")
    .eq("created_by", createdBy)
    .eq("user_code", userCode)
    .limit(1);

  if (error) {
    throw new Error(`Unable to validate user code: ${error.message}`);
  }

  return Boolean(data?.length);
}

const userSelect = `
  id,
  full_name,
  email,
  user_code,
  phone_number,
  role,
  reporting_context,
  office_organization,
  assigned_barangay,
  assigned_municipality,
  is_active,
  created_at,
  updated_at
`;

const unitUserSelect = `
  id,
  full_name,
  email,
  user_code,
  phone_number,
  role,
  reporting_context,
  office_organization,
  assigned_barangay,
  assigned_municipality,
  is_active,
  created_by,
  created_at,
  updated_at,
  last_seen_at
`;

const operationalResetConfirmation = "RESET RECORDS";
const operationalRestoreConfirmation = "RESTORE BACKUP";

const backupCasualtyTables = [
  "casualty_case_links",
  "casualty_outcomes",
  "casualty_status_history",
  "casualty_transport_records",
  "casualty_treatments",
  "casualty_triage_assessments",
  "casualty_verification_history",
  "clinical_procedures",
  "facility_encounters",
  "icu_encounters",
];

const backupIncidentTables = [
  "continuity_of_care_assessments",
  "dmmp_staff_call_downs",
  "ems_vehicle_arrivals",
  "facility_resource_snapshots",
  "incident_ic_backups",
  "incident_ic_delegations",
  "incident_response_timelines",
  "medical_coordination_assessments",
  "responder_safety_reports",
  "responder_safety_responses",
  "sitreps",
];

function rowError(rowNumber: number, message: string) {
  return {
    rowNumber,
    success: false,
    message,
  };
}

async function recordBulkImportAuditLog(
  input: Parameters<typeof recordAuditLog>[0],
): Promise<void> {
  try {
    await recordAuditLog(input);
  } catch (error) {
    console.warn(
      "[DCMS Audit] Bulk import completed, but audit log was not recorded:",
      error,
    );
  }
}

const managedAccountSelect = `
  id,
  full_name,
  email,
  phone_number,
  role,
  reporting_context,
  office_organization,
  assigned_barangay,
  assigned_municipality,
  is_active,
  created_by,
  created_at,
  updated_at,
  last_seen_at
`;

function getFallbackFullName(email: string): string {
  return email.split("@")[0]?.trim() || "Responder";
}

function getAuthenticationFailureMessage(message?: string): string {
  const normalizedMessage = message?.toLowerCase() ?? "";

  if (normalizedMessage.includes("email not confirmed")) {
    return "Email is not confirmed in Supabase Auth. Please confirm this account before logging in.";
  }

  if (normalizedMessage.includes("invalid login credentials")) {
    return "Wrong password. Please check your password and try again.";
  }

  if (message) {
    return `Supabase Auth rejected the login: ${message}`;
  }

  return "Invalid email or password. Make sure this account exists in Supabase Auth.";
}

async function findProfileByEmail(email: string) {
  const { data: user, error } = await supabase
    .from("users")
    .select(userSelect)
    .ilike("email", email)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load user profile: ${error.message}`);
  }

  return user;
}

function getPasswordResetRedirectUrl(
  requestRedirectTo: string | undefined,
): string | undefined {
  const candidate =
    requestRedirectTo?.trim() ||
    process.env.MOBILE_PASSWORD_RESET_REDIRECT_URL?.trim() ||
    process.env.PASSWORD_RESET_REDIRECT_URL?.trim();

  if (!candidate) {
    return undefined;
  }

  try {
    const url = new URL(candidate);

    if (["javascript:", "data:", "vbscript:"].includes(url.protocol)) {
      return undefined;
    }

    return url.toString();
  } catch {
    return undefined;
  }
}

export async function forgotPassword(
  request: Request<Record<string, never>, unknown, ForgotPasswordRequest>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const email = request.body.email?.trim().toLowerCase();

    if (!email) {
      response.status(400).json({
        success: false,
        message: "Email address is required.",
      });
      return;
    }

    const redirectTo = getPasswordResetRedirectUrl(
      request.body.redirectTo,
    );

    const { error } = await supabaseAuth.auth.resetPasswordForEmail(
      email,
      redirectTo ? { redirectTo } : undefined,
    );

    if (error) {
      console.warn("Unable to send password reset email", {
        email,
        reason: error.message,
      });
    }

    response.json({
      success: true,
      message:
        "If the account exists, a password reset email has been sent.",
    });
  } catch (error) {
    next(error);
  }
}

export async function recoverPassword(
  request: Request<Record<string, never>, unknown, RecoverPasswordRequest>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const accessToken = request.body.accessToken?.trim();
    const password = request.body.password;

    if (!accessToken || !password) {
      response.status(400).json({
        success: false,
        message: "Recovery token and new password are required.",
      });
      return;
    }

    if (password.length < 6) {
      response.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });
      return;
    }

    const { data: authData, error: tokenError } =
      await supabaseAuth.auth.getUser(accessToken);

    if (tokenError || !authData.user) {
      response.status(400).json({
        success: false,
        message:
          "This password reset link is invalid or expired. Please request a new reset link.",
      });
      return;
    }

    const { error: updateError } =
      await supabaseAuth.auth.admin.updateUserById(authData.user.id, {
        password,
      });

    if (updateError) {
      throw new Error(
        `Unable to update password: ${updateError.message}`,
      );
    }

    await recordAuditLog({
      actor: {
        id: authData.user.id,
        fullName:
          typeof authData.user.user_metadata.full_name === "string"
            ? authData.user.user_metadata.full_name
            : undefined,
        role: "user",
      },
      action: "account.password_reset",
      entityType: "user",
      entityId: authData.user.id,
      entityLabel: authData.user.email ?? "Recovered account",
      metadata: {
        source: "password_recovery",
      },
    });

    response.json({
      success: true,
      message: "Password updated. You can now sign in.",
    });
  } catch (error) {
    next(error);
  }
}

export async function login(
  request: Request<Record<string, never>, unknown, LoginRequest>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const email = request.body.email?.trim();
    const password = request.body.password;

    if (!email || !password) {
      response.status(400).json({
        success: false,
        message: "Email and password are required.",
      });
      return;
    }

    const { data: authData, error: authError } =
      await supabaseAuth.auth.signInWithPassword({
        email,
        password,
      });

    if (authError || !authData.user) {
      console.warn("Supabase Auth login rejected", {
        email,
        reason: authError?.message ?? "No authenticated user returned.",
      });

      const isEmailConfirmationFailure =
        authError?.message?.toLowerCase().includes("email not confirmed");
      const existingProfile = isEmailConfirmationFailure
        ? null
        : await findProfileByEmail(email);

      response.status(401).json({
        success: false,
        message:
          !isEmailConfirmationFailure && !existingProfile
            ? "User does not exist."
            : getAuthenticationFailureMessage(authError?.message),
      });
      return;
    }

    let { data: user, error: userError } = await supabase
      .from("users")
      .select(userSelect)
      .eq("id", authData.user.id)
      .maybeSingle();

    if (userError) {
      throw new Error(
        `Unable to load user profile: ${userError.message}`,
      );
    }

    if (!user) {
      user = await findProfileByEmail(email);
    }

    if (!user) {
      const { data: createdUser, error: createUserError } =
        await supabase
          .from("users")
          .insert({
            id: authData.user.id,
            full_name:
              typeof authData.user.user_metadata.full_name ===
              "string"
                ? authData.user.user_metadata.full_name
                : getFallbackFullName(email),
            email,
            role: "responder",
            reporting_context: "scene",
            is_active: true,
          })
          .select(userSelect)
          .single();

      if (createUserError || !createdUser) {
        user = await findProfileByEmail(email);

        if (!user) {
          response.status(500).json({
            success: false,
            message:
              createUserError?.message ??
              "Login succeeded, but the user profile could not be created.",
          });
          return;
        }
      } else {
        user = createdUser;
      }
    }

    if (!user.is_active) {
      response.status(403).json({
        success: false,
        message: "This account is inactive.",
      });
      return;
    }

    const { error: seenError } = await supabase
      .from("users")
      .update({
        last_seen_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (seenError) {
      console.warn("Unable to update user last_seen_at", {
        userId: user.id,
        reason: seenError.message,
      });
    }

    response.status(200).json({
      success: true,
      data: {
        user,
        accessToken: authData.session?.access_token ?? null,
        refreshToken: authData.session?.refresh_token ?? null,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function refreshSession(
  request: Request<Record<string, never>, unknown, RefreshSessionRequest>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const refreshToken = request.body.refreshToken?.trim();

    if (!refreshToken) {
      response.status(400).json({
        success: false,
        message: "refreshToken is required.",
      });
      return;
    }

    const { data: authData, error: authError } =
      await supabaseAuth.auth.refreshSession({
        refresh_token: refreshToken,
      });

    if (authError || !authData.session?.access_token || !authData.user) {
      response.status(401).json({
        success: false,
        message:
          authError?.message ??
          "Refresh session failed. Please log in again.",
      });
      return;
    }

    let { data: user, error: userError } = await supabase
      .from("users")
      .select(userSelect)
      .eq("id", authData.user.id)
      .maybeSingle();

    if (userError) {
      throw new Error(
        `Unable to load user profile: ${userError.message}`,
      );
    }

    if (!user) {
      user = await findProfileByEmail(authData.user.email ?? "");
    }

    if (!user) {
      response.status(404).json({
        success: false,
        message: "User profile not found.",
      });
      return;
    }

    if (!user.is_active) {
      response.status(403).json({
        success: false,
        message: "This account is inactive.",
      });
      return;
    }

    const { error: seenError } = await supabase
      .from("users")
      .update({
        last_seen_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (seenError) {
      console.warn("Unable to update user last_seen_at", {
        userId: user.id,
        reason: seenError.message,
      });
    }

    response.status(200).json({
      success: true,
      data: {
        user,
        accessToken: authData.session.access_token,
        refreshToken:
          authData.session.refresh_token ?? refreshToken,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function registerAdmin(
  request: Request<
    Record<string, never>,
    unknown,
    RegisterAdminRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;

    if (currentUser?.role !== "super_admin") {
      response.status(403).json({
        success: false,
        message: "Only super admin accounts can register command accounts.",
      });
      return;
    }

    if (!currentUser.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const fullName = request.body.fullName?.trim();
    const email = request.body.email?.trim().toLowerCase();
    const password = request.body.password;
    const role = request.body.role;

    if (!fullName || !email || !password || !role) {
      response.status(400).json({
        success: false,
        message: "fullName, email, password, and role are required.",
      });
      return;
    }

    if (!["administrator", "super_admin"].includes(role)) {
      response.status(400).json({
        success: false,
        message: "Only administrator and super_admin roles can be created here.",
      });
      return;
    }

    if (password.length < 6) {
      response.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });
      return;
    }

    const { data: authData, error: authError } =
      await supabaseAuth.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
        },
      });

    if (authError || !authData.user) {
      throw new Error(
        `Unable to create Supabase Auth user: ${
          authError?.message ?? "No user returned."
        }`,
      );
    }

    const { data: user, error: userError } = await supabase
      .from("users")
      .upsert(
        {
          id: authData.user.id,
          full_name: fullName,
          email,
          phone_number: request.body.phoneNumber?.trim() || null,
          role,
          reporting_context: "command_admin",
          office_organization:
            request.body.officeOrganization?.trim() || null,
          assigned_municipality:
            request.body.assignedMunicipality?.trim() || null,
          assigned_barangay:
            request.body.assignedBarangay?.trim() || null,
          is_active: true,
        },
        {
          onConflict: "id",
        },
      )
      .select(userSelect)
      .single();

    if (userError || !user) {
      throw new Error(
        `Auth user was created, but profile creation failed: ${
          userError?.message ?? "No profile returned."
        }`,
      );
    }

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role,
      },
      action: "account.created",
      entityType: "user",
      entityId: user.id,
      entityLabel: user.full_name ?? email,
      metadata: {
        accountRole: user.role,
        email: user.email,
        source: "manual",
      },
      scopeAdminId: role === "super_admin" ? null : user.id,
    });

    response.status(201).json({
      success: true,
      message: "Account created successfully.",
      data: user,
    });
  } catch (error) {
    next(error);
  }
}

export async function bulkRegisterAdmins(
  request: Request<
    Record<string, never>,
    unknown,
    BulkRegisterAdminRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;

    if (currentUser?.role !== "super_admin") {
      response.status(403).json({
        success: false,
        message: "Only super admin accounts can register command accounts.",
      });
      return;
    }

    if (!currentUser.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const rows = Array.isArray(request.body.rows)
      ? request.body.rows.slice(0, 200)
      : [];
    const results = [];

    for (const [index, row] of rows.entries()) {
      const rowNumber = index + 2;

      try {
        const fullName = row.fullName?.trim();
        const email = row.email?.trim().toLowerCase();
        const password = row.password;
        const role = row.role;

        if (!fullName || !email || !password || !role) {
          results.push(
            rowError(
              rowNumber,
              "fullName, email, password, and role are required.",
            ),
          );
          continue;
        }

        if (!["administrator", "super_admin"].includes(role)) {
          results.push(
            rowError(
              rowNumber,
              "Only administrator and super_admin roles can be created here.",
            ),
          );
          continue;
        }

        if (password.length < 6) {
          results.push(
            rowError(rowNumber, "Password must be at least 6 characters."),
          );
          continue;
        }

        const { data: authData, error: authError } =
          await supabaseAuth.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: {
              full_name: fullName,
            },
          });

        if (authError || !authData.user) {
          results.push(
            rowError(
              rowNumber,
              `Unable to create auth user: ${
                authError?.message ?? "No user returned."
              }`,
            ),
          );
          continue;
        }

        const { data: user, error: userError } = await supabase
          .from("users")
          .upsert(
            {
              id: authData.user.id,
              full_name: fullName,
              email,
              phone_number: row.phoneNumber?.trim() || null,
              role,
              reporting_context: "command_admin",
              office_organization:
                row.officeOrganization?.trim() || null,
              assigned_municipality:
                row.assignedMunicipality?.trim() || null,
              assigned_barangay: row.assignedBarangay?.trim() || null,
              is_active: true,
            },
            {
              onConflict: "id",
            },
          )
          .select(userSelect)
          .single();

        if (userError || !user) {
          results.push(
            rowError(
              rowNumber,
              `Profile creation failed: ${
                userError?.message ?? "No profile returned."
              }`,
            ),
          );
          continue;
        }

        results.push({
          rowNumber,
          success: true,
          message: "Account created.",
          data: user,
        });
      } catch (error) {
        results.push(
          rowError(
            rowNumber,
            error instanceof Error ? error.message : "Unable to create row.",
          ),
        );
      }
    }

    const created = results.filter((result) => result.success).length;
    const failed = results.length - created;

    await recordBulkImportAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role ?? "super_admin",
      },
      action: "bulk_import.admin_accounts",
      entityType: "user",
      entityId: currentUser.id,
      entityLabel: "Bulk admin account import",
      metadata: {
        created,
        skipped: 0,
        failed,
        total: results.length,
      },
      scopeAdminId: null,
    });

    response.status(200).json({
      success: true,
      message: `Bulk admin account import finished. ${created} of ${results.length} rows created.`,
      data: {
        created,
        skipped: 0,
        failed,
        results,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getManagedAccounts(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;

    if (currentUser?.role !== "super_admin") {
      response.status(403).json({
        success: false,
        message: "Only super admin accounts can view all accounts.",
      });
      return;
    }

    const { data, error } = await supabase
      .from("users")
      .select(managedAccountSelect)
      .order("full_name", { ascending: true });

    if (error) {
      throw new Error(`Unable to retrieve accounts: ${error.message}`);
    }

    response.status(200).json({
      success: true,
      count: data?.length ?? 0,
      data: data ?? [],
    });
  } catch (error) {
    next(error);
  }
}

function getUnitUserContext(
  role: UnitUserRole,
): {
  role: string;
  reportingContext: string;
} {
  switch (role) {
    case "responsible_officer":
      return {
        role: "responsible_officer",
        reportingContext: "command_admin",
      };
    case "documenter":
    case "medical_personnel":
      return {
        role,
        reportingContext: "receiving_facility_ed",
      };
    case "sa_responder":
      return {
        role: "sa_responder",
        reportingContext: "transport",
      };
    case "minor_incident_documenter":
      return {
        role: "minor_incident_documenter",
        reportingContext: "transport",
      };
    case "field_responder":
      return {
        role: "field_responder",
        reportingContext: "scene",
      };
    case "responder":
    default:
      return {
        role: "responder",
        reportingContext: "scene",
      };
  }
}

export async function updateAdminAccount(
  request: Request<{ id: string }, unknown, UpdateAdminAccountRequest>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;
    const { id } = request.params;

    if (currentUser?.role !== "super_admin") {
      response.status(403).json({
        success: false,
        message: "Only super admin accounts can edit administrator accounts.",
      });
      return;
    }

    if (!currentUser.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const { data: existingUser, error: existingError } = await supabase
      .from("users")
      .select(userSelect)
      .eq("id", id)
      .maybeSingle();

    if (existingError) {
      throw new Error(`Unable to retrieve administrator account: ${existingError.message}`);
    }

    if (
      !existingUser ||
      !["administrator", "admin"].includes(String(existingUser.role || ""))
    ) {
      response.status(404).json({
        success: false,
        message: "Administrator account was not found.",
      });
      return;
    }

    const fullName = request.body.fullName?.trim();
    const email = request.body.email?.trim().toLowerCase();
    const requestedRole = request.body.role ?? existingUser.role;
    const role = requestedRole === "admin" ? "administrator" : requestedRole;

    if (role !== "administrator") {
      response.status(400).json({
        success: false,
        message: "Administrator accounts can only be saved as administrator.",
      });
      return;
    }

    if (request.body.password !== undefined && request.body.password.length < 6) {
      response.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });
      return;
    }

    if (email || request.body.password || fullName) {
      const { error: authError } = await supabaseAuth.auth.admin.updateUserById(
        id,
        {
          ...(email ? { email, email_confirm: true } : {}),
          ...(request.body.password ? { password: request.body.password } : {}),
          ...(fullName ? { user_metadata: { full_name: fullName } } : {}),
        },
      );

      if (authError) {
        throw new Error(`Unable to update Supabase Auth user: ${authError.message}`);
      }
    }

    const { data: updatedUser, error: updateError } = await supabase
      .from("users")
      .update({
        ...(fullName ? { full_name: fullName } : {}),
        ...(email ? { email } : {}),
        phone_number: request.body.phoneNumber?.trim() || null,
        role,
        reporting_context: "command_admin",
        office_organization:
          request.body.officeOrganization?.trim() || null,
        assigned_municipality:
          request.body.assignedMunicipality?.trim() || null,
        assigned_barangay: request.body.assignedBarangay?.trim() || null,
        ...(typeof request.body.isActive === "boolean"
          ? { is_active: request.body.isActive }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select(userSelect)
      .single();

    if (updateError || !updatedUser) {
      throw new Error(
        `Unable to update administrator account: ${
          updateError?.message ?? "No profile returned."
        }`,
      );
    }

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role,
      },
      action: "account.updated",
      entityType: "user",
      entityId: updatedUser.id,
      entityLabel: updatedUser.full_name ?? updatedUser.email,
      metadata: {
        accountRole: updatedUser.role,
        email: updatedUser.email,
        activeChanged:
          typeof request.body.isActive === "boolean" &&
          request.body.isActive !== existingUser.is_active,
        isActive: updatedUser.is_active,
      },
      scopeAdminId: updatedUser.id,
    });

    response.status(200).json({
      success: true,
      message: "Administrator account updated successfully.",
      data: updatedUser,
    });
  } catch (error) {
    next(error);
  }
}

export async function registerUnitUser(
  request: Request<
    Record<string, never>,
    unknown,
    RegisterUnitUserRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;

    if (!currentUser?.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    if (
      !["super_admin", "admin", "administrator", "encoder"].includes(
        currentUser.role ?? "",
      )
    ) {
      response.status(403).json({
        success: false,
        message: "Your account is not allowed to register unit users.",
      });
      return;
    }

    const fullName = request.body.fullName?.trim();
    const email = request.body.email?.trim().toLowerCase();
    const password = request.body.password;
    const requestedRole = request.body.role;
    const userCode = normalizeUserCode(request.body.userCode);

    if (!fullName || !email || !password || !requestedRole || !userCode) {
      response.status(400).json({
        success: false,
        message:
          "fullName, email, password, role, and userCode are required.",
      });
      return;
    }

    if (!isValidUserCode(userCode)) {
      response.status(400).json({
        success: false,
        message: "userCode must contain letters only.",
      });
      return;
    }

    if (!isUnitUserRole(requestedRole)) {
      response.status(400).json({
        success: false,
        message:
          "Admins can only assign FR, AMP, Minor Incident Documenter, or healthcare facility documenter roles.",
      });
      return;
    }

    if (
      requestedRole === "responsible_officer" &&
      !["super_admin", "admin", "administrator"].includes(currentUser.role ?? "")
    ) {
      response.status(403).json({
        success: false,
        message: "Only admin accounts can create Responsible Officer accounts.",
      });
      return;
    }

    if (password.length < 6) {
      response.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });
      return;
    }

    const { data: creator, error: creatorError } = await supabase
      .from("users")
      .select(
        "id, role, assigned_municipality, assigned_barangay, is_active",
      )
      .eq("id", currentUser.id)
      .single();

    if (creatorError || !creator) {
      response.status(404).json({
        success: false,
        message: "Creator account not found.",
      });
      return;
    }

    if (!creator.is_active) {
      response.status(403).json({
        success: false,
        message: "The creator account is inactive.",
      });
      return;
    }

    if (await isUserCodeTaken(currentUser.id, userCode)) {
      response.status(409).json({
        success: false,
        message: "That user code is already used in this admin unit.",
      });
      return;
    }

    const { role, reportingContext } =
      getUnitUserContext(requestedRole);
    const assignedMunicipality =
      request.body.assignedMunicipality?.trim() ||
      creator.assigned_municipality ||
      null;
    const assignedBarangay =
      request.body.assignedBarangay?.trim() ||
      creator.assigned_barangay ||
      null;

    const { data: authData, error: authError } =
      await supabaseAuth.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
        },
      });

    if (authError || !authData.user) {
      throw new Error(
        `Unable to create Supabase Auth user: ${
          authError?.message ?? "No user returned."
        }`,
      );
    }

    const { data: user, error: userError } = await supabase
      .from("users")
      .upsert(
        {
          id: authData.user.id,
          full_name: fullName,
          email,
          user_code: userCode,
          phone_number: request.body.phoneNumber?.trim() || null,
          role,
          reporting_context: reportingContext,
          assigned_municipality: assignedMunicipality,
          assigned_barangay: assignedBarangay,
          created_by: currentUser.id,
          is_active: true,
        },
        {
          onConflict: "id",
        },
      )
      .select(unitUserSelect)
      .single();

    if (userError || !user) {
      throw new Error(
        `Auth user was created, but profile creation failed: ${
          userError?.message ?? "No profile returned."
        }`,
      );
    }

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role ?? "admin",
      },
      action: "account.created",
      entityType: "user",
      entityId: user.id,
      entityLabel: user.full_name ?? email,
      metadata: {
        accountRole: user.role,
        email: user.email,
        source: "manual",
      },
    });

    response.status(201).json({
      success: true,
      message: "Unit user account created successfully.",
      data: user,
    });
  } catch (error) {
    next(error);
  }
}

export async function bulkRegisterUnitUsers(
  request: Request<
    Record<string, never>,
    unknown,
    BulkRegisterUnitUserRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;

    if (!currentUser?.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    if (
      !["super_admin", "admin", "administrator", "encoder"].includes(
        currentUser.role ?? "",
      )
    ) {
      response.status(403).json({
        success: false,
        message: "Your account is not allowed to register unit users.",
      });
      return;
    }

    const { data: creator, error: creatorError } = await supabase
      .from("users")
      .select(
        "id, role, assigned_municipality, assigned_barangay, is_active",
      )
      .eq("id", currentUser.id)
      .single();

    if (creatorError || !creator) {
      response.status(404).json({
        success: false,
        message: "Creator account not found.",
      });
      return;
    }

    if (!creator.is_active) {
      response.status(403).json({
        success: false,
        message: "The creator account is inactive.",
      });
      return;
    }

    const rows = Array.isArray(request.body.rows)
      ? request.body.rows.slice(0, 200)
      : [];
    const results = [];

    for (const [index, row] of rows.entries()) {
      const rowNumber = index + 2;

      try {
        const fullName = row.fullName?.trim();
        const email = row.email?.trim().toLowerCase();
        const password = row.password;
        const userCode = normalizeUserCode(row.userCode);
        // Keep the public CSV role name readable while storing the existing
        // canonical AMP role used by permissions and mobile workflows.
        const requestedRole =
          String(row.role) === "amp_responder" ? "sa_responder" : row.role;

        if (!fullName || !email || !password || !requestedRole || !userCode) {
          results.push(
            rowError(
              rowNumber,
              "fullName, email, password, role, and userCode are required.",
            ),
          );
          continue;
        }

        if (!isValidUserCode(userCode)) {
          results.push(rowError(rowNumber, "userCode must contain letters only."));
          continue;
        }

        if (await isUserCodeTaken(currentUser.id, userCode)) {
          results.push(
            rowError(rowNumber, "That user code is already used in this admin unit."),
          );
          continue;
        }

        if (!isUnitUserRole(requestedRole)) {
          results.push(
            rowError(
              rowNumber,
              "Admins can only assign FR, Advanced Medical Responder, or healthcare facility documenter roles.",
            ),
          );
          continue;
        }

        if (
          requestedRole === "responsible_officer" &&
          !["super_admin", "admin", "administrator"].includes(currentUser.role ?? "")
        ) {
          results.push(
            rowError(rowNumber, "Only admin accounts can create Responsible Officer accounts."),
          );
          continue;
        }

        if (password.length < 6) {
          results.push(
            rowError(rowNumber, "Password must be at least 6 characters."),
          );
          continue;
        }

        if (!row.phoneNumber?.trim()) {
          results.push(rowError(rowNumber, "phoneNumber is required."));
          continue;
        }

        if (!row.assignedMunicipality?.trim()) {
          results.push(
            rowError(rowNumber, "assignedMunicipality is required."),
          );
          continue;
        }

        if (!row.assignedBarangay?.trim()) {
          results.push(rowError(rowNumber, "assignedBarangay is required."));
          continue;
        }

        const { role, reportingContext } =
          getUnitUserContext(requestedRole);
        const assignedMunicipality = row.assignedMunicipality.trim();
        const assignedBarangay = row.assignedBarangay.trim();

        const { data: authData, error: authError } =
          await supabaseAuth.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: {
              full_name: fullName,
            },
          });

        if (authError || !authData.user) {
          results.push(
            rowError(
              rowNumber,
              `Unable to create auth user: ${
                authError?.message ?? "No user returned."
              }`,
            ),
          );
          continue;
        }

        const { data: user, error: userError } = await supabase
          .from("users")
          .upsert(
            {
              id: authData.user.id,
              full_name: fullName,
              email,
              user_code: userCode,
              phone_number: row.phoneNumber?.trim() || null,
              role,
              reporting_context: reportingContext,
              assigned_municipality: assignedMunicipality,
              assigned_barangay: assignedBarangay,
              created_by: currentUser.id,
              is_active: true,
            },
            {
              onConflict: "id",
            },
          )
          .select(unitUserSelect)
          .single();

        if (userError || !user) {
          results.push(
            rowError(
              rowNumber,
              `Profile creation failed: ${
                userError?.message ?? "No profile returned."
              }`,
            ),
          );
          continue;
        }

        results.push({
          rowNumber,
          success: true,
          message: "Unit user created.",
          data: user,
        });
      } catch (error) {
        results.push(
          rowError(
            rowNumber,
            error instanceof Error ? error.message : "Unable to create row.",
          ),
        );
      }
    }

    const created = results.filter((result) => result.success).length;
    const failed = results.length - created;

    await recordBulkImportAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role ?? "admin",
      },
      action: "bulk_import.unit_accounts",
      entityType: "user",
      entityId: currentUser.id,
      entityLabel: "Bulk unit account import",
      metadata: {
        created,
        skipped: 0,
        failed,
        total: results.length,
      },
    });

    response.status(200).json({
      success: true,
      message: `Bulk unit account import finished. ${created} of ${results.length} rows created.`,
      data: {
        created,
        skipped: 0,
        failed,
        results,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getUnitUsers(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;

    if (!currentUser?.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const { data, error } = await supabase
      .from("users")
      .select(unitUserSelect)
      .in("role", unitUserRoles)
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Unable to retrieve unit users: ${error.message}`);
    }

    let unitUsers = data ?? [];

    if (currentUser.role !== "super_admin") {
      unitUsers = unitUsers.filter(
        (user) => user.created_by === currentUser.id,
      );
    }

    response.status(200).json({
      success: true,
      count: unitUsers.length,
      data: unitUsers,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateCurrentUser(
  request: Request<
    Record<string, never>,
    unknown,
    UpdateCurrentUserRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { id?: string };
    }).user;

    if (!currentUser?.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const fullName = request.body.fullName?.trim();
    const email = request.body.email?.trim().toLowerCase();
    const password = request.body.password;

    if (password !== undefined && password.length > 0 && password.length < 6) {
      response.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });
      return;
    }

    if (email || password || fullName) {
      const { error: authError } =
        await supabaseAuth.auth.admin.updateUserById(
          currentUser.id,
          {
            ...(email ? { email, email_confirm: true } : {}),
            ...(password ? { password } : {}),
            ...(fullName ? { user_metadata: { full_name: fullName } } : {}),
          },
        );

      if (authError) {
        throw new Error(
          `Unable to update Supabase Auth user: ${authError.message}`,
        );
      }
    }

    const { data: updatedUser, error: updateError } = await supabase
      .from("users")
      .update({
        ...(fullName ? { full_name: fullName } : {}),
        ...(email ? { email } : {}),
        phone_number: request.body.phoneNumber?.trim() || null,
        assigned_municipality:
          request.body.assignedMunicipality?.trim() || null,
        assigned_barangay: request.body.assignedBarangay?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", currentUser.id)
      .select(userSelect)
      .single();

    if (updateError || !updatedUser) {
      throw new Error(
        `Unable to update profile: ${
          updateError?.message ?? "No profile returned."
        }`,
      );
    }

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: updatedUser.role,
      },
      action: "account.updated",
      entityType: "user",
      entityId: updatedUser.id,
      entityLabel: updatedUser.full_name ?? updatedUser.email,
      metadata: {
        emailChanged: Boolean(email),
        passwordChanged: Boolean(password),
        selfService: true,
      },
    });

    response.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      data: updatedUser,
    });
  } catch (error) {
    next(error);
  }
}

async function getAdminOperationalScope(userId: string): Promise<{
  incidentIds: string[];
  casualtyIncidentIds: string[];
  casualtyIds: string[];
}> {
  const { data: unitUsers, error: unitUsersError } = await supabase
    .from("users")
    .select("id")
    .eq("created_by", userId);

  if (unitUsersError) {
    throw new Error(
      `Unable to retrieve admin-created accounts: ${unitUsersError.message}`,
    );
  }

  const encoderIds = [
    userId,
    ...((unitUsers ?? [])
      .map((account) => account.id)
      .filter(
        (id): id is string =>
          typeof id === "string" && id.trim().length > 0,
      )),
  ];

  const { data: incidents, error: incidentsError } = await supabase
    .from("incidents")
    .select("id")
    .eq("created_by", userId);

  if (incidentsError) {
    throw new Error(
      `Unable to retrieve admin incidents: ${incidentsError.message}`,
    );
  }

  const incidentIds = (incidents ?? [])
    .map((incident) => incident.id)
    .filter(
      (id): id is string =>
        typeof id === "string" && id.trim().length > 0,
    );

  const casualtyRowsById = new Map<
    string,
    { id: string; casualty_id: string | null }
  >();

  if (encoderIds.length > 0) {
    const { data, error } = await supabase
      .from("casualty_incidents")
      .select("id, casualty_id")
      .in("encoded_by", encoderIds);

    if (error) {
      throw new Error(
        `Unable to retrieve admin casualty records: ${error.message}`,
      );
    }

    for (const row of data ?? []) {
      casualtyRowsById.set(row.id, row);
    }
  }

  if (incidentIds.length > 0) {
    const { data, error } = await supabase
      .from("casualty_incidents")
      .select("id, casualty_id")
      .in("incident_id", incidentIds);

    if (error) {
      throw new Error(
        `Unable to retrieve incident casualty records: ${error.message}`,
      );
    }

    for (const row of data ?? []) {
      casualtyRowsById.set(row.id, row);
    }
  }

  const casualtyIncidentIds = Array.from(casualtyRowsById.keys());
  const casualtyIds = [
    ...new Set(
      Array.from(casualtyRowsById.values())
        .map((row) => row.casualty_id)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.trim().length > 0,
        ),
    ),
  ];

  return {
    incidentIds,
    casualtyIncidentIds,
    casualtyIds,
  };
}

async function getSystemOperationalScope(): Promise<{
  incidentIds: string[];
  casualtyIncidentIds: string[];
  casualtyIds: string[];
}> {
  const [incidentsResult, casualtiesResult] =
    await Promise.all([
      supabase.from("incidents").select("id"),
      supabase
        .from("casualty_incidents")
        .select("id, casualty_id"),
    ]);

  if (incidentsResult.error) {
    throw new Error(
      `Unable to retrieve incidents: ${incidentsResult.error.message}`,
    );
  }

  if (casualtiesResult.error) {
    throw new Error(
      `Unable to retrieve casualty records: ${casualtiesResult.error.message}`,
    );
  }

  return {
    incidentIds: (incidentsResult.data ?? [])
      .map((incident) => incident.id)
      .filter(
        (id): id is string =>
          typeof id === "string" && id.trim().length > 0,
      ),
    casualtyIncidentIds: (casualtiesResult.data ?? [])
      .map((record) => record.id)
      .filter(
        (id): id is string =>
          typeof id === "string" && id.trim().length > 0,
      ),
    casualtyIds: [
      ...new Set(
        (casualtiesResult.data ?? [])
          .map((record) => record.casualty_id)
          .filter(
            (id): id is string =>
              typeof id === "string" && id.trim().length > 0,
          ),
      ),
    ],
  };
}

async function getIncidentOperationalScope(
  adminId: string,
  incidentIds: string[],
): Promise<OperationalScope> {
  const uniqueIncidentIds = [...new Set(incidentIds)];
  const { data: incidents, error: incidentsError } = await supabase
    .from("incidents")
    .select("id")
    .in("id", uniqueIncidentIds)
    .eq("created_by", adminId);

  if (incidentsError) {
    throw new Error(
      `Unable to retrieve selected incidents: ${incidentsError.message}`,
    );
  }

  const ownedIncidentIds = (incidents ?? [])
    .map((incident) => incident.id)
    .filter(
      (id): id is string =>
        typeof id === "string" && id.trim().length > 0,
    );

  if (ownedIncidentIds.length !== uniqueIncidentIds.length) {
    throw new Error(
      "One or more selected incidents are outside your admin scope.",
    );
  }

  const { data: casualtyRows, error: casualtyError } = await supabase
    .from("casualty_incidents")
    .select("id, casualty_id")
    .in("incident_id", ownedIncidentIds);

  if (casualtyError) {
    throw new Error(
      `Unable to retrieve selected incident records: ${casualtyError.message}`,
    );
  }

  return {
    incidentIds: ownedIncidentIds,
    casualtyIncidentIds: (casualtyRows ?? [])
      .map((row) => row.id)
      .filter(
        (id): id is string =>
          typeof id === "string" && id.trim().length > 0,
      ),
    casualtyIds: [
      ...new Set(
        (casualtyRows ?? [])
          .map((row) => row.casualty_id)
          .filter(
            (id): id is string =>
              typeof id === "string" && id.trim().length > 0,
          ),
      ),
    ],
  };
}

async function getOpenIncidentRows(
  incidentIds: string[],
): Promise<
  Array<{
    id: string;
    incident_name: string | null;
    status: string | null;
  }>
> {
  const uniqueIncidentIds = [...new Set(incidentIds)];
  if (uniqueIncidentIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from("incidents")
    .select("id, incident_name, status")
    .in("id", uniqueIncidentIds);

  if (error) {
    throw new Error(`Unable to verify incident status: ${error.message}`);
  }

  return (data ?? [])
    .filter(
      (row) =>
        typeof row.id === "string" &&
        String(row.status ?? "").toLowerCase() !== "closed",
    )
    .map((row) => ({
      id: row.id as string,
      incident_name:
        typeof row.incident_name === "string" ? row.incident_name : null,
      status: typeof row.status === "string" ? row.status : null,
    }));
}

async function getAccountDisplayName(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from("users")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();

  if (error || !data) {
    throw new Error(
      `Unable to retrieve backup account details: ${
        error?.message ?? "Account not found."
      }`,
    );
  }

  return data.full_name?.trim() || data.email?.trim() || userId;
}

function sanitizeBackupFilePart(value: string): string {
  return (
    value
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "unknown"
  );
}

async function resolveOperationalScope(
  currentUser: { id?: string; role?: string },
  selection: OperationalScopeSelection,
): Promise<{
  scope: OperationalScope;
  scopeType: "incident" | "admin";
  ownerId: string;
  userIds: string[];
}> {
  if (!currentUser.id || !currentUser.role) {
    throw new Error("Authentication token is required.");
  }

  if (currentUser.role === "super_admin") {
    const targetAdminId = selection.adminId?.trim();
    if (!targetAdminId) {
      throw new Error("Select an admin account before continuing.");
    }

    const { data: targetAdmin, error: targetAdminError } = await supabase
      .from("users")
      .select("id, role")
      .eq("id", targetAdminId)
      .maybeSingle();

    if (targetAdminError) {
      throw new Error(
        `Unable to retrieve selected admin account: ${targetAdminError.message}`,
      );
    }

    if (
      !targetAdmin ||
      !["admin", "administrator"].includes(targetAdmin.role)
    ) {
      throw new Error("The selected account is not an admin account.");
    }

    return {
      scope: await getAdminOperationalScope(targetAdminId),
      scopeType: "admin",
      ownerId: targetAdminId,
      userIds: await getScopedUserIds(targetAdminId, false),
    };
  }

  const selectedIncidentIds = [
    ...new Set(
      (selection.incidentIds ?? []).filter(
        (id): id is string =>
          typeof id === "string" && id.trim().length > 0,
      ),
    ),
  ];

  if (selectedIncidentIds.length === 0) {
    throw new Error("Select at least one incident before continuing.");
  }

  return {
    scope: await getIncidentOperationalScope(
      currentUser.id,
      selectedIncidentIds,
    ),
    scopeType: "incident",
    ownerId: currentUser.id,
    userIds: [],
  };
}

async function deleteByColumn(
  tableName: string,
  columnName: string,
  ids: string[],
): Promise<number> {
  if (ids.length === 0) {
    return 0;
  }

  const { error, count } = await supabase
    .from(tableName)
    .delete({ count: "exact" })
    .in(columnName, ids);

  if (error) {
    throw new Error(
      `Unable to clear ${tableName}: ${error.message}`,
    );
  }

  return count ?? 0;
}

async function countByColumn(
  tableName: string,
  columnName: string,
  ids: string[],
): Promise<number> {
  if (ids.length === 0) {
    return 0;
  }

  const { error, count } = await supabase
    .from(tableName)
    .select("id", { count: "exact", head: true })
    .in(columnName, ids);

  if (error) {
    throw new Error(
      `Unable to count ${tableName}: ${error.message}`,
    );
  }

  return count ?? 0;
}

const casualtyChildTables = [
  "attachments",
  "casualty_triage_assessments",
  "casualty_transport_records",
  "casualty_treatments",
  "facility_encounters",
  "casualty_outcomes",
  "casualty_status_history",
  "casualty_verification_history",
];

const incidentChildTables = [
  "sitreps",
  "responder_safety_responses",
  "responder_safety_reports",
  "medical_coordination_assessments",
  "continuity_of_care_assessments",
  "facility_resource_snapshots",
  "dmmp_staff_call_downs",
  "incident_response_timelines",
  "evacuation_centers",
];

async function countOperationalData(scope: {
  incidentIds: string[];
  casualtyIncidentIds: string[];
  casualtyIds: string[];
}, userIds: string[] = []): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};

  for (const tableName of casualtyChildTables) {
    counts[tableName] = await countByColumn(
      tableName,
      "casualty_incident_id",
      scope.casualtyIncidentIds,
    );
  }

  counts.attachment_files = counts.attachments ?? 0;

  counts.casualty_notifications = await countByColumn(
    "notifications",
    "related_entity_id",
    scope.casualtyIncidentIds,
  );

  counts.casualty_incidents = scope.casualtyIncidentIds.length;
  counts.casualties = scope.casualtyIds.length;

  for (const tableName of incidentChildTables) {
    counts[tableName] = await countByColumn(
      tableName,
      "incident_id",
      scope.incidentIds,
    );
  }

  counts.incident_notifications = await countByColumn(
    "notifications",
    "related_entity_id",
    scope.incidentIds,
  );

  counts.call_down_staff = await countByColumn(
    "call_down_staff",
    "created_by",
    userIds,
  );
  counts.form_drafts = await countByColumn(
    "form_drafts",
    "owner_id",
    userIds,
  );
  counts.healthcare_facilities = await countByColumn(
    "healthcare_facilities",
    "created_by",
    userIds,
  );
  counts.user_notifications = await countByColumn(
    "notifications",
    "user_id",
    userIds,
  );

  counts.incidents = scope.incidentIds.length;

  return counts;
}

async function clearOperationalData(scope: {
  incidentIds: string[];
  casualtyIncidentIds: string[];
  casualtyIds: string[];
}, userIds: string[] = []): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};

  const attachmentPaths =
    scope.casualtyIncidentIds.length > 0
      ? await supabase
          .from("attachments")
          .select("storage_path")
          .in("casualty_incident_id", scope.casualtyIncidentIds)
      : { data: [], error: null };

  if (attachmentPaths.error) {
    throw new Error(
      `Unable to retrieve attachment storage paths: ${attachmentPaths.error.message}`,
    );
  }

  const paths = (attachmentPaths.data ?? [])
    .map((attachment) => attachment.storage_path)
    .filter(
      (path): path is string =>
        typeof path === "string" && path.trim().length > 0,
    );

  if (paths.length > 0) {
    const { error } = await supabase.storage
      .from(process.env.SUPABASE_ATTACHMENTS_BUCKET ?? "attachments")
      .remove(paths);

    if (error) {
      throw new Error(
        `Unable to remove attachment files: ${error.message}`,
      );
    }
  }

  counts.attachment_files = paths.length;

  for (const tableName of casualtyChildTables) {
    counts[tableName] = await deleteByColumn(
      tableName,
      "casualty_incident_id",
      scope.casualtyIncidentIds,
    );
  }

  counts.casualty_notifications = await deleteByColumn(
    "notifications",
    "related_entity_id",
    scope.casualtyIncidentIds,
  );

  counts.casualty_incidents = await deleteByColumn(
    "casualty_incidents",
    "id",
    scope.casualtyIncidentIds,
  );

  counts.casualties = await deleteByColumn(
    "casualties",
    "id",
    scope.casualtyIds,
  );

  for (const tableName of incidentChildTables) {
    counts[tableName] = await deleteByColumn(
      tableName,
      "incident_id",
      scope.incidentIds,
    );
  }

  counts.incident_notifications = await deleteByColumn(
    "notifications",
    "related_entity_id",
    scope.incidentIds,
  );

  counts.call_down_staff = await deleteByColumn(
    "call_down_staff",
    "created_by",
    userIds,
  );
  counts.form_drafts = await deleteByColumn(
    "form_drafts",
    "owner_id",
    userIds,
  );
  counts.healthcare_facilities = await deleteByColumn(
    "healthcare_facilities",
    "created_by",
    userIds,
  );
  counts.user_notifications = await deleteByColumn(
    "notifications",
    "user_id",
    userIds,
  );

  counts.incidents = await deleteByColumn(
    "incidents",
    "id",
    scope.incidentIds,
  );

  return counts;
}

type OperationalScope = {
  incidentIds: string[];
  casualtyIncidentIds: string[];
  casualtyIds: string[];
};

async function getRowsByColumn(
  tableName: string,
  columnName: string,
  ids: string[],
): Promise<Record<string, unknown>[]> {
  if (ids.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from(tableName)
    .select("*")
    .in(columnName, ids);

  if (error) {
    throw new Error(
      `Unable to back up ${tableName}: ${error.message}`,
    );
  }

  return (data ?? []) as Record<string, unknown>[];
}

function mergeRowsById(
  ...rowGroups: Record<string, unknown>[][]
): Record<string, unknown>[] {
  const rowsById = new Map<string, Record<string, unknown>>();

  for (const rows of rowGroups) {
    for (const row of rows) {
      const id = typeof row.id === "string" ? row.id : null;
      if (id) {
        rowsById.set(id, row);
      }
    }
  }

  return Array.from(rowsById.values());
}

async function getScopedUserIds(
  currentUserId: string,
  isSystemScope: boolean,
): Promise<string[]> {
  if (isSystemScope) {
    const { data, error } = await supabase
      .from("users")
      .select("id");

    if (error) {
      throw new Error(
        `Unable to retrieve system users: ${error.message}`,
      );
    }

    return (data ?? [])
      .map((row) => row.id)
      .filter(
        (id): id is string =>
          typeof id === "string" && id.trim().length > 0,
      );
  }

  const { data, error } = await supabase
    .from("users")
    .select("id")
    .or(`id.eq.${currentUserId},created_by.eq.${currentUserId}`);

  if (error) {
    throw new Error(
      `Unable to retrieve admin users: ${error.message}`,
    );
  }

  return (data ?? [])
    .map((row) => row.id)
    .filter(
      (id): id is string =>
        typeof id === "string" && id.trim().length > 0,
    );
}

async function buildOperationalBackup(
  scope: OperationalScope,
  scopeType: "incident" | "admin",
  ownerId: string | null,
  incidentIds: string[],
  includeAdminOwnedData = false,
  adminAccountName = "admin",
): Promise<OperationalBackup> {
  const userIds = includeAdminOwnedData && scopeType === "admin" && ownerId
    ? await getScopedUserIds(ownerId, false)
    : [];
  const datasets: Record<string, unknown[]> = {};

  datasets.incidents = await getRowsByColumn(
    "incidents",
    "id",
    scope.incidentIds,
  );
  datasets.casualties = await getRowsByColumn(
    "casualties",
    "id",
    scope.casualtyIds,
  );
  datasets.casualty_incidents = await getRowsByColumn(
    "casualty_incidents",
    "id",
    scope.casualtyIncidentIds,
  );
  datasets.evacuation_centers = await getRowsByColumn(
    "evacuation_centers",
    "incident_id",
    scope.incidentIds,
  );

  const casualtyIncidentRows = datasets.casualty_incidents as Record<
    string,
    unknown
  >[];
  const facilityIds = [
    ...new Set(
      casualtyIncidentRows
        .map((row) => row.healthcare_facility_id)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.trim().length > 0,
        ),
    ),
  ];
  const facilitiesById = await getRowsByColumn(
    "healthcare_facilities",
    "id",
    facilityIds,
  );
  const facilitiesByOwner = await getRowsByColumn(
    "healthcare_facilities",
    "created_by",
    userIds,
  );
  datasets.healthcare_facilities = mergeRowsById(
    facilitiesById,
    facilitiesByOwner,
  );

  for (const tableName of backupCasualtyTables) {
    datasets[tableName] = await getRowsByColumn(
      tableName,
      "casualty_incident_id",
      scope.casualtyIncidentIds,
    );
  }

  for (const tableName of backupIncidentTables) {
    datasets[tableName] = await getRowsByColumn(
      tableName,
      "incident_id",
      scope.incidentIds,
    );
  }

  datasets.attachments = await getRowsByColumn(
    "attachments",
    "casualty_incident_id",
    scope.casualtyIncidentIds,
  );
  datasets.call_down_staff = await getRowsByColumn(
    "call_down_staff",
    "created_by",
    userIds,
  );
  datasets.form_drafts = await getRowsByColumn(
    "form_drafts",
    "owner_id",
    userIds,
  );

  const notificationsByIncident = await getRowsByColumn(
    "notifications",
    "related_entity_id",
    [...scope.incidentIds, ...scope.casualtyIncidentIds],
  );
  const notificationsByUser = await getRowsByColumn(
    "notifications",
    "user_id",
    userIds,
  );
  datasets.notifications = mergeRowsById(
    notificationsByIncident,
    notificationsByUser,
  );
  datasets.audit_logs =
    scopeType === "incident" || !includeAdminOwnedData
      ? await getRowsByColumn("audit_logs", "entity_id", [
          ...scope.incidentIds,
          ...scope.casualtyIncidentIds,
          ...scope.casualtyIds,
        ])
      : mergeRowsById(
          await getRowsByColumn(
            "audit_logs",
            "scope_admin_id",
            ownerId ? [ownerId] : [],
          ),
          await getRowsByColumn("audit_logs", "actor_id", userIds),
        );

  const attachmentRows = datasets.attachments as Record<
    string,
    unknown
  >[];
  const attachmentFiles = await Promise.all(
    attachmentRows.map(async (row) => {
      const storagePath = row.storage_path;
      if (typeof storagePath !== "string" || !storagePath.trim()) {
        return {
          row,
          dataBase64: "",
        };
      }

      const { data, error } = await supabase.storage
        .from(process.env.SUPABASE_ATTACHMENTS_BUCKET ?? "attachments")
        .download(storagePath);

      if (error || !data) {
        throw new Error(
          `Unable to back up attachment ${storagePath}: ${
            error?.message ?? "File was not found."
          }`,
        );
      }

      return {
        row,
        dataBase64: Buffer.from(await data.arrayBuffer()).toString("base64"),
      };
    }),
  );

  const createdAt = new Date().toISOString();
  const incidentRows = datasets.incidents as Record<string, unknown>[];
  const incidentName =
    typeof incidentRows[0]?.incident_name === "string"
      ? incidentRows[0].incident_name
      : incidentIds[0] ?? "incident";

  return {
    format: "SCRIBER_OPERATIONAL_BACKUP",
    version: 1,
    createdAt,
    fileName: `SCRIBER-${sanitizeBackupFilePart(adminAccountName)}-${sanitizeBackupFilePart(incidentName)}-${createdAt.slice(0, 10).replace(/-/g, "")}.json`,
    scope: {
      type: scopeType,
      ownerId,
      incidentIds,
      includeAdminOwnedData,
    },
    datasets,
    attachments: attachmentFiles,
  };
}

async function insertBackupRows(
  tableName: string,
  rows: unknown[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  let inserted = 0;
  for (let index = 0; index < rows.length; index += 250) {
    const chunk = rows.slice(index, index + 250);
    const { error } = await supabase
      .from(tableName)
      .upsert(chunk, { onConflict: "id" });

    if (error) {
      throw new Error(
        `Unable to restore ${tableName}: ${error.message}`,
      );
    }

    inserted += chunk.length;
  }

  return inserted;
}

async function restoreOperationalBackup(
  backup: OperationalBackup,
): Promise<Record<string, number>> {
  const datasets = backup.datasets ?? {};
  const counts: Record<string, number> = {};
  const restoreOrder = [
    "healthcare_facilities",
    "incidents",
    "evacuation_centers",
    "casualties",
    "casualty_incidents",
    ...backupCasualtyTables,
    ...backupIncidentTables,
    "call_down_staff",
    "form_drafts",
    "notifications",
    "audit_logs",
  ];

  for (const tableName of restoreOrder) {
    counts[tableName] = await insertBackupRows(
      tableName,
      datasets[tableName] ?? [],
    );
  }

  const attachments = backup.attachments ?? [];
  const bucket = process.env.SUPABASE_ATTACHMENTS_BUCKET ?? "attachments";

  for (const attachment of attachments) {
    const storagePath = attachment.row.storage_path;
    if (
      typeof storagePath === "string" &&
      storagePath.trim() &&
      attachment.dataBase64
    ) {
      const { error } = await supabase.storage
        .from(bucket)
        .upload(storagePath, Buffer.from(attachment.dataBase64, "base64"), {
          contentType:
            typeof attachment.row.mime_type === "string"
              ? attachment.row.mime_type
              : "application/octet-stream",
          upsert: true,
        });

      if (error) {
        throw new Error(
          `Unable to restore attachment ${storagePath}: ${error.message}`,
        );
      }
    }
  }

  counts.attachments = await insertBackupRows(
    "attachments",
    datasets.attachments ?? [],
  );

  return counts;
}

function isValidOperationalBackup(
  backup: OperationalBackup | undefined,
): backup is OperationalBackup {
  return Boolean(
    backup &&
      backup.format === "SCRIBER_OPERATIONAL_BACKUP" &&
      backup.version === 1 &&
      backup.scope &&
      (backup.scope.type === "incident" || backup.scope.type === "admin") &&
      Array.isArray(backup.scope.incidentIds) &&
      backup.datasets &&
      backup.attachments,
  );
}

export async function resetOperationalData(
  request: Request<
    Record<string, never>,
    unknown,
    ResetOperationalDataRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { id?: string; role?: string; email?: string };
    }).user;

    if (!currentUser?.id || !currentUser.role || !currentUser.email) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    if (request.body.confirmation !== operationalResetConfirmation) {
      response.status(400).json({
        success: false,
        message: `Type ${operationalResetConfirmation} to confirm reset.`,
      });
      return;
    }

    if (!request.body.currentPassword) {
      response.status(400).json({
        success: false,
        message: "Current password is required to reset records.",
      });
      return;
    }

    const { error: passwordError } =
      await supabaseAuth.auth.signInWithPassword({
        email: currentUser.email,
        password: request.body.currentPassword,
      });

    if (passwordError) {
      response.status(403).json({
        success: false,
        message: "Current password is incorrect.",
      });
      return;
    }

    const isSuperAdmin = currentUser.role === "super_admin";
    const resolved = await resolveOperationalScope(currentUser, {
      incidentIds: request.body.incidentIds,
      adminId: request.body.adminId,
    });
    const openIncidents = await getOpenIncidentRows(
      resolved.scope.incidentIds,
    );
    if (openIncidents.length > 0) {
      response.status(409).json({
        success: false,
        message:
          "All selected incidents must be closed before records can be reset.",
        data: { openIncidents },
      });
      return;
    }
    const counts = await clearOperationalData(
      resolved.scope,
      resolved.userIds,
    );

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role,
      },
      action: "operational_data.reset",
      entityType: resolved.scopeType === "admin" ? "admin" : "incident",
      entityId:
        resolved.scopeType === "admin"
          ? resolved.ownerId
          : resolved.scope.incidentIds[0] ?? resolved.ownerId,
      entityLabel: isSuperAdmin
        ? "Admin operational data"
        : "Incident operational data",
      metadata: {
        scope: resolved.scopeType,
        ownerId: resolved.ownerId,
        incidentIds: resolved.scope.incidentIds,
        counts,
      },
      scopeAdminId: resolved.ownerId,
    });

    response.status(200).json({
      success: true,
      message: isSuperAdmin
        ? "The selected admin operational records and incidents were reset. Accounts were kept."
        : "The selected incident operational records were reset. Accounts were kept.",
      data: {
        scope: resolved.scopeType,
        ownerId: resolved.ownerId,
        incidentIds: resolved.scope.incidentIds,
        counts,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function previewOperationalDataReset(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { id?: string; role?: string };
    }).user;

    if (!currentUser?.id || !currentUser.role) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const isSuperAdmin = currentUser.role === "super_admin";
    const resolved = await resolveOperationalScope(currentUser, {
      incidentIds:
        typeof request.query.incidentIds === "string"
          ? request.query.incidentIds.split(",")
          : [],
      adminId:
        typeof request.query.adminId === "string"
          ? request.query.adminId
          : undefined,
    });
    const openIncidents = await getOpenIncidentRows(
      resolved.scope.incidentIds,
    );
    if (openIncidents.length > 0) {
      response.status(409).json({
        success: false,
        message:
          "All selected incidents must be closed before records can be reset.",
        data: { openIncidents },
      });
      return;
    }
    const counts = await countOperationalData(
      resolved.scope,
      resolved.userIds,
    );

    response.status(200).json({
      success: true,
      message: "Reset preview generated.",
      data: {
        scope: resolved.scopeType,
        ownerId: resolved.ownerId,
        incidentIds: resolved.scope.incidentIds,
        accountsKept: true,
        attachmentFilesIncluded: true,
        counts,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function backupOperationalData(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { id?: string; role?: string };
    }).user;

    if (!currentUser?.id || !currentUser.role) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const resolved = await resolveOperationalScope(currentUser, {
      incidentIds:
        typeof request.query.incidentIds === "string"
          ? request.query.incidentIds.split(",")
          : [],
      adminId:
        typeof request.query.adminId === "string"
          ? request.query.adminId
          : undefined,
    });
    if (resolved.scope.incidentIds.length === 0) {
      response.status(409).json({
        success: false,
        message: "The selected admin account has no incidents to back up.",
      });
      return;
    }

    const openIncidents = await getOpenIncidentRows(
      resolved.scope.incidentIds,
    );
    if (openIncidents.length > 0) {
      response.status(409).json({
        success: false,
        message:
          "All selected incidents must be closed before a backup can be created.",
        data: { openIncidents },
      });
      return;
    }

    const adminAccountName = await getAccountDisplayName(resolved.ownerId);
    const backups = await Promise.all(
      resolved.scope.incidentIds.map(async (incidentId) => {
        const incidentScope = await getIncidentOperationalScope(
          resolved.ownerId,
          [incidentId],
        );
        return buildOperationalBackup(
          incidentScope,
          resolved.scopeType,
          resolved.ownerId,
          [incidentId],
          false,
          adminAccountName,
        );
      }),
    );

    for (const backup of backups) {
      await recordAuditLog({
        actor: {
          id: currentUser.id,
          role: currentUser.role,
        },
        action: "operational_data.backup_created",
        entityType: "incident",
        entityId: backup.scope.incidentIds[0] ?? resolved.ownerId,
        entityLabel: "Incident operational backup",
        metadata: {
          scope: resolved.scopeType,
          ownerId: resolved.ownerId,
          incidentIds: backup.scope.incidentIds,
          fileName: backup.fileName,
          datasetCounts: Object.fromEntries(
            Object.entries(backup.datasets).map(([tableName, rows]) => [
              tableName,
              rows.length,
            ]),
          ),
          attachmentFiles: backup.attachments.length,
        },
        scopeAdminId: resolved.ownerId,
      });
    }

    response.status(200).json({
      success: true,
      message: `${backups.length} incident backup file${
        backups.length === 1 ? "" : "s"
      } created successfully.`,
      data: backups,
    });
  } catch (error) {
    next(error);
  }
}

export async function restoreOperationalData(
  request: Request<
    Record<string, never>,
    unknown,
    OperationalBackupRequest
  >,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { id?: string; role?: string; email?: string };
    }).user;
    const backup = request.body.backup;

    if (
      !currentUser?.id ||
      !currentUser.role ||
      !currentUser.email
    ) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    if (request.body.confirmation !== operationalRestoreConfirmation) {
      response.status(400).json({
        success: false,
        message: `Type ${operationalRestoreConfirmation} to confirm restore.`,
      });
      return;
    }

    if (!request.body.currentPassword) {
      response.status(400).json({
        success: false,
        message: "Current password is required to restore records.",
      });
      return;
    }

    if (!isValidOperationalBackup(backup)) {
      response.status(400).json({
        success: false,
        message: "The selected file is not a valid SCRIBER operational backup.",
      });
      return;
    }

    const isSuperAdmin = currentUser.role === "super_admin";

    if (
      (isSuperAdmin &&
        (backup.scope.type !== "admin" || !backup.scope.ownerId)) ||
      (!isSuperAdmin &&
        (backup.scope.type !== "incident" ||
          backup.scope.ownerId !== currentUser.id))
    ) {
      response.status(403).json({
        success: false,
        message: isSuperAdmin
          ? "Super Admin restore requires an admin-scoped backup."
          : "This backup does not belong to your selected incident scope.",
      });
      return;
    }

    const backupCasualtyIncidentRows =
      (backup.datasets.casualty_incidents ?? []) as Record<
        string,
        unknown
      >[];
    const backupScope: OperationalScope = {
      incidentIds: backup.scope.incidentIds,
      casualtyIncidentIds: backupCasualtyIncidentRows
        .map((row) => row.id)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.trim().length > 0,
        ),
      casualtyIds: backupCasualtyIncidentRows
        .map((row) => row.casualty_id)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.trim().length > 0,
        ),
    };
    const restoreOwnerId = backup.scope.ownerId;
    const restoreUserIds =
      backup.scope.type === "admin" &&
      restoreOwnerId &&
      backup.scope.includeAdminOwnedData !== false
        ? await getScopedUserIds(restoreOwnerId, false)
        : [];
    const resolved = {
      scope: backupScope,
      scopeType: backup.scope.type,
      ownerId: restoreOwnerId ?? currentUser.id,
      userIds: restoreUserIds,
    } as const;

    if (backup.scope.type === "admin" && restoreOwnerId) {
      const { data: targetAdmin, error: targetAdminError } =
        await supabase
          .from("users")
          .select("id, role")
          .eq("id", restoreOwnerId)
          .maybeSingle();

      if (
        targetAdminError ||
        !targetAdmin ||
        !["admin", "administrator"].includes(targetAdmin.role)
      ) {
        response.status(409).json({
          success: false,
          message:
            "The admin account associated with this backup is no longer available.",
        });
        return;
      }
    }

    const { error: passwordError } =
      await supabaseAuth.auth.signInWithPassword({
        email: currentUser.email,
        password: request.body.currentPassword,
      });

    if (passwordError) {
      response.status(403).json({
        success: false,
        message: "Current password is incorrect.",
      });
      return;
    }

    const currentCounts = await countOperationalData(
      resolved.scope,
      resolved.userIds,
    );
    const currentRecordCount = Object.values(currentCounts).reduce(
      (total, count) => total + count,
      0,
    );

    let replacedCounts: Record<string, number> = {};
    if (currentRecordCount > 0) {
      replacedCounts = await clearOperationalData(
        resolved.scope,
        resolved.userIds,
      );
    }

    const counts = await restoreOperationalBackup(backup);

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role,
      },
      action: "operational_data.restored",
      entityType: resolved.scopeType === "admin" ? "admin" : "incident",
      entityId:
        resolved.scopeType === "admin"
          ? resolved.ownerId
          : resolved.scope.incidentIds[0] ?? resolved.ownerId,
      entityLabel:
        resolved.scopeType === "admin"
          ? "Admin operational backup restored"
          : "Incident operational backup restored",
      metadata: {
        scope: resolved.scopeType,
        ownerId: resolved.ownerId,
        incidentIds: resolved.scope.incidentIds,
        replacedCounts,
        counts,
        backupCreatedAt: backup.createdAt,
      },
      scopeAdminId: resolved.ownerId,
    });

    response.status(200).json({
      success: true,
      message:
        resolved.scopeType === "admin"
          ? "Admin operational backup restored successfully."
          : "Incident operational backup restored successfully.",
      data: {
        scope: resolved.scopeType,
        ownerId: resolved.ownerId,
        incidentIds: resolved.scope.incidentIds,
        replacedCounts,
        counts,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function updateUnitUser(
  request: Request<{ id: string }, unknown, UpdateUnitUserRequest>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;
    const { id } = request.params;

    if (!currentUser?.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const { data: existingUser, error: existingError } = await supabase
      .from("users")
      .select(unitUserSelect)
      .eq("id", id)
      .maybeSingle();

    if (existingError) {
      throw new Error(`Unable to retrieve unit user: ${existingError.message}`);
    }

    if (!existingUser || !isUnitUserRole(existingUser.role)) {
      response.status(404).json({
        success: false,
        message: "Unit user account was not found.",
      });
      return;
    }

    if (
      existingUser.role === "responsible_officer" &&
      currentUser.role === "encoder"
    ) {
      response.status(403).json({
        success: false,
        message: "Only admin accounts can manage Responsible Officer accounts.",
      });
      return;
    }

    let canEditUnitUser = currentUser.role === "super_admin";

    if (!canEditUnitUser && existingUser.created_by === currentUser.id) {
      canEditUnitUser = true;
    }

    if (!canEditUnitUser && !existingUser.created_by) {
      const { data: creator, error: creatorError } = await supabase
        .from("users")
        .select("id, assigned_municipality, assigned_barangay")
        .eq("id", currentUser.id)
        .single();

      if (creatorError || !creator) {
        response.status(404).json({
          success: false,
          message: "Creator account not found.",
        });
        return;
      }

      canEditUnitUser =
        existingUser.assigned_municipality === creator.assigned_municipality &&
        existingUser.assigned_barangay === creator.assigned_barangay;
    }

    if (!canEditUnitUser) {
      response.status(403).json({
        success: false,
        message: "You can only edit accounts created under your admin account.",
      });
      return;
    }

    const requestedRole = request.body.role ?? existingUser.role;

    if (!isUnitUserRole(requestedRole)) {
      response.status(400).json({
        success: false,
        message:
          "Admins can only create FR, AMP, Minor Incident Documenter, or healthcare facility documenter accounts.",
      });
      return;
    }

    if (request.body.password !== undefined && request.body.password.length < 6) {
      response.status(400).json({
        success: false,
        message: "Password must be at least 6 characters.",
      });
      return;
    }

    const fullName = request.body.fullName?.trim();
    const email = request.body.email?.trim().toLowerCase();
    const { role, reportingContext } = getUnitUserContext(requestedRole);

    if (email || request.body.password) {
      const { error: authError } = await supabaseAuth.auth.admin.updateUserById(
        id,
        {
          ...(email ? { email, email_confirm: true } : {}),
          ...(request.body.password ? { password: request.body.password } : {}),
          ...(fullName ? { user_metadata: { full_name: fullName } } : {}),
        },
      );

      if (authError) {
        throw new Error(`Unable to update Supabase Auth user: ${authError.message}`);
      }
    }

    const { data: updatedUser, error: updateError } = await supabase
      .from("users")
      .update({
        ...(fullName ? { full_name: fullName } : {}),
        ...(email ? { email } : {}),
        phone_number: request.body.phoneNumber?.trim() || null,
        role,
        reporting_context: reportingContext,
        assigned_municipality:
          request.body.assignedMunicipality?.trim() || null,
        assigned_barangay: request.body.assignedBarangay?.trim() || null,
        ...(existingUser.created_by ? {} : { created_by: currentUser.id }),
        ...(typeof request.body.isActive === "boolean"
          ? { is_active: request.body.isActive }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select(unitUserSelect)
      .single();

    if (updateError || !updatedUser) {
      throw new Error(
        `Unable to update unit user: ${updateError?.message ?? "No profile returned."}`,
      );
    }

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role ?? "admin",
      },
      action: "account.updated",
      entityType: "user",
      entityId: updatedUser.id,
      entityLabel: updatedUser.full_name ?? updatedUser.email,
      metadata: {
        accountRole: updatedUser.role,
        email: updatedUser.email,
        activeChanged:
          typeof request.body.isActive === "boolean" &&
          request.body.isActive !== existingUser.is_active,
        isActive: updatedUser.is_active,
      },
      scopeAdminId:
        currentUser.role === "super_admin"
          ? updatedUser.created_by ?? null
          : currentUser.id,
    });

    response.status(200).json({
      success: true,
      message: "Unit user account updated successfully.",
      data: updatedUser,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteUnitUser(
  request: Request<{ id: string }>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentUser = (request as Request & {
      user?: { role?: string; id?: string };
    }).user;
    const { id } = request.params;

    if (!currentUser?.id) {
      response.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
      return;
    }

    const { data: existingUser, error: existingError } = await supabase
      .from("users")
      .select(unitUserSelect)
      .eq("id", id)
      .maybeSingle();

    if (existingError) {
      throw new Error(`Unable to retrieve unit user: ${existingError.message}`);
    }

    if (!existingUser || !isUnitUserRole(existingUser.role)) {
      response.status(404).json({
        success: false,
        message:
          "Only FR, Advanced Medical Responder, healthcare facility documenter, and legacy responder accounts can be deleted here.",
      });
      return;
    }

    if (
      existingUser.role === "responsible_officer" &&
      currentUser.role === "encoder"
    ) {
      response.status(403).json({
        success: false,
        message: "Only admin accounts can manage Responsible Officer accounts.",
      });
      return;
    }

    let canDeleteUnitUser = currentUser.role === "super_admin";

    if (!canDeleteUnitUser && existingUser.created_by === currentUser.id) {
      canDeleteUnitUser = true;
    }

    if (!canDeleteUnitUser && !existingUser.created_by) {
      const { data: creator, error: creatorError } = await supabase
        .from("users")
        .select("id, assigned_municipality, assigned_barangay")
        .eq("id", currentUser.id)
        .single();

      if (creatorError || !creator) {
        response.status(404).json({
          success: false,
          message: "Creator account not found.",
        });
        return;
      }

      canDeleteUnitUser =
        existingUser.assigned_municipality === creator.assigned_municipality &&
        existingUser.assigned_barangay === creator.assigned_barangay;
    }

    if (!canDeleteUnitUser) {
      response.status(403).json({
        success: false,
        message: "You can only delete accounts created under your admin account.",
      });
      return;
    }

    const { error: authDeleteError } =
      await supabaseAuth.auth.admin.deleteUser(id);

    if (authDeleteError) {
      throw new Error(
        `Unable to delete Supabase Auth user: ${authDeleteError.message}`,
      );
    }

    const { error: profileDeleteError } = await supabase
      .from("users")
      .delete()
      .eq("id", id);

    if (!profileDeleteError) {
      await recordAuditLog({
        actor: {
          id: currentUser.id,
          role: currentUser.role ?? "admin",
        },
        action: "account.deleted",
        entityType: "user",
        entityId: id,
        entityLabel: existingUser.full_name ?? existingUser.email,
        metadata: {
          accountRole: existingUser.role,
          email: existingUser.email,
          deleted: true,
          deactivated: false,
        },
        scopeAdminId:
          currentUser.role === "super_admin"
            ? existingUser.created_by ?? null
            : currentUser.id,
      });

      response.status(200).json({
        success: true,
        message: "Unit user account deleted successfully.",
        data: {
          id,
          deleted: true,
          deactivated: false,
        },
      });
      return;
    }

    const { error: deactivateError } = await supabase
      .from("users")
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (deactivateError) {
      throw new Error(
        `Auth user was deleted, but profile deactivation failed: ${deactivateError.message}`,
      );
    }

    await recordAuditLog({
      actor: {
        id: currentUser.id,
        role: currentUser.role ?? "admin",
      },
      action: "account.deactivated",
      entityType: "user",
      entityId: id,
      entityLabel: existingUser.full_name ?? existingUser.email,
      metadata: {
        accountRole: existingUser.role,
        email: existingUser.email,
        deleted: false,
        deactivated: true,
      },
      scopeAdminId:
        currentUser.role === "super_admin"
          ? existingUser.created_by ?? null
          : currentUser.id,
    });

    response.status(200).json({
      success: true,
      message:
        "Login access was deleted. The profile was kept inactive because existing records reference it.",
      data: {
        id,
        deleted: false,
        deactivated: true,
      },
    });
  } catch (error) {
    next(error);
  }
}
