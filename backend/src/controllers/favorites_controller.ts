import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  checkCustomerFavorite,
  createCustomerFavorite,
  listCustomerFavorites,
  removeCustomerFavorite,
} from "../services/favorites_service.js";
import {
  addFavoriteBodySchema,
  checkFavoriteQuerySchema,
  favoriteIdParamsSchema,
  listFavoritesQuerySchema,
} from "../validators/favorites_validator.js";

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

const requireCustomerId = (req: Request, res: Response): string | null => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }
  return req.userId;
};

export const addFavorite = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const body = parse(addFavoriteBodySchema, req.body, res);
  if (!body) return;

  const result = await createCustomerFavorite(userId, body);
  if (result.error === "target_not_found") {
    return res.status(404).json({ status: "FAVORITE_TARGET_NOT_FOUND" });
  }
  if (result.error === "already_favorited") {
    return res.status(409).json({ status: "FAVORITE_ALREADY_EXISTS" });
  }
  return res.status(201).json({ data: result.favorite });
};

export const getFavorites = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const query = parse(listFavoritesQuerySchema, req.query, res);
  if (!query) return;

  const favorites = await listCustomerFavorites(userId, query);
  return res.status(200).json({ data: favorites });
};

export const deleteFavorite = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(favoriteIdParamsSchema, req.params, res);
  if (!params) return;

  const removed = await removeCustomerFavorite(userId, params.favoriteId);
  if (!removed) {
    return res.status(404).json({ status: "FAVORITE_NOT_FOUND" });
  }
  return res.status(204).send();
};

export const checkFavorite = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const query = parse(checkFavoriteQuerySchema, req.query, res);
  if (!query) return;

  const isFavorited = await checkCustomerFavorite(userId, query);
  return res.status(200).json({ data: { isFavorited } });
};
