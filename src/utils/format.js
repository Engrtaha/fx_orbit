// Dollar amounts as the account pages print them.
// Privacy mode (TopBar eye, settings.privacy) prints every amount as $••• so a
// screenshot or a shared screen shows no money; signs, colours and chart shapes
// stay. App sets the flag on each render, so every page re-renders with it.
let hidden = false;
export const setPrivacy = (on) => { hidden = !!on; };
export const isPrivate = () => hidden;
export const MASK = '$•••';

export const money = (v) => (hidden
  ? `${v < 0 ? '-' : ''}${MASK}`
  : `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const signed = (v) => `${v >= 0 ? '+' : ''}${money(v)}`;
// "+12.50 USD" style, as the History and trade pages print P&L.
export const usd = (v, unit = true) => (hidden ? `${v >= 0 ? '+' : '-'}•••` : `${v >= 0 ? '+' : ''}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`) + (unit ? ' USD' : '');
// Dictated text (MicButton) added after what is already typed.
export const joinText = (cur, add) => (cur && !/\s$/.test(cur) ? `${cur} ${add}` : `${cur ?? ''}${add}`);
