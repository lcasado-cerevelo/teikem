// Formularios del kit: react-hook-form + zod. <Form> envuelve el submit: si el API responde con error, pone cada
// error de campo bajo su <Field> (applyProblemDetails) y muestra arriba el título y los errores sin campo.
import { useCallback, useContext, useEffect, useId, useMemo, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { FormProvider, get, useController, useFormContext, type FieldValues, type UseFormReturn } from 'react-hook-form'
import { applyProblemDetails, type AppliedProblem } from '../api/problem'
import { DateField } from './DateField'
import { DateTimeField } from './DateTimeField'
import { PasswordBox } from './PasswordBox'
import { openPickerIfEmpty } from './nativePicker'
import { FieldContext, FieldRegistryContext, useFieldInfo, type FieldRegistry } from './formContext'
import { HelpTip } from './HelpTip'
import { useT } from '../i18n/useT'
import './ui.css'

export interface FormProps<TFieldValues extends FieldValues, TContext, TTransformed> {
  /** Resultado de `useForm({ resolver: zodResolver(schema), defaultValues })`. */
  form: UseFormReturn<TFieldValues, TContext, TTransformed>
  /** Guardar. Si lanza (ApiError), los errores del servidor se muestran solos. */
  onSubmit: (values: TTransformed) => Promise<unknown> | unknown
  /** Aviso adicional tras un error del servidor (p. ej. `toast.error(p.title)`). */
  onError?: (problem: AppliedProblem) => void
  /** id del <form>: permite un botón submit fuera (pie del Modal) con `form={id}`. */
  id?: string
  className?: string
  children: ReactNode
}

interface FormAlert {
  title: string
  messages: string[]
}

export function Form<TFieldValues extends FieldValues, TContext, TTransformed>({
  form,
  onSubmit,
  onError,
  id,
  className,
  children,
}: FormProps<TFieldValues, TContext, TTransformed>) {
  const [alert, setAlert] = useState<FormAlert | null>(null)
  // nombres de los <Field> montados (conjunto mutable estable; no provoca renders)
  const [names] = useState(() => new Set<string>())
  const registry = useMemo<FieldRegistry>(
    () => ({
      add: (name) => names.add(name),
      remove: (name) => names.delete(name),
    }),
    [names],
  )

  // el aviso de un error del servidor vale para lo que se envió: al editar un campo (evento `change` del usuario) desaparece. Un
  // `reset` (p. ej. la ficha recargada tras un 409) no es una edición y lo deja a la vista.
  const { watch } = form
  useEffect(() => {
    const subscription = watch((_values, info) => {
      if (info.type === 'change') setAlert(null)
    })
    return () => subscription.unsubscribe()
  }, [watch])

  const submit = form.handleSubmit(async (values) => {
    setAlert(null)
    try {
      await onSubmit(values)
    } catch (err) {
      const problem = applyProblemDetails(err, form)
      // errores sin <Field> que los muestre: arriba, junto al título
      const entries = Object.entries(problem.errors)
      const orphans = entries.filter(([name]) => !names.has(name))
      if (orphans.length > 0 || entries.length === 0) {
        setAlert({ title: problem.title, messages: orphans.flatMap(([, messages]) => messages) })
      }
      onError?.(problem)
    }
  })

  return (
    <FormProvider {...form}>
      <FieldRegistryContext.Provider value={registry}>
        <form id={id} className={className} noValidate onSubmit={submit}>
          {alert && (
            <div className="form-alert" role="alert">
              {alert.title}
              {alert.messages.length > 0 && (
                <ul>
                  {alert.messages.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {children}
        </form>
      </FieldRegistryContext.Provider>
    </FormProvider>
  )
}

export interface FieldProps {
  /** Nombre del campo en el formulario (camelCase, igual que el DTO del API). */
  name: string
  label: ReactNode
  /** Pinta el asterisco; la validación la hace el esquema zod. */
  required?: boolean
  help?: ReactNode
  /** Lote 230: ayuda larga plegada en un botón «?» junto a la etiqueta (`HelpTip`); `help` sigue siendo la línea corta visible. */
  tip?: ReactNode
  className?: string
  /** true = la etiqueta existe para lectores de pantalla (`.sr-only`) pero no se ve: campos dentro de una celda de una
   *  rejilla cuyo encabezado de columna ya dice qué es. El error y la ayuda se siguen viendo. */
  hideLabel?: boolean
  /** Un control del kit: TextInput, NumberInput, Select, DateInput, Toggle, TextArea (o ClientPickerInput). */
  children: ReactNode
}

/** Etiqueta + control + ayuda + error (del esquema o del servidor) bajo el campo. */
export function Field({ name, label, required = false, help, tip, className, hideLabel = false, children }: FieldProps) {
  const t = useT()
  const id = useId()
  const registry = useContext(FieldRegistryContext)
  const { formState } = useFormContext()
  const error = get(formState.errors, name) as { message?: string } | undefined
  const message = error?.message
  const helpId = help ? `${id}-help` : undefined
  const errId = message ? `${id}-err` : undefined

  useEffect(() => {
    registry?.add(name)
    return () => registry?.remove(name)
  }, [registry, name])

  const info = useMemo(
    () => ({
      name,
      id,
      invalid: Boolean(error),
      required,
      describedBy: [errId, helpId].filter(Boolean).join(' ') || undefined,
    }),
    [name, id, error, required, errId, helpId],
  )

  const labelEl = (
    <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
      {label}
      {required && (
        <span className="req" aria-hidden="true">
          *
        </span>
      )}
    </label>
  )

  return (
    <div className={['f', className].filter(Boolean).join(' ')}>
      {tip ? (
        <div className="f-head">
          {labelEl}
          <HelpTip label={typeof label === 'string' ? t('ui.helpTip.about', { label }) : t('ui.helpTip.label')}>{tip}</HelpTip>
        </div>
      ) : (
        labelEl
      )}
      <FieldContext.Provider value={info}>{children}</FieldContext.Provider>
      {help && !message && (
        <p id={helpId} className="help">
          {help}
        </p>
      )}
      {message && (
        <p id={errId} className="ferr" role="alert">
          {message}
        </p>
      )}
    </div>
  )
}

function useControlProps(component: string) {
  const info = useFieldInfo(component)
  return {
    info,
    aria: {
      id: info.id,
      'aria-invalid': info.invalid || undefined,
      'aria-required': info.required || undefined,
      'aria-describedby': info.describedBy,
    },
  }
}

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'id' | 'type' | 'value' | 'defaultValue' | 'onChange'>

export interface TextInputProps extends NativeInput {
  type?: 'text' | 'email' | 'tel' | 'url' | 'password' | 'search' | 'time'
}

/** Texto. Valor: string (`type="time"`: 'HH:mm' o '' = vacío). */
export function TextInput({ type = 'text', ...rest }: TextInputProps) {
  const { info, aria } = useControlProps('TextInput')
  const { register } = useFormContext()
  // toda contraseña de la web lleva el ojito y el aviso de mayúsculas (Lote 219)
  if (type === 'password') return <PasswordBox pin={rest.inputMode === 'numeric'} {...rest} {...aria} {...register(info.name)} />
  // hora: el `<input type="time">` del navegador trae su selector (ícono de reloj); tocar el campo vacío lo abre (regla del dueño, 2026-12-11)
  if (type === 'time') return <input type="time" {...rest} {...aria} {...register(info.name)} onClick={(e) => (openPickerIfEmpty(e.currentTarget), rest.onClick?.(e))} />
  return <input type={type} {...rest} {...aria} {...register(info.name)} />
}

/** Número. Valor: number | null (vacío = null). Esquema: `z.number().nullable()` (o `.min(...)`). */
export function NumberInput({ step = 'any', ...rest }: NativeInput) {
  const { info, aria } = useControlProps('NumberInput')
  const { register } = useFormContext()
  const setValueAs = useCallback((v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v)), [])
  return <input type="number" inputMode="decimal" step={step} {...rest} {...aria} {...register(info.name, { setValueAs })} />
}

/**
 * Fecha 'YYYY-MM-DD' ('' = vacía). Es el `DateField` del kit: abre el calendario al entrar, deja escribir solo números con el formato de la compañía y
 * acepta una fecha pegada (la cambia a ese formato o la rechaza). `min`/`max` en ISO.
 */
export function DateInput({ min, max, disabled, readOnly, placeholder, className }: Pick<NativeInput, 'min' | 'max' | 'disabled' | 'readOnly' | 'placeholder' | 'className'>) {
  const { info, aria } = useControlProps('DateInput')
  const { control } = useFormContext()
  const { field } = useController({ name: info.name, control })
  return (
    <DateField
      id={aria.id}
      name={field.name}
      value={typeof field.value === 'string' ? field.value : ''}
      onChange={field.onChange}
      onBlur={field.onBlur}
      min={typeof min === 'string' ? min : null}
      max={typeof max === 'string' ? max : null}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={placeholder}
      className={className}
      aria-invalid={aria['aria-invalid']}
      aria-required={aria['aria-required']}
      aria-describedby={aria['aria-describedby']}
    />
  )
}

/** Fecha y hora 'YYYY-MM-DDTHH:mm' ('' = vacío), la hora de la compañía: el `DateTimeField` del kit (calendario y, aparte, la hora). */
export function DateTimeInput({ min, max, disabled, className }: Pick<NativeInput, 'min' | 'max' | 'disabled' | 'className'>) {
  const { info, aria } = useControlProps('DateTimeInput')
  const { control } = useFormContext()
  const { field } = useController({ name: info.name, control })
  return (
    <DateTimeField
      id={aria.id}
      name={field.name}
      value={typeof field.value === 'string' ? field.value : ''}
      onChange={field.onChange}
      onBlur={field.onBlur}
      min={typeof min === 'string' ? min : null}
      max={typeof max === 'string' ? max : null}
      disabled={disabled}
      className={className}
      aria-invalid={aria['aria-invalid']}
      aria-required={aria['aria-required']}
      aria-describedby={aria['aria-describedby']}
    />
  )
}

export interface SelectOption {
  value: string
  label: string
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'name' | 'id' | 'value' | 'defaultValue' | 'onChange'> {
  options: readonly SelectOption[]
  /** Opción vacía ('') al principio, p. ej. "Seleccione…". */
  placeholder?: string
}

/** Lista de opciones (valor string; '' = sin elegir). Para catálogos: opciones de `useLookups`. */
export function Select({ options, placeholder, ...rest }: SelectProps) {
  const { info, aria } = useControlProps('Select')
  const { register } = useFormContext()
  return (
    <select {...rest} {...aria} {...register(info.name)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export interface ToggleProps extends Omit<NativeInput, 'checked'> {
  /** Texto junto al interruptor (p. ej. "Activo"). */
  text?: ReactNode
}

/** Interruptor (`.sw`). Valor: boolean. */
export function Toggle({ text, ...rest }: ToggleProps) {
  const { info, aria } = useControlProps('Toggle')
  const { register } = useFormContext()
  return (
    <label className="sw">
      <input type="checkbox" role="switch" {...rest} {...aria} {...register(info.name)} />
      <span className="tk" aria-hidden="true" />
      {text != null && <span>{text}</span>}
    </label>
  )
}

/** Texto largo. Valor: string. */
export function TextArea({ rows = 3, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'name' | 'id' | 'value' | 'defaultValue' | 'onChange'>) {
  const { info, aria } = useControlProps('TextArea')
  const { register } = useFormContext()
  return <textarea rows={rows} {...rest} {...aria} {...register(info.name)} />
}
