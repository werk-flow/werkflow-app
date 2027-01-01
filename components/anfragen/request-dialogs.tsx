import { AttachRequestDialog } from './attach-request-dialog';
import { CloseRequestDialog } from './close-request-dialog';
import { ConvertRequestDialog } from './convert-request-dialog';
import { ConvertRequestToServiceDialog } from './convert-request-to-service-dialog';
import { EditRequestDialog } from './edit-request-dialog';
import { MatchRequestDialog } from './match-request-dialog';
import type { RequestDetailData } from './request-detail-content';
import type { RequestDialog } from './request-header-actions';
import type { RequestCustomer } from './use-request-detail-actions';

interface RequestDialogsProps {
  data: RequestDetailData;
  openDialog: RequestDialog | null;
  onOpenDialogChange: (dialog: RequestDialog | null) => void;
  /** Fires after the server confirmed a dialog's change. */
  onSaved: () => void;
  onAssignCustomer: (customer: RequestCustomer) => Promise<boolean>;
}

/** The dialogs the request's actions open, one at a time. */
export function RequestDialogs({
  data,
  openDialog,
  onOpenDialogChange,
  onSaved,
  onAssignCustomer,
}: RequestDialogsProps) {
  const openChange = (dialog: RequestDialog) => (open: boolean) => onOpenDialogChange(open ? dialog : null);
  const { request } = data;
  return (
    <>
      {openDialog === 'service' && request.clientId && request.siteId && (
        <ConvertRequestToServiceDialog requestId={request.id} onOpenChange={openChange('service')} />
      )}
      {openDialog === 'match' && (
        <MatchRequestDialog onOpenChange={openChange('match')} onAssign={onAssignCustomer} />
      )}
      <ConvertRequestDialog
        request={request}
        requestClient={
          request.clientId && data.clientName ? { id: request.clientId, name: data.clientName } : null
        }
        requestSiteAddress={data.siteAddress}
        open={openDialog === 'convert'}
        onOpenChange={openChange('convert')}
        onSaved={onSaved}
      />
      <AttachRequestDialog
        requestId={request.id}
        open={openDialog === 'attach'}
        onOpenChange={openChange('attach')}
        onSaved={onSaved}
      />
      <CloseRequestDialog
        requestId={request.id}
        open={openDialog === 'close'}
        onOpenChange={openChange('close')}
        onSaved={onSaved}
      />
      <EditRequestDialog
        request={request}
        assignees={data.assignees}
        assigneeName={data.assigneeName}
        open={openDialog === 'edit'}
        onOpenChange={openChange('edit')}
        onSaved={onSaved}
      />
    </>
  );
}
