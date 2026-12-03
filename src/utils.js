export const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');
const dt = (iso) => new Date(iso);
export const fmtDateTime = (iso) => dt(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export function ago(iso) {
  const s = Math.max(0, (Date.now() - dt(iso).getTime()) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return dt(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
