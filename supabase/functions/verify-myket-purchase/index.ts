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

function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-----BEGIN [^-]+-----|-----END [^-]+-----|\s/g, "");
  const binary = atob(normalized);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function verifyRsaSignature(publicKey: string, originalJson: string, signature: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "spki",
      decodeBase64(publicKey),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-1" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decodeBase64(signature),
      new TextEncoder().encode(originalJson),
    );
  } catch (error) {
    console.error("Myket signature verification error:", error);
    return false;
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
  const myketPublicKey = Deno.env.get("MYKET_IAB_PUBLIC_KEY")?.trim() ?? "";
  const expectedSku = Deno.env.get("MYKET_VIP_SKU")?.trim() ?? "";
  const expectedPackage = Deno.env.get("MYKET_PACKAGE_NAME")?.trim() || "com.lir9.platform";
  if (!supabaseUrl || !publishableKey || !secretKey || !myketPublicKey || !expectedSku) {
    return json({ error: "تنظیمات تأیید خرید مایکت کامل نیست." }, 503, origin);
  }

  const userClient = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "نشست کاربری معتبر نیست؛ دوباره وارد شو." }, 401, origin);

  let body: { originalJson?: unknown; signature?: unknown; restore?: unknown };
  try { body = await req.json(); } catch { return json({ error: "اطلاعات خرید نامعتبر است." }, 400, origin); }
  if (typeof body?.originalJson !== "string" || body.originalJson.length > 12000 ||
      typeof body?.signature !== "string" || body.signature.length > 4096) {
    return json({ error: "اطلاعات رسید خرید ناقص است." }, 400, origin);
  }

  let purchase: Record<string, unknown>;
  try {
    purchase = JSON.parse(body.originalJson) as Record<string, unknown>;
  } catch {
    return json({ error: "ساختار رسید مایکت معتبر نیست." }, 400, origin);
  }

  const sku = String(purchase.productId ?? purchase.sku ?? "");
  const packageName = String(purchase.packageName ?? "");
  const developerPayload = String(purchase.developerPayload ?? "");
  const orderId = String(purchase.orderId ?? "");
  const purchaseToken = String(purchase.purchaseToken ?? purchase.token ?? "");
  const purchaseTime = Number(purchase.purchaseTime);
  const purchaseState = Number(purchase.purchaseState);

  if (sku !== expectedSku || packageName !== expectedPackage || purchaseState !== 0 ||
      !developerPayload.startsWith(authData.user.id + ":") ||
      !orderId || !purchaseToken || !Number.isFinite(purchaseTime) || purchaseTime <= 0) {
    return json({ error: "اطلاعات خرید با حساب یا محصول LIR9 مطابقت ندارد." }, 400, origin);
  }

  const signatureValid = await verifyRsaSignature(myketPublicKey, body.originalJson, body.signature);
  if (!signatureValid) return json({ error: "امضای دیجیتال رسید مایکت معتبر نیست." }, 400, origin);

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: session, error: sessionError } = await admin.from("lir9_myket_purchases")
    .select("user_id, sku, developer_payload, status, expires_at, created_at, order_id, purchase_token")
    .eq("developer_payload", developerPayload)
    .maybeSingle();
  if (sessionError) {
    console.error("Myket purchase session lookup failed:", sessionError.message);
    return json({ error: "بررسی نشست خرید انجام نشد." }, 500, origin);
  }
  if (!session || session.user_id !== authData.user.id || session.sku !== expectedSku) {
    return json({ error: "نشست خرید برای این حساب پیدا نشد." }, 400, origin);
  }

  if (session.status === "pending") {
    const createdAt = new Date(session.created_at).getTime();
    if ((body.restore !== true && new Date(session.expires_at).getTime() <= Date.now()) ||
        purchaseTime < createdAt - 5 * 60 * 1000 ||
        purchaseTime > Date.now() + 5 * 60 * 1000) {
      return json({ error: "مهلت این نشست خرید تمام شده یا زمان رسید معتبر نیست." }, 400, origin);
    }
  } else if (session.status !== "verified" ||
      session.order_id !== orderId || session.purchase_token !== purchaseToken) {
    return json({ error: "این نشست قبلاً با اطلاعات دیگری ثبت شده است." }, 409, origin);
  }

  const { data: finalized, error: finalizeError } = await admin.rpc("finalize_lir9_myket_vip_purchase", {
    p_user_id: authData.user.id,
    p_sku: sku,
    p_developer_payload: developerPayload,
    p_order_id: orderId,
    p_purchase_token: purchaseToken,
    p_package_name: packageName,
    p_purchase_time: Math.trunc(purchaseTime),
    p_original_json: purchase,
    p_signature: body.signature,
  });
  if (finalizeError || !finalized?.success) {
    console.error("Myket VIP finalization failed:", finalizeError?.message ?? "No success result");
    return json({ error: "تأیید نهایی خرید انجام نشد. دوباره تلاش کن." }, 500, origin);
  }

  return json({ success: true, vip: true, permanent: true, alreadyVerified: Boolean(finalized.already_verified) }, 200, origin);
});
