'use client';
import { use, useState, FormEvent } from 'react';
import Link from 'next/link';
import { Shell } from '../../../../components/shell';
import { useAuth } from '../../../../components/auth';
import { useRecords } from '../../../../components/data';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../../components/ui';
import { command, date, money } from '../../../../lib/api';

function BidClarification({ invitationId, revision, onChange }: { invitationId: string; revision: number; onChange: () => Promise<unknown> }) {
  const messages = useRecords(`/v2/invitations/${invitationId}/messages`, revision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget;
    setBusy(true); setError(null);
    try {
      await command(`/v2/invitations/${invitationId}/messages`, { text: String(new FormData(form).get('message') || '') }, revision);
      form.reset(); await onChange(); await messages.refresh();
    } catch (value) { setError(value); }
    finally { setBusy(false); }
  }
  return <div className="v2-content"><h4>Private bid clarification</h4><ErrorNotice error={error || messages.error} />
    {messages.rows.length > 0 && <ul className="v2-messages">{messages.rows.map(row => <li key={row.id}>{row.data.text}</li>)}</ul>}
    <form onSubmit={send}><label className="field"><span>Message to this contractor</span><textarea name="message" minLength={2} rows={2} required /></label><button className="button secondary" disabled={busy}>Send clarification</button></form>
  </div>;
}

