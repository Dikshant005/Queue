import type { ErrorRequestHandler } from "express";

const isMalformedJsonError = (error: unknown): boolean => {
  if (!(error instanceof SyntaxError)) {
    return false;
  }

  const record = error as SyntaxError & { status?: unknown; type?: unknown };
  return record.status === 400 || record.type === "entity.parse.failed";
};

export const apiErrorMiddleware: ErrorRequestHandler = (
  error,
  _req,
  res,
  next,
) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (isMalformedJsonError(error)) {
    res.status(400).json({ status: "INVALID_JSON" });
    return;
  }

  console.error("Unhandled API error:", error);
  res.status(500).json({ status: "INTERNAL_SERVER_ERROR" });
};
