import { config } from "../config";

export const CURRENCY = config.defaultCurrency;

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))} ₫`;
}
