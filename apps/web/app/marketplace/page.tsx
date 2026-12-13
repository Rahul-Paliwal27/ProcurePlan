'use client';
import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { Shell } from '../../components/shell';
import { useAuth } from '../../components/auth';
import { useRecords } from '../../components/data';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../components/ui';
import { command, date, money } from '../../lib/api';

function Directory() {
  const [kind, setKind] = useState('contractors');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const listing = useRecords(`/v2/directory/${kind}?q=${encodeURIComponent(search)}&page=${page}&size=20`);
  const total = Number(listing.meta?.total || 0);
  return <>
    <div className="page-heading"><div><span className="eyebrow">Observer directory</span><h1>Organizations</h1><p>Simulated customer, contractor and supplier profiles.</p></div></div>
    <Section title="Browse organizations" actions={<div className="v2-actions">
      <select aria-label="Directory type" value={kind} onChange={event => { setKind(event.target.value); setPage(1); }}>
        <option value="customers">Customers</option><option value="contractors">Contractors</option><option value="suppliers">Suppliers</option>
      </select>
      <input aria-label="Search organizations" type="search" placeholder="Search names" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
    </div>}>
      <div className="v2-content"><ErrorNotice error={listing.error} />{listing.loading ? <Loading /> : !listing.rows.length ? <Empty title="No matching organizations" /> : <>
        <p className="muted">{total} organizations</p>
        <Table rows={listing.rows} columns={[{ title: 'Organization', render: row => row.name },
          { title: 'Contact', render: row => <>{row.contact_name}<small>{row.email}</small></> },
          { title: 'Service area', render: row => row.region || row.regions?.join(', ') || '—' },
          { title: 'Profile', render: row => row.capacity_mw ? `${row.capacity_mw} MW capacity` : row.catalog_items ? `${row.catalog_items} catalog items` : 'Customer' },
          { title: 'Verification', render: row => <Status value={row.profile_status} /> },
          { title: 'Account', render: row => <Status value={row.account_status} /> },
          { title: 'Registered', render: row => date(row.registered_at) }]} />
        <div className="v2-actions"><button className="button secondary" disabled={page <= 1} onClick={() => setPage(page-1)}>Previous</button><span>Page {page}</span><button className="button secondary" disabled={page*20 >= total} onClick={() => setPage(page+1)}>Next</button></div>
      </>}</div>
    </Section>
  </>;
}

