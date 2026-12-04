import {
  cloudChatSchema,
  createRateLimiter,
  isSameOrigin,
  streamCloudChat,
} from "@/modules/assistant/application/cloud-chat";
import { getCurrentUser } from "@/modules/identity/presentation/dal";
import { env } from "@/shared/env";

const allow = createRateLimiter(20, 60_000);

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  if (!isSameOrigin(request.headers)) return fail(403, "Forbidden");

  const user = await getCurrentUser();
  if (!user) return fail(401, "Please sign in again.");

  const { AI_API_KEY, AI_BASE_URL, AI_MODEL } = env();
  if (!AI_API_KEY) return fail(503, "Cloud AI isn't turned on for this app.");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Invalid request.");
  }
  const parsed = cloudChatSchema.safeParse(body);
  if (!parsed.success) return fail(400, "Invalid request.");

  if (!allow(user.id)) return fail(429, "Too many questions. Try again in a minute.");

  const result = await streamCloudChat(
    { apiKey: AI_API_KEY, baseUrl: AI_BASE_URL, model: AI_MODEL, fetch },
    parsed.data,
    request.signal,
  );
  if (!result.ok) return fail(result.status === 499 ? 400 : result.status, result.error);

  return new Response(result.stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
