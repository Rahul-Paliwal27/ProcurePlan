'use client';
import { use, useState, FormEvent } from 'react';
import Link from 'next/link';
import { Shell } from '../../../../../components/shell';
import { useAuth } from '../../../../../components/auth';
import { useRecords } from '../../../../../components/data';
import { command, date, money } from '../../../../../lib/api';
import { Empty, ErrorNotice, Loading, Section, Status, Table } from '../../../../../components/ui';

type Stage = { id: string; name: string; predecessors: string[]; duration: number };
const stages: Stage[] = [
  { id: 'engineering', name: 'Detailed engineering', predecessors: [], duration: 10 },
  { id: 'civil', name: 'Civil and foundation works', predecessors: ['engineering'], duration: 20 },
  { id: 'procurement', name: 'Procurement and preparation', predecessors: ['engineering'], duration: 15 },
  { id: 'installation', name: 'Equipment installation', predecessors: ['civil', 'procurement'], duration: 25 },
  { id: 'commissioning', name: 'Testing and commissioning', predecessors: ['installation'], duration: 10 },
];

function Execution({ id }: { id: string }) {
  const { identity } = useAuth();
  const role = identity?.active_membership?.role;
  const allowed = role === 'customer' || role === 'contractor';
  const state = useRecords(allowed ? `/v2/projects/${id}/execution` : null, identity?.active_membership?.id);
  const data = state.rows[0];
  const project = data?.project;
  const plan = data?.plan;
  const schedule = data?.schedule;
  const orders = data?.orders || [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  async function mutate(suffix: string, payload: Record<string, unknown> = {}) {
    if (!project) return;
    setBusy(true); setError(null); setNotice('');
    try {
      await command(`/v2/projects/${id}/execution${suffix}`, payload, project.revision);
      await state.refresh(); setNotice('Project execution updated.');
    } catch (value) { setError(value); } finally { setBusy(false); }
  }
  async function createPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const f = new FormData(event.currentTarget);
    const line_notes = Object.fromEntries((data.award.selected || []).map((line: Record<string, string>) => [line.line_id, String(f.get(`note:${line.line_id}`) || '')]));
    await mutate('/plan', { notes: f.get('notes'), line_notes });
  }
  async function createSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const f = new FormData(event.currentTarget);
    const activities = stages.map(stage => ({ id: stage.id, name: stage.name, predecessors: stage.predecessors,
      duration: Number(f.get(`duration:${stage.id}`)),
      material_line_ids: (plan?.data?.lines || []).filter((line: Record<string, string>) => (f.get(`activity:${line.line_id}`) || 'installation') === stage.id).map((line: Record<string, string>) => line.line_id),
    }));
    await mutate('/schedule', { activities, staging_days: Number(f.get('staging_days')),
      safety_days: Number(f.get('safety_days')), approval_days: Number(f.get('approval_days')) });
  }
  async function receipt(event: FormEvent<HTMLFormElement>, orderId: string) {
    event.preventDefault(); const form = event.currentTarget; const f = new FormData(form);
    await mutate(`/orders/${orderId}/receipt`, { line_id: f.get('line_id'), quantity: String(f.get('quantity')),
      received_date: f.get('received_date') }); form.reset();
  }
  async function inspection(event: FormEvent<HTMLFormElement>, receiptId: string) {
    event.preventDefault(); const f = new FormData(event.currentTarget);
    await mutate(`/receipts/${receiptId}/inspect`, { accepted: String(f.get('accepted')),
      rejected: String(f.get('rejected')), note: f.get('note') || '' });
  }
  if (!allowed) return <Empty title="Customer or awarded contractor workspace required" />;
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorNotice error={state.error} />;
  if (!data) return <Empty title="Execution unavailable" />;
  const selected = data.award.selected || [];
  const requirement = Object.fromEntries((schedule?.data?.result?.material_requirements || []).map((row: Record<string, string>) => [row.id, row]));
  const milestones = new Set((data.milestones || []).map((row: Record<string, string>) => row.activity_id));
  const ganttRows = schedule?.data?.result?.activities || [];
  const critical = new Set((schedule?.data?.result?.critical_path || []).filter((row: Record<string, any>) => row.critical).map((row: Record<string, string>) => row.id));
  const start = Date.parse(project.start_date);
  const finish = Date.parse(schedule?.data?.result?.completion_date || project.target_date);
  const span = Math.max(1, finish - start);
  return <>
    <div className="page-heading"><div><span className="eyebrow">Simulated project execution</span><h1>{project.name}</h1><p>Selected contractor: {data.award.contractor_name} · Project target {date(project.target_date)}</p></div><Link href={role === 'customer' ? `/marketplace/projects/${id}` : '/marketplace/overview'} className="button secondary">Back</Link></div>
    <div className="v2-summary"><div><span>Project stage</span><Status value={project.status} /></div><div><span>Selected bid</span><strong>{money(data.award.amount_inr)}</strong></div><div><span>Orders released</span><strong>{orders.filter((row: Record<string, string>) => row.released_at).length} / {orders.length}</strong></div></div>
    <ErrorNotice error={error} />{notice && <div className="notice success" role="status">{notice}</div>}
    <Section title="Approved engineering BOQ" eyebrow="Separate from the selected bid proposal"><div className="v2-content">
      {plan ? <><p><Status value={plan.status} /> · version {plan.version} · {plan.data.notes}</p><Table rows={plan.data.lines || []} keyName="line_id" columns={[
        { title: 'Equipment', render: row => <>{row.item_id}<small>{row.brand} · {row.model}</small></> },
        { title: 'Quantity / specification', render: row => <>{row.quantity} {row.unit}<small>{row.specification}</small></> },
        { title: 'Supplier', render: row => row.supplier_name },
        { title: 'Engineering note', render: row => row.engineering_note || '—' },
      ]} /></> : <p className="muted">The awarded contractor prepares the engineering BOQ for customer approval.</p>}
      {role === 'contractor' && (!plan || plan.status === 'DRAFT') && <form className="v2-form" onSubmit={createPlan}><label className="field"><span>Engineering scope and review notes</span><textarea name="notes" rows={3} minLength={5} maxLength={3000} defaultValue={plan?.data?.notes || ''} required /></label><details><summary>Notes for individual equipment lines</summary>{selected.map((line: Record<string, string>) => <label className="field" key={line.line_id}><span>{line.item_id} · {line.brand}</span><input name={`note:${line.line_id}`} defaultValue={plan?.data?.lines?.find((item: Record<string, string>) => item.line_id === line.line_id)?.engineering_note || ''} /></label>)}</details><button className="button primary" disabled={busy}>{plan ? 'Submit revised engineering BOQ' : 'Submit engineering BOQ'}</button></form>}
      {role === 'customer' && plan?.status === 'DRAFT' && <button className="button primary" disabled={busy} onClick={() => void mutate(`/plan/${plan.id}/approve`)}>Approve engineering BOQ</button>}
    </div></Section>
    {plan?.status === 'APPROVED' && <Section title="Project and material schedule" eyebrow="Critical path and backward procurement dates"><div className="v2-content">
      {schedule ? <><div className="v2-summary"><div><span>Planned completion</span><strong>{date(schedule.data.result.completion_date)}</strong></div><div><span>Target variance</span><strong>{schedule.data.result.target_variance} days</strong></div><div><span>Schedule version</span><strong>{schedule.version}</strong></div></div>
        <div className="v2-gantt" aria-label="Project Gantt chart">{ganttRows.map((row: Record<string, any>) => { const left = Math.max(0, (Date.parse(row.early_start) - start) / span * 100); const width = Math.max(2, (Date.parse(row.early_finish) - Date.parse(row.early_start)) / span * 100); return <div className="v2-gantt-row" key={row.id}><span>{stages.find(stage => stage.id === row.id)?.name || row.id}{critical.has(row.id) ? ' · critical' : ''}</span><div className="v2-gantt-track"><i style={{ left: `${left}%`, width: `${width}%` }} className={milestones.has(row.id) ? 'done' : critical.has(row.id) ? 'critical' : ''} /></div><small>{date(row.early_start)} – {date(row.early_finish)}</small></div>; })}</div>
        {!!schedule.data.result.alerts?.length && <div className="notice error">{schedule.data.result.alerts.length} material timing alerts. Review the dates below.</div>}
      </> : <p className="muted">The awarded contractor creates the execution schedule after engineering approval.</p>}
      {role === 'contractor' && !orders.some((row: Record<string, string>) => row.released_at) && <form className="v2-form" onSubmit={createSchedule}><h3>{schedule ? 'Revise schedule before order release' : 'Create execution schedule'}</h3><div className="v2-grid">{stages.map(stage => <label className="field" key={stage.id}><span>{stage.name} · days</span><input name={`duration:${stage.id}`} type="number" min="0" max="3650" defaultValue={schedule?.data?.inputs?.find((row: Record<string, string>) => row.id === stage.id)?.duration || stage.duration} required /></label>)}<label className="field"><span>Staging days</span><input name="staging_days" type="number" min="0" defaultValue="2" required /></label><label className="field"><span>Safety buffer days</span><input name="safety_days" type="number" min="0" defaultValue="3" required /></label><label className="field"><span>Approval days</span><input name="approval_days" type="number" min="0" defaultValue="2" required /></label></div><details><summary>Assign each equipment line to its required activity</summary>{(plan.data.lines || []).map((line: Record<string, string>) => <label className="field" key={line.line_id}><span>{line.item_id} · {line.brand}</span><select name={`activity:${line.line_id}`} defaultValue={schedule?.data?.inputs?.find((row: Record<string, any>) => row.materials?.some((material: Record<string, string>) => material.id === line.line_id))?.id || 'installation'}>{stages.map(stage => <option key={stage.id} value={stage.id}>{stage.name}</option>)}</select></label>)}</details><button className="button primary" disabled={busy}>Calculate and save schedule</button></form>}
    </div></Section>}
    {schedule && <Section title="Material requirements and inventory"><div className="v2-content"><Table rows={selected.map((line: Record<string, string>) => { const order = orders.find((item: Record<string, any>) => item.lines?.some((part: Record<string, string>) => part.line_id === line.line_id)); const orderLine = order?.lines?.find((part: Record<string, string>) => part.line_id === line.line_id); const deliveries = (data.deliveries || []).filter((item: Record<string, string>) => item.line_id === line.line_id && item.status === 'DELIVERED'); const material = (schedule.data.inputs || []).flatMap((activity: Record<string, any>) => activity.materials || []).find((part: Record<string, string>) => part.id === line.line_id); const actualDelivery = deliveries.at(-1)?.actual_date; const delayed = !actualDelivery && !!line.delivery_date && line.delivery_date < new Date().toLocaleDateString('sv-SE'); return { ...line, planning: requirement[line.line_id], order, orderLine, actualDelivery, leadDays: material?.lead, delayed }; }).sort((a: Record<string, any>, b: Record<string, any>) => String(a.planning?.required_on_site || '').localeCompare(String(b.planning?.required_on_site || '')))} keyName="line_id" columns={[
      { title: 'Equipment / supplier', render: row => <>{row.item_id}<small>{row.supplier_name}</small></> },
      { title: 'Required / order by', render: row => <>{date(row.planning?.required_on_site)}<small>Order by {date(row.planning?.latest_po_date)}</small></> },
      { title: 'Supplier lead', render: row => `${row.leadDays ?? '—'} days` },
      { title: 'Delivery', render: row => <>Promised {date(row.delivery_date)}<small>Actual {date(row.actualDelivery)}</small></> },
      { title: 'Qty / remaining', render: row => <>{row.quantity} {row.unit}<small>{row.orderLine?.received || 0} received · {row.orderLine?.accepted || 0} accepted · {row.orderLine?.remaining || row.quantity} remaining</small></> },
      { title: 'Status', render: row => <Status value={row.delayed ? 'DELAYED' : row.order?.status || 'PLANNED'} /> },
    ]} /></div></Section>}
    {schedule && <Section title="Purchase orders"><div className="v2-content"><p className="muted">Order values come from the selected, confirmed supplier allocation. The customer releases each order. The awarded project budget already reserves these materials.</p>
      {role === 'contractor' && !orders.length && <button className="button primary" disabled={busy} onClick={() => void mutate('/orders/prepare')}>Prepare grouped purchase orders</button>}
      {orders.length > 0 && <Table rows={orders} columns={[
        { title: 'Supplier', render: row => <>{row.supplier_name}<small>{row.lines.length} equipment lines</small></> },
        { title: 'Amount', render: row => money(row.total_inr) },
        { title: 'Status', render: row => <Status value={row.status} /> },
        { title: 'Released', render: row => date(row.released_at) },
        { title: '', render: row => role === 'customer' && row.status === 'DRAFT' ? <button className="button secondary" disabled={busy} onClick={() => void mutate(`/orders/${row.id}/release`)}>Release PO</button> : null },
      ]} />}
    </div></Section>}
    {role === 'contractor' && orders.some((row: Record<string, string>) => row.released_at) && <Section title="Physical receipt and inspection"><div className="v2-content"><p className="muted">Supplier shipment reports are separate from physical receipt. Record only received quantities, then inspect each receipt.</p>
      {orders.filter((row: Record<string, string>) => row.status !== 'DRAFT' && row.status !== 'CLOSED').map((order: Record<string, any>) => <form className="v2-form v2-order-form" key={order.id} onSubmit={e => void receipt(e, order.id)}><h3>{order.supplier_name}</h3><div className="v2-grid"><label className="field"><span>Equipment</span><select name="line_id">{order.lines.map((line: Record<string, string>) => <option value={line.line_id} key={line.line_id}>{line.item_id} · delivered {line.delivered} · received {line.received}</option>)}</select></label><label className="field"><span>Quantity received</span><input name="quantity" type="number" step="0.0001" min="0.0001" required /></label><label className="field"><span>Received date</span><input name="received_date" type="date" required /></label></div><button className="button secondary" disabled={busy}>Record physical receipt</button></form>)}
      {(data.receipts || []).map((receiptRow: Record<string, any>) => { const inspected = (data.inspections || []).find((row: Record<string, string>) => row.receipt_id === receiptRow.id); return <div key={receiptRow.id} className="v2-order-form"><h3>{receiptRow.line_id} · {receiptRow.quantity} received {date(receiptRow.received_date)}</h3>{inspected ? <p>Accepted {inspected.accepted} · rejected {inspected.rejected}</p> : <form className="v2-form" onSubmit={e => void inspection(e, receiptRow.id)}><div className="v2-grid"><label className="field"><span>Accepted quantity</span><input name="accepted" type="number" step="0.0001" min="0" defaultValue={receiptRow.quantity} required /></label><label className="field"><span>Rejected quantity</span><input name="rejected" type="number" step="0.0001" min="0" defaultValue="0" required /></label></div><label className="field"><span>Inspection note</span><input name="note" /></label><button className="button secondary" disabled={busy}>Record inspection</button></form>}</div>; })}
    </div></Section>}
    {schedule && <Section title="Project milestones"><div className="v2-content"><Table rows={schedule.data.inputs || []} keyName="id" columns={[
      { title: 'Activity', render: row => row.name },
      { title: 'Planned finish', render: row => date(ganttRows.find((item: Record<string, string>) => item.id === row.id)?.early_finish) },
      { title: 'Actual completion', render: row => date((data.milestones || []).find((item: Record<string, string>) => item.activity_id === row.id)?.completed_date) },
      { title: 'Status', render: row => milestones.has(row.id) ? <Status value="COMPLETED" /> : <Status value="PLANNED" /> },
    ]} />{role === 'contractor' && project.status !== 'COMPLETED' && <form className="v2-form" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); await mutate('/milestones', { activity_id: f.get('activity_id'), completed_date: f.get('completed_date'), note: f.get('note') || '' }); }}><h3>Record completed activity</h3><div className="v2-grid"><label className="field"><span>Activity</span><select name="activity_id">{(schedule.data.inputs || []).filter((row: Record<string, string>) => !milestones.has(row.id)).map((row: Record<string, string>) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="field"><span>Completed date</span><input name="completed_date" type="date" required /></label></div><label className="field"><span>Note</span><input name="note" /></label><button className="button secondary" disabled={busy}>Complete activity</button></form>}</div></Section>}
    {role === 'customer' && project.status === 'IN_EXECUTION' && <Section title="Project completion"><div className="v2-content"><p>Completion requires every released order to be closed after inspection and every scheduled activity to be completed.</p><button className="button primary" disabled={busy || !orders.length || orders.some((row: Record<string, string>) => row.status !== 'CLOSED') || (schedule?.data?.inputs || []).some((row: Record<string, string>) => !milestones.has(row.id))} onClick={() => void mutate('/complete')}>Complete Project</button></div></Section>}
  </>;
}
export default function ExecutionPage({ params }: { params: Promise<{ id: string }> }) { const { id } = use(params); return <Shell><Execution id={id} /></Shell>; }
