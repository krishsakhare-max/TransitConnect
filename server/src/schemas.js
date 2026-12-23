// @ts-check
import { z } from "zod";
import { AppError } from "./errors.js";

export const cityParamSchema = z.object({
  city: z.enum(["bangalore", "ahmedabad"]),
});

export const cityAndIdParamSchema = z.object({
  city: z.enum(["bangalore", "ahmedabad"]),
  id: z.string().uuid(),
});

export const registerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80, "Name must be at most 80 characters"),
  email: z.string().trim().toLowerCase().email("Valid email is required").max(254),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128, "Password must be at most 128 characters"),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email is required").max(254),
  password: z.string().min(1, "Password is required").max(128),
});

export const createCarpoolSchema = z
  .object({
    pickupNodeId: z.string().trim().min(1, "Pickup stop is required").max(120),
    destinationNodeId: z.string().trim().min(1, "Destination stop is required").max(120),
    departureAt: z
      .string()
      .datetime({ offset: true, message: "Valid ISO departure time is required" }),
    seatsAvailable: z.number().int().min(1).max(6),
    note: z.string().trim().max(280, "Note must be at most 280 characters").optional().default(""),
  })
  .refine((data) => data.pickupNodeId !== data.destinationNodeId, {
    message: "Pickup and destination must differ",
    path: ["destinationNodeId"],
  });

export const createSavedRouteSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Label is required")
    .max(100, "Label must be at most 100 characters"),
  originId: z.string().trim().min(1, "Origin is required").max(120),
  destinationId: z.string().trim().min(1, "Destination is required").max(120),
  preference: z.enum(["fastest", "cheapest", "least_walking"]),
  observedCrowd: z.enum(["low", "medium", "high"]),
});

export const reportAlertSchema = z.object({
  locationName: z
    .string()
    .trim()
    .min(2, "Location is required")
    .max(120, "Location must be at most 120 characters"),
  lineName: z
    .string()
    .trim()
    .min(1, "Line or service is required")
    .max(80, "Line must be at most 80 characters"),
  severity: z.enum(["high", "medium", "low"]).default("medium"),
  title: z
    .string()
    .trim()
    .min(3, "Alert title must be at least 3 characters")
    .max(120, "Alert title must be at most 120 characters"),
  description: z.string().trim().max(280, "Description must be at most 280 characters").optional().default(""),
});

/**
 * Validate input against a zod schema, throwing AppError(400, "validation_failed") on failure.
 * @template {z.ZodTypeAny} T
 * @param {T} schema
 * @param {unknown} input
 * @returns {z.infer<T>}
 */
export function parseOrThrow(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      400,
      "validation_failed",
      result.error.issues[0]?.message ?? "Validation failed",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  return result.data;
}
