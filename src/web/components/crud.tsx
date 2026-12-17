// Small reference data (units, brands, warehouses, cash boxes, registers…) edited in a dialog from a
// table: describe the fields once, get list + create + edit with server-side validation messages.

import { Pencil, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  type Column,
  DataTable,
  Dialog,
  Field,
  MoneyInput,
  PageHeader,
  Select,
  TextArea,
  TextInput,
} from '#ui/index.ts';
import { api } from '../lib/api.ts';
import { useAction, useApi, useForm } from '../lib/hooks.ts';

export type FieldDef = {
  name: string;
  label: string;
  type?: 'text' | 'ltr' | 'money' | 'checkbox' | 'select' | 'textarea' | 'number';
  options?: { value: string | number; label: string }[];
  hint?: string;
  required?: boolean;
  /** Only when creating (e.g. a code that cannot change later). */
  createOnly?: boolean;
};

type Values = Record<string, unknown>;

export function FormFields({
  fields,
  values,
  set,
  errors,
  editing,
}: {
  fields: FieldDef[];
  values: Values;
  set: (k: string, v: unknown) => void;
  errors: Record<string, string>;
  editing?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {fields
        .filter((f) => !(editing && f.createOnly))
        .map((f) =>
          f.type === 'checkbox' ? (
            <div key={f.name} className="sm:col-span-2">
              <Checkbox
                label={f.label}
                hint={f.hint}
                checked={Boolean(values[f.name])}
                onChange={(v) => set(f.name, v)}
              />
            </div>
          ) : (
            <Field
              key={f.name}
              label={f.label}
              hint={f.hint}
              error={errors[f.name]}
              required={f.required}
              className={f.type === 'textarea' ? 'sm:col-span-2' : undefined}
            >
              {(id) =>
                f.type === 'money' ? (
                  <MoneyInput
                    id={id}
                    value={(values[f.name] as number | null) ?? null}
                    invalid={!!errors[f.name]}
                    onChange={(v) => set(f.name, v)}
                  />
                ) : f.type === 'select' ? (
                  <Select
                    id={id}
                    value={String(values[f.name] ?? '')}
                    invalid={!!errors[f.name]}
                    onChange={(e) =>
                      set(
                        f.name,
                        e.target.value === ''
                          ? null
                          : typeof f.options?.[0]?.value === 'number'
                            ? Number(e.target.value)
                            : e.target.value,
                      )
                    }
                  >
                    <option value="">—</option>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                ) : f.type === 'textarea' ? (
                  <TextArea
                    id={id}
                    value={String(values[f.name] ?? '')}
                    invalid={!!errors[f.name]}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                ) : (
                  <TextInput
                    id={id}
                    dir={f.type === 'ltr' || f.type === 'number' ? 'ltr' : undefined}
                    inputMode={f.type === 'number' ? 'numeric' : undefined}
                    value={String(values[f.name] ?? '')}
                    invalid={!!errors[f.name]}
                    onChange={(e) =>
                      set(
                        f.name,
                        f.type === 'number'
                          ? e.target.value === ''
                            ? null
                            : Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                )
              }
            </Field>
          ),
        )}
    </div>
  );
}

export function EntityDialog({
  title,
  open,
  onClose,
  fields,
  initial,
  submit,
  editing,
  derive,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  fields: FieldDef[];
  initial: Values;
  submit: (v: Values) => Promise<unknown>;
  editing?: boolean;
  /** Fill dependent fields after one changes (e.g. the bank name from an IBAN). */
  derive?: (values: Values, changed: string) => Values;
}) {
  const form = useForm<Values>(initial);
  const save = useAction(submit, { success: 'ذخیره شد', onSuccess: onClose, onError: form.fail });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            انصراف
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(form.values)}>
            ذخیره
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(form.values);
        }}
      >
        <FormFields
          fields={fields}
          values={form.values}
          set={(k, v) => {
            form.set(k, v);
            if (derive) form.setValues((cur) => derive(cur, k));
          }}
          errors={form.errors}
          editing={editing}
        />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

/** A complete page for one kind of reference record. */
export function EntityPage<T extends { id: number; isActive?: boolean }>({
  title,
  subtitle,
  path,
  noun,
  columns,
  fields,
  blank,
  toForm = (r) => r as unknown as Values,
  toInput = (v) => v,
  canWrite = true,
  extra,
  section = false,
}: {
  title: string;
  subtitle?: ReactNode;
  path: string;
  noun: string;
  columns: Column<T>[];
  fields: FieldDef[];
  blank: Values;
  toForm?: (row: T) => Values;
  /** Shapes the form's flat values into the request body (e.g. nested settings). */
  toInput?: (values: Values) => Values;
  canWrite?: boolean;
  extra?: ReactNode;
  /** One of several on a page: a section heading under the page's own title, not a page title. */
  section?: boolean;
}) {
  const list = useApi<T[]>(path);
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const cols: Column<T>[] = [
    ...columns,
    ...(columns.some((c) => c.key === 'isActive')
      ? []
      : [
          {
            key: 'isActive',
            header: 'وضعیت',
            cell: (r: T) => (r.isActive === false ? <Badge>غیرفعال</Badge> : <Badge tone="good">فعال</Badge>),
          },
        ]),
    ...(canWrite
      ? [
          {
            key: 'edit',
            header: '',
            align: 'end' as const,
            cell: (r: T) => (
              <Button
                size="sm"
                variant="ghost"
                icon={<Pencil className="size-3.5" />}
                onClick={() => setEditing(r)}
              >
                ویرایش
              </Button>
            ),
          },
        ]
      : []),
  ];
  return (
    <>
      {!section && (
        <PageHeader
          title={title}
          subtitle={subtitle}
          actions={
            canWrite && (
              <Button icon={<Plus className="size-4.5" />} onClick={() => setEditing('new')}>
                {noun} جدید
              </Button>
            )
          }
        />
      )}
      {extra}
      <Card
        padded={false}
        title={section ? title : undefined}
        subtitle={section ? subtitle : undefined}
        actions={
          section &&
          canWrite && (
            <Button
              size="sm"
              variant="soft"
              icon={<Plus className="size-4" />}
              onClick={() => setEditing('new')}
            >
              {noun} جدید
            </Button>
          )
        }
      >
        <DataTable columns={cols} rows={list.data} rowKey={(r) => r.id} loading={list.isFetching} />
      </Card>
      {editing && (
        <EntityDialog
          open
          editing={editing !== 'new'}
          title={editing === 'new' ? `${noun} جدید` : `ویرایش ${noun}`}
          onClose={() => setEditing(null)}
          fields={fields}
          initial={editing === 'new' ? blank : toForm(editing)}
          submit={(v) =>
            editing === 'new' ? api.post(path, toInput(v)) : api.put(`${path}/${editing.id}`, toInput(v))
          }
        />
      )}
    </>
  );
}
