import type { ErrorRequestHandler } from "express";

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

  console.error("Unhandled API error:", error);
  res.status(500).json({ status: "INTERNAL_SERVER_ERROR" });
};
