import { AlertCircle, CheckCircle2, Clock, XCircle } from 'lucide-react';

export function StatusTag({ status }: { status: string }) {
  if (
    status === 'Open' ||
    status === 'Active' ||
    status === 'Accepted' ||
    status === 'Confirmed'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        {status}
      </span>
    );
  }

  if (
    status === 'Pending' ||
    status === 'In Progress' ||
    status === 'Completed — Awaiting Confirmation' ||
    status === 'Filled'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
        {status}
      </span>
    );
  }

  if (status === 'Rejected' || status === 'Cancelled' || status === 'Disputed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 whitespace-nowrap">
        <AlertCircle className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
        {status}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
      {status}
    </span>
  );
}
