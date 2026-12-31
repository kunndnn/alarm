/**
 * Curated world clock timezones + formatting helpers.
 */

export const WORLD_TIMEZONES = [
  { city: 'New York', region: 'Americas', tz: 'America/New_York' },
  { city: 'Los Angeles', region: 'Americas', tz: 'America/Los_Angeles' },
  { city: 'Chicago', region: 'Americas', tz: 'America/Chicago' },
  { city: 'Denver', region: 'Americas', tz: 'America/Denver' },
  { city: 'Toronto', region: 'Americas', tz: 'America/Toronto' },
  { city: 'Mexico City', region: 'Americas', tz: 'America/Mexico_City' },
  { city: 'São Paulo', region: 'Americas', tz: 'America/Sao_Paulo' },
  { city: 'Buenos Aires', region: 'Americas', tz: 'America/Argentina/Buenos_Aires' },
  { city: 'London', region: 'Europe', tz: 'Europe/London' },
  { city: 'Dublin', region: 'Europe', tz: 'Europe/Dublin' },
  { city: 'Paris', region: 'Europe', tz: 'Europe/Paris' },
  { city: 'Berlin', region: 'Europe', tz: 'Europe/Berlin' },
  { city: 'Madrid', region: 'Europe', tz: 'Europe/Madrid' },
  { city: 'Rome', region: 'Europe', tz: 'Europe/Rome' },
  { city: 'Amsterdam', region: 'Europe', tz: 'Europe/Amsterdam' },
  { city: 'Zurich', region: 'Europe', tz: 'Europe/Zurich' },
  { city: 'Stockholm', region: 'Europe', tz: 'Europe/Stockholm' },
  { city: 'Athens', region: 'Europe', tz: 'Europe/Athens' },
  { city: 'Istanbul', region: 'Europe', tz: 'Europe/Istanbul' },
  { city: 'Cairo', region: 'Africa', tz: 'Africa/Cairo' },
  { city: 'Johannesburg', region: 'Africa', tz: 'Africa/Johannesburg' },
  { city: 'Lagos', region: 'Africa', tz: 'Africa/Lagos' },
  { city: 'Nairobi', region: 'Africa', tz: 'Africa/Nairobi' },
  { city: 'Dubai', region: 'Middle East', tz: 'Asia/Dubai' },
  { city: 'Riyadh', region: 'Middle East', tz: 'Asia/Riyadh' },
  { city: 'Karachi', region: 'Asia', tz: 'Asia/Karachi' },
  { city: 'Mumbai', region: 'Asia', tz: 'Asia/Kolkata' },
  { city: 'Kathmandu', region: 'Asia', tz: 'Asia/Kathmandu' },
  { city: 'Dhaka', region: 'Asia', tz: 'Asia/Dhaka' },
  { city: 'Bangkok', region: 'Asia', tz: 'Asia/Bangkok' },
  { city: 'Jakarta', region: 'Asia', tz: 'Asia/Jakarta' },
  { city: 'Singapore', region: 'Asia', tz: 'Asia/Singapore' },
  { city: 'Hong Kong', region: 'Asia', tz: 'Asia/Hong_Kong' },
  { city: 'Shanghai', region: 'Asia', tz: 'Asia/Shanghai' },
  { city: 'Taipei', region: 'Asia', tz: 'Asia/Taipei' },
  { city: 'Seoul', region: 'Asia', tz: 'Asia/Seoul' },
  { city: 'Tokyo', region: 'Asia', tz: 'Asia/Tokyo' },
  { city: 'Perth', region: 'Oceania', tz: 'Australia/Perth' },
  { city: 'Sydney', region: 'Oceania', tz: 'Australia/Sydney' },
  { city: 'Melbourne', region: 'Oceania', tz: 'Australia/Melbourne' },
  { city: 'Auckland', region: 'Oceania', tz: 'Pacific/Auckland' },
  { city: 'Honolulu', region: 'Pacific', tz: 'Pacific/Honolulu' },
  { city: 'UTC', region: 'Global', tz: 'UTC' },
];

export function getOffsetMinutes(tz, now = new Date()) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(dtf.formatToParts(now).map((p) => [p.type, p.value]));
    const hr = parts.hour === '24' ? 0 : Number(parts.hour);
    const asUTC = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hr, Number(parts.minute), Number(parts.second));
    return Math.round((asUTC - now.getTime()) / 60000);
  } catch {
    return 0;
  }
}

export function getBrowserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function resolveClockTimezone(settingValue) {
  if (!settingValue || settingValue === 'local') {
    return getBrowserTimezone();
  }
  return settingValue;
}

export function getTimePartsInTz(tz, now = new Date()) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(dtf.formatToParts(now).map((p) => [p.type, p.value]));
    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: parts.hour === '24' ? 0 : Number(parts.hour),
      minute: Number(parts.minute),
      second: Number(parts.second),
      millisecond: now.getMilliseconds(),
    };
  } catch {
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour: now.getHours(),
      minute: now.getMinutes(),
      second: now.getSeconds(),
      millisecond: now.getMilliseconds(),
    };
  }
}

export function formatUtcOffset(tz, now = new Date()) {
  const offsetMin = getOffsetMinutes(tz, now);
  const sign = offsetMin >= 0 ? '+' : '−';
  const abs = Math.abs(offsetMin);
  const oh = Math.floor(abs / 60);
  const om = abs % 60;
  return om > 0 ? `UTC${sign}${oh}:${String(om).padStart(2, '0')}` : `UTC${sign}${oh}`;
}

export function formatOffsetDiff(tz, now = new Date(), baseTz = null) {
  const baseOffsetMin = baseTz && baseTz !== 'local'
    ? getOffsetMinutes(baseTz, now)
    : -now.getTimezoneOffset();
  const targetOffsetMin = getOffsetMinutes(tz, now);
  const diff = targetOffsetMin - baseOffsetMin;
  if (diff === 0) return 'Same time';
  const sign = diff > 0 ? '+' : '−';
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m > 0 ? `${sign}${h}h ${m}m` : `${sign}${h}h`;
}

export function formatTzLongDate(tz, now = new Date()) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(now);
  } catch {
    return now.toLocaleDateString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }
}

export function formatTzTime(tz, now = new Date(), { hour12 = true, showSeconds = false } = {}) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      ...(showSeconds ? { second: '2-digit' } : {}),
      hour12,
    }).format(now);
  } catch {
    return '--:--';
  }
}

export function formatTzDay(tz, now = new Date()) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(now);
  } catch {
    return '';
  }
}

export function isDaytimeInTz(tz, now = new Date()) {
  try {
    const hrStr = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hour12: false }).format(now);
    const hr = Number(hrStr) % 24;
    return hr >= 6 && hr < 19;
  } catch {
    return true;
  }
}
