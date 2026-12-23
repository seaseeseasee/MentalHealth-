// Public statistics page: no sign-in, aggregate figures only. Groups smaller than the minimum are shown as "<5".
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChartCard, Donut, EmptyChart, LineChart, SERIES, fmtInt, fmtPct } from '../components/charts.tsx';
import { Icon } from '../components/Icon.tsx';
import { LEVEL_FILLS, LEVEL_NAMES } from '../components/ui.tsx';
import { periodLabel, thaiDay } from '../admin/adminApi.ts';
import { PERIODS, publicApi, usePublic, type Card, type Period } from './publicApi.ts';
import './dashboard.css';

const ICONS: Record<string, string> = {
  totalUsers: 'users', newUsers: 'user', totalAssessments: 'check', assessments: 'tests', activeUsers: 'chart', completionRate: 'shield'
};

function Delta({ card }: { card: Card }) {
  if (card.delta === null) return <span className="pd-delta">ไม่มีข้อมูลเปรียบเทียบ</span>;
  const pct = `${card.delta > 0 ? '+' : ''}${(card.delta * 100).toFixed(1)}%`;
  return <span className={`pd-delta ${card.delta > 0 ? 'up' : card.delta < 0 ? 'down' : ''}`}>{pct} จากช่วงก่อนหน้า</span>;
}

