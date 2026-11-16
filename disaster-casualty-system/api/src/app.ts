import cors from "cors";
import { randomUUID } from "crypto";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";

import { auditLogRouter } from "./routes/audit-log.routes.js";
import { attachmentRouter } from "./routes/attachment.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { callDownStaffRouter } from "./routes/call-down-staff.routes.js";
import { casualtyRouter } from "./routes/casualty.routes.js";
import { dashboardRouter } from "./routes/dashboard.routes.js";
import { draftRouter } from "./routes/draft.routes.js";
import { evacuationCenterRouter } from "./routes/evacuation-center.routes.js";
import { exportRouter } from "./routes/export.routes.js";
import { healthcareFacilityRouter } from "./routes/healthcare-facility.routes.js";
import { incidentRouter } from "./routes/incident.routes.js";
import { notificationRouter } from "./routes/notification.routes.js";
import { profileRouter } from "./routes/profile.routes.js";
import { triageRouter } from "./routes/triage.routes.js";
import { incidentOperationsRouter } from "./routes/incident-operations.routes.js";
import { responderSafetyResponseRouter } from "./routes/responder-safety-response.routes.js";
import { DEPLOYMENT_VERSION } from "./config/deployment.js";

export const app = express();

const allowedOrigins = [
  "http://localhost:8081",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:4173",
  "https://elegant-torte-168a64.netlify.app",
];

function isLocalDevelopmentOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    const hostname = url.hostname;

    return (
      url.protocol === "http:" &&
      (
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
        /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname)
      )
    );
  } catch {
    return false;
  }
}

app.use(
  cors({
    origin(origin, callback) {
      // Allow requests without an Origin, such as Postman
      if (!origin) {
        callback(null, true);
        return;
      }

      const isAllowed =
        allowedOrigins.includes(origin) ||
        isLocalDevelopmentOrigin(origin) ||
        origin.endsWith(".netlify.app");

      if (isAllowed) {
        callback(null, true);
        return;
      }

      callback(new Error(`CORS blocked origin: ${origin}`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-request-id",
      "x-dcms-client",
      "ngrok-skip-browser-warning",
    ],
  }),
);

app.use(express.json({ limit: "100mb" }));
app.use(express.urlencoded({ extended: true }));

app.use((request: Request, response: Response, next: NextFunction) => {
  const requestIdHeader = request.headers["x-request-id"];
  const requestId =
    typeof requestIdHeader === "string" && requestIdHeader.trim()
      ? requestIdHeader.trim()
      : randomUUID();
  const startedAt = Date.now();

  response.setHeader("x-request-id", requestId);

  response.on("finish", () => {
    const durationMs = Date.now() - startedAt;
    const logPayload = {
      requestId,
      method: request.method,
      path: request.originalUrl,
      status: response.statusCode,
      durationMs,
    };

    if (response.statusCode >= 500 || durationMs >= 10000) {
      console.warn("[DCMS API request]", logPayload);
      return;
    }

    console.info("[DCMS API request]", logPayload);
  });

  next();
});

app.get("/", (_request: Request, response: Response) => {
  response.json({
    success: true,
    message: "Disaster Casualty Management System API",
  });
});

app.get("/api/health", (_request: Request, response: Response) => {
  response.status(200).json({
    success: true,
    status: "healthy",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/version", (_request: Request, response: Response) => {
  response.status(200).json({
    success: true,
    data: {
      version: DEPLOYMENT_VERSION,
    },
  });
});

app.use("/api/auth", authRouter);
app.use("/api/audit-logs", auditLogRouter);
app.use("/api/call-down-staff", callDownStaffRouter);
app.use("/api/drafts", draftRouter);
app.use("/api/exports", exportRouter);
app.use("/api/incidents", incidentRouter);
app.use("/api/casualties", casualtyRouter);
app.use("/api/casualty-incidents", triageRouter);
app.use("/api/incidents", responderSafetyResponseRouter);
app.use("/api/attachments", attachmentRouter);
app.use("/api/evacuation-centers", evacuationCenterRouter);
app.use("/api/healthcare-facilities", healthcareFacilityRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/profile", profileRouter);
app.use("/api", incidentOperationsRouter);
app.use((_request: Request, response: Response) => {
  response.status(404).json({
    success: false,
    message: "API route not found.",
  });
});

app.use(
  (
    error: unknown,
    request: Request,
    response: Response,
    _next: NextFunction,
  ) => {
    console.error("[DCMS API error]", {
      requestId: response.getHeader("x-request-id"),
      method: request.method,
      path: request.originalUrl,
      error,
    });

    const message =
      error instanceof Error
        ? error.message
        : "Internal server error.";

    response.status(500).json({
      success: false,
      message,
    });
  },
);
