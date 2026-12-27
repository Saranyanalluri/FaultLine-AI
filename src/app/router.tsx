import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppShell } from './AppShell';

const CommandCenterPage = lazy(() =>
  import('../features/command-center/CommandCenterPage').then((module) => ({
    default: module.CommandCenterPage,
  })),
);
const PolicyStudioPage = lazy(() =>
  import('../features/policy-studio/PolicyStudioPage').then((module) => ({
    default: module.PolicyStudioPage,
  })),
);
const StressTestLabPage = lazy(() =>
  import('../features/stress-test/StressTestLabPage').then((module) => ({
    default: module.StressTestLabPage,
  })),
);
const FailureExplorerPage = lazy(() =>
  import('../features/failure-explorer/FailureExplorerPage').then((module) => ({
    default: module.FailureExplorerPage,
  })),
);
const ProofInspectorPage = lazy(() =>
  import('../features/proof-inspector/ProofInspectorPage').then((module) => ({
    default: module.ProofInspectorPage,
  })),
);
const AdaptiveArenaPage = lazy(() =>
  import('../features/adaptive-arena/AdaptiveArenaPage').then((module) => ({
    default: module.AdaptiveArenaPage,
  })),
);
const FailureMinimizerPage = lazy(() =>
  import('../features/failure-minimizer/FailureMinimizerPage').then((module) => ({
    default: module.FailureMinimizerPage,
  })),
);
const CorrectionLabPage = lazy(() =>
  import('../features/correction-lab/CorrectionLabPage').then((module) => ({
    default: module.CorrectionLabPage,
  })),
);
const TransferAnalysisPage = lazy(() =>
  import('../features/transfer-analysis/TransferAnalysisPage').then((module) => ({
    default: module.TransferAnalysisPage,
  })),
);
const FairnessAuditorPage = lazy(() =>
  import('../features/fairness-auditor/FairnessAuditorPage').then((module) => ({
    default: module.FairnessAuditorPage,
  })),
);
const ExperimentRegistryPage = lazy(() =>
  import('../features/experiment-registry/ExperimentRegistryPage').then((module) => ({
    default: module.ExperimentRegistryPage,
  })),
);
const SystemSettingsPage = lazy(() =>
  import('../features/system-settings/SystemSettingsPage').then((module) => ({
    default: module.SystemSettingsPage,
  })),
);
const NotFoundPage = lazy(() =>
  import('../features/not-found/NotFoundPage').then((module) => ({
    default: module.NotFoundPage,
  })),
);

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<CommandCenterPage />} />
        <Route path="/policies" element={<PolicyStudioPage />} />
        <Route path="/stress-test" element={<StressTestLabPage />} />
        <Route path="/failures" element={<FailureExplorerPage />} />
        <Route path="/proofs" element={<ProofInspectorPage />} />
        <Route path="/adaptive" element={<AdaptiveArenaPage />} />
        <Route path="/minimizer" element={<FailureMinimizerPage />} />
        <Route path="/correction" element={<CorrectionLabPage />} />
        <Route path="/transfer" element={<TransferAnalysisPage />} />
        <Route path="/fairness" element={<FairnessAuditorPage />} />
        <Route path="/experiments" element={<ExperimentRegistryPage />} />
        <Route path="/settings" element={<SystemSettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
