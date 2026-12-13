import { PrismaClient } from "@prisma/client";

const SCHEMA_REV = "v7-nfc-write-guard";
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaSchemaRev?: string;
};

/**
 * Đệ quy chuẩn hóa toàn bộ chuỗi sang Unicode Dựng sẵn (NFC) trước khi ghi xuống PostgreSQL.
 * Ngăn chặn triệt để tình trạng lưu chuỗi Unicode Tổ hợp (NFD) / Windows-1258 từ copy-paste hoặc import Excel.
 */
function deepNormalizeNFC(val: unknown): unknown {
  if (typeof val === "string") {
    return val.normalize("NFC");
  }
  if (val === null || val === undefined || typeof val !== "object") {
    return val;
  }
  if (val instanceof Date || Buffer.isBuffer(val) || ArrayBuffer.isView(val)) {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => deepNormalizeNFC(item));
  }
  const proto = Object.getPrototypeOf(val);
  if (proto !== Object.prototype && proto !== null) {
    return val;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    out[k] = deepNormalizeNFC(v);
  }
  return out;
}

function attachNfcExtension(baseClient: PrismaClient): PrismaClient {
  if (typeof window !== "undefined" || typeof baseClient?.$extends !== "function") {
    return baseClient;
  }

  const WRITE_OPS = new Set([
    "create",
    "createMany",
    "createManyAndReturn",
    "update",
    "updateMany",
    "updateManyAndReturn",
    "upsert",
  ]);

  return baseClient.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (WRITE_OPS.has(operation) && args && typeof args === "object") {
            const nextArgs = { ...(args as Record<string, unknown>) };
            if ("data" in nextArgs && nextArgs.data !== undefined) {
              nextArgs.data = deepNormalizeNFC(nextArgs.data);
            }
            if ("create" in nextArgs && nextArgs.create !== undefined) {
              nextArgs.create = deepNormalizeNFC(nextArgs.create);
            }
            if ("update" in nextArgs && nextArgs.update !== undefined) {
              nextArgs.update = deepNormalizeNFC(nextArgs.update);
            }
            return query(nextArgs);
          }
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
}

function createFreshPrismaClient(): PrismaClient {
  if (globalForPrisma.prisma) {
    globalForPrisma.prisma.$disconnect().catch(() => {});
  }
  try {
    const nodeRequire = eval("require") as NodeJS.Require;
    if (nodeRequire?.cache) {
      for (const k of Object.keys(nodeRequire.cache)) {
        if (k.includes(".prisma") || k.includes("@prisma")) {
          delete nodeRequire.cache[k];
        }
      }
    }
    const freshMod = nodeRequire("@prisma/client") as { PrismaClient: typeof PrismaClient };
    return attachNfcExtension(new freshMod.PrismaClient());
  } catch {
    return attachNfcExtension(new PrismaClient());
  }
}

export const prisma: PrismaClient =
  typeof window !== "undefined"
    ? (undefined as unknown as PrismaClient)
    : globalForPrisma.prisma && globalForPrisma.prismaSchemaRev === SCHEMA_REV
      ? globalForPrisma.prisma
      : createFreshPrismaClient();

if (typeof window === "undefined" && process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaSchemaRev = SCHEMA_REV;
}
