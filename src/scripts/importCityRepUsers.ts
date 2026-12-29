/**
 * One-time import: turn every city's `cityEmail` into a City Rep user for that
 * city, then (optionally) email them invite links to set their own password.
 *
 *   npm run users:import-city-reps                          # dry run: what would happen
 *   npm run users:import-city-reps -- --commit              # create the users (no emails)
 *   npm run users:import-city-reps -- --send-invites        # dry run of the invite step
 *   npm run users:import-city-reps -- --commit --send-invites --limit=300
 *
 * Safe to re-run: existing emails are skipped, and invites only go to City Reps
 * who haven't been invited or whose invite expired. Use --limit to stay under
 * the SMTP provider's daily cap and finish the rest on the next run.
 */
import { db } from "@/core/db";
import { Role } from "@/core/config/constants";
import { createAdminUser, listAdminUsers } from "@/core/services/backend/user/userService";
import { adminAppUrl, sendPasswordLinks, unusablePasswordHash } from "@/core/services/backend/user/passwordLinkService";
import { planCityRepImport, type CityEmailRow } from "@/lib/cityRepImport";
import { needsInvite } from "@/lib/userAccessStatus";

interface Options {
  commit: boolean;
  sendInvites: boolean;
  limit: number | undefined;
}

function parseArgs(argv: string[]): Options {
  const known = new Set(["--commit", "--send-invites"]);
  let limit: number | undefined;
  for (const arg of argv) {
    if (arg.startsWith("--limit=")) {
      limit = Number(arg.slice("--limit=".length));
      if (!Number.isInteger(limit) || limit < 1) throw new Error(`Invalid ${arg}`);
    } else if (!known.has(arg)) {
      throw new Error(`Unknown argument ${arg}`);
    }
  }
  return { commit: argv.includes("--commit"), sendInvites: argv.includes("--send-invites"), limit };
}

const describeCity = (c: CityEmailRow) => `#${c.id} ${c.cityName} <${c.cityEmail ?? ""}>`;

/** Returns the number of failures and of users planned for creation. */
async function importUsers({ commit }: Options): Promise<{ failed: number; planned: number }> {
  const cities = (await db("cities").select("id", "cityName", "cityEmail").orderBy("id")) as CityEmailRow[];
  const existingEmails = new Set(
    ((await db("users").pluck("email")) as string[]).map((e) => e.toLowerCase()),
  );
  const plan = planCityRepImport(cities, existingEmails);

  console.info(`Cities: ${cities.length}`);
  console.info(`  to create:            ${plan.toCreate.length}`);
  console.info(`  already have a user:  ${plan.existing.length}`);
  console.info(`  blank/invalid email:  ${plan.invalid.length}`);
  plan.invalid.forEach((c) => console.info(`    - ${describeCity(c)}`));
  console.info(`  email shared by several cities (skipped): ${plan.shared.length}`);
  plan.shared.forEach((s) => console.info(`    - ${s.email}: ${s.cities.map((c) => c.cityName).join(", ")}`));

  const planned = plan.toCreate.length;
  if (!commit) return { failed: 0, planned };

  let failed = 0;
  for (const [i, rep] of plan.toCreate.entries()) {
    try {
      await createAdminUser({
        fullName: rep.fullName,
        email: rep.email,
        roleName: Role.CityRep,
        cityId: rep.cityId,
        passwordHash: await unusablePasswordHash(),
      });
    } catch (err) {
      failed++;
      console.error(`  ✗ ${rep.email} (${rep.cityName}): ${err instanceof Error ? err.message : err}`);
    }
    if ((i + 1) % 50 === 0) console.info(`  created ${i + 1}/${plan.toCreate.length}…`);
  }
  console.info(`Created ${plan.toCreate.length - failed} user(s), ${failed} failed.`);
  return { failed, planned };
}

/** `notYetCreated`: users a dry run would have created, counted as pending invites. */
async function sendInvites({ commit, limit }: Options, notYetCreated: number): Promise<number> {
  const pending = (await listAdminUsers()).filter((u) => u.roleName === Role.CityRep && needsInvite(u));
  const baseUrl = adminAppUrl();
  if (!commit) {
    const total = pending.length + notYetCreated;
    console.info(`City Reps needing an invite: ${total}; would send ${Math.min(total, limit ?? total)} (links to ${baseUrl}).`);
    return 0;
  }
  const batch = pending.slice(0, limit);
  console.info(`City Reps needing an invite: ${pending.length}; sending ${batch.length} now (links to ${baseUrl}).`);
  if (batch.length === 0) return 0;

  const results = await sendPasswordLinks(batch, baseUrl, (r, i) => {
    if (!r.ok) console.error(`  ✗ ${r.email}: ${r.error}`);
    if ((i + 1) % 25 === 0) console.info(`  sent ${i + 1}/${batch.length}…`);
  });
  const failed = results.filter((r) => !r.ok).length;
  console.info(`Invites sent: ${results.length - failed}, failed: ${failed}, still to send: ${pending.length - results.length + failed}.`);
  return failed;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.commit) console.info("DRY RUN — nothing will be written or sent. Add --commit to apply.\n");

  const imported = await importUsers(options);
  let failed = imported.failed;
  if (options.sendInvites) failed += await sendInvites(options, options.commit ? 0 : imported.planned);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error("City Rep import failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.destroy();
  });
