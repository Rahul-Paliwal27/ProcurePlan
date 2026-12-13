'use client';
import { use, useState, FormEvent } from 'react';
import Link from 'next/link';
import { Shell } from '../../../../components/shell';
import { useAuth } from '../../../../components/auth';
import { useRecords } from '../../../../components/data';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../../components/ui';
import { command, date, money } from '../../../../lib/api';

type ChosenPair = { line_id: string; offer_id: string; supplier_name: string; item_name: string };

function Invitation({ id }: { id: string }) {
  const { identity } = useAuth(); const role = identity?.active_membership?.role;
  const detail = useRecords(role === 'contractor' ? `/v2/invitations/${id}` : null);
  const catalog = useRecords(role === 'contractor' ? '/v2/equipment' : null);
  const item = detail.rows[0];
  const accepted = (item?.invitation?.status === 'ACCEPTED' || item?.invitation?.status === 'BID_SUBMITTED') && item?.project?.status === 'TENDER_OPEN';
  const matches = useRecords(accepted ? `/v2/invitations/${id}/matches` : null, item?.proposal?.id);
  const readiness = useRecords(accepted ? `/v2/invitations/${id}/readiness` : null, item?.project?.revision);
  const allRequests = useRecords(accepted ? '/v2/requests' : null, item?.project?.revision);
  const messages = useRecords(item?.bid ? `/v2/invitations/${id}/messages` : null, item?.project?.revision);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  const [selectedOffers, setSelectedOffers] = useState<Record<string, string[]>>({});
  if (role !== 'contractor') return <div className="page-heading"><h1>Contractor workspace required</h1></div>;
  if (detail.loading) return <Loading />;
  if (detail.error) return <ErrorNotice error={detail.error} />;
  if (!item) return <Empty title="Invitation unavailable" />;
  const project = item.project; const proposal = item.proposal; const lines = proposal?.data?.lines || [];
  const matchRows = matches.rows[0]?.matches || [];
  const relatedRequests = allRequests.rows.filter(row => row.invitation_id === id);
  const requestedPairs = new Set((matches.rows[0]?.requested_pairs || []).map((pair: Record<string, string>) => `${pair.line_id}:${pair.offer_id}`));
  const defaults = (row: Record<string, any>) => relatedRequests.length ? [] : row.top_five.slice(0, 1).map((offer: Record<string, string>) => offer.offer_id);
  const chosenPairs: ChosenPair[] = matchRows.flatMap((row: Record<string, any>) => (selectedOffers[row.line_id] || defaults(row))
    .map((offerId: string) => ({ line_id: row.line_id, offer_id: offerId,
      supplier_name: row.top_five.find((offer: Record<string, string>) => offer.offer_id === offerId)?.supplier_name,
      item_name: row.item_name })));
  const preview = [...new Set(chosenPairs.map(pair => pair.supplier_name || 'Unknown supplier'))]
    .map(name => ({ name, lines: chosenPairs.filter(pair => pair.supplier_name === name) }));
  const ready = readiness.rows[0];
  async function mutate(path: string, payload: Record<string, unknown>, method = 'POST') {
    setBusy(true); setError(null);
    try { await command(path, payload, project.revision, method); await detail.refresh(); await readiness.refresh(); await allRequests.refresh(); await matches.refresh(); }
    catch (value) { setError(value); }
    finally { setBusy(false); }
  }
  async function editProposal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const remove_ids = form.getAll('remove').map(String);
    const added = String(form.get('add_item') || '');
    await mutate(`/v2/invitations/${id}/proposal`, { reason: String(form.get('reason') || ''),
      remove_ids, add_lines: added ? [{ item_id: added, quantity: String(form.get('add_quantity') || '1'),
        required_by: String(form.get('add_date') || project.target_completion_date) }] : [],
      lines: lines.filter((line: Record<string, string>) => !remove_ids.includes(line.id)).map((line: Record<string, string>) =>
        ({ id: line.id, quantity: String(form.get(`quantity:${line.id}`)),
          required_by: String(form.get(`date:${line.id}`)), constraints: {
            acceptable_brand: String(form.get(`brand:${line.id}`) || '').trim() || null,
            max_unit_price_inr: String(form.get(`max_price:${line.id}`) || '').trim() || null,
            min_quality_score_100: String(form.get(`min_quality:${line.id}`) || '').trim() || null,
          } })) }, 'PATCH');
  }
  async function sendRequests() {
    if (!chosenPairs.length) { setError(new Error('Choose at least one supplier.')); return; }
    if (!relatedRequests.length && matchRows.some((row: Record<string, string>) => !chosenPairs.some((pair: Record<string, string>) => pair.line_id === row.line_id))) {
      setError(new Error('Choose at least one supplier for every equipment line.')); return;
    }
    await mutate(`/v2/invitations/${id}/requests`, { selected: chosenPairs.map(({ line_id, offer_id }: ChosenPair) => ({ line_id, offer_id })) });
    setSelectedOffers({});
  }
  async function submitBid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    await mutate(`/v2/invitations/${id}/bid`, { duration_days: Number(form.get('duration_days')),
      terms: String(form.get('terms') || ''), scope_notes: String(form.get('scope_notes') || '') });
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    await mutate(`/v2/invitations/${id}/messages`, { text: String(form.get('message') || '') });
    await messages.refresh();
  }
  return <>
    <div className="page-heading"><div><span className="eyebrow">Contractor RFQ · simulated</span><h1>{project.name}</h1><p>{project.category} · {project.region} · {project.ac_mw} MW AC</p></div><Link className="button secondary" href="/marketplace">All invitations</Link></div>
    <div className="v2-summary"><div><span>Invitation</span><Status value={item.invitation.status} /></div><div><span>Respond by</span><strong>{date(item.tender.deadline)}</strong></div><div><span>Customer budget</span><strong>{money(project.budget_max_inr)}</strong></div></div>
    <ErrorNotice error={error} />
    {project.awarded_contractor_org_id === identity?.active_membership?.org_id && <Section title="Selected contractor"><div className="v2-content"><p>Your organization was selected for this simulated project. Continue with engineering approval, scheduling, material orders and execution.</p><Link className="button primary" href={`/marketplace/projects/${project.id}/execution`}>Open Project Execution</Link></div></Section>}
    {item.invitation.status === 'NOT_SELECTED' && <div className="notice">Another contractor was selected. Your submitted bid remains in project history.</div>}
    {item.invitation.status === 'PENDING' && <Section title="Review invitation"><div className="v2-content"><p>The customer shared one common project brief and planning BOM. Accept to create your private proposal copy.</p><p>{item.baseline.data.lines.length} required equipment lines</p><div className="v2-actions"><button className="button primary" disabled={busy} onClick={() => void mutate(`/v2/invitations/${id}/respond`, { decision: 'ACCEPT' })}>Accept and prepare proposal</button><button className="button secondary" disabled={busy} onClick={() => void mutate(`/v2/invitations/${id}/respond`, { decision: 'DECLINE', reason: 'Unable to participate' })}>Decline</button></div></div></Section>}
    {item.invitation.status === 'ACCEPTED' && !item.bid && <div className="v2-actions"><button className="button secondary" disabled={busy} onClick={() => { if (window.confirm('Withdraw from this simulated RFQ? Your open supplier requests will close.')) void mutate(`/v2/invitations/${id}/respond`, { decision: 'DECLINE', reason: 'Withdrew before bid' }); }}>Withdraw before bid</button></div>}
    {accepted && <Section title="Your sourced proposal" eyebrow="Private contractor BOM"><div className="v2-content"><p className="muted">You may add catalog items and remove your own additions. Customer baseline lines must remain. A revision makes existing requests and allocations stale; disclose changes in the bid.</p>
      <form onSubmit={editProposal}><div className="table-scroll"><table><thead><tr><th>Equipment</th><th>Specification</th><th>Quantity</th><th>Required by</th><th>Supplier criteria</th><th>Remove own addition</th></tr></thead><tbody>{lines.map((line: Record<string, any>) => <tr key={line.id}><td>{line.item_name}</td><td>{line.specification}</td><td><input aria-label={`${line.item_name} quantity`} name={`quantity:${line.id}`} type="number" step="0.0001" min="0.0001" defaultValue={line.quantity} required /> {line.unit}</td><td><input aria-label={`${line.item_name} required by`} name={`date:${line.id}`} type="date" defaultValue={line.required_by} required /></td><td><details><summary>Set limits</summary><label className="field"><span>Required brand</span><input name={`brand:${line.id}`} defaultValue={line.contractor_constraints?.acceptable_brand || ''} /></label><label className="field"><span>Maximum unit price (INR)</span><input name={`max_price:${line.id}`} type="number" step="0.01" min="0.01" defaultValue={line.contractor_constraints?.max_unit_price_inr || ''} /></label><label className="field"><span>Minimum quality (0–100)</span><input name={`min_quality:${line.id}`} type="number" step="0.01" min="0" max="100" defaultValue={line.contractor_constraints?.min_quality_score_100 || ''} /></label></details></td><td>{item.baseline.data.lines.some((base: Record<string, string>) => base.id === line.id) ? 'Required' : <input type="checkbox" name="remove" value={line.id} aria-label={`Remove ${line.item_name}`} />}</td></tr>)}</tbody></table></div><div className="v2-grid"><label className="field"><span>Add catalog item</span><select name="add_item" defaultValue=""><option value="">No new item</option>{catalog.rows.filter((sku: Record<string, string>) => !lines.some((line: Record<string, string>) => line.item_id === sku.item_id)).map((sku: Record<string, string>) => <option key={sku.item_id} value={sku.item_id}>{sku.item_name} · {sku.unit}</option>)}</select></label><label className="field"><span>New item quantity</span><input name="add_quantity" type="number" step="0.0001" min="0.0001" defaultValue="1" /></label><label className="field"><span>New item required by</span><input name="add_date" type="date" defaultValue={project.target_completion_date} /></label></div><div className="v2-actions"><label className="field"><span>Reason for revision</span><input name="reason" minLength={5} defaultValue="Revise contractor proposal" required /></label><button className="button secondary" disabled={busy}>Save proposal version</button></div></form>
    </div></Section>}
    {accepted && <Section title="Supplier matches" eyebrow="Technical eligibility before TOPSIS"><div className="v2-content"><ErrorNotice error={matches.error} />{matches.loading ? <Loading /> : <>
      <p className="muted">Top five currently eligible catalog offers are shown for each line. These are indications; suppliers must submit a confirmation.</p>
      {matchRows.map((row: Record<string, any>) => <details key={row.line_id}><summary>{row.item_name} · {row.quantity} {row.unit} · {row.eligible_count} eligible offers</summary><Table rows={row.top_five} keyName="offer_id" columns={[
        { title: 'Request', render: offer => requestedPairs.has(`${row.line_id}:${offer.offer_id}`) ? 'Requested' : <input type="checkbox" aria-label={`Request ${row.item_name} from ${offer.supplier_name}`} checked={(selectedOffers[row.line_id] || defaults(row)).includes(offer.offer_id)} onChange={event => { const current = selectedOffers[row.line_id] || defaults(row); setSelectedOffers({ ...selectedOffers, [row.line_id]: event.target.checked ? [...current, offer.offer_id] : current.filter((id: string) => id !== offer.offer_id) }); }} /> },
        { title: 'Supplier', render: offer => <>{offer.supplier_name}<small>{offer.brand} · {offer.model}</small></> },
        { title: 'Indicative unit', render: offer => money(offer.unit_price) },
        { title: 'Lead time', render: offer => `${offer.lead_days} days` },
        { title: 'Score', render: offer => Number(offer.score).toFixed(3) },
      ]} /></details>)}
      <h3>Grouped RFQ preview</h3><p className="muted">Each supplier receives only the equipment lines listed under that supplier.</p><Table rows={preview} keyName="name" columns={[{ title: 'Supplier', render: row => row.name }, { title: 'Requested equipment', render: row => row.lines.map((part: Record<string, string>) => part.item_name).join(', ') }, { title: 'Items', render: row => row.lines.length }]} />
      <div className="v2-actions"><button className="button primary" disabled={busy || !matchRows.length || (relatedRequests.length > 0 && !chosenPairs.length)} onClick={() => void sendRequests()}>{relatedRequests.length ? 'Request additional suppliers' : 'Send grouped supplier RFQs'}</button></div>
    </>}</div></Section>}
    {accepted && <Section title="Supplier responses" eyebrow="Grouped by supplier"><div className="v2-content">{!relatedRequests.length ? <Empty title="No requests sent">Send grouped requests after reviewing matches.</Empty> : <Table rows={relatedRequests} columns={[{ title: 'Supplier', render: row => <Link className="text-link" href={`/marketplace/requests/${row.id}`}>{row.supplier_name}</Link> }, { title: 'Deadline', render: row => date(row.deadline) }, { title: 'Status', render: row => <Status value={row.status} /> }, { title: '', render: row => <Link className="button secondary" href={`/marketplace/requests/${row.id}`}>Open</Link> }]} />}
      {ready && <p className="v2-readiness"><strong>{ready.covered_lines}/{ready.total_lines} lines covered</strong> · {ready.counts.pending} pending · {ready.counts.alternative} proposed changes · {ready.counts.declined} declined · {ready.counts.expired} expired</p>}
      {ready?.missing_line_ids?.length > 0 && <p className="muted">Missing confirmations: {ready.missing_line_ids.length} lines. A bid cannot be submitted yet.</p>}
      <div className="v2-actions"><button className="button secondary" disabled={busy || !ready || ready.covered_lines !== ready.total_lines} onClick={() => void mutate(`/v2/invitations/${id}/allocation`, {})}>Build feasible allocation</button><button className="button secondary" onClick={() => { void detail.refresh(); void readiness.refresh(); void allRequests.refresh(); }}>Refresh coverage</button></div>
    </div></Section>}
    {accepted && ready?.allocation_id && <Section title="Submit contractor bid" eyebrow="Quote backed"><div className="v2-content"><p>All items require current full-quantity confirmed quotes. Material prices come from the selected allocation; works, fee and contingency come from the customer brief.</p><form onSubmit={submitBid} className="v2-form"><div className="v2-grid"><label className="field"><span>Promised duration (days)</span><input name="duration_days" type="number" min="1" defaultValue="150" required /></label><label className="field"><span>Proposal terms</span><input name="terms" minLength={5} placeholder="Commercial and delivery terms" required /></label></div><label className="field"><span>Scope notes and disclosed changes</span><textarea name="scope_notes" rows={3} /></label><div className="v2-actions"><button className="button primary" disabled={busy}>Submit bid to customer</button></div></form></div></Section>}
    {item.bid && <Section title="Submitted bid"><div className="v2-content"><p><strong>{money(item.bid.total)}</strong> · {item.bid.data.duration_days} days</p><Status value={item.bid.status} /><p className="muted">The customer decides after comparing eligible bids.</p><form onSubmit={sendMessage}><label className="field"><span>Private clarification to customer</span><textarea name="message" minLength={2} rows={3} required /></label><div className="v2-actions"><button className="button secondary" disabled={busy}>Send message</button></div></form>{messages.rows.length > 0 && <ul className="v2-messages">{messages.rows.map(row => <li key={row.id}>{row.data.text}</li>)}</ul>}</div></Section>}
  </>;
}

export default function V2InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Shell><Invitation id={id} /></Shell>;
}
