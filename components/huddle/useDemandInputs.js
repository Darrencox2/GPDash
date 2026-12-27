'use client';
// One place that gathers what the demand prediction needs, so Today, the
// morning briefing and the wall board all show the same number: the
// practice's own demand settings, its school holidays, its list size and
// the weather forecast. The forecast is fetched once per practice location
// and shared; while it loads, or if it fails, weather is null and the
// prediction simply runs without it.
import { useEffect, useMemo, useState } from 'react';
import { getWeatherForecast } from '@/lib/demandPredictor';
import { getSchoolHolidaysForLEA } from '@/lib/school-holidays-by-lea';

const weatherCache = new Map(); // "lat,lon" -> Promise<map | null>

export function demandOptionsFor(data) {
  const opts = {};
  const v = data?._v4 || {};
  if (v.demandSettings) opts.demandSettings = v.demandSettings;
  if (v.practiceAdminDistrict) {
    const cal = getSchoolHolidaysForLEA(v.practiceAdminDistrict);
    if (cal?.ranges) opts.schoolHolidayRanges = cal.ranges;
  }
  if (typeof v.practiceListSize === 'number') opts.listSize = v.practiceListSize;
  return opts;
}

export function useWeather(data) {
  const lat = data?._v4?.practiceLatitude;
  const lon = data?._v4?.practiceLongitude;
  const [weather, setWeather] = useState(null);
  useEffect(() => {
    let stale = false;
    const key = `${lat},${lon}`;
    if (!weatherCache.has(key)) weatherCache.set(key, getWeatherForecast(16, lat, lon).catch(() => null));
    weatherCache.get(key).then((w) => { if (!stale) setWeather(w || null); });
    return () => { stale = true; };
  }, [lat, lon]);
  return weather;
}

export function useDemandInputs(data) {
  const v = data?._v4;
  const options = useMemo(() => demandOptionsFor(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [v?.demandSettings, v?.practiceAdminDistrict, v?.practiceListSize]);
  const weather = useWeather(data);
  return { options, weather };
}
