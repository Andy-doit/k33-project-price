import { EditCandidateModal, ProvenanceModal, AuditLogModal } from '@/components/blocks/CandidateModals';
import type { IntakeGateModel } from './useIntakeGate';

export function GateModals({ model }: { model: IntakeGateModel }) {
  const {
    editingItem, editRate, setEditRate, editFuel, setEditFuel, editFuelPercent, setEditFuelPercent,
    editVat, setEditVat, editVatPercent, setEditVatPercent, editNotes, setEditNotes, editError,
    setEditError, inspectingItem, auditItemId, closeModals, isBatchLocked, itemLogs, isLoadingLogs,
    editMutation, openEdit, handleSaveEdit,
  } = model;
  return (
    <>
      <EditCandidateModal
        item={editingItem}
        editRate={editRate}
        editFuel={editFuel}
        editFuelPercent={editFuelPercent}
        editVat={editVat}
        editVatPercent={editVatPercent}
        editNotes={editNotes}
        editError={editError}
        isSaving={editMutation.isPending}
        onChangeRate={(val) => {
          setEditRate(val);
          setEditError(null);
        }}
        onChangeFuel={setEditFuel}
        onChangeFuelPercent={setEditFuelPercent}
        onChangeVat={setEditVat}
        onChangeVatPercent={setEditVatPercent}
        onChangeNotes={setEditNotes}
        onSave={() => void handleSaveEdit()}
        onClose={closeModals}
      />
      <ProvenanceModal
        item={inspectingItem}
        isBatchLocked={isBatchLocked}
        onEditItem={openEdit}
        onClose={closeModals}
      />
      <AuditLogModal
        itemId={auditItemId}
        logs={itemLogs}
        isLoading={isLoadingLogs}
        onClose={closeModals}
      />
    </>
  );
}
