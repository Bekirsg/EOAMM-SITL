/**
 * App.tsx — Root application component for EOAMM-SITL Dashboard.
 *
 * FIX: Changed root div from "min-h-screen" to "h-screen overflow-hidden".
 *
 * REASON: Dashboard uses h-full internally. If the root is min-h-screen
 * (which allows growth) and we add mt-9 for the banner, the inner Dashboard
 * at h-screen pushes the total height to 36px + 100vh, overflowing the
 * viewport and creating a vertical scroll. h-screen + overflow-hidden
 * locks everything to exactly the viewport — no escaping.
 *
 * ConnectionBanner is fixed-position (z-50) so it overlays the dashboard
 * header when disconnected — no layout shift needed.
 */
 
import { useRosConnection } from '@/hooks/useRosConnection'
import { Dashboard } from '@/components/layout/Dashboard'
import { useRosStore } from '@/store/rosStore'
import type { ConnectionStatus } from '@/types/ros'
 
// ── Connection status banner ───────────────────────────────────────────────
function ConnectionBanner({ status }: { status: ConnectionStatus }) {
  if (status === 'connected') return null
 
  const config = {
    disconnected: {
      bg: 'bg-red-500/20 border-red-500/40',
      dot: 'bg-red-400',
      text: 'Disconnected from ROS bridge — waiting for ws://localhost:9090',
    },
    reconnecting: {
      bg: 'bg-amber-500/20 border-amber-500/40',
      dot: 'bg-amber-400 animate-pulse',
      text: 'Reconnecting to ROS bridge...',
    },
    connected: { bg: '', dot: '', text: '' },
  }[status]
 
  return (
    <div
      className={`fixed top-0 left-0 right-0 z-50 flex items-center gap-2 px-4 py-2
                  border-b text-sm font-medium ${config.bg}`}
    >
      <span className={`status-dot ${config.dot}`} />
      <span className="text-white/80">{config.text}</span>
    </div>
  )
}
 
// ── Root App ───────────────────────────────────────────────────────────────
export default function App() {
  useRosConnection()
  const connectionStatus = useRosStore((s) => s.connectionStatus)
 
  return (
    // FIX: h-screen overflow-hidden — hard boundary at exactly 100vh.
    // Dashboard fills this with h-full. Nothing can push past the viewport.
    // ConnectionBanner is fixed-position so it doesn't affect layout flow.
    <div
      className="h-screen overflow-hidden"
      style={{
        background: 'var(--color-bg-base)',
        color: 'var(--color-text-primary)',
      }}
    >
      <ConnectionBanner status={connectionStatus} />
      <Dashboard />
    </div>
  )
}

