// Local business hours for the opt-in agency introduction campaign only.
const dates = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul" });
const opening = [0, 600, 610, 620, 630, 660, 1020];
export function introductionWindow(now: Date, first: string, last: string, daily1020 = false) {
  const date = dates.format(now);
  const midnight = +new Date(date + "T00:00:00+03:00");
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  if ((!daily1020 && !day) || date < first || date > last) return null;
  const start = midnight + (daily1020 ? 620 : opening[day]) * 60000;
  const shortSaturday = !daily1020 && day === 6;
  const end = midnight + (shortSaturday ? 20 : 17) * 3600000;
  if (+now >= end) return null;
  return { date, start, end, limit: shortSaturday ? 100 : 250, runId: "intro-am-" + date };
}

export function introductionDelay(count: number) {
  return count > 0 && count % 50 === 0 ? 600 : 60;
}
