'use client';

import * as React from 'react';
import { Badge, Button, Skeleton } from '@mechware/ui';
import {
  MAX_CATEGORY_DEPTH, createCategoryBody, deleteBlocker, findCategory, flattenCategoryTree, moveTargets, reorderSiblings, updateCategoryBody,
  type CategoryForm, type AdminCategoryNode
} from '@mechware/api-client';
import { catalogTaxonomyApi, taxonomyError } from '../lib/catalogApi';
import { useAuth } from '../lib/auth';
import { lazyDialog } from '../lib/lazyDialog';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { NoAccess } from './NoAccess';
import type * as Dialogs from './TaxonomyDialogs';

const CategoryFormDialog = lazyDialog<React.ComponentProps<typeof Dialogs.CategoryFormDialog>>(() => import('./TaxonomyDialogs').then((m) => ({ default: m.CategoryFormDialog })));
const MoveCategoryDialog = lazyDialog<React.ComponentProps<typeof Dialogs.MoveCategoryDialog>>(() => import('./TaxonomyDialogs').then((m) => ({ default: m.MoveCategoryDialog })));
const ConfirmDialog = lazyDialog(() => import('./ConfirmDialog'));

type Flow =
  | { k: 'add'; parent: AdminCategoryNode | null }
  | { k: 'edit'; node: AdminCategoryNode }
  | { k: 'move'; node: AdminCategoryNode }
  | { k: 'hide' | 'show' | 'delete'; node: AdminCategoryNode }
  | null;

/** The ids from the top down to `id`, so a moved node's new place is opened. */
function ancestorsAndSelf(nodes: AdminCategoryNode[], id: string): string[] {
  const out: string[] = [];
  for (let n = findCategory(nodes, id); n; n = n.parentId ? findCategory(nodes, n.parentId) : null) out.push(n.id);
  return out;
}

const productsText = (n: AdminCategoryNode) =>
  n.totalProductCount === n.productCount
    ? `${n.productCount} ${n.productCount === 1 ? 'product' : 'products'}`
    : `${n.productCount} here, ${n.totalProductCount} with subcategories`;