export function PublicDashboard() {
  const [period, setPeriod] = useState<Period>('30d');
  const overview = usePublic(() => publicApi.overview(period), period);
  const stats = usePublic(() => publicApi.statistics(period), period);
  const trends = usePublic(() => publicApi.trends(period), period);
  const min = overview.data?.minGroupSize ?? 5;
  const hide = `<${min}`;
  const count = (n: number | null) => (n === null ? hide : fmtInt(n));
  const error = overview.error || stats.error || trends.error;
  const loading = overview.loading || stats.loading || trends.loading;
  const o = overview.data;

  return (
    <div className="pd">
      <header className="pd-top">
        <Link to="/" className="pd-brand"><span className="brand-mark"><Icon name="sprout" size={20} /></span><b>MindEase</b></Link>
        <nav className="pd-links" aria-label="ลิงก์">
          <Link to="/welcome">หน้าแรก</Link>
          <Link to="/admin/login"><Icon name="lock" size={16} />เจ้าหน้าที่</Link>
        </nav>
      </header>

      <main className="pd-main">
        <div className="pd-head">
          <div>
            <h1 className="h1" style={{ fontSize: '1.75rem' }}>สถิติภาพรวมของ MindEase</h1>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              ข้อมูลรวมจากระบบจริง ไม่ระบุตัวบุคคล{o ? ` · ช่วง ${thaiDay(o.range.from)} – ${thaiDay(o.range.to)}` : ''} · เวลาประเทศไทย
            </p>
          </div>
          <div className="seg" role="group" aria-label="ช่วงเวลา">
            {PERIODS.map((p) => (
              <button key={p.id} type="button" aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>{p.label}</button>
            ))}
          </div>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error} <button type="button" className="a-link-btn" onClick={() => window.location.reload()}>ลองใหม่</button>
          </div>
        )}
        {loading && !o && !error && <div className="a-empty" role="status">กำลังโหลดข้อมูล…</div>}

        {o && (
          <>
            <div className="a-note">
              <Icon name="shield" size={16} />
              เพื่อความเป็นส่วนตัว กลุ่มที่มีน้อยกว่า {min} รายจะแสดงเป็น “{hide}” และผลประเมินเป็นการคัดกรองเบื้องต้น ไม่ใช่การวินิจฉัยโรค
            </div>
            <section aria-label="ตัวชี้วัดหลัก" className="a-kpis">
              {o.cards.map((c) => (
                <div className="a-kpi" key={c.key}>
                  <span className="a-kpi-label"><span className="a-kpi-icon"><Icon name={ICONS[c.key] ?? 'chart'} size={16} /></span>{c.label}</span>
                  <span className="a-kpi-value">{c.value === null ? hide : c.unit === 'pct' ? fmtPct(c.value) : fmtInt(c.value)}</span>
                  <span className="a-kpi-note"><Delta card={c} /></span>
                </div>
              ))}
            </section>

            <div className="pd-split">
              {trends.data && (
                <ChartCard
                  title="แนวโน้มผู้ใช้งานใหม่และแบบประเมินที่ทำสำเร็จ"
                  subtitle={`${trends.data.granularity === 'day' ? 'รายวัน' : 'รายเดือน'} · ช่วงที่มีน้อยกว่า ${min} ไม่แสดง`}
                  table={{
                    head: ['ช่วงเวลา', 'ผู้ใช้ใหม่', 'แบบประเมินสำเร็จ'],
                    rows: trends.data.series.map((s) => [periodLabel(s.period), count(s.newUsers), count(s.assessments)])
                  }}
                >
                  {trends.data.series.every((s) => s.newUsers === null && s.assessments === null)
                    ? <EmptyChart text={`แต่ละช่วงมีข้อมูลน้อยกว่า ${min} รายการ จึงไม่แสดงกราฟ (ดูยอดรวมด้านบนแทน)`} />
                    : <LineChart
                        labels={trends.data.series.map((s) => periodLabel(s.period))}
                        ariaLabel="กราฟแนวโน้มผู้ใช้ใหม่และแบบประเมินที่ทำสำเร็จ"
                        series={[
                          { name: 'ผู้ใช้ใหม่', color: SERIES[0], values: trends.data.series.map((s) => s.newUsers) },
                          { name: 'แบบประเมินสำเร็จ', color: SERIES[1], values: trends.data.series.map((s) => s.assessments) }
                        ]}
                      />}
                </ChartCard>
              )}
              <ChartCard
                title="สัดส่วนระดับผลการคัดกรอง"
                subtitle="ตามเกณฑ์ของแบบประเมินแต่ละฉบับ"
                table={{ head: ['ระดับผล', 'จำนวน', 'ร้อยละ'], rows: o.levels.map((l) => [LEVEL_NAMES[l.level], count(l.count), l.pct === null ? hide : fmtPct(l.pct)]) }}
              >
                {o.levels.every((l) => l.count === null)
                  ? <EmptyChart text="ยังไม่มีผลประเมินในช่วงนี้ หรือมีจำนวนน้อยเกินกว่าจะแสดง" />
                  : <Donut
                      segments={o.levels.map((l) => ({ label: LEVEL_NAMES[l.level], value: l.count, pct: l.pct, color: LEVEL_FILLS[l.level] }))}
                      centerLabel="ผลทั้งหมด" centerValue={count(o.levelTotal)} size={180}
                    />}
              </ChartCard>
            </div>

            {stats.data && (
              <section className="a-card" aria-labelledby="pd-by">
                <div className="a-card-head"><div><h2 id="pd-by">สถิติแยกตามแบบประเมิน</h2><div className="a-sub">จำนวนที่ทำสำเร็จและสัดส่วนในแต่ละระดับ</div></div></div>
                <div className="pd-assess">
                  {stats.data.assessments.map((a) => (
                    <article key={a.id} className="pd-a">
                      <div className="pd-a-head">
                        <b>{a.name}</b>
                        <span className="pd-chip">{a.status === 'standard' ? 'มาตรฐาน' : 'ฉบับทดลอง'}</span>
                      </div>
                      <div className="pd-a-n">ทำสำเร็จ <b>{count(a.completed)}</b> ครั้ง</div>
                      {a.completed === null || a.levels.every((l) => l.count === null) ? (
                        <p className="pd-a-hidden">{a.completed === 0 ? 'ยังไม่มีผลในช่วงนี้' : `ข้อมูลน้อยกว่า ${min} รายการ จึงไม่แสดงรายละเอียด`}</p>
                      ) : (
                        <>
                          <div className="pd-bar" role="img" aria-label={a.levels.map((l) => `${l.label} ${l.pct === null ? hide : fmtPct(l.pct)}`).join(' ')}>
                            {a.levels.map((l) => l.pct !== null && l.pct > 0 && <i key={l.label} style={{ width: `${l.pct * 100}%`, background: LEVEL_FILLS[l.level] }} />)}
                          </div>
                          <ul className="pd-legend">
                            {a.levels.map((l) => (
                              <li key={l.label}><i style={{ background: LEVEL_FILLS[l.level] }} />{l.label} <b>{l.pct === null ? hide : fmtPct(l.pct)}</b></li>
                            ))}
                          </ul>
                        </>
                      )}
                    </article>
                  ))}
                </div>
                <p className="a-foot">รายละเอียดเชิงลึก รายงานและการส่งออกไฟล์ อยู่ในส่วนเจ้าหน้าที่ซึ่งต้องเข้าสู่ระบบ</p>
              </section>
            )}
            <p className="muted small" style={{ textAlign: 'center' }}>อัปเดตล่าสุด {new Date(o.generatedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' })}</p>
          </>
        )}
      </main>
    </div>
  );
}
