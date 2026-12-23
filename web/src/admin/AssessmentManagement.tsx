// Assessments: availability, usage figures and elapsed-time analytics in one place.
import { AssessmentConfig } from './Manage.tsx';
import { AssessmentStats } from './AssessmentStats.tsx';
import { DurationAnalytics } from './DurationAnalytics.tsx';
import { TabBar, useTab, type TabDef } from './Tabs.tsx';

const TABS: TabDef[] = [
  { id: 'list', label: 'รายการและการตั้งค่า' },
  { id: 'usage', label: 'สถิติการใช้งาน' },
  { id: 'duration', label: 'ระยะเวลาการทำ' }
];

export function AssessmentManagement() {
  const [tab, setTab] = useTab(TABS);
  return (
    <div className="a-stackv">
      <TabBar tabs={TABS} active={tab} onChange={setTab} label="จัดการแบบประเมิน" />
      {tab === 'list' && <AssessmentConfig />}
      {tab === 'usage' && <AssessmentStats />}
      {tab === 'duration' && <DurationAnalytics />}
    </div>
  );
}
