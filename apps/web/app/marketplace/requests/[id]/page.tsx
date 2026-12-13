'use client';
import { use, useState, FormEvent } from 'react';
import Link from 'next/link';
import { Shell } from '../../../../components/shell';
import { useAuth } from '../../../../components/auth';
import { useRecords } from '../../../../components/data';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../../components/ui';
import { command, date, money } from '../../../../lib/api';

function Request({ id }: { id: string }) {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const allowed = role === 'supplier' || role === 'contractor';
  const detail = useRecords(allowed ? `/v2/requests/${id}` : null);
  const request = detail.rows[0];
  const project = useRecords(request?.project_id ? `/v2/projects/${request.project_id}` : null, request?.id);
  const messages = useRecords(request?.id ? `/v2/requests/${id}/messages` : null, request?.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!allowed) return <Empty title="Supplier request unavailable" />;
  if (detail.loading || project.loading) return <Loading />;
  if (detail.error || project.error) return <ErrorNotice error={detail.error || project.error} />;
  if (!request) return <Empty title="Request unavailable" />;
  const lines = request.lines || [];
  const revision = project.rows[0]?.revision;
  const today = new Date().toISOString().slice(0, 10);
  const defaultValidity = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  async function mutate(path: string, payload: Record<string, unknown>) {
    setBusy(true); setError(null);
    try { await command(path, payload, revision); await project.refresh(); await detail.refresh(); await messages.refresh(); }
    catch (value) { setError(value); }
    finally { setBusy(false); }
  }
  async function respond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const f = new FormData(event.currentTarget);
    const replies = lines.map((entry: Record<string, any>) => {
      const status = String(f.get(`status:${entry.id}`));
      const remarks = String(f.get(`remarks:${entry.id}`) || '');
      if (status === 'DECLINED') return { request_line_id: entry.id, status, remarks };
      const line = entry.data.line;
      const valid = String(f.get(`valid:${entry.id}`) || defaultValidity);
      return { request_line_id: entry.id, status,
        quantity: String(f.get(`quantity:${entry.id}`)), unit_price_inr: String(f.get(`price:${entry.id}`)),
        brand: String(f.get(`brand:${entry.id}`)), model: String(f.get(`model:${entry.id}`)),
        specification: line.specification, unit: line.unit,
        delivery_date: String(f.get(`delivery:${entry.id}`)),
        valid_until: new Date(`${valid}T23:59:59+05:30`).toISOString(),
        included_charges_inr: String(f.get(`charges:${entry.id}`) || '0'),
        warranty_months: f.get(`warranty:${entry.id}`) ? Number(f.get(`warranty:${entry.id}`)) : null,
        commercial_conditions: String(f.get(`conditions:${entry.id}`) || ''), remarks };
    });
    await mutate(`/v2/requests/${id}/responses`, { lines: replies });
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget;
    await mutate(`/v2/requests/${id}/messages`, { text: String(new FormData(form).get('message') || '') });
    form.reset();
  }
  return <>
    <div className="page-heading"><div><span className="eyebrow">Simulated · nonbinding supplier RFQ</span><h1>{request.project_name}</h1><p>{role === 'supplier' ? `From ${request.contractor_name}` : `To ${request.supplier_name}`} · {lines.length} requested items</p></div><Link className="button secondary" href={role === 'supplier' ? '/marketplace/overview' : '/marketplace/overview'}>Overview</Link></div>
    <div className="v2-summary"><div><span>Status</span><Status value={request.status} /></div><div><span>Respond by</span><strong>{date(request.deadline)}</strong></div><div><span>Response progress</span><strong>{request.responded_count} / {request.line_count} items</strong></div></div>
    <ErrorNotice error={error} />
    <Section title={role === 'supplier' ? 'Review and quote equipment' : 'Supplier responses'} eyebrow="One grouped request per supplier"><div className="v2-content"><p className="muted">Each supplier sees only its addressed lines. A quotation is not a released purchase order or stock reservation.</p>
      {role === 'supplier' && request.status === 'OPEN' ? <form className="v2-form" onSubmit={respond}>{lines.map((entry: Record<string, any>) => { const line = entry.data.line; const offer = entry.data.indicative_offer; return <div className="v2-order-form" key={entry.id}>
        <h3>{line.item_name} · {line.quantity} {line.unit}</h3><p className="muted">{line.specification} · required by {date(line.required_by)}</p>
        <div className="v2-grid"><label className="field"><span>Decision</span><select name={`status:${entry.id}`} defaultValue={entry.response?.status || 'CONFIRMED'}><option value="CONFIRMED">Confirm full quantity</option><option value="ALTERNATIVE">Partial quantity or alternative</option><option value="DECLINED">Decline</option></select></label><label className="field"><span>Available quantity</span><input name={`quantity:${entry.id}`} type="number" min="0.0001" step="0.0001" defaultValue={entry.response?.data?.quantity || line.quantity} /></label><label className="field"><span>Brand</span><input name={`brand:${entry.id}`} defaultValue={entry.response?.data?.brand || offer.brand} /></label><label className="field"><span>Model</span><input name={`model:${entry.id}`} defaultValue={entry.response?.data?.model || offer.model} /></label><label className="field"><span>Landed unit price (INR)</span><input name={`price:${entry.id}`} type="number" min="0.01" step="0.01" defaultValue={entry.response?.data?.unit_price_inr || offer.unit_price_inr} /></label><label className="field"><span>Charges included in unit price (INR)</span><input name={`charges:${entry.id}`} type="number" min="0" step="0.01" defaultValue={entry.response?.data?.included_charges_inr || '0'} /></label><label className="field"><span>Expected delivery date</span><input name={`delivery:${entry.id}`} type="date" min={today} defaultValue={entry.response?.data?.delivery_date || line.required_by} /></label><label className="field"><span>Quote valid through</span><input name={`valid:${entry.id}`} type="date" min={today} defaultValue={entry.response?.data?.valid_until?.slice(0, 10) || defaultValidity} /></label><label className="field"><span>Warranty months, if applicable</span><input name={`warranty:${entry.id}`} type="number" min="0" max="360" defaultValue={entry.response?.data?.warranty_months ?? ''} /></label><label className="field"><span>Commercial conditions</span><input name={`conditions:${entry.id}`} maxLength={1000} defaultValue={entry.response?.data?.commercial_conditions || ''} /></label></div><label className="field"><span>Remarks</span><textarea name={`remarks:${entry.id}`} rows={2} defaultValue={entry.response?.data?.remarks || ''} /></label>
      </div>; })}<button className="button primary" disabled={busy}>Submit Quotation</button></form> : <Table rows={lines} columns={[
        { title: 'Equipment', render: row => <>{row.data.line.item_name}<small>{row.data.line.quantity} {row.data.line.unit}</small></> },
        { title: 'Decision', render: row => <Status value={row.response?.status || 'PENDING'} /> },
        { title: 'Quote', render: row => row.response?.status === 'CONFIRMED' ? money(row.response.data.line_total_inr) : '—' },
        { title: 'Delivery', render: row => date(row.response?.data?.delivery_date) },
        { title: 'Terms', render: row => row.response?.data?.commercial_conditions || row.response?.data?.remarks || '—' },
      ]} />}
    </div></Section>
    <Section title="Private conversation"><div className="v2-content"><p className="muted">Negotiated changes count only after a new quotation is submitted.</p>{messages.rows.length ? <ul className="v2-messages">{messages.rows.map(row => <li key={row.id}>{row.data.text}</li>)}</ul> : <p className="muted">No messages yet.</p>}{request.status === 'OPEN' && <form onSubmit={sendMessage}><label className="field"><span>Message</span><textarea name="message" minLength={2} rows={3} required /></label><button className="button secondary" disabled={busy}>Send message</button></form>}</div></Section>
  </>;
}
export default function V2RequestPage({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Shell><Request id={id} /></Shell>; }
