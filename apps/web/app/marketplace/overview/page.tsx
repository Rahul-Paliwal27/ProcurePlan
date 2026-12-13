'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
import { useRecords } from '../../../components/data';
import { api, date, instant, money } from '../../../lib/api';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../components/ui';

type Row = Record<string, any>;

function summarizeLine(line: Row, requestDetails: Row[], missing: Set<string>, projectName: string, invitationId: string) {
  const entries = requestDetails.flatMap(request => (request.lines || [])
    .filter((entry: Row) => entry.bom_line_id === line.id)
    .map((entry: Row) => ({ request, entry, response: entry.response })));
  const confirmed = entries.filter(({ response }) => response?.status === 'CONFIRMED');
  const usable = confirmed.filter(({ response }) => response.data?.specification === line.specification
    && response.data?.unit === line.unit
    && Number(response.data?.quantity) >= Number(line.quantity)
    && response.data?.delivery_date <= line.required_by
    && new Date(response.data?.valid_until || 0).getTime() > Date.now());
  const best = [...usable].sort((left, right) => Number(left.response.data.unit_price_inr) - Number(right.response.data.unit_price_inr))[0];
  const pending = entries.filter(({ response }) => !response).length;
  const declined = entries.filter(({ response }) => response?.status === 'DECLINED').length;
  const covered = !missing.has(line.id);
  const quantity = covered ? String(line.quantity) : String(Math.min(Number(line.quantity), Math.max(0, ...usable.map(({ response }) => Number(response.data.quantity)))));
  return {
    id: `${invitationId}:${line.id}`, invitation_id: invitationId, project_name: projectName,
    item_name: line.item_name, required: `${line.quantity} ${line.unit}`,
    contacted: new Set(entries.map(({ request }) => request.supplier_org_id)).size,
    confirmed: confirmed.length, pending, declined,
    confirmed_names: [...new Set(confirmed.map(({ request }) => request.supplier_name))],
    best_price: best?.response.data.unit_price_inr || null,
    lead_days: best?.entry.data?.indicative_offer?.lead_days ?? null,
    delivery_date: best?.response.data.delivery_date || null,
    coverage: `${quantity} / ${line.quantity} ${line.unit}`, covered,
    status: covered ? 'COVERED' : pending ? 'AWAITING_CONFIRMATION' : entries.length ? 'NEEDS_ANOTHER_SUPPLIER' : 'NOT_REQUESTED',
    request_ids: [...new Set(entries.map(({ request }) => request.id))],
  };
}

