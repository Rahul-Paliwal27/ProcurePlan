'use client';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
import { useRecords } from '../../../components/data';
import { date, money } from '../../../lib/api';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../components/ui';

function Overview() {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const orgId = identity?.active_membership?.org_id;
  const invitations = useRecords(role === 'contractor' ? '/v2/invitations' : null, identity?.active_membership?.id);
  const requests = useRecords(role === 'supplier' ? '/v2/requests' : null, identity?.active_membership?.id);
  const orders = useRecords(role === 'supplier' ? '/v2/orders' : null, identity?.active_membership?.id);
  if (role !== 'contractor' && role !== 'supplier') return <Empty title="Contractor or supplier workspace required" />;
  const acted = invitations.rows.filter(row => row.status !== 'PENDING');
  const responded = requests.rows.filter(row => row.responded_count > 0 || row.status !== 'OPEN');
  return <>
    <div className="page-heading"><div><span className="eyebrow">{role === 'contractor' ? 'Contractor' : 'Supplier'} workspace</span><h1>Overview</h1><p>{role === 'contractor' ? 'Projects you have accepted, quoted or been awarded.' : 'Requests you answered and orders released to your organization.'}</p></div></div>
    {role === 'contractor' ? <Section title="Your project work"><div className="v2-content"><ErrorNotice error={invitations.error} />{invitations.loading ? <Loading /> : !acted.length ? <Empty title="No active projects yet">Accept a Marketplace invitation to begin.</Empty> : <Table rows={acted} columns={[
      { title: 'Project', render: row => <><strong>{row.project?.name}</strong><small>{row.project?.customer_name} · {row.project?.category}</small></> },
      { title: 'Location / target', render: row => <>{row.project?.region}<small>{date(row.project?.target_completion_date)}</small></> },
      { title: 'Response', render: row => <Status value={row.status} /> },
      { title: 'Next', render: row => row.project?.awarded_contractor_org_id === orgId ? <Link className="button secondary" href={`/marketplace/projects/${row.project.id}/execution`}>Execution</Link> : <Link className="button secondary" href={`/marketplace/invitations/${row.id}`}>Open Proposal</Link> },
    ]} />}</div></Section> : <>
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
