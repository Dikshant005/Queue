import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  getCustomerActivityDetail,
  listCustomerActivity,
} from "../services/customer_activity_service.js";
import {
  activityIdParamsSchema,
  listCustomerActivityQuerySchema,
} from "../validators/customer_activity_validator.js";

const parse = <T>(schema: ZodType<T>, input: unknown, res: Response): T | null => {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({
      status: "VALIDATION_ERROR",
      errors: parsed.error.issues.map(({ path, message }) => ({
        path,
        message,
      })),
    });
    return null;
  }
  return parsed.data;
};

export const getMyActivity = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const query = parse(listCustomerActivityQuerySchema, req.query, res);
  if (!query) return;

  const data = await listCustomerActivity(req.userId, query);
  return res.status(200).json({ data });
};

export const getMyActivityDetail = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(activityIdParamsSchema, req.params, res);
  if (!params) return;

  const activity = await getCustomerActivityDetail(
    req.userId,
    params.activityId,
  );
  if (!activity) {
    return res.status(404).json({ status: "ACTIVITY_NOT_FOUND" });
  }

  return res.status(200).json({ data: activity });
};
