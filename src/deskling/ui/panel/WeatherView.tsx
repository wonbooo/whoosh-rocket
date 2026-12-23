import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { EnvironmentStore } from '../../types';
import { numText, observedTime, weatherEmoji } from './weather-format';

type Tab = 'now' | 'hour' | 'day' | 'air';

function timeLabel(iso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(iso);
  return match?.[1] ?? iso.slice(-5);
}

function dateLabel(date: string): string {
  const value = new Date(`${date}T00:00:00`);
  if (Number.isNaN(value.getTime())) return date.slice(5);
  return `${value.getMonth() + 1}/${value.getDate()}`;
}

function weekday(date: string): string {
  const value = new Date(`${date}T00:00:00`);
  if (Number.isNaN(value.getTime())) return '';
  return `周${'日一二三四五六'[value.getDay()]}`;
}

function aqiColor(aqi: number): string {
  if (aqi <= 50) return '#2e9e4f';
  if (aqi <= 100) return '#b8860b';
  if (aqi <= 150) return '#d9822b';
  if (aqi <= 200) return '#d94f3d';
  return '#8b3a8b';
}

function alertTone(level: string): string {
  if (level === 'red')
    return 'border-[#d94f3d]/30 bg-[#d94f3d]/[0.08] text-[#a33a2b]';
  if (level === 'orange')
    return 'border-[#d9822b]/30 bg-[#d9822b]/[0.08] text-[#9a5a13]';
  if (level === 'yellow')
    return 'border-[#c9a227]/30 bg-[#c9a227]/[0.09] text-[#856a10]';
  return 'border-[#4a7dff]/25 bg-[#4a7dff]/[0.07] text-[#385cc4]';
}

