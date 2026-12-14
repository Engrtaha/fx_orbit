// Dollar amounts as the account pages print them.
export const money = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const signed = (v) => `${v >= 0 ? '+' : ''}${money(v)}`;
