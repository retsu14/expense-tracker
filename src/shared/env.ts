import "server-only";
import { z } from "zod";

// an empty "KEY=" line in .env means "not set"
const blank = (v: unknown) => (v === "" ? undefined : v);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().min(1),
  APP_URL: z.url().default("http://localhost:3000"),
  // optional free cloud AI (any OpenAI-compatible API); hidden when no key is set
  AI_API_KEY: z.preprocess(blank, z.string().min(1).optional()),
  AI_BASE_URL: z.preprocess(
    blank,
    z.url().default("https://generativelanguage.googleapis.com/v1beta/openai"),
  ),
  AI_MODEL: z.preprocess(blank, z.string().min(1).default("gemini-2.5-flash-lite")),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment variables: ${missing}`);
  }
  cached = parsed.data;
  return cached;
}
