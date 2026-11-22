import dayjs from "dayjs";

export const dayKey = (iso) => dayjs(iso).format("YYYY-MM-DD");

const label = (iso) => {
  const d = dayjs(iso);
  if (d.isSame(dayjs(), "day")) return "Hoje";
  if (d.isSame(dayjs().subtract(1, "day"), "day")) return "Ontem";
  return d.format("DD/MM/YYYY");
};

// "Hoje" / "Ontem" / "12/06/2026" pill between messages of different days.
export const DaySeparator = ({ at }) => (
  <div data-testid={`day-separator-${dayKey(at)}`} className="flex justify-center py-1.5">
    <span className="px-3 py-1 rounded-full text-[11px] font-medium bg-[#1A2130] border border-white/[0.06] text-slate-300 shadow-sm">{label(at)}</span>
  </div>
);
