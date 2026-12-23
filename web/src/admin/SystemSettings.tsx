// Settings, system status, audit log and the signed-in person's own account.
import { Settings } from './Manage.tsx';
import { AuditLog } from './AuditLog.tsx';
import { SystemStatus } from './SystemStatus.tsx';
import { Account } from './Account.tsx';
import { TabBar, useTab, type TabDef } from './Tabs.tsx';
import { useStaff } from './staff.tsx';

export function SystemSettings() {
  const { staff } = useStaff();
  const tabs: TabDef[] = [
    { id: 'settings', label: 'ตั้งค่าระบบ' },
    ...(staff.role === 'admin' ? [{ id: 'system', label: 'สถานะระบบ' }, { id: 'audit', label: 'ประวัติการใช้งาน' }] : []),
    { id: 'account', label: 'บัญชีของฉัน' }
  ];
  const [tab, setTab] = useTab(tabs);
  return (
    <div className="a-stackv">
      <TabBar tabs={tabs} active={tab} onChange={setTab} label="ตั้งค่าระบบ" />
      {tab === 'settings' && <Settings />}
      {tab === 'system' && <SystemStatus />}
      {tab === 'audit' && <AuditLog />}
      {tab === 'account' && <Account />}
    </div>
  );
}