/** 天气卡片：当前 / 逐小时 / 7 天 / 空气质量；雨后提醒由预报推算。 */
export function WeatherView({
  env,
  active,
}: {
  env: EnvironmentStore;
  active: boolean;
}) {
  const [draft, setDraft] = useState(env.city);
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState<Tab>('now');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(env.city);
  }, [env.city]);

  useEffect(() => {
    if (!active) return;
    setTab('now');
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [active]);

  const detect = async (): Promise<void> => {
    setDetecting(true);
    setStatus('定位中…');
    try {
      const city = await env.detect();
      if (city) {
        setDraft(city);
        setStatus(`检测到：${city}（保存后生效）`);
      } else {
        setStatus('没检测到城市，填一个吧');
      }
    } finally {
      setDetecting(false);
    }
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    setStatus(draft.trim() ? '保存并查询…' : '恢复自动定位…');
    try {
      const ok = await env.saveCity(draft);
      setStatus(
        ok
          ? draft.trim()
            ? '已保存城市覆盖'
            : '已恢复按出口 IP 自动定位'
          : '保存失败',
      );
    } finally {
      setSaving(false);
    }
  };

  const facts = env.facts;
  const weather = facts?.weather;
  const forecast = facts?.forecast;
  const air = facts?.air;
  const alerts = facts?.alerts ?? [];
  const place =
    [facts?.region ?? '', facts?.city ?? ''].filter(Boolean).join('') || '天气';
  const observed = weather ? observedTime(weather.observedAt) : '';
  const aqi = air?.usAqi ?? weather?.aqi;
  const aqiCategory = air?.category ?? weather?.aqiCategory;
  const error = env.error;

  const tabButton = (id: Tab, label: string): ReactNode => (
    <button
      key={id}
      type="button"
      className={`rounded-lg px-2.5 py-1 text-[12px] ${
        tab === id
          ? 'bg-white text-[#2b2b2b] shadow-sm'
          : 'text-[rgba(43,43,43,0.5)] hover:bg-white/60'
      }`}
      onClick={() => setTab(id)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5 px-4 pb-2.5 pt-2">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input
          id="weather-city"
          ref={inputRef}
          className="cute-input"
          placeholder="城市（留空 = 自动定位）"
          spellCheck={false}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          id="weather-detect"
          type="button"
          className="cute-btn"
          onClick={() => void detect()}
          disabled={detecting}
        >
          {detecting ? '定位中…' : '检测'}
        </button>
        <button
          id="weather-search"
          type="submit"
          className="cute-btn-primary"
          disabled={saving}
        >
          {saving ? '保存中…' : '保存'}
        </button>
      </form>

      {error ? (
        <div className="rounded-lg border border-[#d94f3d]/25 bg-[#d94f3d]/[0.07] px-3 py-2 text-[13px] text-[#d94f3d]">
          {error}
        </div>
      ) : env.loading && !facts ? (
        <div className="animate-pulse rounded-lg bg-black/[0.04] px-3 py-3 text-[13px] text-[rgba(43,43,43,0.45)]">
          正在看天气…
        </div>
      ) : (
        <>
          {alerts.length > 0 && (
            <div
              className={`rounded-xl border px-3 py-1.5 text-[11px] leading-snug ${alertTone(alerts[0]!.level)}`}
              title={facts?.alertsNote}
            >
              <span className="font-semibold">{alerts[0]!.title}</span>
              <span className="ml-1">{alerts[0]!.detail}</span>
              {alerts.length > 1 && (
                <span className="ml-1 opacity-60">
                  另有 {alerts.length - 1} 条提醒
                </span>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {tabButton('now', '现在')}
            {tabButton('hour', '逐小时')}
            {tabButton('day', '7 天')}
            {tabButton('air', '空气')}
            <span className="flex-1" />
            <button
              id="weather-refresh"
              type="button"
              title="刷新天气"
              className="rounded-md px-2 py-0.5 text-[15px] leading-none text-[rgba(43,43,43,0.45)] hover:bg-black/[0.06] hover:text-[#2b2b2b]"
              onClick={env.refresh}
            >
              ↻
            </button>
          </div>

          <div className="cute-scroll min-h-0 flex-1 overflow-y-auto">
            {tab === 'now' && (
              <div className="flex flex-col">
                <div className="flex items-center gap-2.5">
                  <span className="text-[34px] leading-none">
                    {weather ? weatherEmoji(weather.code) : '🌡️'}
                  </span>
                  {weather ? (
                    <>
                      <span className="text-[34px] font-bold leading-none tracking-tight tabular-nums text-[#1f1f1f]">
                        {numText(weather.temperatureC)}°C
                      </span>
                      <span className="self-end pb-0.5 text-[15px] text-[rgba(43,43,43,0.65)]">
                        {weather.summary}
                      </span>
                    </>
                  ) : (
                    <span className="text-[15px] font-semibold text-[#2b2b2b]">
                      暂时查不到天气
                    </span>
                  )}
                </div>
                <div
                  className="mt-1 truncate text-[13px] text-[rgba(43,43,43,0.5)]"
                  title={place}
                >
                  {place}
                </div>

                {weather && (
                  <div className="mt-1.5 grid grid-cols-2 gap-x-5 gap-y-1 text-[13px]">
                    {[
                      ['体感', `${numText(weather.apparentC)}°C`],
                      ['湿度', `${numText(weather.humidityPercent)}%`],
                      ['风速', `${numText(weather.windKph)} km/h`],
                      [
                        '降水',
                        weather.precipitation !== undefined
                          ? `${numText(weather.precipitation)} mm`
                          : '—',
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="flex items-center justify-between gap-3"
                      >
                        <span className="text-[rgba(43,43,43,0.5)]">
                          {label}
                        </span>
                        <span className="font-semibold tabular-nums text-[#1f1f1f]">
                          {value}
                        </span>
                      </div>
                    ))}
                    {aqi !== undefined && (
                      <div className="col-span-2 flex items-center justify-between gap-3">
                        <span className="text-[rgba(43,43,43,0.5)]">空气</span>
                        <span
                          className="font-semibold tabular-nums"
                          style={{ color: aqiColor(aqi) }}
                        >
                          {Math.round(aqi)} · {aqiCategory ?? '—'}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'hour' && (
              <div>
                {!forecast || forecast.hours.length === 0 ? (
                  <div className="text-[13px] text-[rgba(43,43,43,0.45)]">
                    逐小时预报还没回来。
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
                    {forecast.hours.slice(0, 12).map((hour, index) => (
                      <div
                        key={`${hour.time}-${index}`}
                        className="flex items-center gap-1.5 border-b border-black/[0.05] py-1 text-[12px]"
                      >
                        <span className="w-10 shrink-0 tabular-nums text-[rgba(43,43,43,0.5)]">
                          {index === 0 ? '现在' : timeLabel(hour.time)}
                        </span>
                        <span>{weatherEmoji(hour.code)}</span>
                        <span className="font-semibold tabular-nums text-[#1f1f1f]">
                          {Math.round(hour.temperatureC)}°
                        </span>
                        <span className="ml-auto text-[#4a7dff]">
                          {hour.precipitationProbability !== undefined
                            ? `${Math.round(hour.precipitationProbability)}%`
                            : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'day' && (
              <div>
                {!forecast || forecast.days.length === 0 ? (
                  <div className="text-[13px] text-[rgba(43,43,43,0.45)]">
                    多日预报还没回来。
                  </div>
                ) : (
                  <div className="flex flex-col">
                    {forecast.days.slice(0, 7).map((day) => (
                      <div
                        key={day.date}
                        className="flex items-center gap-2 border-b border-black/[0.05] py-1 text-[12px]"
                      >
                        <span className="w-[68px] shrink-0">
                          <span className="font-semibold tabular-nums text-[#2b2b2b]">
                            {dateLabel(day.date)}
                          </span>
                          <span className="ml-1 text-[rgba(43,43,43,0.4)]">
                            {weekday(day.date)}
                          </span>
                        </span>
                        <span>{weatherEmoji(day.code)}</span>
                        <span className="min-w-0 flex-1 truncate text-[rgba(43,43,43,0.6)]">
                          {day.summary}
                        </span>
                        <span className="w-8 text-right text-[#4a7dff]">
                          {day.precipitationProbability !== undefined
                            ? `${Math.round(day.precipitationProbability)}%`
                            : ''}
                        </span>
                        <span className="w-[74px] text-right tabular-nums text-[#1f1f1f]">
                          {Math.round(day.temperatureMinC)}° /{' '}
                          <span className="font-semibold">
                            {Math.round(day.temperatureMaxC)}°
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'air' && (
              <div className="flex flex-col gap-2">
                {aqi === undefined ? (
                  <div className="text-[13px] text-[rgba(43,43,43,0.45)]">
                    暂无空气质量数据。
                  </div>
                ) : (
                  <>
                    <div className="flex items-end gap-3">
                      <span
                        className="text-[40px] font-bold leading-none tabular-nums"
                        style={{ color: aqiColor(aqi) }}
                      >
                        {Math.round(aqi)}
                      </span>
                      <span className="pb-1 text-[15px] text-[#2b2b2b]">
                        {aqiCategory}
                      </span>
                      <span className="pb-1 text-[11px] text-[rgba(43,43,43,0.4)]">
                        US AQI
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-5 gap-y-1 text-[13px]">
                      <div className="flex justify-between">
                        <span className="text-[rgba(43,43,43,0.5)]">PM2.5</span>
                        <span className="font-semibold tabular-nums text-[#1f1f1f]">
                          {air?.pm25 !== undefined
                            ? `${numText(air.pm25)}`
                            : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[rgba(43,43,43,0.5)]">PM10</span>
                        <span className="font-semibold tabular-nums text-[#1f1f1f]">
                          {air?.pm10 !== undefined
                            ? `${numText(air.pm10)}`
                            : '—'}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] leading-relaxed text-[rgba(43,43,43,0.45)]">
                      AQI ≤ 50 优，51–100 良，101–150
                      轻度污染；敏感人群按需减少户外活动。
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-black/[0.08] pt-1 text-[11px] text-[rgba(43,43,43,0.4)]">
            <span>{observed ? `观测 ${observed}` : ''}</span>
            <span>
              {facts?.alertsNote ? '提醒为预报推算' : '按 IP 粗估 · 无需 Key'}
            </span>
          </div>
        </>
      )}

      {status && (
        <div
          id="weather-status"
          className="truncate text-[11px] text-[rgba(43,43,43,0.5)]"
        >
          {status}
        </div>
      )}
    </div>
  );
}
