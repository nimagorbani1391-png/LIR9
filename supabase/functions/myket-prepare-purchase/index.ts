import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://lir9-platform.pages.dev",
  "https://nimagorbani1391-png.github.io",
  "http://localhost:5173",
  "https://localhost",
  "capacitor://localhost",
  "http://localhost",
]);
const headersFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://lir9-platform.pages.dev",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: headersFor(origin) });

function readKey(name: string, legacyName: string): string {
  const legacy = Deno.env.get(legacyName) ?? "";
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get(name) ?? "{}");
    return keys.default ?? "";
  } catch {
    return "";
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headersFor(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, origin);

  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization) return json({ error: "ابتدا وارد حساب LIR9 شو." }, 401, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const publishableKey = readKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const secretKey = readKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !publishableKey || !secretKey) {
    return json({ error: "سرویس پرداخت مایکت در دسترس نیست." }, 500, origin);
  }

  const userClient = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "نشست کاربری معتبر نیست؛ دوباره وارد شو." }, 401, origin);

  const sku = Deno.env.get("MYKET_VIP_SKU")?.trim() ?? "";
  const packageName = Deno.env.get("MYKET_PACKAGE_NAME")?.trim() || "com.lir9.platform";
  if (!sku) return json({ error: "شناسه محصول VIP مایکت هنوز در تنظیمات سرور ثبت نشده است." }, 503, origin);

  let action = "purchase";
  try { const body = await req.json(); if (body?.action === "restore") action = "restore"; } catch { /* purchase remains the default action */ }

  if (action === "restore") return json({ success: true, sku, packageName }, 200, origin);

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const nonce = crypto.randomUUID();
  const developerPayload = authData.user.id + ":" + nonce;
  const { error: insertError } = await admin.from("lir9_myket_purchases").insert({
    user_id: authData.user.id,
    sku,
    developer_payload: developerPayload,
    status: "pending",
    expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  });
  if (insertError) {
    console.error("Could not create Myket purchase session:", insertError.message);
    return json({ error: "آماده‌سازی خرید انجام نشد. دوباره تلاش کن." }, 500, origin);
  }

  return json({ success: true, sku, developerPayload, packageName }, 200, origin);
});