function MarketplaceHome() {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const path = role === 'customer' ? '/v2/projects' : role === 'contractor' ? '/v2/invitations' : role === 'supplier' ? '/v2/requests' : null;
  const records = useRecords(path, identity?.active_membership?.id);
  const profile = useRecords(role === 'contractor' ? '/v2/contractor-profile' : null, identity?.active_membership?.id);
  const [search, setSearch] = useState('');
  const [profileError, setProfileError] = useState<unknown>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  async function saveCapacity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); setProfileBusy(true); setProfileError(null);
    const current = profile.rows[0];
    try { await command('/v2/contractor-profile', { capacity_mw: String(form.get('capacity_mw')),
      committed_mw: String(form.get('committed_mw')),
      regions: String(form.get('regions')).split(',').map(value => value.trim()).filter(Boolean),
      expected_revision: current.revision }, undefined, 'PATCH'); await profile.refresh(); }
    catch (error) { setProfileError(error); } finally { setProfileBusy(false); }
  }
  if (role === 'observer') return <Directory />;
  if (role === 'admin') return <div className="page-heading"><h1>Reviewer workspace</h1><p>The V2 marketplace is run by customers, contractors and suppliers.</p></div>;
  const rows = records.rows.filter(row => `${row.name || row.project?.name || row.project_name || ''} ${row.status} ${row.contractor_name || ''}`.toLowerCase().includes(search.toLowerCase()));
  const title = role === 'customer' ? 'My projects' : role === 'contractor' ? 'Incoming contractor RFQs' : 'Grouped supplier requests';
  const intro = role === 'customer' ? 'Create a project, invite eligible contractors and compare confirmed bids.' : role === 'contractor' ? 'Review customer requests and source a quote-backed proposal.' : 'Review grouped lines and explicitly confirm or decline availability.';
  return <>
    <div className="page-heading"><div><span className="eyebrow">Simulated marketplace</span><h1>{title}</h1><p>{intro}</p></div>
      {role === 'customer' && <Link className="button primary" href="/marketplace/new">Create project</Link>}
    </div>
    <Section title={title} actions={<input className="search" type="search" aria-label="Search marketplace" placeholder="Search" value={search} onChange={event => setSearch(event.target.value)} />}>
      <div className="v2-content"><ErrorNotice error={records.error} />{records.loading ? <Loading /> : !rows.length ? <Empty title="Nothing waiting here">{role === 'customer' ? 'Create a project to begin.' : 'New requests appear when another organization sends them.'}</Empty> :
        <Table rows={rows} columns={role === 'customer' ? [
          { title: 'Project', render: row => <Link className="text-link" href={`/marketplace/projects/${row.id}`}>{row.name}</Link> },
          { title: 'Category / region', render: row => `${row.category} · ${row.region}` },
          { title: 'Budget', render: row => money(row.budget_max_inr) },
          { title: 'Status', render: row => <Status value={row.status === 'CONTRACTOR_AWARDED' ? 'Contractor selected' : row.status === 'TENDER_OPEN' ? 'Waiting for bids' : row.status} /> },
          { title: '', render: row => <Link className="button secondary" href={`/marketplace/projects/${row.id}`}>Open</Link> },
        ] : role === 'contractor' ? [
          { title: 'Project', render: row => <Link className="text-link" href={`/marketplace/invitations/${row.id}`}>{row.project?.name}</Link> },
          { title: 'Category / region', render: row => `${row.project?.category} · ${row.project?.region}` },
          { title: 'Deadline', render: row => date(row.tender_deadline) },
          { title: 'Response', render: row => <Status value={row.status} /> },
          { title: '', render: row => <Link className="button secondary" href={`/marketplace/invitations/${row.id}`}>Open</Link> },
        ] : [
          { title: 'Project', render: row => <Link className="text-link" href={`/marketplace/requests/${row.id}`}>{row.project_name}</Link> },
          { title: 'Contractor', render: row => row.contractor_name },
          { title: 'Respond by', render: row => date(row.deadline) },
          { title: 'Status', render: row => <Status value={row.status} /> },
          { title: '', render: row => <Link className="button secondary" href={`/marketplace/requests/${row.id}`}>Open</Link> },
        ]} />}</div>
    </Section>
    {role === 'contractor' && profile.rows[0] && <Section title="Contractor capacity" eyebrow="Verified profile"><div className="v2-content"><ErrorNotice error={profileError || profile.error} /><p>Current verification: <Status value={profile.rows[0].status} />. A capacity or region change requires profile verification before future shortlists.</p>
      <form onSubmit={saveCapacity} key={profile.rows[0].revision} className="v2-form"><div className="v2-grid"><label className="field"><span>Total available capacity (MW)</span><input name="capacity_mw" type="number" step="0.0001" min="0.0001" defaultValue={profile.rows[0].capacity_mw} required /></label><label className="field"><span>Existing committed capacity (MW)</span><input name="committed_mw" type="number" step="0.0001" min="0" defaultValue={profile.rows[0].committed_mw} required /></label></div><label className="field"><span>Service regions, separated by commas</span><input name="regions" defaultValue={profile.rows[0].regions.join(', ')} required /></label><div className="v2-actions"><button className="button secondary" disabled={profileBusy}>{profileBusy ? 'Saving…' : 'Save capacity profile'}</button></div></form>
    </div></Section>}
    <p className="muted"><Link className="text-link" href="/marketplace/help">Help desk</Link></p>
  </>;
}

export default function MarketplacePage() { return <Shell><MarketplaceHome /></Shell>; }
