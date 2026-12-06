import { AlertCircle, CheckCircle2, Clock, PlayCircle, ShieldCheck, XCircle } from 'lucide-react';

export function StatusTag({ status }: { status: string }) {
  if (status === 'Open' || status === 'Active' || status === 'Accepted' || status === 'Completed') {
    const Icon = status === 'Completed' ? ShieldCheck : CheckCircle2;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 whitespace-nowrap">
        <Icon className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        {status}
      </span>
    );
  }

  if (status === 'In Progress' || status === 'Request Sent') {
    const Icon = status === 'In Progress' ? PlayCircle : Clock;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] whitespace-nowrap">
        <Icon className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
        {status}
      </span>
    );
  }

  if (status === 'Awaiting Confirmation' || status === 'Filled') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
        {status}
      </span>
    );
  }

  if (status === 'Rejected' || status === 'Cancelled' || status === 'Issue Reported') {
    const Icon = status === 'Issue Reported' ? AlertCircle : XCircle;
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 whitespace-nowrap">
        <Icon className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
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
