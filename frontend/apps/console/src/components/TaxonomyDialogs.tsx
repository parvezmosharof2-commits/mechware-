'use client';

import * as React from 'react';
import { Button, Input } from '@mechware/ui';
import { Textarea } from '@mechware/ui/src/components/Textarea';
import {
  BRAND_DESCRIPTION_MAX, CATEGORY_DESCRIPTION_MAX, brandFormFrom, categoryFormFrom, slugFromName, validateBrandForm, validateCategoryForm,
  type BrandForm, type BrandRow, type CategoryForm, type AdminCategoryNode, type MoveTarget
} from '@mechware/api-client';
import { taxonomyError } from '../lib/catalogApi';
import { Modal, ModalFooter } from './Modal';

/** Loaded on demand (lazyDialog) by the categories and brands screens, so their first load stays small. */

function useSubmit(onSubmit: () => Promise<void>, onDone: () => void) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ text: string; fields: Record<string, string> } | null>(null);
  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await onSubmit();
      onDone();
    } catch (err) {
      setProblem(taxonomyError(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

function FormProblem({ text }: { text: string }) {
  return <p role="alert" className="rounded-md border border-fault bg-bg-subtle p-2 text-sm font-medium text-fault">{text}</p>;
}

/** Add (node null) or edit a category. `parentLabel` says where a new one goes. */
export function CategoryFormDialog(props: {
  open: boolean; node: AdminCategoryNode | null; parentLabel: string; onClose: () => void; onSave: (form: CategoryForm) => Promise<void>; onSaved: (message: string) => void;
}) {
  const [form, setForm] = React.useState<CategoryForm>(() => categoryFormFrom(props.node));
  const [shown, setShown] = React.useState<Record<string, string>>({});
  const key = props.open ? props.node?.id ?? 'new' : 'closed';
  React.useEffect(() => { if (props.open) { setForm(categoryFormFrom(props.node)); setShown({}); } }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = useSubmit(() => props.onSave(form), () => props.onSaved(props.node ? 'Category saved.' : 'Category added.'));
  const set = (patch: Partial<CategoryForm>) => setForm((f) => ({ ...f, ...patch }));
  const errors = { ...shown, ...(submit.problem?.fields ?? {}) };
  const autoSlug = slugFromName(form.nameEn);
  const slugChanged = props.node !== null && form.slug.trim() !== '' && form.slug.trim() !== props.node.slug;

  const save = () => {
    const problems = validateCategoryForm(form);
    setShown(problems);
    if (Object.keys(problems).length === 0) void submit.run();
  };

  return (
    <Modal open={props.open} onOpenChange={(o) => { if (!o && !submit.busy) props.onClose(); }} contentTestId="category-form"
      title={props.node ? `Edit "${props.node.nameEn}"` : 'Add a category'}
      description={props.node ? 'Change the names, the web address name or the descriptions.' : `It will be added ${props.parentLabel}.`}>
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Input label="Name in English" value={form.nameEn} onChange={(e) => set({ nameEn: e.target.value })} error={errors.nameEn} maxLength={150} required autoFocus />
        <Input label="Name in Bangla" value={form.nameBn} onChange={(e) => set({ nameBn: e.target.value })} error={errors.nameBn} maxLength={150} required lang="bn" />
        <Input label="Web address name (optional)" value={form.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} error={errors.slug} maxLength={150}
          helperText={props.node
            ? (slugChanged ? `Old links to /${props.node.slug} keep working: they are sent to the new address.` : 'Leave as it is unless the name changed a lot.')
            : `Leave empty to use "${autoSlug || '...'}" (made from the English name).`} />
        <Textarea label="Description in English (optional)" value={form.descriptionEn} onChange={(e) => set({ descriptionEn: e.target.value })} error={errors.descriptionEn} maxLength={CATEGORY_DESCRIPTION_MAX} rows={2} />
        <Textarea label="Description in Bangla (optional)" value={form.descriptionBn} onChange={(e) => set({ descriptionBn: e.target.value })} error={errors.descriptionBn} maxLength={CATEGORY_DESCRIPTION_MAX} rows={2} lang="bn" />
        {submit.problem && <FormProblem text={submit.problem.text} />}
        <ModalFooter>
          <Button type="button" variant="outline" onClick={props.onClose} disabled={submit.busy}>Cancel</Button>
          <Button type="submit" isLoading={submit.busy} disabled={submit.busy}>{props.node ? 'Save' : 'Add category'}</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** Choose a new parent from the places the node may go (the list already leaves out impossible ones). */
export function MoveCategoryDialog(props: {
  open: boolean; node: AdminCategoryNode | null; targets: MoveTarget[]; onClose: () => void; onMove: (parentId: string | null) => Promise<void>; onSaved: (message: string) => void;
}) {
  const [choice, setChoice] = React.useState('');
  React.useEffect(() => { if (props.open) setChoice(''); }, [props.open, props.node?.id]);
  const submit = useSubmit(() => props.onMove(choice === 'top' ? null : choice), () => props.onSaved('Category moved.'));
  const count = props.node ? props.node.children.length : 0;
  return (
    <Modal open={props.open} onOpenChange={(o) => { if (!o && !submit.busy) props.onClose(); }} contentTestId="category-move"
      title={props.node ? `Move "${props.node.nameEn}"` : 'Move'}
      description={count > 0 ? 'Its subcategories move with it. Products stay in their categories.' : 'Products in it stay in it.'}>
      {props.targets.length === 0 ? (
        <p className="text-sm text-text-muted" role="status">There is nowhere to move it: categories can be at most three levels deep, and this one already uses them all.</p>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor="move-target" className="text-sm font-medium">New place</label>
          <select id="move-target" value={choice} onChange={(e) => setChoice(e.target.value)} data-testid="move-target"
            className="block min-h-11 w-full rounded-md border border-surface-border bg-surface px-3 py-2 text-sm">
            <option value="">Choose where it goes</option>
            {props.targets.map((t) => <option key={t.id ?? 'top'} value={t.id ?? 'top'}>{t.id === null ? t.label : `Under ${t.label}`}</option>)}
          </select>
        </div>
      )}
      {submit.problem && <div className="mt-3"><FormProblem text={submit.problem.text} /></div>}
      <ModalFooter>
        <Button type="button" variant="outline" onClick={props.onClose} disabled={submit.busy}>Cancel</Button>
        <Button type="button" onClick={() => void submit.run()} isLoading={submit.busy} disabled={submit.busy || choice === ''}>Move</Button>
      </ModalFooter>
    </Modal>
  );
}

/** Add (brand null) or edit a brand. */
export function BrandFormDialog(props: { open: boolean; brand: BrandRow | null; onClose: () => void; onSave: (form: BrandForm) => Promise<void>; onSaved: (message: string) => void }) {
  const [form, setForm] = React.useState<BrandForm>(() => brandFormFrom(props.brand));
  const [shown, setShown] = React.useState<Record<string, string>>({});
  const key = props.open ? props.brand?.id ?? 'new' : 'closed';
  React.useEffect(() => { if (props.open) { setForm(brandFormFrom(props.brand)); setShown({}); } }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = useSubmit(() => props.onSave(form), () => props.onSaved(props.brand ? 'Brand saved.' : 'Brand added.'));
  const set = (patch: Partial<BrandForm>) => setForm((f) => ({ ...f, ...patch }));
  const errors = { ...shown, ...(submit.problem?.fields ?? {}) };
  const slugChanged = props.brand !== null && form.slug.trim() !== '' && form.slug.trim() !== props.brand.slug;

  const save = () => {
    const problems = validateBrandForm(form);
    setShown(problems);
    if (Object.keys(problems).length === 0) void submit.run();
  };

  return (
    <Modal open={props.open} onOpenChange={(o) => { if (!o && !submit.busy) props.onClose(); }} contentTestId="brand-form"
      title={props.brand ? `Edit "${props.brand.name}"` : 'Add a brand'} description="The brand name is shown on product pages and in the shop's brand filter.">
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Input label="Brand name" value={form.name} onChange={(e) => set({ name: e.target.value })} error={errors.name} maxLength={100} required autoFocus />
        <Input label="Web address name (optional)" value={form.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} error={errors.slug} maxLength={100}
          helperText={props.brand
            ? (slugChanged ? 'Saved shop links that filter by the old name stop matching this brand.' : 'Leave as it is unless the name changed.')
            : `Leave empty to use "${slugFromName(form.name) || '...'}".`} />
        <Input label="Maker's website (optional)" value={form.websiteUrl} onChange={(e) => set({ websiteUrl: e.target.value })} error={errors.websiteUrl} maxLength={500}
          placeholder="www.example.com" inputMode="url" autoComplete="off" />
        <Textarea label="Short description in English (optional)" value={form.descriptionEn} onChange={(e) => set({ descriptionEn: e.target.value })} error={errors.descriptionEn} maxLength={BRAND_DESCRIPTION_MAX} rows={2} />
        <Textarea label="Short description in Bangla (optional)" value={form.descriptionBn} onChange={(e) => set({ descriptionBn: e.target.value })} error={errors.descriptionBn} maxLength={BRAND_DESCRIPTION_MAX} rows={2} lang="bn" />
        {submit.problem && <FormProblem text={submit.problem.text} />}
        <ModalFooter>
          <Button type="button" variant="outline" onClick={props.onClose} disabled={submit.busy}>Cancel</Button>
          <Button type="submit" isLoading={submit.busy} disabled={submit.busy}>{props.brand ? 'Save' : 'Add brand'}</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
