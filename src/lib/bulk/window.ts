export type MailingWindow = {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  weekends: boolean;
};

export function validMailingWindow(p: Pick<MailingWindow, "startHour" | "startMinute" | "endHour" | "endMinute">) {
  const { startHour, startMinute, endHour, endMinute } = p;
  return [startHour,startMinute,endHour,endMinute].every(Number.isInteger)
    && startHour >= 0 && startHour <= 23 && startMinute >= 0 && startMinute <= 59
    && endHour >= 0 && endHour <= 24 && endMinute >= 0 && endMinute <= 59
    && (endHour !== 24 || endMinute === 0)
    && startHour * 60 + startMinute < endHour * 60 + endMinute;
}

export function windowMinutes(p: MailingWindow) {
  if (!validMailingWindow(p)) throw new RangeError("Gönderim saatleri geçersiz.");
  return { start: p.startHour * 60 + p.startMinute, end: p.endHour * 60 + p.endMinute };
}
