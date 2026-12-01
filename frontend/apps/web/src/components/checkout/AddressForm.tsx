'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@mechware/ui/src/components/Button';
import { Input } from '@mechware/ui/src/components/Input';
import { isBdMobile, type BdLocationItem, type UserAddress } from '@mechware/api-client';
import { api, problemFieldErrors } from '../../lib/api';
import { ADDRESS_LIMITS, counterText, lengthProblem, saveSummaryTitle, type AddressTextField } from '../../lib/address-limits';

type Level = 'division' | 'district' | 'upazila';

/** A labelled native select: accessible by default and light on the first-load budget. */
function PlaceSelect({ id, label, value, items, locale, error, onChange }: {
  id: string; label: string; value: string; items: BdLocationItem[]; locale: string; error?: string; onChange: (id: string) => void;
}) {
  const t = useTranslations('Checkout');
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text">{label}<span className="ml-1 text-fault">*</span></label>
      <select
        id={id}
        value={value}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full rounded-md border border-surface-border-strong bg-bg-muted px-3 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <option value="">{t('select')}</option>
        {items.map((i) => <option key={i.id} value={i.id}>{locale === 'bn' ? i.nameBn : i.nameEn}</option>)}
      </select>
      {error && <p id={`${id}-error`} className="text-xs text-fault">{error}</p>}
    </div>
  );
}

/**
 * Adds (or, with `initial`, edits) a delivery address in the buyer's address book with Division, District and Upazila chosen from
 * the server's list. `showDefaults` adds the shipping/billing default checkboxes (the account address book; checkout leaves them off).
 */
