import "dotenv/config";
import {
  provisionSuperAdmin,
  revokeSuperAdmin,
} from "../services/platform_admin_identity_service.js";
import { prisma } from "../lib/prisma.js";

const parseArgs = (argv: string[]): Record<string, string> => {
  const parsed: Record<string, string> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith("--")) {
      parsed[key] = next;
      index += 1;
    } else {
      parsed[key] = "true";
    }
  }
  return parsed;
};

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  if (command !== "provision" && command !== "revoke") {
    console.error(
      "Usage: tsx src/scripts/manage_super_admin.ts <provision|revoke> [--user-id <uuid> | --phone <phone>] [--note <text>]",
    );
    process.exitCode = 1;
    return;
  }

  const userId = args["user-id"];
  const phone = args["phone"];
  const note = args["note"];

  if ((!userId && !phone) || (userId && phone)) {
    console.error("Provide exactly one of --user-id or --phone.");
    process.exitCode = 1;
    return;
  }

  if (command === "provision") {
    const result = await provisionSuperAdmin({ userId, phone, note });
    if (result.status !== "OK") {
      console.error(`Provisioning failed: ${result.status}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      JSON.stringify({
        status: "PROVISIONED",
        adminId: result.admin.id,
        userId: result.admin.userId,
        role: result.admin.role,
        grantedAt: result.admin.grantedAt,
      }),
    );
    return;
  }

  const result = await revokeSuperAdmin({ userId, phone, reason: note });
  if (result.status !== "OK") {
    console.error(`Revocation failed: ${result.status}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    JSON.stringify({
      status: "REVOKED",
      adminId: result.data.id,
      userId: result.data.userId,
      revokedAt: result.data.revokedAt,
    }),
  );
}

main()
  .catch((error) => {
    console.error("Super-admin CLI failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