function Overview() {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const orgId = identity?.active_membership?.org_id;
  const workspaceId = identity?.active_membership?.id || '';
  const invitations = useRecords(role === 'contractor' ? '/v2/invitations' : null, identity?.active_membership?.id);
  const requests = useRecords(role === 'supplier' || role === 'contractor' ? '/v2/requests' : null, identity?.active_membership?.id);
  const orders = useRecords(role === 'supplier' ? '/v2/orders' : null, identity?.active_membership?.id);
  const [refreshToken, setRefreshToken] = useState(0);
  const [sourcing, setSourcing] = useState<{ workspaceId: string; rows: Row[]; loading: boolean; error: unknown }>({ workspaceId: '', rows: [], loading: false, error: null });
  const visibleSourcing = sourcing.workspaceId === workspaceId ? sourcing : { rows: [] as Row[], loading: true, error: null };
  const sourcingKey = role === 'contractor'
    ? `${refreshToken}:${invitations.rows.map(row => `${row.id}:${row.status}:${row.project?.revision}`).join('|')}::${requests.rows.map(row => `${row.id}:${row.status}:${row.responded_count}`).join('|')}`
    : '';
  useEffect(() => {
    if (role !== 'contractor') { setSourcing({ workspaceId, rows: [], loading: false, error: null }); return; }
    if (invitations.loading || requests.loading) return;
    const active = invitations.rows.filter(row => ['SOURCING', 'ACCEPTED', 'BID_SUBMITTED'].includes(row.status));
    if (!active.length) { setSourcing({ workspaceId, rows: [], loading: false, error: null }); return; }
    let cancelled = false;
    setSourcing({ workspaceId, rows: [], loading: true, error: null });
    async function load() {
      try {
        const groups = await Promise.all(active.map(async invitation => {
          const detail = await api<Row>(`/v2/invitations/${invitation.id}`);
          const proposal = detail.proposal;
          if (!proposal) return [];
          const currentRequests = requests.rows.filter(row => row.invitation_id === invitation.id
            && row.proposal_bom_id === proposal.id && row.status === 'OPEN');
          const [readiness, requestDetails] = await Promise.all([
            api<Row>(`/v2/invitations/${invitation.id}/readiness`),
            Promise.all(currentRequests.map(row => api<Row>(`/v2/requests/${row.id}`))),
          ]);
          const missing = new Set<string>(readiness.missing_line_ids || []);
          return (proposal.data?.lines || []).map((line: Row) => summarizeLine(
            line, requestDetails, missing, invitation.project?.name || detail.project?.name || 'Project', invitation.id,
          ));
        }));
        if (!cancelled) setSourcing({ workspaceId, rows: groups.flat(), loading: false, error: null });
      } catch (error) {
        if (!cancelled) setSourcing({ workspaceId, rows: [], loading: false, error });
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [role, workspaceId, sourcingKey, invitations.loading, requests.loading]);
  if (role !== 'contractor' && role !== 'supplier') return <Empty title="Contractor or supplier workspace required" />;
  const counts = Object.fromEntries(['PENDING', 'SOURCING', 'ACCEPTED', 'BID_SUBMITTED', 'DECLINED', 'NOT_SELECTED']
    .map(status => [status, invitations.rows.filter(row => row.status === status).length]));
  const responded = requests.rows.filter(row => row.responded_count > 0 || row.status !== 'OPEN');
  return <>
    <div className="page-heading"><div><span className="eyebrow">{role === 'contractor' ? 'Contractor' : 'Supplier'} workspace</span><h1>Overview</h1><p>{role === 'contractor' ? 'Review invitations, prepare sourcing, accept after confirmation and submit bids.' : 'Requests you answered and orders released to your organization.'}</p></div></div>
    {role === 'contractor' ? <><div className="v2-summary">
      <div><span>Pending review</span><strong>{counts.PENDING}</strong></div>
      <div><span>Preparing and sourcing</span><strong>{counts.SOURCING}</strong></div>
      <div><span>Formally accepted</span><strong>{counts.ACCEPTED}</strong></div>
      <div><span>Bids submitted</span><strong>{counts.BID_SUBMITTED}</strong></div>
      <div><span>Declined</span><strong>{counts.DECLINED}</strong></div>
      <div><span>Not selected</span><strong>{counts.NOT_SELECTED}</strong></div>
    </div><Section title="Invitations and project work"><div className="v2-content"><ErrorNotice error={invitations.error} />{invitations.loading ? <Loading /> : !invitations.rows.length ? <Empty title="No invitations yet">New simulated invitations will appear here.</Empty> : <Table rows={invitations.rows} columns={[
      { title: 'Project', render: row => <><strong>{row.project?.name}</strong><small>{row.project?.customer_name} · {row.project?.category}</small></> },
      { title: 'Location / target', render: row => <>{row.project?.region}<small>{date(row.project?.target_completion_date)}</small></> },
      { title: 'Status', render: row => <><Status value={row.status} /><small>{row.status === 'SOURCING' ? `Supplier confirmations by ${instant(row.supplier_deadline)}` : row.status === 'PENDING' ? `Prepare by ${instant(row.supplier_deadline)}` : row.status === 'ACCEPTED' ? `Bid by ${instant(row.bid_deadline)}` : ''}</small></> },
      { title: 'Next', render: row => row.project?.awarded_contractor_org_id === orgId ? <Link className="button secondary" href={`/marketplace/projects/${row.project.id}/execution`}>Execution</Link> : <Link className="button secondary" href={`/marketplace/invitations/${row.id}`}>{row.status === 'PENDING' ? 'Review invitation' : row.status === 'SOURCING' ? 'Continue sourcing' : row.status === 'ACCEPTED' ? 'Submit bid' : 'View record'}</Link> },
    ]} />}</div></Section>
      <Section title="Material sourcing status" eyebrow="Current proposal lines" actions={<button type="button" className="button secondary" onClick={() => { void Promise.all([invitations.refresh(), requests.refresh()]).then(() => setRefreshToken(value => value + 1)); }}>Refresh status</button>}><div className="v2-content">
        <ErrorNotice error={requests.error || visibleSourcing.error} />
        {invitations.loading || requests.loading || visibleSourcing.loading ? <Loading /> : !visibleSourcing.rows.length ? <Empty title="No sourcing in progress">Start a private proposal from an invitation to track supplier responses here.</Empty> : <>
          <div className="v2-summary"><div><span>Required equipment lines</span><strong>{visibleSourcing.rows.length}</strong></div>
            <div><span>Fully covered</span><strong>{visibleSourcing.rows.filter(row => row.covered).length}</strong></div>
            <div><span>Awaiting confirmation</span><strong>{visibleSourcing.rows.filter(row => !row.covered && row.pending > 0).length}</strong></div>
            <div><span>Without a suitable supplier</span><strong>{visibleSourcing.rows.filter(row => !row.covered && row.pending === 0).length}</strong></div></div>
          {invitations.rows.filter(row => ['SOURCING', 'ACCEPTED', 'BID_SUBMITTED'].includes(row.status)).map(invitation => {
            const lines = visibleSourcing.rows.filter(row => row.invitation_id === invitation.id);
            if (!lines.length) return null;
            return <details key={invitation.id} open={invitation.status === 'SOURCING'}><summary><strong>{invitation.project?.name}</strong> · {lines.filter(row => row.covered).length}/{lines.length} lines covered · supplier response by {instant(invitation.supplier_deadline)}</summary>
              <Table rows={lines} columns={[
                { title: 'Equipment', render: row => row.item_name },
                { title: 'Required', render: row => row.required },
                { title: 'Suppliers contacted', render: row => row.contacted },
                { title: 'Confirmed / pending / declined', render: row => <>{row.confirmed} / {row.pending} / {row.declined}<small>{row.confirmed_names.join(', ')}</small></> },
                { title: 'Best confirmed unit price', render: row => money(row.best_price) },
                { title: 'Lead / delivery', render: row => row.delivery_date ? <>{row.lead_days == null ? '—' : `${row.lead_days} catalog days`}<small>Confirmed delivery {date(row.delivery_date)}</small></> : '—' },
                { title: 'Quantity coverage', render: row => row.coverage },
                { title: 'Sourcing status', render: row => <Status value={row.status} /> },
                { title: 'Responses', render: row => row.request_ids.length ? row.request_ids.map((requestId: string) => <div key={requestId}><Link className="text-link" href={`/marketplace/requests/${requestId}`}>Open request</Link></div>) : <Link className="text-link" href={`/marketplace/invitations/${invitation.id}`}>Find suppliers</Link> },
              ]} />
            </details>;
          })}
        </>}
      </div></Section></> : <>
      <Section title="Answered requests"><div className="v2-content"><ErrorNotice error={requests.error} />{requests.loading ? <Loading /> : !responded.length ? <Empty title="No responses yet" /> : <Table rows={responded} columns={[
        { title: 'Project', render: row => <><strong>{row.project_name}</strong><small>{row.contractor_name}</small></> },
        { title: 'Items', render: row => `${row.responded_count} of ${row.line_count} answered` },
        { title: 'Deadline', render: row => date(row.deadline) },
        { title: 'Status', render: row => <Status value={row.status} /> },
        { title: '', render: row => <Link className="button secondary" href={`/marketplace/requests/${row.id}`}>Open Request</Link> },
      ]} />}</div></Section>
      <Section title="Released orders"><div className="v2-content"><ErrorNotice error={orders.error} />{orders.loading ? <Loading /> : !orders.rows.length ? <Empty title="No orders released yet" /> : <Table rows={orders.rows} columns={[
        { title: 'Project', render: row => row.project_name },
        { title: 'Equipment', render: row => `${row.lines?.length || 0} items` },
        { title: 'Order amount', render: row => money(row.total_inr) },
        { title: 'Status', render: row => <Status value={row.status} /> },
        { title: '', render: row => <Link className="button secondary" href={`/marketplace/orders/${row.id}?project=${row.project_id}`}>Manage Delivery</Link> },
      ]} />}</div></Section>
    </>}
  </>;
}
export default function OverviewPage() { return <Shell><Overview /></Shell>; }
