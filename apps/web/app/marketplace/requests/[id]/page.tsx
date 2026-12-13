'use client';
import { use, useState, FormEvent } from 'react';
import Link from 'next/link';
import { Shell } from '../../../../components/shell';
import { useAuth } from '../../../../components/auth';
import { useRecords } from '../../../../components/data';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../../components/ui';
import { command, date, money } from '../../../../lib/api';

function Request({ id }: { id: string }) {
  const { identity } = useAuth(); const role = identity?.active_membership?.role;
  const detail = useRecords(role === 'supplier' || role === 'contractor' ? `/v2/requests/${id}` : null);
  const request = detail.rows[0];
  const project = useRecords(request?.project_id ? `/v2/projects/${request.project_id}` : null, request?.id);
  const messages = useRecords(request?.id ? `/v2/requests/${id}/messages` : null, request?.id);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>(null);
  if (role !== 'supplier' && role !== 'contractor') return <div className="page-heading"><h1>Supplier request unavailable</h1></div>;
  if (detail.loading || project.loading) return <Loading />;
  if (detail.error || project.error) return <ErrorNotice error={detail.error || project.error} />;
  if (!request) return <Empty title="Request unavailable" />;
  const lines = request.lines || [];
  const revision = project.rows[0]?.revision;
  async function mutate(path: string, payload: Record<string, unknown>) {
    setBusy(true); setError(null);
    try { await command(path, payload, revision); await project.refresh(); await detail.refresh(); await messages.refresh(); }
    catch (value) { setError(value); }
    finally { setBusy(false); }
  }
  async function respond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const reply = lines.map((entry: Record<string, any>) => {
      const status = String(form.get(`status:${entry.id}`));
      if (status === 'DECLINED') return { request_line_id: entry.id, status, remarks: String(form.get(`remarks:${entry.id}`) || '') };
      const line = entry.data.line; const offer = entry.data.indicative_offer;
      return { request_line_id: entry.id, status, quantity: String(form.get(`quantity:${entry.id}`)),
        unit_price_inr: String(form.get(`price:${entry.id}`)), brand: String(form.get(`brand:${entry.id}`)), model: String(form.get(`model:${entry.id}`)),
        specification: line.specification, unit: line.unit,
        delivery_date: String(form.get(`delivery:${entry.id}`)),
        valid_until: new Date(Date.now()+100*24*60*60*1000).toISOString(),
        remarks: String(form.get(`remarks:${entry.id}`) || '') };
    });
    await mutate(`/v2/requests/${id}/responses`, { lines: reply });
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    await mutate(`/v2/requests/${id}/messages`, { text: String(form.get('message') || '') });
    event.currentTarget.reset();
  }
  const today = new Date().toISOString().slice(0,10);
  return <>
    <div className="page-heading"><div><span className="eyebrow">Simulated · nonbinding supplier request</span><h1>{request.project_name}</h1><p>{role === 'supplier' ? `From ${request.contractor_name}` : `To ${request.supplier_name}`} · {lines.length} lines</p></div><Link className="button secondary" href="/marketplace">All requests</Link></div>
    <div className="v2-summary"><div><span>Status</span><Status value={request.status} /></div><div><span>Respond by</span><strong>{date(request.deadline)}</strong></div><div><span>Required lines</span><strong>{lines.length}</strong></div></div>
    <ErrorNotice error={error} />
    <Section title={role === 'supplier' ? 'Review and confirm lines' : 'Supplier responses'} eyebrow="One grouped request per supplier"><div className="v2-content"><p className="muted">A catalog indication is not a confirmed quote. This request is not a purchase order or stock reservation.</p>
      {role === 'supplier' && request.status === 'OPEN' ? <form onSubmit={respond}><div className="table-scroll"><table><thead><tr><th>Equipment</th><th>Requested</th><th>Brand / model</th><th>Decision</th><th>Quantity available</th><th>Landed unit price (INR)</th><th>Delivery</th><th>Remarks</th></tr></thead><tbody>{lines.map((entry: Record<string, any>) => { const line = entry.data.line; const offer = entry.data.indicative_offer; return <tr key={entry.id}><td>{line.item_name}<small>{line.specification}</small></td><td>{line.quantity} {line.unit}</td><td><input aria-label={`${line.item_name} brand`} name={`brand:${entry.id}`} defaultValue={entry.response?.data?.brand || offer.brand} required /><input aria-label={`${line.item_name} model`} name={`model:${entry.id}`} defaultValue={entry.response?.data?.model || offer.model} required /></td><td><select name={`status:${entry.id}`} aria-label={`${line.item_name} decision`} defaultValue={entry.response?.status || 'CONFIRMED'}><option value="CONFIRMED">Confirm</option><option value="ALTERNATIVE">Propose change</option><option value="DECLINED">Decline</option></select></td><td><input aria-label={`${line.item_name} available quantity`} name={`quantity:${entry.id}`} type="number" min="0.0001" step="0.0001" defaultValue={entry.response?.data?.quantity || line.quantity} /></td><td><input aria-label={`${line.item_name} unit price`} name={`price:${entry.id}`} type="number" min="0.01" step="0.01" defaultValue={entry.response?.data?.unit_price_inr || offer.unit_price_inr} /></td><td><input aria-label={`${line.item_name} delivery date`} name={`delivery:${entry.id}`} type="date" min={today} defaultValue={entry.response?.data?.delivery_date || line.required_by} /></td><td><input aria-label={`${line.item_name} remarks`} name={`remarks:${entry.id}`} defaultValue={entry.response?.data?.remarks || ''} /></td></tr>; })}</tbody></table></div><div className="v2-actions"><button className="button primary" disabled={busy}>Submit reviewed responses</button></div></form> :
        <Table rows={lines} columns={[{ title: 'Equipment', render: row => row.data.line.item_name }, { title: 'Required', render: row => `${row.data.line.quantity} ${row.data.line.unit}` }, { title: 'Latest decision', render: row => row.response ? <Status value={row.response.status} /> : <Status value="Pending" /> }, { title: 'Confirmed amount', render: row => row.response?.status === 'CONFIRMED' ? money(row.response.data.line_total_inr) : '—' }, { title: 'Delivery', render: row => row.response?.data?.delivery_date ? date(row.response.data.delivery_date) : '—' }]} />}
    </div></Section>
    <Section title="Private negotiation"><div className="v2-content"><p className="muted">Discuss price, product and delivery here. A supplier must submit a revised confirmation for it to count.</p>{messages.rows.length ? <ul className="v2-messages">{messages.rows.map(row => <li key={row.id}>{row.data.text}</li>)}</ul> : <p className="muted">No messages yet.</p>}
      {request.status === 'OPEN' && <form onSubmit={sendMessage}><label className="field"><span>Message</span><textarea name="message" minLength={2} rows={3} required /></label><div className="v2-actions"><button className="button secondary" disabled={busy}>Send private message</button></div></form>}</div></Section>
  </>;
}

export default function V2RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Shell><Request id={id} /></Shell>;
}
