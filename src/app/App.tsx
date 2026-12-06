import { useState } from 'react';
import { AppShell, type DestinationId } from '@/components/layout/AppShell';
import { DecisionsView } from '@/features/decisions/DecisionsView';
import { FacilitiesView } from '@/features/facilities/FacilitiesView';
import { MedicinesView } from '@/features/medicines/MedicinesView';
import { OverviewView } from '@/features/overview/OverviewView';
import { useScenarioSimulation } from '@/hooks/useScenarioSimulation';

export function App() {
  const [activeDestination, setActiveDestination] = useState<DestinationId>('overview');
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);

  const {
    scenarioId,
    evaluation,
    proposals,
    recoveryNotice,
    feedback,
    switchScenario,
    resetScenario,
    performTransferAction,
    dismissRecoveryNotice,
    dismissFeedback,
  } = useScenarioSimulation();

  const urgentCount =
    proposals.filter((p) => p.status === 'proposed' || p.status === 'approved' || p.status === 'dispatched').length +
    evaluation.procurement.actionRequired.length;

  return (
    <AppShell
      activeDestination={activeDestination}
      onSelectDestination={setActiveDestination}
      scenarioId={scenarioId}
      referenceDate={evaluation.scenario.referenceDate}
      scenarioVersion={evaluation.scenario.version}
      onSwitchScenario={(nextId) => {
        setSelectedProposalId(null);
        switchScenario(nextId);
      }}
      onResetScenario={() => {
        setSelectedProposalId(null);
        resetScenario();
      }}
      recoveryNotice={recoveryNotice}
      onDismissRecoveryNotice={dismissRecoveryNotice}
      feedback={feedback}
      onDismissFeedback={dismissFeedback}
      urgentCount={urgentCount}
    >
      {activeDestination === 'overview' && (
        <OverviewView
          evaluation={evaluation}
          proposals={proposals}
          onInspectProposal={(proposalId) => {
            setSelectedProposalId(proposalId);
            setActiveDestination('decisions');
          }}
          onOpenDecisions={() => setActiveDestination('decisions')}
        />
      )}

      {activeDestination === 'facilities' && <FacilitiesView evaluation={evaluation} />}

      {activeDestination === 'medicines' && <MedicinesView evaluation={evaluation} />}

      {activeDestination === 'decisions' && (
        <DecisionsView
          evaluation={evaluation}
          proposals={proposals}
          selectedProposalId={selectedProposalId}
          onSelectProposalId={setSelectedProposalId}
          onTransferAction={performTransferAction}
        />
      )}
    </AppShell>
  );
}