function CustomerProject({ id }: { id: string }) {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const detail = useRecords(role === 'customer' ? `/v2/projects/${id}` : null);
  const catalog = useRecords(role === 'customer' ? '/v2/equipment' : null);
  const project = detail.rows[0];
  const shortlist = useRecords(role === 'customer' && project?.status === 'DRAFT' ? `/v2/projects/${id}/shortlist` : null, project?.revision);
  const comparison = useRecords(role === 'customer' && project?.status !== 'DRAFT' ? `/v2/projects/${id}/comparison` : null, project?.revision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [selectedBid, setSelectedBid] = useState('');
  if (role !== 'customer') return <div className="page-heading"><h1>Customer workspace required</h1></div>;
  if (detail.loading) return <Loading />;
  if (detail.error) return <ErrorNotice error={detail.error} />;
  if (!project) return <Empty title="Project unavailable" />;
  const lines = project.bom?.data?.lines || [];
  async function mutate(path: string, payload: Record<string, unknown>, method = 'POST') {
    setBusy(true); setError(null);
    try { await command(path, payload, project.revision, method); await detail.refresh(); await comparison.refresh(); }
    catch (value) { setError(value); }
    finally { setBusy(false); }
  }
  async function saveBom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const replacements = lines.map((line: Record<string, string>) => ({ line,
      item_id: String(form.get(`replace:${line.id}`) || '') })).filter((row: { item_id: string }) => row.item_id);
    const remove_ids = [...new Set([...form.getAll('remove').map(String),
      ...replacements.map((row: { line: Record<string, string> }) => row.line.id)])];
    const added = String(form.get('add_item') || '');
    await mutate(`/v2/projects/${id}/bom`, { reason: String(form.get('reason') || ''), remove_ids,
      add_lines: [...replacements.map((row: { line: Record<string, string>; item_id: string }) => ({
        item_id: row.item_id, quantity: String(form.get(`quantity:${row.line.id}`)),
        required_by: String(form.get(`date:${row.line.id}`)) })),
        ...(added ? [{ item_id: added, quantity: String(form.get('add_quantity') || '1'),
          required_by: String(form.get('add_date') || project.target_completion_date) }] : [])],
      lines: lines.filter((line: Record<string, string>) => !remove_ids.includes(line.id)).map((line: Record<string, string>) => ({
      id: line.id, quantity: String(form.get(`quantity:${line.id}`)), required_by: String(form.get(`date:${line.id}`)),
    })) }, 'PATCH');
  }
  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    await mutate(`/v2/projects/${id}/tender`, { org_ids: form.getAll('contractor').map(String), reason: String(form.get('reason') || '') });
  }
  async function award(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    if (!selectedBid) { setError(new Error('Choose a bid to select.')); return; }
    if (!window.confirm('Select this contractor for the simulated project? This records the final bid version and moves the project to execution.')) return;
    await mutate(`/v2/projects/${id}/award`, { bid_id: selectedBid, reason: String(form.get('reason') || ''),
      accept_variant: form.get('accept_variant') === 'on' });
  }
  const comparisonData = comparison.rows[0];
  return <>
    <div className="page-heading"><div><span className="eyebrow">Simulated customer project</span><h1>{project.name}</h1><p>{project.category} · {project.region} · {project.ac_mw} MW AC</p></div><Link className="button secondary" href="/marketplace">All projects</Link></div>
    <div className="v2-summary"><div><span>Status</span><Status value={project.status === 'CONTRACTOR_AWARDED' ? 'Contractor selected' : project.status === 'TENDER_OPEN' ? 'Waiting for bids' : project.status} /></div><div><span>Maximum budget</span><strong>{money(project.budget_max_inr)}</strong></div><div><span>Tender deadline</span><strong>{project.tender_deadline ? date(project.tender_deadline) : 'Not issued'}</strong></div></div>
    <ErrorNotice error={error} />
    {['CONTRACTOR_AWARDED', 'IN_EXECUTION', 'COMPLETED'].includes(project.status) && comparisonData?.selected_bid && <Section title={project.status === 'COMPLETED' ? 'Completed project' : 'Selected contractor'}><div className="v2-content"><div className="notice success" role="status">{comparisonData.selected_bid.contractor_name} was selected for {money(comparisonData.selected_bid.total_inr)}. This is a simulated academic project.</div><p>Promised duration: {comparisonData.selected_bid.duration_days} days</p><Link className="button primary" href={`/marketplace/projects/${id}/execution`}>View schedule, materials and execution</Link></div></Section>}
    {(project.status === 'DRAFT' || project.status === 'TENDER_OPEN') && <Section title="Planning bill of materials" eyebrow="Customer baseline"><div className="v2-content"><p className="muted">Adjust quantities, required dates and catalog items. Saving during an open tender reissues the shared baseline and invitations. Indicative prices are simulated planning values.</p>
      <form onSubmit={saveBom}><div className="table-scroll"><table><thead><tr><th>Equipment</th><th>Specification</th><th>Quantity</th><th>Required by</th><th>Indicative amount</th><th>Remove</th></tr></thead><tbody>{lines.map((line: Record<string, string>) => { const variants = catalog.rows.filter((item: Record<string, string>) => item.group_name === line.group_name && !lines.some((current: Record<string, string>) => current.item_id === item.item_id)); return <tr key={line.id}><td>{line.item_name}<small>{line.group_name}</small></td><td>{line.specification}{variants.length > 0 && <select name={`replace:${line.id}`} defaultValue="" aria-label={`Change ${line.item_name} specification`}><option value="">Keep specification</option>{variants.map((item: Record<string, string>) => <option key={item.item_id} value={item.item_id}>{item.item_name} · {item.specification}</option>)}</select>}</td><td><input aria-label={`${line.item_name} quantity`} name={`quantity:${line.id}`} type="number" step="0.0001" min="0.0001" defaultValue={line.quantity} required /> {line.unit}</td><td><input aria-label={`${line.item_name} required by`} name={`date:${line.id}`} type="date" defaultValue={line.required_by} required /></td><td>{money(line.estimated_line_total_inr)}</td><td><input type="checkbox" name="remove" value={line.id} aria-label={`Remove ${line.item_name}`} /></td></tr>; })}</tbody></table></div>
        <div className="v2-grid"><label className="field"><span>Add catalog item</span><select name="add_item" defaultValue=""><option value="">No new item</option>{catalog.rows.filter((item: Record<string, string>) => !lines.some((line: Record<string, string>) => line.item_id === item.item_id)).map((item: Record<string, string>) => <option key={item.item_id} value={item.item_id}>{item.item_name} · {item.unit}</option>)}</select></label><label className="field"><span>New item quantity</span><input name="add_quantity" type="number" step="0.0001" min="0.0001" defaultValue="1" /></label><label className="field"><span>New item required by</span><input name="add_date" type="date" defaultValue={project.target_completion_date} /></label></div>
        <div className="v2-actions"><label className="field"><span>Reason for revision</span><input name="reason" minLength={5} defaultValue="Update planning quantities" required /></label><button className="button secondary" disabled={busy}>{project.status === 'TENDER_OPEN' ? 'Revise and reissue RFQ' : 'Save baseline'}</button></div>
      </form></div></Section>}
    {project.status === 'DRAFT' && <Section title="Eligible contractor shortlist" eyebrow="Factor Rating · shortlist only"><div className="v2-content"><ErrorNotice error={shortlist.error} />{shortlist.loading ? <Loading /> : !shortlist.rows[0]?.top_five?.length ? <Empty title="No eligible contractors">Review category, capacity, region and schedule.</Empty> : <>
      <p className="muted">Only verified contractors that meet capacity, region and schedule requirements are ranked. Select up to five to invite.</p>
      <form onSubmit={issue}><Table rows={shortlist.rows[0].top_five} keyName="org_id" columns={[{ title: 'Invite', render: row => <input type="checkbox" name="contractor" value={row.org_id} defaultChecked aria-label={`Invite ${row.name}`} /> }, { title: 'Contractor', render: row => row.name }, { title: 'Available capacity', render: row => `${row.available_capacity_mw} MW` }, { title: 'Past projects', render: row => row.similar_project_count }, { title: 'Score', render: row => Number(row.score).toFixed(3) }]} />
        <div className="v2-actions"><label className="field"><span>Reason if inviting fewer than five</span><input name="reason" placeholder="Optional when inviting all five" /></label><button className="button primary" disabled={busy}>Send contractor RFQ</button></div>
      </form></>}</div></Section>}
    {project.status === 'TENDER_OPEN' && <Section title="Contractor responses" eyebrow="Waiting for bids" actions={<button className="button secondary" onClick={() => { void detail.refresh(); void comparison.refresh(); }}>Refresh bids</button>}><div className="v2-content"><p className="muted">The common project and baseline were sent to the selected contractors. Bid comparison updates as submitted bids arrive.</p>
      <p className="v2-readiness">{project.invitations?.length || 0} invited · {project.invitations?.filter((item: Record<string, string>) => item.status === 'ACCEPTED').length || 0} accepted · {project.invitations?.filter((item: Record<string, string>) => item.status === 'DECLINED').length || 0} declined · {project.invitations?.filter((item: Record<string, string>) => item.status === 'BID_SUBMITTED').length || 0} bids received</p>
      <Table rows={project.invitations || []} columns={[{ title: 'Contractor', render: row => row.contractor_name }, { title: 'Response', render: row => <Status value={row.status} /> }, { title: 'Bid', render: row => row.latest_bid ? money(row.latest_bid.total) : 'Waiting' }]} />
    </div></Section>}
    {project.status === 'TENDER_OPEN' && <Section title="Compare submitted bids" eyebrow="Actual confirmed proposal"><div className="v2-content"><ErrorNotice error={comparison.error} />{comparison.loading ? <Loading /> : !comparisonData?.bids?.length ? <Empty title="No bids submitted yet">Contractors source suppliers and submit their own proposals.</Empty> : <>
      <Table rows={comparisonData.bids} columns={[{ title: 'Contractor', render: row => row.contractor_name }, { title: 'Total', render: row => money(row.total_inr) }, { title: 'Duration', render: row => `${row.duration_days} days` }, { title: 'Eligibility', render: row => row.eligible ? <Status value="Eligible" /> : row.ineligible_reason }, { title: 'Scope', render: row => row.deviations?.length ? `${row.deviations.length} disclosed changes` : 'Shared baseline' }]} />
      <details><summary>Compare itemized proposals and scores</summary>{comparisonData.bids.map((bid: Record<string, any>) => <div className="v2-bid" key={bid.id}><h3>{bid.contractor_name} · {money(bid.total_inr)}</h3><p>Materials {money(bid.material_total_inr)} · Works {money(bid.works_inr)} · Fee {money(bid.fee_inr)} · Contingency {money(bid.contingency_inr)}</p><p>{bid.terms}</p><Table rows={bid.items || []} keyName="line_id" columns={[{ title: 'Equipment', render: row => row.item_id }, { title: 'Brand / model', render: row => `${row.brand} · ${row.model}` }, { title: 'Quantity', render: row => `${row.quantity} ${row.unit}` }, { title: 'Amount', render: row => money(row.line_total_inr) }]} /><BidClarification invitationId={bid.invitation_id} revision={project.revision} onChange={detail.refresh} /></div>)}</details>
      <form onSubmit={award}><fieldset><legend>Select an eligible contractor</legend><div className="v2-options">{comparisonData.ranking?.map((row: Record<string, any>) => { const bid = comparisonData.bids.find((item: Record<string, any>) => item.id === row.bid_id); return <label key={row.bid_id}><input type="radio" name="bid" checked={selectedBid === row.bid_id} onChange={() => setSelectedBid(row.bid_id)} /> {bid?.contractor_name} · {money(bid?.total_inr)} · rank {row.rank}</label>; })}</div></fieldset>
        <div className="v2-grid"><label className="field"><span>Reason if selecting below rank 1</span><input name="reason" placeholder="Required for a lower-ranked bid" /></label><label className="v2-check"><input type="checkbox" name="accept_variant" /> Accept disclosed compatible proposal changes, if any</label></div>
        <div className="v2-actions"><button className="button primary" disabled={busy || !selectedBid}>Select contractor</button></div>
      </form></>}</div></Section>}
    <p className="muted"><Link className="text-link" href="/marketplace/help">Help desk</Link></p>
  </>;
}

export default function V2ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Shell><CustomerProject id={id} /></Shell>;
}
