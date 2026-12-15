import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const backendRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const REQUIRED_BUILD_FILES = [
  "dist/src/index.js",
  "dist/src/app.js",
  "dist/src/lib/prisma.js",
  "dist/generated/prisma/client.js",
  "dist/generated/prisma/enums.js",
  "dist/generated/prisma/models.js",
  "dist/generated/prisma/commonInputTypes.js",
  "dist/generated/prisma/internal/class.js",
  "dist/generated/prisma/internal/prismaNamespace.js",
];

const assertFileExists = async (relativePath) => {
  const fullPath = path.join(backendRoot, relativePath);
  const info = await stat(fullPath);
  if (!info.isFile() || info.size === 0) {
    throw new Error(`Build artifact missing or empty: ${relativePath}`);
  }
  return fullPath;
};

const verifyProductionBuild = async () => {
  for (const relativePath of REQUIRED_BUILD_FILES) {
    await assertFileExists(relativePath);
  }

  const clientPath = path.join(backendRoot, "dist/generated/prisma/client.js");
  const enumsPath = path.join(backendRoot, "dist/generated/prisma/enums.js");

  const [clientModule, enumsModule] = await Promise.all([
    import(pathToFileURL(clientPath).href),
    import(pathToFileURL(enumsPath).href),
  ]);

  if (typeof clientModule.PrismaClient !== "function") {
    throw new Error(
      "Compiled Prisma client does not export PrismaClient constructor.",
    );
  }
  if (!clientModule.Prisma || typeof clientModule.Prisma !== "object") {
    throw new Error("Compiled Prisma client does not export Prisma namespace.");
  }
  if (!enumsModule || Object.keys(enumsModule).length === 0) {
    throw new Error("Compiled Prisma enums module exported no symbols.");
  }

  console.log(
    `Verified ${REQUIRED_BUILD_FILES.length} build artifacts and ESM import of dist/generated/prisma/client.js.`,
  );
};

verifyProductionBuild().catch((error) => {
  console.error(error);
  process.exit(1);
});
