// Tabs kept in the address (?tab=) so a view can be bookmarked, shared and reached with the back button.
import { useSearchParams } from 'react-router-dom';

export interface TabDef { id: string; label: string }

export function useTab(tabs: TabDef[]): [string, (id: string) => void] {
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  const active = tabs.some((t) => t.id === wanted) ? wanted! : tabs[0].id;
  const set = (id: string) => {
    const next = new URLSearchParams(params);
    if (id === tabs[0].id) next.delete('tab'); else next.set('tab', id);
    next.delete('a');
    setParams(next, { replace: true });
  };
  return [active, set];
}

export function TabBar({ tabs, active, onChange, label }: { tabs: TabDef[]; active: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="a-tabs no-print" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={active === t.id} onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}
