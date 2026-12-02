import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  getActiveQueueForCustomer,
  getCustomerHomeDashboard,
  getUpcomingAppointmentForCustomer,
  listActiveCategories,
  listNearbyBusinesses,
} from "../services/customer_home_service.js";
import {
  homeQuerySchema,
  nearbyBusinessesQuerySchema,
} from "../validators/customer_home_validator.js";

const parseQuery = <T>(
  schema: ZodType<T>,
  query: unknown,
  res: Response,
): T | null => {
  const parsed = schema.safeParse(query);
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

const requireCustomerId = (req: Request, res: Response): string | null => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }

  return req.userId;
};

export const getHome = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const query = parseQuery(homeQuerySchema, req.query, res);
  if (!query) return;

  const dashboard = await getCustomerHomeDashboard(userId, query);
  if (!dashboard) {
    return res.status(404).json({ status: "CUSTOMER_NOT_FOUND" });
  }

  return res.status(200).json({ data: dashboard });
};

export const getCategories = async (_req: Request, res: Response) => {
  const categories = await listActiveCategories();
  return res.status(200).json({ data: categories });
};

export const getNearbyBusinesses = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const query = parseQuery(nearbyBusinessesQuerySchema, req.query, res);
  if (!query) return;

  const nearbyBusinesses = await listNearbyBusinesses(query);
  return res.status(200).json({ data: nearbyBusinesses });
};

export const getActiveQueue = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const activeQueue = await getActiveQueueForCustomer(userId);
  return res.status(200).json({ data: activeQueue });
};

export const getUpcomingAppointment = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const appointment = await getUpcomingAppointmentForCustomer(userId);
  return res.status(200).json({ data: appointment });
};
