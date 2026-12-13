'use client';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
import { useRecords } from '../../../components/data';
import { Empty, ErrorNotice, Field, Loading, Section, Table } from '../../../components/ui';
import { command } from '../../../lib/api';

function CreateProject() {
  const { identity } = useAuth();
  const router = useRouter();
  const categories = useRecords(identity?.active_membership?.role === 'customer' ? '/v2/categories' : null);
  const regions = useRecords(identity?.active_membership?.role === 'customer' ? '/v2/regions' : null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [createdId, setCreatedId] = useState('');
  const selected = categories.rows.find(row => row.id === choice) || categories.rows[0];
  if (identity?.active_membership?.role !== 'customer') return <div className="page-heading"><h1>Customer workspace required</h1></div>;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(null);
    const form = new FormData(event.currentTarget);
    const string = (name: string) => String(form.get(name) || '').trim();
    const boolean = (name: string) => form.get(name) === 'on';
    const plannedStart = string('planned_start_date');
    const targetCompletion = string('target_completion_date');
    const duration = Math.round((Date.parse(`${targetCompletion}T00:00:00Z`) -
      Date.parse(`${plannedStart}T00:00:00Z`)) / 86400000);
    try {
      if (!Number.isFinite(duration) || duration <= 0) throw new Error('Target completion must follow the planned start date.');
      const created = await command<{project_id: string}>('/v2/projects', {
        name: string('name'), category_id: string('category_id'), location: string('location'), region: string('region'),
        ac_mw: string('ac_mw'), dc_ac_ratio: string('dc_ac_ratio'),
        site_acres: string('site_acres') || null, additional_requirements: string('additional_requirements'),
        budget_min_inr: string('budget_min_inr'), budget_max_inr: string('budget_max_inr'),
        planned_start_date: plannedStart, target_completion_date: targetCompletion,
        target_duration_days: duration,
        tender_response_days: Number(string('tender_response_days')),
        supplier_response_days: Number(string('supplier_response_days')),
        cost_weight_pct: string('cost_weight_pct'), quality_weight_pct: string('quality_weight_pct'),
        schedule_weight_pct: string('schedule_weight_pct'), risk_weight_pct: string('risk_weight_pct'),
        include_water_option: boolean('include_water_option'), include_rental_option: boolean('include_rental_option'),
        max_suppliers: string('max_suppliers') ? Number(string('max_suppliers')) : null,
        works_inr: string('works_inr') || '0', contractor_fee_inr: string('contractor_fee_inr') || '0',
        contingency_inr: string('contingency_inr') || '0',
      });
      setCreatedId(created.project_id); setBusy(false);
    } catch (value) { setError(value); setBusy(false); }
  }
  if (createdId) return <FinalizeProject id={createdId} />;
  return <>
    <div className="page-heading"><div><span className="eyebrow">Customer · simulated project</span><h1>Create solar project</h1><p>Choose the project constraints used for BOM planning and contractor eligibility.</p></div><Link className="button secondary" href="/marketplace">Back</Link></div>
    <ErrorNotice error={categories.error || regions.error || error} />
    {categories.loading ? <Loading /> : <form onSubmit={submit} className="v2-form">
      <section className="panel v2-content"><h2>Project brief</h2><div className="v2-grid">
        <Field label="Project name"><input name="name" required minLength={3} maxLength={200} /></Field>
        <Field label="Category"><select name="category_id" value={selected?.id || ''} onChange={event => setChoice(event.target.value)} required>{categories.rows.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
        <Field label="Site location"><input name="location" required placeholder="Site, district, state" /></Field>
        <Field label="Region"><select name="region" required defaultValue=""><option value="" disabled>Choose region</option>{regions.rows.map(row => <option key={String(row)} value={String(row)}>{String(row)}</option>)}</select></Field>
        <Field label="AC capacity (MW)" hint={selected ? `${selected.min_ac_mw}–${selected.max_ac_mw} MW for this category` : undefined}><input key={`ac-${selected?.id}`} name="ac_mw" type="number" step="0.001" min={selected?.min_ac_mw || '0.001'} max={selected?.max_ac_mw} defaultValue={selected?.min_ac_mw} required /></Field>
        <Field label="DC/AC ratio"><input key={`ratio-${selected?.id}`} name="dc_ac_ratio" type="number" step="0.01" min="0.01" max="2" defaultValue={selected?.default_dc_ac_ratio || '1.2'} required /></Field>
        <Field label="Available land (acres, optional)" hint={selected ? `Leave blank to use the ${selected.planning_acres_per_mw_ac} acres per MW planning estimate.` : undefined}><input name="site_acres" type="number" step="0.0001" min="0.0001" /></Field>
        <div className="field"><span>Mounting</span><strong>{selected?.mount_type || 'Defined by project category'}</strong></div>
        <Field label="Planned start date"><input name="planned_start_date" type="date" required /></Field>
        <Field label="Target completion date" hint={selected ? `Typical planning window: ${selected.typical_min_days} days` : undefined}><input name="target_completion_date" type="date" required /></Field>
        <Field label="Minimum project budget (INR)"><input name="budget_min_inr" type="number" step="0.01" min="0" defaultValue="0" required /></Field>
        <Field label="Maximum project budget (INR)"><input name="budget_max_inr" type="number" step="0.01" min="1" required /></Field>
        <Field label="Contractor response window (days)"><input name="tender_response_days" type="number" min="2" max="90" defaultValue="7" required /></Field>
        <Field label="Supplier response window (days)"><input name="supplier_response_days" type="number" min="1" max="89" defaultValue="3" required /></Field>
        <Field label="Maximum suppliers in final allocation (optional)"><input name="max_suppliers" type="number" min="1" max="48" placeholder="No limit" /></Field>
      </div></section>
      <section className="panel v2-content"><h2>Priorities and cost provisions</h2><p className="muted">The four priorities must total 100%. The maximum budget includes materials, works, fee and contingency.</p><div className="v2-grid">
        {(['cost', 'quality', 'schedule', 'risk'] as const).map((name, index) => <Field key={name} label={`${name[0].toUpperCase()+name.slice(1)} priority (%)`}><input name={`${name}_weight_pct`} type="number" min="0" max="100" step="1" defaultValue={[40,30,20,10][index]} required /></Field>)}
        <Field label="Works / labor (INR)"><input name="works_inr" type="number" min="0" step="0.01" defaultValue="0" /></Field>
        <Field label="Contractor fee (INR)"><input name="contractor_fee_inr" type="number" min="0" step="0.01" defaultValue="0" /></Field>
        <Field label="Contingency (INR)"><input name="contingency_inr" type="number" min="0" step="0.01" defaultValue="0" /></Field>
      </div><label className="field"><span>Additional project requirements</span><textarea name="additional_requirements" rows={3} maxLength={3000} placeholder="Site access, installation preferences, or other project needs" /></label><div className="v2-actions"><label><input type="checkbox" name="include_water_option" /> Include water system</label><label><input type="checkbox" name="include_rental_option" /> Include equipment rental</label></div></section>
      <div className="v2-actions"><button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Generate planning BOM'}</button></div>
    </form>}
  </>;
}

function FinalizeProject({ id }: { id: string }) {
  const router = useRouter();
  const detail = useRecords(`/v2/projects/${id}`);
  const catalog = useRecords('/v2/equipment');
  const project = detail.rows[0];
  const shortlist = useRecords(project?.status === 'DRAFT' ? `/v2/projects/${id}/shortlist` : null, project?.revision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const lines = project?.bom?.data?.lines || [];
  async function saveBom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!project) return;
    const f = new FormData(event.currentTarget); setBusy(true); setError(null);
    try {
      const replacements = lines.map((line: Record<string, string>) => ({ line,
        item_id: String(f.get(`replace:${line.id}`) || '') })).filter((row: { item_id: string }) => row.item_id);
      const remove_ids = [...new Set([...f.getAll('remove').map(String),
        ...replacements.map((row: { line: Record<string, string> }) => row.line.id)])];
      const add_item = String(f.get('add_item') || '');
      await command(`/v2/projects/${id}/bom`, { reason: 'Customer reviewed planning BOM', lines: lines.map((line: Record<string, string>) => ({
        id: line.id, quantity: String(f.get(`quantity:${line.id}`)), required_by: String(f.get(`date:${line.id}`)),
      })).filter((line: Record<string, string>) => !remove_ids.includes(line.id)),
        add_lines: [...replacements.map((row: { line: Record<string, string>; item_id: string }) => ({
          item_id: row.item_id, quantity: String(f.get(`quantity:${row.line.id}`)),
          required_by: String(f.get(`date:${row.line.id}`)) })),
          ...(add_item ? [{ item_id: add_item, quantity: String(f.get('add_quantity') || '1'),
            required_by: String(f.get('add_date') || project.target_completion_date) }] : [])], remove_ids }, project.revision, 'PATCH');
      await detail.refresh(); await shortlist.refresh();
    } catch (value) { setError(value); } finally { setBusy(false); }
  }
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!project) return;
    const f = new FormData(event.currentTarget); setBusy(true); setError(null);
    try {
      await command(`/v2/projects/${id}/tender`, { org_ids: f.getAll('contractor').map(String),
        reason: String(f.get('reason') || '') }, project.revision);
      router.push('/marketplace');
    } catch (value) { setError(value); setBusy(false); }
  }
  if (detail.loading) return <Loading />;
  if (detail.error) return <ErrorNotice error={detail.error} />;
  if (!project) return <Empty title="Project unavailable" />;
  return <>
    <div className="page-heading"><div><span className="eyebrow">New Project · step 2 of 3</span><h1>Review {project.name}</h1><p>These quantities are planning estimates. Review the BOM and choose eligible contractors before sending the RFQ.</p></div></div>
    <ErrorNotice error={error || shortlist.error} />
    <div className="v2-summary"><div><span>Category</span><strong>{project.category}</strong></div><div><span>Capacity</span><strong>{project.ac_mw} MW AC</strong></div><div><span>Equipment lines</span><strong>{lines.length}</strong></div></div>
    <Section title="Planning bill of materials" eyebrow="Step 2 · review estimated quantities"><div className="v2-content"><form onSubmit={saveBom} className="v2-form"><div className="table-scroll"><table><thead><tr><th>Equipment</th><th>Specification</th><th>Quantity</th><th>Required by</th><th>Remove</th></tr></thead><tbody>{lines.map((line: Record<string, string>) => { const variants = catalog.rows.filter((item: Record<string, string>) => item.group_name === line.group_name && !lines.some((current: Record<string, string>) => current.item_id === item.item_id)); return <tr key={line.id}><td><strong>{line.item_name}</strong><small>{line.group_name}</small></td><td>{line.specification}{variants.length > 0 && <select name={`replace:${line.id}`} defaultValue="" aria-label={`Change ${line.item_name} specification`}><option value="">Keep specification</option>{variants.map((item: Record<string, string>) => <option key={item.item_id} value={item.item_id}>{item.item_name} · {item.specification}</option>)}</select>}</td><td><input aria-label={`${line.item_name} quantity`} name={`quantity:${line.id}`} type="number" step="0.0001" min="0.0001" defaultValue={line.quantity} required /> {line.unit}</td><td><input aria-label={`${line.item_name} required by`} name={`date:${line.id}`} type="date" defaultValue={line.required_by} required /></td><td><input type="checkbox" name="remove" value={line.id} aria-label={`Remove ${line.item_name}`} /></td></tr>; })}</tbody></table></div><div className="v2-grid"><label className="field"><span>Add catalog item</span><select name="add_item" defaultValue=""><option value="">No new item</option>{catalog.rows.filter((item: Record<string, string>) => !lines.some((line: Record<string, string>) => line.item_id === item.item_id)).map((item: Record<string, string>) => <option key={item.item_id} value={item.item_id}>{item.item_name} · {item.unit}</option>)}</select></label><label className="field"><span>New item quantity</span><input name="add_quantity" type="number" step="0.0001" min="0.0001" defaultValue="1" /></label><label className="field"><span>New item required by</span><input name="add_date" type="date" defaultValue={project.target_completion_date} /></label></div><button className="button secondary" disabled={busy}>Save BOM review</button></form></div></Section>
    <Section title="Invite contractors" eyebrow="Step 3 · eligible shortlist"><div className="v2-content"><p className="muted">Technical eligibility is checked before Factor Rating. The shortlist only helps choose who receives the RFQ; bids are evaluated later.</p>{shortlist.loading ? <Loading /> : !shortlist.rows[0]?.top_five?.length ? <Empty title="No eligible contractors">Review the project capacity, region and target dates.</Empty> : <form onSubmit={send}><Table rows={shortlist.rows[0].top_five} keyName="org_id" columns={[
      { title: 'Invite', render: row => <input type="checkbox" name="contractor" value={row.org_id} defaultChecked aria-label={`Invite ${row.name}`} /> },
      { title: 'Contractor', render: row => row.name },
      { title: 'Available capacity', render: row => `${row.available_capacity_mw} MW` },
      { title: 'Similar projects', render: row => row.similar_project_count },
      { title: 'Shortlist score', render: row => Number(row.score).toFixed(3) },
    ]} /><label className="field"><span>Reason if inviting fewer than five</span><input name="reason" placeholder="Optional when inviting all five" /></label><button className="button primary" disabled={busy}>Send RFQ to Selected Contractors</button></form>}</div></Section>
  </>;
}

export default function NewV2Page() { return <Shell><CreateProject /></Shell>; }
