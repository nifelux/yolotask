// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: logger.ts
// =====================================================================
// Structured (JSON-line) logging so Supabase's log viewer / any log
// drain can filter and query by field, instead of parsing free-text
// console.log lines. Every log line includes a requestId so all the
// lines for one invocation can be correlated.
// =====================================================================

type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogFields {
  [key: string]: unknown;
}

function emit(level: LogLevel, functionName: string, requestId: string, message: string, fields?: LogFields) {
  const line = {
    timestamp: new Date().toISOString(),
    level,
    function: functionName,
    requestId,
    message,
    ...fields,
  };
  // console.error for warn/error so they're visually distinct and
  // correctly categorized in most log viewers; console.log otherwise.
  if (level === "warn" || level === "error") {
    console.error(JSON.stringify(line));
  } else {
    console.log(JSON.stringify(line));
  }
}

/**
 * Creates a logger bound to one function name + request id, so call
 * sites don't have to repeat those two values on every log call.
 */
export function createLogger(functionName: string, requestId: string) {
  return {
    debug: (message: string, fields?: LogFields) => emit("debug", functionName, requestId, message, fields),
    info: (message: string, fields?: LogFields) => emit("info", functionName, requestId, message, fields),
    warn: (message: string, fields?: LogFields) => emit("warn", functionName, requestId, message, fields),
    error: (message: string, fields?: LogFields) => emit("error", functionName, requestId, message, fields),
  };
}

export type Logger = ReturnType<typeof createLogger>;

/** Generates a short request id for correlating a single invocation's log lines. */
export function newRequestId(): string {
  return crypto.randomUUID();
}
