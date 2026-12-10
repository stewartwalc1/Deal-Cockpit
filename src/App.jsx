import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout.jsx';
import { RunsProvider } from './runs/RunsProvider.jsx';
import StageGate from './components/StageGate.jsx';
import DealsDashboard from './pages/DealsDashboard.jsx';
import IntakePortal from './pages/IntakePortal.jsx';
import TriageDashboard from './pages/TriageDashboard.jsx';
import StrategyViewer from './pages/StrategyViewer.jsx';
import StoryboardCanvas from './pages/StoryboardCanvas.jsx';
import SolutionSignOff from './pages/SolutionSignOff.jsx';
import DeliveryDashboard from './pages/DeliveryDashboard.jsx';

export default function App() {
  return (
    // Runs live above the routes so they keep going while you move between pages.
    <RunsProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DealsDashboard />} />
          <Route path="new" element={<IntakePortal />} />
          <Route path="intake" element={<Navigate to="/new" replace />} />
          <Route path="deal/:dealId">
            <Route index element={<Navigate to="triage" replace />} />
            <Route path="triage" element={<StageGate stage="triage"><TriageDashboard /></StageGate>} />
            <Route path="strategy" element={<StageGate stage="strategy"><StrategyViewer /></StageGate>} />
            <Route path="signoff" element={<StageGate stage="signoff"><SolutionSignOff /></StageGate>} />
            <Route path="storyboard" element={<StageGate stage="storyboard"><StoryboardCanvas /></StageGate>} />
            <Route path="delivery" element={<StageGate stage="delivery"><DeliveryDashboard /></StageGate>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </RunsProvider>
  );
}
