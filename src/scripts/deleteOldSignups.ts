import { db } from "@/core/db";
import {
  getSummaryRecipient,
  MAX_SUMMARY_RECORDS_PER_EMAIL,
  sendSummaryCsvChunks,
  type CsvValue,
} from "./signupJobSummary";

const RETENTION_DAYS = 90;
const BATCH_SIZE = MAX_SUMMARY_RECORDS_PER_EMAIL;
const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;
const CLEANUP_HEADERS = [
  "ID",
  "Full Name",
  "Email",
  "Mobile Number",
  "Age",
  "City ID",
  "City",
  "Created At",
  "Updated At",
];

interface CleanupSignup {
  id: number;
  fullName: string;
  email: string;
  mobileNumber: string;
  age: number | null;
  cityId: number;
  cityName: string | null;
  createdAt: string;
  updatedAt: string;
}

function formatUtcForMysql(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

async function getOldSignupsBatch(
  cutoff: string,
  lastId: number,
): Promise<{ batch: CleanupSignup[]; hasMore: boolean }> {
  const rows = await db.transaction(async (trx) => {
    await trx.raw("SET time_zone = '+00:00'");
    return trx("signups")
      .leftJoin("cities", "signups.cityId", "cities.id")
      .where("signups.createdAt", "<", cutoff)
      .where("signups.id", ">", lastId)
      .select(
        "signups.id as id",
        "signups.fullName as fullName",
        "signups.email as email",
        "signups.mobileNumber as mobileNumber",
        "signups.age as age",
        "signups.cityId as cityId",
        "cities.cityName as cityName",
        trx.raw("DATE_FORMAT(signups.createdAt, '%Y-%m-%dT%H:%i:%sZ') as createdAt"),
        trx.raw("DATE_FORMAT(signups.updatedAt, '%Y-%m-%dT%H:%i:%sZ') as updatedAt"),
      )
      .orderBy("signups.id", "asc")
      .limit(BATCH_SIZE + 1) as Promise<CleanupSignup[]>;
  });

  const hasMore = rows.length > BATCH_SIZE;
  return { batch: hasMore ? rows.slice(0, BATCH_SIZE) : rows, hasMore };
}

function getCsvRows(signups: CleanupSignup[]): CsvValue[][] {
  return signups.map((signup) => [
    signup.id,
    signup.fullName,
    signup.email,
    signup.mobileNumber,
    signup.age,
    signup.cityId,
    signup.cityName,
    signup.createdAt,
    signup.updatedAt,
  ]);
}

async function deleteOldSignups(): Promise<void> {
  const now = new Date();
  const runDate = now.toISOString().slice(0, 10);
  const cutoffDate = new Date(now.getTime() - RETENTION_DAYS * DAY_IN_MILLISECONDS);
  const cutoff = formatUtcForMysql(cutoffDate);
  const cutoffIso = cutoffDate.toISOString().slice(0, 19) + "Z";
  const recipient = getSummaryRecipient();

  let lastId = 0;
  let batchNumber = 0;
  let totalEmailed = 0;
  let totalDeleted = 0;

  while (true) {
    const { batch, hasMore } = await getOldSignupsBatch(cutoff, lastId);
    if (batch.length === 0) break;

    batchNumber += 1;
    const isMultiBatch = batchNumber > 1 || hasMore;
    const subject = isMultiBatch
      ? `Signup cleanup summary - ${runDate} (batch ${batchNumber})`
      : `Signup cleanup summary - ${runDate}`;
    const filename = isMultiBatch
      ? `signup-cleanup-summary-${runDate}-batch-${batchNumber}.csv`
      : `signup-cleanup-summary-${runDate}.csv`;
    const textLines = [
      `These signup records are older than ${RETENTION_DAYS} days and will be deleted after this summary email is sent.`,
      `Cutoff (UTC): ${cutoffIso}.`,
      `Records in this ${isMultiBatch ? `batch (${batchNumber})` : "summary"}: ${batch.length}.`,
    ];

    await sendSummaryCsvChunks({
      recipient,
      subject,
      text: textLines.join("\n"),
      filename,
      headers: CLEANUP_HEADERS,
      rows: getCsvRows(batch),
    });
    totalEmailed += batch.length;
    console.info(`Sent cleanup summary batch ${batchNumber} covering ${batch.length} signup record(s).`);

    const ids = batch.map(({ id }) => id);
    const deleted = Number(
      await db.transaction(async (trx) => {
        return trx("signups").whereIn("id", ids).delete();
      }),
    );
    totalDeleted += deleted;
    if (deleted !== batch.length) {
      console.warn(
        `Batch ${batchNumber}: expected to delete ${batch.length} signup record(s), but deleted ${deleted}.`,
      );
    }

    lastId = batch[batch.length - 1].id;
    if (!hasMore) break;
  }

  if (batchNumber === 0) {
    console.info(`No signup records older than ${RETENTION_DAYS} days to clean up.`);
    return;
  }

  console.info(
    `Finished cleanup: emailed ${totalEmailed} and deleted ${totalDeleted} signup record(s) older than ${RETENTION_DAYS} days across ${batchNumber} batch(es).`,
  );
}

deleteOldSignups()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Signup cleanup job failed:", message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.destroy();
  });