export function AddressForm({ locale, initial, showDefaults = false, headingLevel = 3, onSaved, onCancel }: {
  locale: string; initial?: UserAddress; showDefaults?: boolean; /** 2 where the page has no heading between its h1 and the form (the address book). */ headingLevel?: 2 | 3; onSaved: (address: UserAddress) => void; onCancel: () => void;
}) {
  const t = useTranslations('Checkout');
  const [form, setForm] = React.useState({
    label: initial?.label ?? '', recipientName: initial?.recipientName ?? '', phone: initial?.phone ?? '', line1: initial?.line1 ?? '',
    line2: initial?.line2 ?? '', postalCode: initial?.postalCode ?? '', upazilaText: ''
  });
  const [defaults, setDefaults] = React.useState({ shipping: initial?.isDefaultShipping ?? false, billing: initial?.isDefaultBilling ?? false });
  const [ids, setIds] = React.useState({ division: '', district: '', upazila: '' });
  const [lists, setLists] = React.useState<Record<Level, BdLocationItem[]>>({ division: [], district: [], upazila: [] });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  /** The district whose upazilas have been loaded, so an empty list is told apart from one still loading. */
  const [upazilasFor, setUpazilasFor] = React.useState('');

  const load = React.useCallback(async (level: Level, parentId?: string) => {
    try {
      const res = await api.getBdLocations(level, parentId);
      setLists((l) => ({ ...l, [level]: res.data }));
      if (level === 'upazila' && parentId) setUpazilasFor(parentId);
    } catch {
      setFailed(true);
    }
  }, []);
  React.useEffect(() => {
    let live = true;
    (async () => {
      try {
        const divisions = (await api.getBdLocations('division')).data;
        if (!live) return;
        setLists((l) => ({ ...l, division: divisions }));
        const div = initial && divisions.find((i) => i.nameEn === initial.division);
        if (!div) return;
        const districts = (await api.getBdLocations('district', div.id)).data;
        const dist = districts.find((i) => i.nameEn === initial.district);
        if (!live) return;
        setLists((l) => ({ ...l, district: districts }));
        setIds({ division: div.id, district: dist?.id ?? '', upazila: '' });
        if (!dist) return;
        const upazilas = (await api.getBdLocations('upazila', dist.id)).data;
        if (!live) return;
        setLists((l) => ({ ...l, upazila: upazilas }));
        setUpazilasFor(dist.id);
        const upz = upazilas.find((i) => i.nameEn === initial.upazila);
        if (upz) setIds({ division: div.id, district: dist.id, upazila: upz.id });
        else if (upazilas.length === 0) setForm((f) => ({ ...f, upazilaText: initial.upazila }));
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choose = (level: Level, id: string) => {
    if (level === 'division') {
      setIds({ division: id, district: '', upazila: '' });
      setLists((l) => ({ ...l, district: [], upazila: [] }));
      if (id) void load('district', id);
    } else if (level === 'district') {
      setIds((s) => ({ ...s, district: id, upazila: '' }));
      setUpazilasFor('');
      setLists((l) => ({ ...l, upazila: [] }));
      if (id) void load('upazila', id);
    } else {
      setIds((s) => ({ ...s, upazila: id }));
    }
  };
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const nameOf = (level: Level, id: string) => lists[level].find((i) => i.id === id)?.nameEn ?? '';
  const needsUpazilaText = ids.district !== '' && upazilasFor === ids.district && lists.upazila.length === 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    for (const k of ['label', 'recipientName', 'line1'] as const) if (!form[k].trim()) next[k] = t('required');
    if (!isBdMobile(form.phone)) next.phone = t('invalidPhone');
    for (const k of ['label', 'recipientName', 'line1', 'line2', 'postalCode'] as const) {
      const tooLong = lengthProblem(locale, form[k], ADDRESS_LIMITS[k]);
      if (tooLong && !next[k]) next[k] = tooLong;
    }
    if (needsUpazilaText && !next.upazila) { const tooLong = lengthProblem(locale, form.upazilaText, ADDRESS_LIMITS.upazila); if (tooLong) next.upazila = tooLong; }
    if (!ids.division) next.division = t('required');
    if (!ids.district) next.district = t('required');
    if (needsUpazilaText ? !form.upazilaText.trim() : !ids.upazila) next.upazila = t('required');
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      const body = {
        label: form.label.trim(), recipientName: form.recipientName.trim(), phone: form.phone.trim(), line1: form.line1.trim(),
        line2: form.line2.trim() || null, area: initial?.area ?? null, latitude: initial?.latitude ?? null, longitude: initial?.longitude ?? null, postalCode: form.postalCode.trim() || null,
        division: nameOf('division', ids.division), district: nameOf('district', ids.district),
        upazila: needsUpazilaText ? form.upazilaText.trim() : nameOf('upazila', ids.upazila),
        isDefaultShipping: defaults.shipping, isDefaultBilling: defaults.billing
      };
      const res = initial ? await api.updateAddress(initial.id, body) : await api.createAddress(body);
      onSaved(res.data);
    } catch (error) {
      const fields = problemFieldErrors(error);
      setErrors(Object.keys(fields).length > 0 ? fields : { form: t('addressSaveFailed') });
      setSaving(false);
    }
  };

  const fieldNames: Record<string, string> = {
    label: t('fieldLabel').replace(/\s*\(.*\)\s*$/, ''), recipientName: t('fieldRecipient'), phone: t('fieldPhone'), line1: t('fieldLine1'), line2: t('fieldLine2'),
    postalCode: t('fieldPostal'), division: t('fieldDivision'), district: t('fieldDistrict'), upazila: t('fieldUpazila')
  };
  const problems = Object.entries(errors).filter(([k]) => k !== 'form');
  /** Helper line under a text field: "12 of 50 characters". */
  const count = (k: AddressTextField, value: string) => counterText(locale, value.trim().length, ADDRESS_LIMITS[k]);

  return (
    <form onSubmit={submit} noValidate aria-labelledby="addr-form-title" className="space-y-4 rounded-lg border border-surface-border bg-bg-muted p-4">
      {React.createElement(`h${headingLevel}`, { id: 'addr-form-title', className: 'font-display text-base font-bold text-text' }, initial ? t('editAddress') : t('addAddress'))}
      {failed && <p role="alert" className="text-sm text-fault">{t('locationsFailed')}</p>}
      {errors.form && <p role="alert" className="text-sm text-fault">{errors.form}</p>}
      {problems.length > 0 && (
        <div role="alert" className="rounded-md border border-fault/50 bg-fault/10 p-3 text-sm text-fault">
          <p className="font-semibold">{saveSummaryTitle(locale)}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {problems.map(([k, msg]) => <li key={k}>{fieldNames[k] ? `${fieldNames[k]}: ` : ''}{msg}</li>)}
          </ul>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Input label={t('fieldLabel')} value={form.label} onChange={set('label')} helperText={count('label', form.label)} error={errors.label} required />
        <Input label={t('fieldRecipient')} value={form.recipientName} onChange={set('recipientName')} helperText={count('recipientName', form.recipientName)} error={errors.recipientName} required />
        <Input label={t('fieldPhone')} helperText={t('phoneHint')} type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} error={errors.phone} required />
        <Input label={t('fieldLine1')} value={form.line1} onChange={set('line1')} helperText={count('line1', form.line1)} error={errors.line1} required />
        <Input label={t('fieldLine2')} value={form.line2} onChange={set('line2')} helperText={count('line2', form.line2)} error={errors.line2} />
        <Input label={t('fieldPostal')} inputMode="numeric" value={form.postalCode} onChange={set('postalCode')} helperText={count('postalCode', form.postalCode)} error={errors.postalCode} />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <PlaceSelect id="addr-division" label={t('fieldDivision')} value={ids.division} items={lists.division} locale={locale} error={errors.division} onChange={(id) => choose('division', id)} />
        <PlaceSelect id="addr-district" label={t('fieldDistrict')} value={ids.district} items={lists.district} locale={locale} error={errors.district} onChange={(id) => choose('district', id)} />
        {needsUpazilaText ? (
          <Input label={t('fieldUpazila')} value={form.upazilaText} onChange={set('upazilaText')} helperText={count('upazila', form.upazilaText)} error={errors.upazila} required />
        ) : (
          <PlaceSelect id="addr-upazila" label={t('fieldUpazila')} value={ids.upazila} items={lists.upazila} locale={locale} error={errors.upazila} onChange={(id) => choose('upazila', id)} />
        )}
      </div>
      {showDefaults && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-text">
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-accent" checked={defaults.shipping} onChange={(e) => setDefaults((d) => ({ ...d, shipping: e.target.checked }))} />{t('defaultShipping')}</label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-accent" checked={defaults.billing} onChange={(e) => setDefaults((d) => ({ ...d, billing: e.target.checked }))} />{t('defaultBilling')}</label>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="accent" isLoading={saving} disabled={saving}>{t('saveAddress')}</Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>{t('cancel')}</Button>
      </div>
    </form>
  );
}
