export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  const hasDecimals = paise % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function calculateDeliveryFeePaise(subtotalPaise: number, itemCount: number): number {
  if (itemCount === 0 || subtotalPaise === 0) return 0;
  return 2500; // Flat ₹25 delivery fee (integer paise)
}
