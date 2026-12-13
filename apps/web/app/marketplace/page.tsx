'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Shell } from '../../components/shell';
import { useAuth } from '../../components/auth';
import { useRecords } from '../../components/data';
import { date, instant, money } from '../../lib/api';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../components/ui';

function Home() {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const path = role === 'customer' ? '/v2/projects' : role === 'contractor' ? '/v2/invitations' : role === 'supplier' ? '/v2/requests' : null;
  const records = useRecords(path, identity?.active_membership?.id);
  const [filter, setFilter] = useState('All Projects');
  const [search, setSearch] = useState('');
  const source = records.rows;
  const rows = source.filter(row => {
    if (role === 'contractor' && !['PENDING', 'SOURCING'].includes(row.status)) return false;
    if (role === 'supplier' && (row.status !== 'OPEN' || row.responded_count >= row.line_count)) return false;
    if (role === 'customer') {
      if (filter === 'Awaiting Bids' && !(row.status === 'TENDER_OPEN' && !row.bids_received)) return false;
      if (filter === 'Bids Received' && !(row.status === 'TENDER_OPEN' && row.bids_received > 0)) return false;
      if (filter === 'Ongoing' && !['CONTRACTOR_AWARDED', 'IN_EXECUTION'].includes(row.status)) return false;
      if (filter === 'Completed' && row.status !== 'COMPLETED') return false;
      if (filter === 'Draft' && row.status !== 'DRAFT') return false;
      if (filter === 'Cancelled' && row.status !== 'CANCELLED') return false;
    }
    return `${row.name || row.project?.name || row.project_name || ''} ${row.category || row.project?.category || ''} ${row.region || row.project?.region || ''} ${row.contractor_name || ''}`.toLowerCase().includes(search.toLowerCase());
  });
  if (!path) return <Empty title="Choose a participant workspace" />;
  const title = role === 'customer' ? 'My Projects' : 'Marketplace';
  return <>
    <div className="page-heading"><div><span className="eyebrow">{role === 'customer' ? 'Customer projects' : role === 'contractor' ? 'New customer invitations' : 'New contractor requests'}</span><h1>{title}</h1><p>{role === 'customer' ? 'Track every project from planning through completion.' : role === 'contractor' ? 'Project opportunities addressed to your organization.' : 'Grouped equipment requests addressed to your organization.'}</p></div>{role === 'customer' && <Link href="/marketplace/new" className="button primary">New Project</Link>}</div>
    {role === 'customer' && <div className="segmented" role="group" aria-label="Project status filter">{['All Projects', 'Awaiting Bids', 'Bids Received', 'Ongoing', 'Completed', 'Draft', 'Cancelled'].map(name => <button key={name} className={filter === name ? 'active' : ''} onClick={() => setFilter(name)}>{name}</button>)}</div>}
    <Section title={role === 'customer' ? filter : role === 'contractor' ? 'Incoming RFQs' : 'Incoming supplier RFQs'} actions={<input className="search" aria-label="Search projects and requests" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by project, category or region" />}>
      <div className="v2-content"><ErrorNotice error={records.error} />{records.loading ? <Loading /> : !rows.length ? <Empty title="Nothing here yet">{role === 'customer' ? 'Create a project or choose another filter.' : 'New invitations appear here when sent to your organization.'}</Empty> : <Table rows={rows} columns={role === 'customer' ? [
        { title: 'Project', render: row => <><Link className="text-link" href={`/marketplace/projects/${row.id}`}>{row.name}</Link><small>{row.category} · {row.location}</small></> },
        { title: 'Capacity / budget', render: row => <>{row.ac_mw} MW AC<small>{money(row.budget_min_inr)} – {money(row.budget_max_inr)}</small></> },
        { title: 'Status', render: row => <><Status value={row.status} /><small>{row.responded_count || 0} / {row.contractor_count || 0} responded · {row.bids_received || 0} bids</small></> },
        { title: 'Dates', render: row => <>Created {date(row.created_at)}<small>{row.tender_deadline ? `Bid deadline ${instant(row.tender_deadline)}` : 'RFQ not issued'}</small></> },
        { title: '', render: row => <Link className="button secondary" href={row.status === 'DRAFT' ? `/marketplace/new?draft=${row.id}` : `/marketplace/projects/${row.id}`}>{row.status === 'DRAFT' ? 'Continue Planning' : 'View Project'}</Link> },
      ] : role === 'contractor' ? [
        { title: 'Project', render: row => <><strong>{row.project?.name}</strong><small>{row.project?.customer_name} · {row.project?.category}</small></> },
        { title: 'Location / capacity', render: row => <>{row.project?.location}<small>{row.project?.ac_mw} MW AC</small></> },
        { title: 'Budget / target', render: row => <>{money(row.project?.budget_min_inr)} – {money(row.project?.budget_max_inr)}<small>Target {date(row.project?.target_completion_date)}</small></> },
        { title: 'Next deadline', render: row => <>{instant(row.status === 'PENDING' ? row.supplier_deadline : row.acceptance_deadline)}<small><Status value={row.status} /></small></> },
        { title: '', render: row => <Link className="button secondary" href={`/marketplace/invitations/${row.id}`}>{row.status === 'SOURCING' ? 'Continue Sourcing' : 'View Project'}</Link> },
      ] : [
        { title: 'Request', render: row => <><strong>{row.project_name}</strong><small>{row.contractor_name}</small></> },
        { title: 'Equipment', render: row => `${row.line_count} requested items` },
        { title: 'Response', render: row => <><Status value={row.status} /><small>{row.responded_count} of {row.line_count} items answered</small></> },
        { title: 'Deadline', render: row => date(row.deadline) },
        { title: '', render: row => <Link className="button secondary" href={`/marketplace/requests/${row.id}`}>View Request</Link> },
      ]} />}</div>
    </Section>
  </>;
}
export default function MarketplacePage() { return <Shell><Home /></Shell>; }
