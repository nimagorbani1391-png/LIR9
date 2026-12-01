package com.lir9.platform;

import android.app.Activity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import ir.myket.billingclient.IabHelper;
import ir.myket.billingclient.util.IabResult;
import ir.myket.billingclient.util.Inventory;
import ir.myket.billingclient.util.Purchase;
import java.util.Arrays;
import org.json.JSONObject;

@CapacitorPlugin(name = "MyketBilling")
public class MyketBillingPlugin extends Plugin {
    private static final int REQUEST_CODE = 7319;
    private static MyketBillingPlugin instance;
    private IabHelper helper;
    private boolean ready = false;
    private PluginCall purchaseCall;

    @Override public void load() { super.load(); instance = this; }

    private boolean configured() {
        String key = BuildConfig.IAB_PUBLIC_KEY;
        return key != null && !key.trim().isEmpty() && !key.equals("MYKET_PUBLIC_KEY_NOT_CONFIGURED");
    }

    private void connect(PluginCall call, Runnable onReady) {
        if (!configured()) { call.reject("اتصال پرداخت مایکت هنوز پیکربندی نشده است."); return; }
        if (ready && helper != null) { onReady.run(); return; }
        try {
            helper = new IabHelper(getContext(), BuildConfig.IAB_PUBLIC_KEY);
            helper.enableDebugLogging(BuildConfig.DEBUG, "LIR9-Myket");
            helper.startSetup(result -> {
                if (result == null || result.isFailure()) {
                    ready = false;
                    call.reject("اتصال به سرویس پرداخت مایکت برقرار نشد.");
                    return;
                }
                ready = true;
                onReady.run();
            });
        } catch (Exception error) {
            call.reject("راه‌اندازی پرداخت مایکت ناموفق بود: " + error.getMessage());
        }
    }

    @PluginMethod public void isAvailable(PluginCall call) {
        JSObjectCompat.resolve(call, configured(), ready);
    }

    @PluginMethod public void purchase(PluginCall call) {
        String sku = call.getString("sku", "").trim();
        String developerPayload = call.getString("developerPayload", "").trim();
        if (sku.isEmpty() || sku.equals("MYKET_VIP_SKU_NOT_CONFIGURED")) {
            call.reject("شناسه محصول VIP مایکت هنوز تنظیم نشده است."); return;
        }
        if (developerPayload.isEmpty()) { call.reject("نشست امن خرید دریافت نشد."); return; }
        if (purchaseCall != null) { call.reject("یک عملیات پرداخت در حال انجام است."); return; }
        connect(call, () -> {
            Activity activity = getActivity();
            if (activity == null) { call.reject("صفحه اندروید در دسترس نیست."); return; }
            purchaseCall = call;
            try {
                helper.launchPurchaseFlow(activity, sku, (result, purchase) -> {
                    PluginCall pending = purchaseCall; purchaseCall = null;
                    if (pending == null) return;
                    if (result == null || result.isFailure() || purchase == null) {
                        pending.reject("پرداخت انجام نشد یا توسط کاربر لغو شد."); return;
                    }
                    resolvePurchase(pending, purchase);
                }, developerPayload);
            } catch (Exception error) {
                purchaseCall = null;
                call.reject("امکان شروع پرداخت وجود ندارد: " + error.getMessage());
            }
        });
    }

    @PluginMethod public void restore(PluginCall call) {
        String sku = call.getString("sku", "").trim();
        if (sku.isEmpty() || sku.equals("MYKET_VIP_SKU_NOT_CONFIGURED")) {
            call.reject("شناسه محصول VIP مایکت هنوز تنظیم نشده است."); return;
        }
        connect(call, () -> helper.queryInventoryAsync(true, Arrays.asList(sku), (result, inventory) -> {
            if (result == null || result.isFailure() || inventory == null) {
                call.reject("بازیابی خریدهای مایکت ناموفق بود."); return;
            }
            Purchase purchase = inventory.getPurchase(sku);
            if (purchase == null) { JSObjectCompat.resolveRestore(call, false); return; }
            resolvePurchase(call, purchase);
        }));
    }

    private void resolvePurchase(PluginCall call, Purchase purchase) {
        try {
            JSONObject data = new JSONObject();
            data.put("sku", purchase.getSku());
            data.put("orderId", purchase.getOrderId());
            data.put("packageName", purchase.getPackageName());
            data.put("purchaseTime", purchase.getPurchaseTime());
            data.put("purchaseState", purchase.getPurchaseState());
            data.put("developerPayload", purchase.getDeveloperPayload());
            data.put("originalJson", purchase.getOriginalJson());
            data.put("signature", purchase.getSignature());
            JSObjectCompat.resolvePurchase(call, data.toString());
        } catch (Exception error) { call.reject("خواندن اطلاعات خرید مایکت ناموفق بود."); }
    }

    @Override protected void handleOnDestroy() {
        if (purchaseCall != null) { purchaseCall.reject("پرداخت متوقف شد."); purchaseCall = null; }
        if (helper != null) { helper.dispose(); helper = null; }
        ready = false; instance = null;
        super.handleOnDestroy();
    }

    private static final class JSObjectCompat {
        static void resolve(PluginCall call, boolean configured, boolean ready) {
            com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
            result.put("configured", configured); result.put("ready", ready); call.resolve(result);
        }
        static void resolveRestore(PluginCall call, boolean owned) {
            com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
            result.put("owned", owned); call.resolve(result);
        }
        static void resolvePurchase(PluginCall call, String json) throws Exception {
            org.json.JSONObject source = new org.json.JSONObject(json);
            com.getcapacitor.JSObject result = new com.getcapacitor.JSObject();
            result.put("owned", true);
            result.put("sku", source.optString("sku"));
            result.put("orderId", source.optString("orderId"));
            result.put("packageName", source.optString("packageName"));
            result.put("purchaseTime", source.optLong("purchaseTime"));
            result.put("purchaseState", source.optInt("purchaseState"));
            result.put("developerPayload", source.optString("developerPayload"));
            result.put("originalJson", source.optString("originalJson"));
            result.put("signature", source.optString("signature"));
            call.resolve(result);
        }
    }
}