function Row(props: {
  node: AdminCategoryNode; index: number; siblings: number; expanded: Set<string>; busy: boolean;
  onToggle: (id: string) => void; onFlow: (f: Flow) => void; onReorder: (node: AdminCategoryNode, dir: 'up' | 'down') => void;
}) {
  const { node: n } = props;
  const open = props.expanded.has(n.id);
  const hidden = n.isHidden || n.hiddenByParent;
  return (
    <li role="treeitem" aria-expanded={n.children.length ? open : undefined} aria-level={n.depth + 1} aria-selected={false} data-testid={`category-${n.slug}`}>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-surface-border py-2 pr-2 ${hidden ? 'bg-bg-subtle' : ''}`} style={{ paddingLeft: `${0.5 + n.depth * 1.5}rem` }}>
        {n.children.length > 0 ? (
          <button type="button" onClick={() => props.onToggle(n.id)} aria-label={`${open ? 'Collapse' : 'Expand'} ${n.nameEn}`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-surface-border text-sm hover:bg-bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-accent">
            <span aria-hidden="true">{open ? '−' : '+'}</span>
          </button>
        ) : <span className="inline-block w-9 shrink-0" aria-hidden="true" />}
        <div className="min-w-0 flex-1 basis-56">
          <p className={`break-words font-semibold ${hidden ? 'text-text-muted' : ''}`}>
            {n.nameEn} <span className="font-normal text-text-muted" lang="bn">· {n.nameBn}</span>
          </p>
          <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <span className="font-mono">/{n.slug}</span>
            <span>{productsText(n)}</span>
            {n.isHidden && <Badge variant="outline" data-testid="hidden-badge">Hidden from the shop</Badge>}
            {!n.isHidden && n.hiddenByParent && <Badge variant="outline">Hidden (a parent is hidden)</Badge>}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label={`Actions for ${n.nameEn}`} role="group">
          <Button type="button" size="sm" variant="outline" disabled={props.busy || props.index === 0} onClick={() => props.onReorder(n, 'up')} aria-label={`Move ${n.nameEn} up`}>Up</Button>
          <Button type="button" size="sm" variant="outline" disabled={props.busy || props.index === props.siblings - 1} onClick={() => props.onReorder(n, 'down')} aria-label={`Move ${n.nameEn} down`}>Down</Button>
          {n.depth < MAX_CATEGORY_DEPTH && <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => props.onFlow({ k: 'add', parent: n })} aria-label={`Add subcategory under ${n.nameEn}`}>Add subcategory</Button>}
          <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => props.onFlow({ k: 'edit', node: n })} aria-label={`Edit ${n.nameEn}`}>Edit</Button>
          <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => props.onFlow({ k: 'move', node: n })} aria-label={`Move ${n.nameEn} to another place`}>Move</Button>
          <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => props.onFlow({ k: n.isHidden ? 'show' : 'hide', node: n })} aria-label={`${n.isHidden ? 'Show' : 'Hide'} ${n.nameEn}`}>{n.isHidden ? 'Show' : 'Hide'}</Button>
          <Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={() => props.onFlow({ k: 'delete', node: n })} aria-label={`Delete ${n.nameEn}`} className="text-fault">Delete</Button>
        </div>
      </div>
      {open && n.children.length > 0 && (
        <ul role="group">
          {n.children.map((c, i) => <Row key={c.id} {...props} node={c} index={i} siblings={n.children.length} />)}
        </ul>
      )}
    </li>
  );
}

function Categories() {
  const tree = useResource(() => catalogTaxonomyApi.categoryTree(), 'category-tree');
  const nodes = tree.data;
  const [expanded, setExpanded] = React.useState<Set<string> | null>(null);
  const [flow, setFlow] = React.useState<Flow>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ text: string; reload: boolean } | null>(null);
  const [notice, setNotice] = React.useState('');
  const [confirmProblem, setConfirmProblem] = React.useState<string | null>(null);

  // Top-level categories start open, so the second level is visible at once.
  const open = expanded ?? new Set((nodes ?? []).map((n) => n.id));
  const toggle = (id: string) => setExpanded(() => { const next = new Set(open); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const all = nodes ? flattenCategoryTree(nodes) : [];

  const done = (message: string) => { setFlow(null); setNotice(message); setProblem(null); tree.reload(); };
  const fail = (err: unknown) => { const f = taxonomyError(err); setProblem({ text: f.text, reload: f.reload }); };

  const reorder = async (node: AdminCategoryNode, dir: 'up' | 'down') => {
    if (!nodes) return;
    const body = reorderSiblings(nodes, node.id, dir);
    if (!body) return;
    setBusy(true);
    setNotice('');
    try { await catalogTaxonomyApi.reorderCategories(body); done(`"${node.nameEn}" moved ${dir}.`); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const confirmAction = async () => {
    if (!flow || (flow.k !== 'hide' && flow.k !== 'show' && flow.k !== 'delete')) return;
    setBusy(true);
    setConfirmProblem(null);
    try {
      if (flow.k === 'delete') await catalogTaxonomyApi.deleteCategory(flow.node.id, flow.node.rowVersion);
      else await catalogTaxonomyApi.setCategoryHidden(flow.node.id, flow.k === 'hide', flow.node.rowVersion);
      done(flow.k === 'delete' ? `"${flow.node.nameEn}" deleted.` : flow.k === 'hide' ? `"${flow.node.nameEn}" is hidden from the shop.` : `"${flow.node.nameEn}" is shown in the shop again.`);
    } catch (err) {
      setConfirmProblem(taxonomyError(err).text);
    } finally {
      setBusy(false);
    }
  };

  const saveCategory = async (form: CategoryForm) => {
    if (flow?.k === 'add') {
      await catalogTaxonomyApi.createCategory(createCategoryBody(form, flow.parent?.id ?? null));
      if (flow.parent) setExpanded(new Set([...open, flow.parent.id]));
    } else if (flow?.k === 'edit') {
      await catalogTaxonomyApi.updateCategory(flow.node.id, updateCategoryBody(form, flow.node));
    }
  };

  const confirmNode = flow && (flow.k === 'hide' || flow.k === 'show' || flow.k === 'delete') ? flow.node : null;
  const confirmText = !flow || !confirmNode ? '' : flow.k === 'hide'
    ? `Customers will no longer see "${confirmNode.nameEn}"${confirmNode.children.length ? ' or its subcategories' : ''} in the menus, category pages or search filters. Its products stay on sale and can still be found by name.`
    : flow.k === 'show' ? `"${confirmNode.nameEn}" will appear in the shop menus and search filters again.`
      : `"${confirmNode.nameEn}" will be removed for good. This cannot be undone.`;

  /** A delete that cannot work is explained at once instead of asking to confirm it. */
  const startFlow = (f: Flow) => {
    setNotice('');
    setConfirmProblem(null);
    const blocker = f?.k === 'delete' ? deleteBlocker(f.node) : null;
    if (f?.k === 'delete' && blocker) { setProblem({ text: `"${f.node.nameEn}" cannot be deleted: ${blocker}`, reload: false }); return; }
    setProblem(null);
    setFlow(f);
  };

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-text-muted">
        Arrange the shop&apos;s categories: up to three levels. Hidden categories stay here but customers do not see them in menus or search filters.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => startFlow({ k: 'add', parent: null })} disabled={!nodes}>Add top-level category</Button>
        <Button type="button" variant="outline" onClick={() => setExpanded(new Set(all.filter((n) => n.children.length).map((n) => n.id)))} disabled={!nodes}>Expand all</Button>
        <Button type="button" variant="outline" onClick={() => setExpanded(new Set())} disabled={!nodes}>Collapse all</Button>
      </div>
      <p role="status" aria-live="polite" className="text-sm font-medium text-success" data-testid="notice">{notice}</p>
      {problem && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault" data-testid="problem">
          <span>{problem.text}</span>
          {problem.reload && <Button type="button" size="sm" variant="outline" onClick={() => { setProblem(null); tree.reload(); }}>Reload</Button>}
        </div>
      )}
      {tree.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">
          <span>{taxonomyError(tree.error).text}</span>
          <Button type="button" variant="outline" size="sm" onClick={tree.reload}>Try again</Button>
        </div>
      ) : null}
      {tree.loading && !nodes && <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-48 w-full" /></div>}
      {nodes && (nodes.length === 0 ? (
        <p role="status" className="rounded-md border border-surface-border bg-surface p-4 text-sm text-text-muted">No categories yet. Add the first one with &quot;Add top-level category&quot;.</p>
      ) : (
        <ul role="tree" aria-label="Categories" className="rounded-md border-b border-surface-border bg-surface" data-testid="category-tree">
          {nodes.map((n, i) => <Row key={n.id} node={n} index={i} siblings={nodes.length} expanded={open} busy={busy} onToggle={toggle} onFlow={startFlow} onReorder={(node, dir) => void reorder(node, dir)} />)}
        </ul>
      ))}

      <CategoryFormDialog open={flow?.k === 'add' || flow?.k === 'edit'} node={flow?.k === 'edit' ? flow.node : null}
        parentLabel={flow?.k === 'add' && flow.parent ? `under "${flow.parent.nameEn}"` : 'at the top level'}
        onClose={() => setFlow(null)} onSave={saveCategory} onSaved={done} />
      <MoveCategoryDialog open={flow?.k === 'move'} node={flow?.k === 'move' ? flow.node : null}
        targets={flow?.k === 'move' && nodes ? moveTargets(nodes, flow.node.id) : []} onClose={() => setFlow(null)}
        onMove={async (parentId) => {
          if (flow?.k !== 'move') return;
          await catalogTaxonomyApi.moveCategory(flow.node.id, parentId, flow.node.rowVersion);
          if (parentId) setExpanded(new Set([...open, ...ancestorsAndSelf(nodes ?? [], parentId)]));
        }}
        onSaved={done} />
      <ConfirmDialog open={confirmNode !== null} testId="category-confirm"
        title={!flow ? '' : flow.k === 'hide' ? 'Hide this category?' : flow.k === 'show' ? 'Show this category?' : 'Delete this category?'}
        body={<>{confirmText}{confirmProblem && <span role="alert" className="mt-2 block font-medium text-fault">{confirmProblem}</span>}</>}
        confirmLabel={flow?.k === 'hide' ? 'Hide' : flow?.k === 'show' ? 'Show' : 'Delete'} busy={busy}
        onConfirm={() => void confirmAction()} onCancel={() => { setFlow(null); setConfirmProblem(null); }} />
    </div>
  );
}

export function CategoriesView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="catalog-categories" title="Categories">
      {held.has('catalog.manage') ? <Categories /> : <NoAccess permission="catalog.manage" />}
    </ConsoleShell>
  );
}
