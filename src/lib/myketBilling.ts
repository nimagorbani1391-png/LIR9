import { Capacitor, registerPlugin } from "@capacitor/core";

export type MyketPurchaseReceipt = {
  owned: true;
  sku: string;
  orderId: string;
  packageName: string;
  purchaseTime: number;
  purchaseState: number;
  developerPayload: string;
  originalJson: string;
  signature: string;
};

type MyketBillingPlugin = {
  isAvailable(): Promise<{ configured: boolean; ready: boolean }>;
  purchase(options: { sku: string; developerPayload: string }): Promise<MyketPurchaseReceipt>;
  restore(options: { sku: string }): Promise<{ owned: false } | MyketPurchaseReceipt>;
};

const NativeMyketBilling = registerPlugin<MyketBillingPlugin>("MyketBilling");

export const myketBilling = {
  isNative: () => Capacitor.isNativePlatform(),
  async isAvailable() {
    if (!Capacitor.isNativePlatform()) return { configured: false, ready: false };
    return NativeMyketBilling.isAvailable();
  },
  async purchase(sku: string, developerPayload: string) {
    if (!Capacitor.isNativePlatform()) throw new Error("پرداخت مایکت فقط در نسخه اندروید در دسترس است.");
    return NativeMyketBilling.purchase({ sku, developerPayload });
  },
  async restore(sku: string) {
    if (!Capacitor.isNativePlatform()) return { owned: false as const };
    return NativeMyketBilling.restore({ sku });
  },
};
