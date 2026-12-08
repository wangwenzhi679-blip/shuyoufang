// 按北京时间计算当前现实公历月份与二十四节气，用于登录封面时节签。
const CHINESE_MONTHS = [
  '一月',
  '二月',
  '三月',
  '四月',
  '五月',
  '六月',
  '七月',
  '八月',
  '九月',
  '十月',
  '十一月',
  '十二月',
];

// 按太阳黄经每 15° 对应一个节气（0° 为春分）
const SOLAR_TERMS_BY_LONGITUDE = [
  '春分',
  '清明',
  '谷雨',
  '立夏',
  '小满',
  '芒种',
  '夏至',
  '小暑',
  '大暑',
  '立秋',
  '处暑',
  '白露',
  '秋分',
  '寒露',
  '霜降',
  '立冬',
  '小雪',
  '大雪',
  '冬至',
  '小寒',
  '大寒',
  '立春',
  '雨水',
  '惊蛰',
];

const SHANGHAI_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getShanghaiYmd(date) {
  const parts = SHANGHAI_PARTS.formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
  return { year: map.year, month: map.month, day: map.day };
}

function solarLongitudeAtUtcMs(utcMs) {
  // J2000.0 = 2000-01-01T12:00:00Z (JD 2451545.0)
  const jd = utcMs / 86400000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525;
  const rad = Math.PI / 180;
  const meanLongitude = 280.46646 + 36000.76983 * t + 0.0003032 * t * t;
  const meanAnomaly = (357.52911 + 35999.05029 * t - 0.0001537 * t * t) * rad;
  const equationOfCenter =
    (1.914602 - 0.004817 * t - 0.000014 * t * t) * Math.sin(meanAnomaly) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * meanAnomaly) +
    0.000289 * Math.sin(3 * meanAnomaly);
  const omega = (125.04 - 1934.136 * t) * rad;
  const apparentLongitude = meanLongitude + equationOfCenter - 0.00569 - 0.00478 * Math.sin(omega);
  return ((apparentLongitude % 360) + 360) % 360;
}

export function getAlmanacDisplay(inputDate = new Date()) {
  const date =
    inputDate instanceof Date && !Number.isNaN(inputDate.getTime()) ? inputDate : new Date();
  const { year, month, day } = getShanghaiYmd(date);
  // 取北京当日结束时刻（23:59:59+08:00 = 当日 15:59:59 UTC）判断当日已进入的节气
  const endOfDayUtcMs = Date.UTC(year, month - 1, day, 15, 59, 59);
  const longitude = solarLongitudeAtUtcMs(endOfDayUtcMs);
  const term = SOLAR_TERMS_BY_LONGITUDE[Math.floor(longitude / 15) % 24];
  const monthLabel = CHINESE_MONTHS[month - 1] || '一月';
  return {
    term,
    termChars: [...term],
    monthLabel,
    note: '宜读书',
    ariaLabel: `时节签：${term} ${monthLabel}宜读书`,
  };
}
