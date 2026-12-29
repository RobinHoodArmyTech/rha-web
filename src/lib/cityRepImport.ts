import { z } from "zod";

/**
 * Pure planning for the one-time City Rep import (see src/scripts/importCityRepUsers.ts):
 * each city's `cityEmail` becomes a City Rep user for that city.
 */
export interface CityEmailRow {
  id: number;
  cityName: string;
  cityEmail: string | null;
}

export interface CityRepToCreate {
  cityId: number;
  cityName: string;
  email: string;
  fullName: string;
}

export interface CityRepImportPlan {
  toCreate: CityRepToCreate[];
  /** Email already has a user — left untouched. */
  existing: CityEmailRow[];
  /** Blank or not an email address. */
  invalid: CityEmailRow[];
  /** One email shared by several cities — a user has one city, so these are skipped for a human to resolve. */
  shared: { email: string; cities: CityEmailRow[] }[];
}

const emailSchema = z.email();

export const normaliseEmail = (email: string | null) => (email ?? "").trim().toLowerCase();

export const cityRepFullName = (cityName: string) => `RHA ${cityName.trim()}`;

/** `existingEmails` must be lower-cased. */
export function planCityRepImport(cities: CityEmailRow[], existingEmails: ReadonlySet<string>): CityRepImportPlan {
  const plan: CityRepImportPlan = { toCreate: [], existing: [], invalid: [], shared: [] };
  const byEmail = new Map<string, CityEmailRow[]>();

  for (const city of cities) {
    const email = normaliseEmail(city.cityEmail);
    if (!emailSchema.safeParse(email).success) {
      plan.invalid.push(city);
      continue;
    }
    byEmail.set(email, [...(byEmail.get(email) ?? []), city]);
  }

  for (const [email, group] of byEmail) {
    if (existingEmails.has(email)) {
      plan.existing.push(...group);
    } else if (group.length > 1) {
      plan.shared.push({ email, cities: group });
    } else {
      const [city] = group;
      plan.toCreate.push({ cityId: city.id, cityName: city.cityName, email, fullName: cityRepFullName(city.cityName) });
    }
  }
  return plan;
}
