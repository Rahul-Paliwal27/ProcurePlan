'use client';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Shell } from '../../../components/shell';
import { useAuth } from '../../../components/auth';
import { useRecords } from '../../../components/data';
import { ErrorNotice, Field, Loading } from '../../../components/ui';
import { command } from '../../../lib/api';

function CreateProject() {
  const { identity } = useAuth();
  const router = useRouter();
  const categories = useRecords(identity?.active_membership?.role === 'customer' ? '/v2/categories' : null);
  const regions = useRecords(identity?.active_membership?.role === 'customer' ? '/v2/regions' : null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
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
        ac_mw: string('ac_mw'), dc_ac_ratio: string('dc_ac_ratio'), site_acres: string('site_acres'),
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
      router.push(`/marketplace/projects/${created.project_id}`);
    } catch (value) { setError(value); setBusy(false); }
  }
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
        <Field label="Site area (acres)"><input name="site_acres" type="number" step="0.01" min="0.01" required /></Field>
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
      </div><div className="v2-actions"><label><input type="checkbox" name="include_water_option" /> Include water system</label><label><input type="checkbox" name="include_rental_option" /> Include equipment rental</label></div></section>
      <div className="v2-actions"><button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create planning project'}</button></div>
    </form>}
  </>;
}

export default function NewV2Page() { return <Shell><CreateProject /></Shell>; }
