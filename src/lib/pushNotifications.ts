import { initializeApp, getApps } from "firebase/app";
import { getMessaging, getToken, isSupported, onMessage } from "firebase/messaging";
import { supabase } from "./supabase";
const firebaseConfig = {
  "apiKey": "AIzaSyAEwVm8kBW-9qRl3-EMCIPv3spcQEvHbL0",
  "authDomain": "lir9-6d47c.firebaseapp.com",
  "projectId": "lir9-6d47c",
  "storageBucket": "lir9-6d47c.firebasestorage.app",
  "messagingSenderId": "661296771428",
  "appId": "1:661296771428:web:1fbc7159d559a8e8be0a71",
  "measurementId": "G-NZFFJYY6CS"
};
const VAPID_PUBLIC_KEY = "BAkpnkgeGKtzsaDmAqeMEjNTlvr8ZyCiNae9XBQYyVNx8fQA5EEp9LURSIoeOP2DjvbP3PBK5KJ_oJeo4yCYWBc";
export async function enablePushNotifications(): Promise<void> {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) throw new Error("این مرورگر از اعلان‌های وب پشتیبانی نمی‌کند.");
  if (!(await isSupported())) throw new Error("اعلان در این مرورگر پشتیبانی نمی‌شود.");
  if (!supabase) throw new Error("اتصال حساب کاربری برقرار نیست.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("مجوز نمایش اعلان داده نشد.");
  const registration = await navigator.serviceWorker.ready;
  const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
  const messaging = getMessaging(app);
  const token = await getToken(messaging, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: registration });
  if (!token) throw new Error("دریافت شناسه اعلان ناموفق بود.");
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) throw new Error("ابتدا وارد حساب LIR9 شو.");
  const { error } = await supabase.from("push_subscriptions").upsert(
    { user_id: user.id, token, platform: "web", updated_at: new Date().toISOString() },
    { onConflict: "user_id,token" }
  );
  if (error) throw new Error("ثبت اعلان انجام نشد: " + error.message);
  onMessage(messaging, (payload) => {
    const title = payload.notification?.title || "LIR9";
    if (Notification.permission === "granted") new Notification(title, { body: payload.notification?.body || "", icon: "/icons/icon-192.png" });
  });
}
