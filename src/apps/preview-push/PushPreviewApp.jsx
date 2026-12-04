import React, { useEffect, useMemo, useState } from 'react';
import ManagerShell from '../manager/ManagerShell.jsx';
import { MANAGER_GROUPS } from '../manager/managerNavigation.js';
import NotificationsScreen from '../manager/screens/notifications/NotificationsScreen.jsx';
import CampaignComposer from '../manager/screens/notifications/CampaignComposer.jsx';
import CampaignDetail from '../manager/screens/notifications/CampaignDetail.jsx';
import OrderAlertsSettings from '../manager/screens/notifications/OrderAlertsSettings.jsx';
import { EmptyState } from '../shared/ui.jsx';
import CustomerScreens from './CustomerScreens.jsx';
import { PREVIEW_CAMPAIGNS, PREVIEW_ORDER_ALERTS, PREVIEW_QUIET_HOURS } from './fixtures.js';

/*
 * Push notifications design preview with SIMULATED data. Imports no Firebase,
 * FCM or SICAR code. Served only by the Vite dev server at /preview-push.html;
 * not part of `npm run build`. Screens are picked with the URL hash.
 */

const SCREENS = [
  { id: 'campanas', label: 'Notificaciones' },
  { id: 'redactar', label: 'Redactar' },
  { id: 'historial', label: 'Historial' },
  { id: 'automaticos', label: 'Avisos de pedidos' },
  { id: 'cliente', label: 'Lo que ve el cliente' },
];
const PREVIEW_BAR_HEIGHT = 44;
/* Sheets open below the preview bar so its links stay usable. */
const PREVIEW_CSS = `.sm-app .sm-sheet-scrim { top: ${PREVIEW_BAR_HEIGHT}px; }`;
const SCREEN_IDS = SCREENS.map((screen) => screen.id);
const readScreen = () => {
  const fromHash = window.location.hash.replace('#', '');
  const fromQuery = new URLSearchParams(window.location.search).get('screen');
  if (SCREEN_IDS.includes(fromHash)) return fromHash;
  return SCREEN_IDS.includes(fromQuery) ? fromQuery : 'campanas';
};

/* Marketing gains one tool; the rest of the map is unchanged. */
const PREVIEW_GROUPS = MANAGER_GROUPS.map((group) =>
  group.id === 'marketing'
    ? {
        ...group,
        tools: [
          ...group.tools,
          { id: 'notificaciones', label: 'Notificaciones', today: 'No existe', source: 'new: push-send + pushCampaigns', roles: ['admin'] },
        ],
      }
    : group
);

function ScreenSwitcher({ current }) {
  return (
    <nav
      aria-label="Pantallas de la vista previa"
      style={{
        position: 'relative',
        zIndex: 80,
        boxSizing: 'border-box',
        height: PREVIEW_BAR_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 12px',
        overflowX: 'auto',
        background: '#fff7d6',
        borderBottom: '1px solid #e6cf7a',
        font: '600 13px/1.3 system-ui, sans-serif',
        color: '#5c4700',
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ marginRight: 6 }}>Vista previa con datos simulados</span>
      {SCREENS.map((screen) => (
        <a
          key={screen.id}
          href={`#${screen.id}`}
          aria-current={screen.id === current ? 'page' : undefined}
          style={{
            flex: 'none',
            padding: '6px 10px',
            borderRadius: 999,
            textDecoration: 'none',
            color: screen.id === current ? '#fff' : '#071e35',
            background: screen.id === current ? '#071e35' : '#fff',
            border: '1px solid #d9c27a',
          }}
        >
          {screen.label}
        </a>
      ))}
    </nav>
  );
}

function ManagerPreview({ screen }) {
  const [toolId, setToolId] = useState('notificaciones');
  const [enabled, setEnabled] = useState(false);
  const [view, setView] = useState(screen === 'historial' ? 'sent' : 'pending');
  const [composer, setComposer] = useState(screen === 'redactar' ? { campaign: PREVIEW_CAMPAIGNS[0] } : null);
  const [detail, setDetail] = useState(screen === 'historial' ? PREVIEW_CAMPAIGNS.find((item) => item.id === 'c3') : null);
  const [alertsOpen, setAlertsOpen] = useState(screen === 'automaticos');
  const alerts = useMemo(() => PREVIEW_ORDER_ALERTS, []);

  return (
    <ManagerShell
      groups={PREVIEW_GROUPS}
      activeGroupId="marketing"
      activeToolId={toolId}
      username="admin"
      role="admin"
      onNavigate={(groupId, nextTool) => {
        if (groupId === 'marketing') setToolId(nextTool);
      }}
    >
      {toolId === 'notificaciones' ? (
        <NotificationsScreen
          campaigns={PREVIEW_CAMPAIGNS}
          orderAlerts={alerts}
          enabled={enabled}
          onToggleEnabled={setEnabled}
          view={view}
          onViewChange={setView}
          onCreate={() => setComposer({ campaign: null })}
          onOpen={(campaign) => (campaign.status === 'sent' || campaign.status === 'canceled' ? setDetail(campaign) : setComposer({ campaign }))}
          onConfigureAlerts={() => setAlertsOpen(true)}
        />
      ) : (
        <div className="sm-page">
          <EmptyState title="Esta herramienta no es parte de esta vista previa">
            Volvé a Notificaciones en la fila de herramientas.
          </EmptyState>
        </div>
      )}

      {composer && (
        <CampaignComposer
          campaign={composer.campaign}
          quietHours={PREVIEW_QUIET_HOURS}
          onClose={() => setComposer(null)}
          onSave={() => setComposer(null)}
        />
      )}
      {detail && (
        <CampaignDetail
          campaign={detail}
          onClose={() => setDetail(null)}
          onDuplicate={() => {
            setComposer({ campaign: { ...detail, status: 'draft' } });
            setDetail(null);
          }}
        />
      )}
      {alertsOpen && (
        <OrderAlertsSettings
          alerts={alerts}
          quietHours={PREVIEW_QUIET_HOURS}
          onClose={() => setAlertsOpen(false)}
          onSave={() => setAlertsOpen(false)}
        />
      )}
    </ManagerShell>
  );
}

export default function PushPreviewApp() {
  const [screen, setScreen] = useState(readScreen);
  useEffect(() => {
    const onHashChange = () => {
      setScreen(readScreen());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return (
    <>
      <style>{PREVIEW_CSS}</style>
      <ScreenSwitcher current={screen} />
      <div key={screen}>{screen === 'cliente' ? <CustomerScreens /> : <ManagerPreview screen={screen} />}</div>
    </>
  );
}
